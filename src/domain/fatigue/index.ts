/**
 * HAKI 2026 Volume Landmarks (MEV / MAV / MRV), 14-Region Recovery & Systemic Fatigue Engine
 *
 * 100% Pure TypeScript (zero React/RN/Expo/DOM/graphics imports).
 * - Weighted weekly volume: 1.0× primary muscle sets + 0.5× secondary muscle sets (warm-ups excluded).
 * - Evidence-based MEV / MAV / MRV landmarks scaled cleanly by experience preset (`beginner` | `intermediate` | `advanced`).
 * - 14-region muscular recovery decay curve (24–72 h horizon) modulated by stimulus set volume & RIR intensity.
 * - Systemic fatigue & deload advisory detector (triggers when >= 2 lifts hit a 3-session plateau OR >= 2 muscles exceed MRV).
 */

import { addDaysToDateKey, hasCompletedWorkingSets, isWorkingSet } from '../analytics';
import { CANONICAL_MUSCLE_ORDER, getExerciseById } from '../exercises/catalog';
import { isTrapTargetedExercise } from '../exercises/extendedPack';
import { parseDateKeyParts } from '../formatters';
import { evaluateExerciseProgression } from '../progression';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleId,
  WeightUnit,
  WorkoutRecord,
} from '../types';

export type VolumeLandmarkPreset = 'beginner' | 'intermediate' | 'advanced';

export interface VolumeLandmarkBand {
  readonly mev: number;
  readonly mav: number;
  readonly mrv: number;
}

export type VolumeLandmarkStatus = 'under_mev' | 'optimal' | 'near_mrv' | 'over_mrv';

export interface MuscleVolumeLandmarkState {
  readonly muscle: CanonicalMuscleId;
  readonly weightedSets: number;
  readonly mev: number;
  readonly mav: number;
  readonly mrv: number;
  readonly status: VolumeLandmarkStatus;
}

export type RecoveryStatus = 'fresh' | 'recovering' | 'fatigued';

/**
 * Matches the 14 interactive anatomical atlas regions (`6 front + 8 back`)
 * without importing from `src/graphics/`.
 */
export type FatigueRegionId =
  | 'chest'
  | 'front_delts'
  | 'biceps'
  | 'forearms'
  | 'abs'
  | 'quads'
  | 'traps'
  | 'rear_delts'
  | 'lats'
  | 'triceps'
  | 'lower_back'
  | 'glutes'
  | 'hamstrings'
  | 'calves';

export interface RegionRecoveryState {
  readonly regionId: FatigueRegionId;
  readonly canonicalMuscle: CanonicalMuscleId;
  readonly freshnessPct: number;
  readonly status: RecoveryStatus;
  readonly hoursSinceStimulus: number | null;
  readonly hoursRemaining: number;
  readonly stimulusSets: number;
}

export interface SystemicFatigueReport {
  readonly deloadRecommended: boolean;
  readonly reason: string | null;
  readonly plateauedExercises: readonly { readonly exerciseId: string; readonly name: string }[];
  readonly overMrvMuscles: readonly CanonicalMuscleId[];
  readonly overallReadinessPct: number;
}

export type SystemicReadinessStatus = 'recover' | 'steady' | 'push';

export interface SystemicReadiness {
  readonly percentage: number;
  readonly status: SystemicReadinessStatus;
  readonly recoveryMap: Readonly<Record<FatigueRegionId, RegionRecoveryState>>;
  readonly preset: VolumeLandmarkPreset;
}

const INTERMEDIATE_LANDMARKS: Readonly<Record<CanonicalMuscleId, VolumeLandmarkBand>> = {
  chest: { mev: 8, mav: 14, mrv: 20 },
  back: { mev: 10, mav: 16, mrv: 22 },
  shoulders: { mev: 8, mav: 14, mrv: 20 },
  quads: { mev: 8, mav: 14, mrv: 20 },
  hamstrings: { mev: 6, mav: 10, mrv: 16 },
  glutes: { mev: 4, mav: 10, mrv: 16 },
  biceps: { mev: 6, mav: 12, mrv: 18 },
  triceps: { mev: 6, mav: 10, mrv: 16 },
  calves: { mev: 6, mav: 12, mrv: 16 },
  core: { mev: 4, mav: 10, mrv: 16 },
};

