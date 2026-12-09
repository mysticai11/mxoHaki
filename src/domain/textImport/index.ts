/**
 * HAKI Offline Smart Text & CSV Import Engine — Barrel & Prefill / Conversion Helpers
 * 100% Pure TypeScript (Zero DOM / React / Browser APIs).
 */

import { computeE1RM, getExerciseHistorySeries, isWorkingSet } from '../analytics';
import type { LoadMode } from '../core/types';
import { getExerciseById } from '../exercises/catalog';
import { EQUIPMENT_PROFILES, estimateSwapLoad, rankSwapCandidates } from '../swap';
import type {
  EquipmentType,
  ExerciseDefinition,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';
import type { ExerciseBaseline, ParsedSession } from './types';

export * from './types';
export * from './lexicon';
export * from './fuzzyMatcher';
export * from './setGrammar';
export * from './duplicateDetector';
export * from './sessionSplitter';

export interface ResolvedExercisePrefill {
  readonly weightKg: number | null;
  readonly reps: number | null;
  readonly loadMode: LoadMode | null;
  readonly source: 'history' | 'baseline' | 'none';
  readonly updatedAtMs: number;
}

/**
 * Resolves starting load/reps for an exercise by picking the NEWER of:
 * (a) the lifter's latest completed workout session for that exercise, or
 * (b) an imported/manual ExerciseBaseline.
 */
export function resolveExercisePrefill(params: {
  readonly exerciseId: string;
  readonly workouts: readonly WorkoutRecord[];
  readonly baselines?: Readonly<Record<string, ExerciseBaseline>>;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly setIndex?: number;
}): ResolvedExercisePrefill {
  const custom = params.customExercises ?? [];
  const history = getExerciseHistorySeries(params.workouts, params.exerciseId, custom);
  const latestHist = history.length > 0 ? history[history.length - 1]! : null;

  let histTs = 0;
  let histSet: WorkoutSet | null = null;
  if (latestHist && latestHist.sets.length > 0) {
    const matchedWorkout = params.workouts.find((w) => w.id === latestHist.workoutId);
    const rawTs = matchedWorkout?.endTime ?? matchedWorkout?.startTime ?? `${latestHist.dateKey}T12:00:00Z`;
    const parsedTs = Date.parse(rawTs);
    histTs = Number.isFinite(parsedTs) ? parsedTs : 0;
    const idx = params.setIndex ?? 0;
    const working = latestHist.sets.filter((s) => isWorkingSet(s));
    const pool = working.length > 0 ? working : latestHist.sets;
    histSet = pool[idx] ?? pool[pool.length - 1] ?? null;
  }

  const baseline = params.baselines?.[params.exerciseId] ?? null;
  let baseTs = 0;
  if (baseline) {
    const parsed = Date.parse(baseline.updatedAt);
    baseTs = Number.isFinite(parsed) ? parsed : 0;
  }

  if (baseline && (!histSet || baseTs > histTs)) {
    return {
      weightKg: baseline.workingWeightKg,
      reps: baseline.workingReps,
      loadMode: baseline.loadMode,
      source: 'baseline',
      updatedAtMs: baseTs,
    };
  }

  if (histSet) {
    return {
      weightKg: histSet.weightKg,
      reps: histSet.reps,
      loadMode: histSet.loadMode ?? null,
      source: 'history',
      updatedAtMs: histTs,
    };
  }

  return {
    weightKg: null,
    reps: null,
    loadMode: null,
    source: 'none',
    updatedAtMs: 0,
  };
}

/**
 * Extracts per-exercise ExerciseBaseline records from approved parsed sessions.
 */
export function extractBaselinesFromParsedSessions(params: {
  readonly sessions: readonly ParsedSession[];
  readonly batchId: string;
  readonly nowIso: string;
  readonly source: ExerciseBaseline['source'];
  readonly seedPR?: boolean;
  readonly customIdByRawName?: Readonly<Record<string, string>>;
}): Record<string, ExerciseBaseline> {
  const out: Record<string, ExerciseBaseline> = {};

  for (const session of params.sessions) {
    if (session.skipDuplicate) continue;
    for (const block of session.exercises) {
      const exId = block.isCustomFallback
        ? params.customIdByRawName?.[block.id] ?? null
        : block.match.exerciseId;
      if (!exId || block.sets.length === 0) continue;

      const workingSets = block.sets.filter((s) => s.setType !== 'warmup');
      const pool = workingSets.length > 0 ? workingSets : block.sets;
      // Pick heaviest working set as working baseline reference
      let bestSet = pool[0]!;
      let bestScore = (bestSet.weightKg ?? 0) * (1 + bestSet.reps / 30);
      for (const s of pool) {
        const sc = (s.weightKg ?? 0) * (1 + s.reps / 30);
        if (sc > bestScore) {
          bestScore = sc;
          bestSet = s;
        }
      }

      const effectiveKg =
        bestSet.weightKg !== null
          ? block.dumbbellPairHalved
            ? Math.round((bestSet.weightKg / 2) * 100) / 100
            : bestSet.weightKg
          : null;

      const e1rm = computeE1RM(effectiveKg, bestSet.reps);
      out[exId] = {
        exerciseId: exId,
        workingWeightKg: effectiveKg,
        workingReps: bestSet.reps,
        workingSets: pool.length,
        loadMode: bestSet.loadMode,
        estimated1RmKg: e1rm,
        updatedAt: params.nowIso,
        source: params.source,
        importBatchId: params.batchId,
        seedPR: Boolean(params.seedPR),
      };
    }
  }

  return out;
}

/**
 * Converts approved ParsedSessions into canonical WorkoutRecords ready for Vault commit.
 */
export function buildWorkoutRecordsFromParsedSessions(params: {
  readonly sessions: readonly ParsedSession[];
  readonly profileId: string;
  readonly batchId: string;
  readonly customExercises: readonly ExerciseDefinition[];
  readonly customIdByBlockId?: Readonly<Record<string, string>>;
  readonly programId?: string | null;
  readonly programDayId?: string | null;
  readonly nowMs?: number;
}): WorkoutRecord[] {
  const nowCap = params.nowMs ?? Date.now();
  const records: WorkoutRecord[] = [];

  for (let sIdx = 0; sIdx < params.sessions.length; sIdx += 1) {
    const sess = params.sessions[sIdx]!;
    if (sess.skipDuplicate) continue;

    const exercises: WorkoutExercise[] = [];
    for (let eIdx = 0; eIdx < sess.exercises.length; eIdx += 1) {
      const block = sess.exercises[eIdx]!;
      if (block.sets.length === 0) continue;

      const resolvedId = block.isCustomFallback
        ? params.customIdByBlockId?.[block.id] ?? `custom_${params.batchId}_${eIdx}`
        : block.match.exerciseId ?? `custom_${params.batchId}_${eIdx}`;
      const def = getExerciseById(resolvedId, params.customExercises);
      const name = def?.name ?? (block.customName || block.rawName);

      const sets: WorkoutSet[] = block.sets.map((ps, setIdx) => {
        const finalKg =
          ps.weightKg !== null
            ? block.dumbbellPairHalved
              ? Math.round((ps.weightKg / 2) * 100) / 100
              : ps.weightKg
            : null;
        return {
          id: `${params.batchId}_w${sIdx}_e${eIdx}_s${setIdx + 1}`,
          setNumber: setIdx + 1,
          weightKg: finalKg,
          plannedWeightKg: finalKg,
          reps: ps.reps,
          plannedReps: ps.reps,
          setType: ps.setType,
          loadMode: ps.loadMode ?? undefined,
          isCompleted: true,
          rir: ps.rir,
          effortSelected: ps.rir !== null,
          isPR: false,
          completedAtMs: null,
        };
      });

      exercises.push({
        id: `${params.batchId}_w${sIdx}_e${eIdx}`,
        exerciseId: resolvedId,
        name,
        primaryMuscle: def?.primaryMuscle ?? 'other',
        secondaryMuscle: def?.secondaryMuscle ?? null,
        equipment: def?.equipment ?? block.match.detectedEquipmentHint ?? 'barbell',
        bodyweight: Boolean(def?.bodyweight),
        targetSets: sets.length,
        targetReps: `${sets[0]?.reps ?? 8}-${sets[0]?.reps ?? 10}`,
        restSeconds: def?.rest ?? 90,
        supersetGroupId: null,
        sets,
      });
    }

    if (exercises.length === 0) continue;

    const clampedDuration = Math.max(1, Math.min(360, Math.round(sess.durationMinutes || 45)));
    const [hhRaw, mmRaw] = (sess.completedTime || '18:00').split(':');
    const hh = Math.max(0, Math.min(23, Number(hhRaw) || 18));
    const mm = Math.max(0, Math.min(59, Number(mmRaw) || 0));
    const [y, m, d] = sess.dateKey.split('-').map(Number);
    const localEnd = new Date(y || 2026, (m || 1) - 1, d || 1, hh, mm, 0, 0).getTime();
    const completedAtMs = Math.min(nowCap, Number.isFinite(localEnd) ? localEnd : nowCap);
    const startedAtMs = completedAtMs - clampedDuration * 60_000;

    records.push({
      id: `imp_${params.batchId}_${sIdx + 1}`,
      profileId: params.profileId,
      dateKey: sess.dateKey,
      name: sess.title.trim() || 'Imported Workout',
      programId: params.programId ?? null,
      programDayId: params.programDayId ?? null,
      startTime: new Date(startedAtMs).toISOString(),
      endTime: new Date(completedAtMs).toISOString(),
      durationMinutes: clampedDuration,
      notes: sess.notes.trim() || undefined,
      exercises,
    });
  }

  return records;
}

export type GymSetupId = 'full_gym' | 'barbell_db' | 'home_db';

export function gymSetupToEquipmentList(gymSetup: GymSetupId): readonly EquipmentType[] {
  if (gymSetup === 'home_db') return EQUIPMENT_PROFILES.dumbbells_only;
  if (gymSetup === 'barbell_db') return ['barbell', 'dumbbell', 'bodyweight'];
  return EQUIPMENT_PROFILES.full_gym;
}

export interface EquivalentSwapOption {
  readonly exerciseId: string;
  readonly name: string;
  readonly equipment: EquipmentType;
  readonly score: number;
  readonly reasons: readonly string[];
  readonly convertedWeightKg: number | null;
  readonly perSide: boolean;
  readonly loadNote: string;
  readonly loadSource: 'history' | 'ratio' | 'bodyweight' | 'none';
}

/**
 * Computes Top 3 Biomechanical Equivalents filtered by user's `gymSetup`
 * with auto-converted working weights for "Taken Machine" 1-tap swaps.
 */
export function computeTop3EquivalentSwaps(params: {
  readonly fromExerciseId: string;
  readonly fromWorkingKg: number;
  readonly fromReps: number;
  readonly gymSetup: GymSetupId;
  readonly nowDateKey: string;
  readonly excludeIds?: readonly string[];
  readonly workouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly bodyweightKg?: number | null;
}): EquivalentSwapOption[] {
  const availableEquipment = gymSetupToEquipmentList(params.gymSetup);
  const candidates = rankSwapCandidates({
    exerciseId: params.fromExerciseId,
    availableEquipment,
    excludeIds: params.excludeIds,
    customExercises: params.customExercises,
    limit: 3,
  });

  const formatPatternLabel = (pattern?: string): string => {
    switch (pattern) {
      case 'push_horizontal':
        return 'Horizontal Push';
      case 'push_vertical':
        return 'Vertical Push';
      case 'pull_horizontal':
        return 'Horizontal Pull';
      case 'pull_vertical':
        return 'Vertical Pull';
      case 'squat':
        return 'Squat';
      case 'hinge':
        return 'Hinge';
      case 'isolation':
        return 'Isolation';
      case 'carry':
        return 'Core';
      default:
        return 'Equivalent';
    }
  };

  const formatMuscleLabel = (m?: string): string =>
    m ? m.charAt(0).toUpperCase() + m.slice(1) : 'Muscle';

  return candidates.map((cand) => {
    const def = getExerciseById(cand.exerciseId, params.customExercises ?? []);
    const est = estimateSwapLoad({
      fromExerciseId: params.fromExerciseId,
      toExerciseId: cand.exerciseId,
      fromWorkingKg: params.fromWorkingKg,
      fromReps: params.fromReps,
      nowDateKey: params.nowDateKey,
      workouts: params.workouts,
      customExercises: params.customExercises,
      bodyweightKg: params.bodyweightKg,
    });
    const conciseReasons = def
      ? [formatMuscleLabel(def.primaryMuscle), formatPatternLabel(def.movementPattern)]
      : cand.reasons.slice(0, 2);
    return {
      exerciseId: cand.exerciseId,
      name: cand.name,
      equipment: cand.equipment,
      score: cand.score,
      reasons: conciseReasons,
      convertedWeightKg: est.startKg,
      perSide: est.perSide,
      loadNote: est.note,
      loadSource: est.source,
    };
  });
}