const PRESET_SCALE: Readonly<Record<VolumeLandmarkPreset, number>> = {
  beginner: 0.75,
  intermediate: 1,
  advanced: 1.2,
};

const REGION_CANONICAL_MAP: Readonly<Record<FatigueRegionId, CanonicalMuscleId>> = {
  chest: 'chest',
  front_delts: 'shoulders',
  biceps: 'biceps',
  forearms: 'biceps',
  abs: 'core',
  quads: 'quads',
  traps: 'back',
  rear_delts: 'shoulders',
  lats: 'back',
  triceps: 'triceps',
  lower_back: 'back',
  glutes: 'glutes',
  hamstrings: 'hamstrings',
  calves: 'calves',
};

export const FATIGUE_REGION_IDS: readonly FatigueRegionId[] = [
  'chest',
  'front_delts',
  'biceps',
  'forearms',
  'abs',
  'quads',
  'traps',
  'rear_delts',
  'lats',
  'triceps',
  'lower_back',
  'glutes',
  'hamstrings',
  'calves',
];

/**
 * Returns weekly MEV / MAV / MRV set targets for every canonical muscle group
 * scaled cleanly by the user's experience preset.
 */
export function getVolumeLandmarksForPreset(
  preset: VolumeLandmarkPreset = 'intermediate'
): Readonly<Record<CanonicalMuscleId, VolumeLandmarkBand>> {
  const factor = PRESET_SCALE[preset] ?? 1;
  const out = {} as Record<CanonicalMuscleId, VolumeLandmarkBand>;
  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const base = INTERMEDIATE_LANDMARKS[muscle];
    const mev = Math.max(2, Math.round(base.mev * factor));
    const mav = Math.max(mev + 2, Math.round(base.mav * factor));
    const mrv = Math.max(mav + 2, Math.round(base.mrv * factor));
    out[muscle] = { mev, mav, mrv };
  }
  return out;
}

export interface EffectiveWeeklyTarget {
  readonly muscle: CanonicalMuscleId;
  readonly plannedSets: number;
  readonly targetSets: number;
  readonly mev: number;
  readonly mav: number;
  readonly mrv: number;
  readonly isExcluded: boolean;
}

/**
 * Single source of truth (`B8`) for effective weekly set targets across History Stats and Split Balance:
 * - Intentionally excluded muscles are marked `isExcluded: true` (`targetSets: 0`, never shown as green `0 / 0`).
 * - Active unskipped muscles ALWAYS floor at `max(4, landmarks[muscle].mev)` so unplanned muscles
 *   report an honest baseline target instead of falsely glowing green at `0 / 0 target`.
 */
export function deriveEffectiveWeeklyTargets(params: {
  readonly plannedWeeklySets?: Partial<Record<CanonicalMuscleId, number>> | null;
  readonly preset?: VolumeLandmarkPreset;
  readonly excludedMuscles?: readonly CanonicalMuscleId[];
}): Readonly<Record<CanonicalMuscleId, EffectiveWeeklyTarget>> {
  const { plannedWeeklySets, preset = 'intermediate', excludedMuscles = [] } = params;
  const landmarks = getVolumeLandmarksForPreset(preset);
  const excludedSet = new Set<CanonicalMuscleId>(excludedMuscles);
  const out = {} as Record<CanonicalMuscleId, EffectiveWeeklyTarget>;

  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const band = landmarks[muscle];
    const rawPlanned = plannedWeeklySets?.[muscle];
    const plannedSets =
      typeof rawPlanned === 'number' && Number.isFinite(rawPlanned) && rawPlanned > 0
        ? Math.round(rawPlanned * 10) / 10
        : 0;
    const isExcluded = excludedSet.has(muscle);
    const minBaseline = Math.max(4, band.mev);
    const targetSets = isExcluded
      ? 0
      : plannedSets > 0
        ? Math.max(minBaseline, Math.round(plannedSets))
        : minBaseline;

    out[muscle] = {
      muscle,
      plannedSets,
      targetSets,
      mev: band.mev,
      mav: band.mav,
      mrv: band.mrv,
      isExcluded,
    };
  }
  return out;
}

export function getWeeklyMuscleTargets(
  plannedWeeklySets: Partial<Record<CanonicalMuscleId, number>> | null | undefined,
  preset: VolumeLandmarkPreset = 'intermediate'
): Readonly<Record<CanonicalMuscleId, number>> {
  const landmarks = getVolumeLandmarksForPreset(preset);
  const targets = {} as Record<CanonicalMuscleId, number>;
  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const planned = plannedWeeklySets?.[muscle];
    targets[muscle] =
      typeof planned === 'number' && Number.isFinite(planned) && planned > 0
        ? Math.max(1, Math.round(planned))
        : landmarks[muscle].mav;
  }
  return targets;
}

export function classifyVolumeLandmark(
  weightedSets: number,
  band: VolumeLandmarkBand
): VolumeLandmarkStatus {
  if (weightedSets < band.mev) return 'under_mev';
  if (weightedSets > band.mrv) return 'over_mrv';
  if (weightedSets >= band.mrv - 2) return 'near_mrv';
  return 'optimal';
}

function isCanonicalMuscle(m: MuscleId | null | undefined): m is CanonicalMuscleId {
  return Boolean(m && m !== 'other');
}

/**
 * Computes weighted 7-day weekly volume per canonical muscle:
 * `1.0` per completed primary working set + `0.5` per completed secondary working set.
 * Warm-up sets are strictly excluded.
 */
export function computeWeightedWeeklyVolume(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly anchorDateKey: string;
  readonly preset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
}): Readonly<Record<CanonicalMuscleId, MuscleVolumeLandmarkState>> {
  const { workouts, anchorDateKey, preset = 'intermediate', customExercises = [] } = params;
  const startDateKey = addDaysToDateKey(anchorDateKey, -6);
  const landmarks = getVolumeLandmarksForPreset(preset);

  const totals = {} as Record<CanonicalMuscleId, number>;
  for (const m of CANONICAL_MUSCLE_ORDER) {
    totals[m] = 0;
  }

  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w)) continue;
    if (w.dateKey < startDateKey || w.dateKey > anchorDateKey) continue;

    for (const ex of w.exercises) {
      const workingCount = ex.sets.filter(isWorkingSet).length;
      if (workingCount === 0) continue;

      const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
      const primary = ex.primaryMuscle ?? cat?.primaryMuscle ?? 'other';
      const secondary = ex.secondaryMuscle ?? cat?.secondaryMuscle ?? null;

      if (isCanonicalMuscle(primary)) {
        totals[primary] += workingCount;
      }
      if (isCanonicalMuscle(secondary) && secondary !== primary) {
        totals[secondary] += workingCount * 0.5;
      }
    }
  }

  const result = {} as Record<CanonicalMuscleId, MuscleVolumeLandmarkState>;
  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const weightedSets = Math.round(totals[muscle] * 10) / 10;
    const band = landmarks[muscle];
    result[muscle] = {
      muscle,
      weightedSets,
      mev: band.mev,
      mav: band.mav,
      mrv: band.mrv,
      status: classifyVolumeLandmark(weightedSets, band),
    };
  }
  return result;
}

function resolveWorkoutTimestampMs(workout: WorkoutRecord, nowMs: number): number | null {
  let maxSetMs = 0;
  for (const ex of workout.exercises) {
    for (const s of ex.sets) {
      if (isWorkingSet(s) && typeof s.completedAtMs === 'number' && s.completedAtMs > maxSetMs) {
        maxSetMs = s.completedAtMs;
      }
    }
  }
  if (maxSetMs > 0) return maxSetMs;

  if (workout.endTime) {
    const parsed = Date.parse(workout.endTime);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (workout.startTime) {
    const parsed = Date.parse(workout.startTime);
    if (Number.isFinite(parsed)) return parsed;
  }
  const parts = parseDateKeyParts(workout.dateKey);
  if (parts) {
    // Anchoring date-only workouts at local noon avoids UTC midnight skew; clamping to
    // nowMs on the current local calendar day ensures morning sessions are never in the future.
    const localNoonMs = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0, 0).getTime();
    if (!Number.isFinite(localNoonMs)) return null;
    const nowDate = new Date(nowMs);
    const isSameLocalDay =
      parts.year === nowDate.getFullYear() &&
      parts.month === nowDate.getMonth() + 1 &&
      parts.day === nowDate.getDate();
    return isSameLocalDay ? Math.min(nowMs, localNoonMs) : localNoonMs;
  }
  return null;
}

function classifyRecoveryStatus(freshnessPct: number): RecoveryStatus {
  if (freshnessPct >= 80) return 'fresh';
  if (freshnessPct >= 40) return 'recovering';
  return 'fatigued';
}

/**
 * Computes 14-region muscular recovery decay across a 96-hour lookback window.
 * Each stimulus session induces localized fatigue that recovers over a 24–72 h horizon
 * determined by stimulus set count and average RIR effort.
 */
export function computeAnatomy14Recovery(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly nowMs: number;
  readonly customExercises?: readonly ExerciseDefinition[];
}): Readonly<Record<FatigueRegionId, RegionRecoveryState>> {
  const { workouts, nowMs, customExercises = [] } = params;
  const LOOKBACK_HOURS = 96;

  const accumulators = {} as Record<
    FatigueRegionId,
    {
      freshRetention: number;
      minHoursAgo: number | null;
      maxHoursRemaining: number;
      stimulusSets: number;
    }
  >;

  for (const regionId of FATIGUE_REGION_IDS) {
    accumulators[regionId] = {
      freshRetention: 1,
      minHoursAgo: null,
      maxHoursRemaining: 0,
      stimulusSets: 0,
    };
  }

  // Conservative 6-day UTC cutoff (covers any timezone offset around the 96h lookback window)
  const cutoffDate = new Date(nowMs - 6 * 86_400_000);
  const cutoffDateKey = `${cutoffDate.getUTCFullYear()}-${String(cutoffDate.getUTCMonth() + 1).padStart(2, '0')}-${String(cutoffDate.getUTCDate()).padStart(2, '0')}`;

  for (const workout of workouts) {
    if (workout.dateKey && workout.dateKey < cutoffDateKey) continue;
    const workoutMs = resolveWorkoutTimestampMs(workout, nowMs);
    if (workoutMs === null) continue;

    const hoursAgo = (nowMs - workoutMs) / 3_600_000;
    if (hoursAgo < 0 || hoursAgo > LOOKBACK_HOURS) continue;
    if (!hasCompletedWorkingSets(workout)) continue;

    // Tally canonical muscle sets + RIR inside this single session
    const muscleStimulus = new Map<
      CanonicalMuscleId,
      { sets: number; rirSum: number; rirCount: number }
    >();

    const addMuscleStimulus = (
      muscle: CanonicalMuscleId,
      weight: number,
      rirSum: number,
      rirCount: number
    ) => {
      const prev = muscleStimulus.get(muscle);
      if (prev) {
        prev.sets += weight;
        prev.rirSum += rirSum;
        prev.rirCount += rirCount;
      } else {
        muscleStimulus.set(muscle, { sets: weight, rirSum, rirCount });
      }
    };

    let directTrapSets = 0;

    for (const ex of workout.exercises) {
      const workingSets = ex.sets.filter(isWorkingSet);
      if (workingSets.length === 0) continue;

      let rirSum = 0;
      let rirCount = 0;
      for (const s of workingSets) {
        if (typeof s.rir === 'number' && Number.isFinite(s.rir)) {
          rirSum += s.rir;
          rirCount += 1;
        }
      }

      const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
      const primary = ex.primaryMuscle ?? cat?.primaryMuscle ?? 'other';
      const secondary = ex.secondaryMuscle ?? cat?.secondaryMuscle ?? null;

      if (cat && isTrapTargetedExercise(cat)) {
        directTrapSets += workingSets.length;
      }

      if (isCanonicalMuscle(primary)) {
        addMuscleStimulus(primary, workingSets.length, rirSum, rirCount);
      }
      if (isCanonicalMuscle(secondary) && secondary !== primary) {
        addMuscleStimulus(secondary, workingSets.length * 0.5, rirSum, rirCount);
      }
    }

    const getMuscleSets = (m: CanonicalMuscleId): number => muscleStimulus.get(m)?.sets ?? 0;
    const getMuscleAvgRir = (m: CanonicalMuscleId): number | null => {
      const rec = muscleStimulus.get(m);
      if (!rec || rec.rirCount === 0) return null;
      return rec.rirSum / rec.rirCount;
    };

    for (const regionId of FATIGUE_REGION_IDS) {
      const canonical = REGION_CANONICAL_MAP[regionId];
      let regionSets = getMuscleSets(canonical);
      let isIndirectDominant = false;
      if (regionId === 'forearms') {
        regionSets = getMuscleSets('biceps') * 0.30 + getMuscleSets('back') * 0.20;
        isIndirectDominant = true;
      } else if (regionId === 'traps') {
        regionSets = directTrapSets + getMuscleSets('back') * 0.25 + getMuscleSets('shoulders') * 0.20;
        isIndirectDominant = directTrapSets === 0;
      } else if (regionId === 'lower_back') {
        regionSets = getMuscleSets('back') * 0.40 + getMuscleSets('hamstrings') * 0.40;
        isIndirectDominant = true;
      } else if (regionId === 'rear_delts') {
        regionSets = getMuscleSets('shoulders') * 0.65 + getMuscleSets('back') * 0.25;
      }

      if (regionSets <= 0.15) continue;

      const avgRir = getMuscleAvgRir(canonical);
      const rirModifierHours =
        avgRir === null
          ? 6
          : avgRir <= 1
            ? 16
            : avgRir <= 2
              ? 6
              : -4;

      // 24 h base + volume scaling + RIR intensity modifier, clamped to 24..72 h
      const recoveryHorizonHours = Math.max(
        20,
        Math.min(72, (isIndirectDominant ? 18 : 24) + Math.min(30, regionSets * 3.5) + (isIndirectDominant ? rirModifierHours * 0.5 : rirModifierHours))
      );

      // Peak local fatigue proportional to volume & effort — indirect synergists scale gently so
      // tiny secondary stabilizers (Forearms / Traps) never out-glow primary worked Chest/Back.
      const intensityBonus = avgRir !== null && avgRir <= 1 ? (isIndirectDominant ? 6 : 14) : avgRir !== null && avgRir >= 3 ? -8 : 0;
      const peakFatigue = isIndirectDominant
        ? Math.max(15, Math.min(58, 12 + regionSets * 9.5 + intensityBonus))
        : Math.max(35, Math.min(95, 38 + regionSets * 7.5 + intensityBonus));

      const remainingRatio = Math.max(0, 1 - hoursAgo / recoveryHorizonHours);
      const remainingFatigue = peakFatigue * remainingRatio;

      // Time until freshness reaches >= 80% (fatigue <= 20%)
      const hoursUntilFresh =
        remainingFatigue > 20
          ? Math.max(0, recoveryHorizonHours * (1 - 20 / peakFatigue) - hoursAgo)
          : 0;

      const acc = accumulators[regionId];
      // Asymptotic multiplicative retention prevents same-day or double-session fatigue
      // from saturating linearly to 0% freshness.
      const hitFrac = Math.max(0, Math.min(0.95, remainingFatigue / 100));
      acc.freshRetention *= 1 - 0.85 * hitFrac;
      acc.stimulusSets += regionSets;
      if (acc.minHoursAgo === null || hoursAgo < acc.minHoursAgo) {
        acc.minHoursAgo = hoursAgo;
      }
      if (hoursUntilFresh > acc.maxHoursRemaining) {
        acc.maxHoursRemaining = hoursUntilFresh;
      }
    }
  }

  const out = {} as Record<FatigueRegionId, RegionRecoveryState>;
  for (const regionId of FATIGUE_REGION_IDS) {
    const acc = accumulators[regionId];
    const freshnessPct =
      acc.freshRetention < 1
        ? Math.max(10, Math.min(100, Math.round(acc.freshRetention * 100)))
        : 100;
    const status = classifyRecoveryStatus(freshnessPct);
    const hoursRemaining =
      status === 'fresh' ? 0 : Math.max(1, Math.ceil(acc.maxHoursRemaining));

    out[regionId] = {
      regionId,
      canonicalMuscle: REGION_CANONICAL_MAP[regionId],
      freshnessPct,
      status,
      hoursSinceStimulus: acc.minHoursAgo !== null ? Math.round(acc.minHoursAgo) : null,
      hoursRemaining,
      stimulusSets: Math.round(acc.stimulusSets * 10) / 10,
    };
  }

  return out;
}

export type ReadinessBand = 'RECOVER' | 'STEADY' | 'PUSH';

export function getReadinessBand(score: number): ReadinessBand {
  if (score < 50) return 'RECOVER';
  if (score < 80) return 'STEADY';
  return 'PUSH';
}

export function getSystemicReadiness(
  workouts: readonly WorkoutRecord[],
  nowMs: number,
  preset: VolumeLandmarkPreset = 'intermediate',
  customExercises: readonly ExerciseDefinition[] = []
): SystemicReadiness {
  const recoveryMap = computeAnatomy14Recovery({ workouts, nowMs, customExercises });
  const totalFreshness = FATIGUE_REGION_IDS.reduce(
    (sum, regionId) => sum + recoveryMap[regionId].freshnessPct,
    0
  );
  const percentage = Math.round(totalFreshness / FATIGUE_REGION_IDS.length);
  const band = getReadinessBand(percentage);
  const status: SystemicReadinessStatus =
    band === 'RECOVER' ? 'recover' : band === 'STEADY' ? 'steady' : 'push';
  return { percentage, status, recoveryMap, preset };
}

/**
 * Evaluates systemic training fatigue across weekly volume landmarks, 3-session lift plateaus,
 * and aggregate 14-region muscular freshness.
 */
export function computeSystemicFatigueReport(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly anchorDateKey: string;
  readonly nowMs: number;
  readonly preset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly availablePlatesKg?: readonly number[];
  readonly unit?: WeightUnit;
}): SystemicFatigueReport {
  const {
    workouts,
    anchorDateKey,
    nowMs,
    preset = 'intermediate',
    customExercises = [],
    availablePlatesKg,
    unit = 'kg',
  } = params;

  const weeklyVolume = computeWeightedWeeklyVolume({
    workouts,
    anchorDateKey,
    preset,
    customExercises,
  });

  const overMrvMuscles: CanonicalMuscleId[] = [];
  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    if (weeklyVolume[muscle].status === 'over_mrv') {
      overMrvMuscles.push(muscle);
    }
  }

  // Scan distinct recently trained exercises (last 60 days) for 3-session plateaus
  const cutoffDateKey = addDaysToDateKey(anchorDateKey, -60);
  const seenExercises = new Map<
    string,
    {
      exerciseId: string;
      name: string;
      equipment?: ExerciseDefinition['equipment'];
      bodyweight?: boolean;
      targetReps?: string;
      incrementKg?: number;
    }
  >();

  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w) || w.dateKey < cutoffDateKey) continue;
    for (const ex of w.exercises) {
      if (!ex.sets.some(isWorkingSet)) continue;
      const key = ex.exerciseId || ex.name;
      if (!seenExercises.has(key)) {
        seenExercises.set(key, {
          exerciseId: ex.exerciseId,
          name: ex.name,
          equipment: ex.equipment,
          bodyweight: ex.bodyweight,
          targetReps: ex.targetReps,
          incrementKg: ex.incrementKg,
        });
      }
    }
  }

  const plateauedExercises: { readonly exerciseId: string; readonly name: string }[] = [];
  for (const exMeta of seenExercises.values()) {
    const prescription = evaluateExerciseProgression({
      exercise: exMeta,
      workouts,
      customExercises,
      availablePlatesKg,
      unit,
    });
    if (prescription.isPlateau) {
      plateauedExercises.push({ exerciseId: exMeta.exerciseId, name: exMeta.name });
    }
  }

  const systemicReadiness = getSystemicReadiness(workouts, nowMs, preset, customExercises);

  const hasPlateauTrigger = plateauedExercises.length >= 2;
  const hasVolumeTrigger = overMrvMuscles.length >= 2;
  const deloadRecommended = hasPlateauTrigger || hasVolumeTrigger;

  let reason: string | null = null;
  if (hasPlateauTrigger && hasVolumeTrigger) {
    reason = `${plateauedExercises.length} exercises stalled 3 sessions & ${overMrvMuscles.length} muscles exceeded weekly MRV.`;
  } else if (hasPlateauTrigger) {
    reason = `${plateauedExercises.length} exercises hit a 3-session plateau at high effort — consider a light deload week.`;
  } else if (hasVolumeTrigger) {
    reason = `${overMrvMuscles.length} muscle groups exceeded weekly MRV — dial back working sets for 5–7 days.`;
  }

  return {
    deloadRecommended,
    reason,
    plateauedExercises,
    overMrvMuscles,
    overallReadinessPct: systemicReadiness.percentage,
  };
}
