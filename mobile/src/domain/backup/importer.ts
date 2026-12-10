/**
 * HAKIV2 Backup Normalization, Merge-Default Deduplication & Mandatory Dry-Run Planner
 *
 * Fixes Phase 0 Defects:
 * - Default restore mode is strictly `'merge'` (never destructive `'replace'`).
 * - Mandatory `buildRestoreDryRunSummary` produces exact added/updated/skipped counts before commit.
 * - Handles legacy v1/v2/v3 `.json`, legacy `app: 'regain'`, and multi-profile backups safely.
 */

import { LOAD_MODES, SET_CONTEXT_TAGS, type LoadMode, type SetContextTag } from '../core/types';
import { createFullBody3DayProgram, deriveProgramTargets, programToSplitShape } from '../program';
import { verifyVaultPayloadChecksum } from './sha256';
import type {
  BackupDryRunSummary,
  ExerciseDefinition,
  MeasurementEntry,
  RestoreMode,
  UserProfile,
  VaultBundle,
  WeightEntry,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeSet(raw: Record<string, unknown>, index: number, workoutId: string, exIdx: number): WorkoutSet {
  const rawWeight = raw.weightKg;
  const weightKg =
    rawWeight === null || rawWeight === undefined || rawWeight === ''
      ? null
      : Number.isFinite(Number(rawWeight))
        ? Number(rawWeight)
        : null;

  return {
    id: asString(raw.id) || `${workoutId}_e${exIdx}_s${index + 1}`,
    setNumber: Math.max(1, Math.floor(asNumber(raw.setNumber, index + 1))),
    weightKg,
    reps: Math.max(0, Math.floor(asNumber(raw.reps, 0))),
    setType:
      raw.setType === 'warmup' || raw.setType === 'drop' || raw.setType === 'failure'
        ? raw.setType
        : 'working',
    isCompleted: raw.isCompleted !== false,
    rir: raw.rir === null || raw.rir === undefined ? null : asNumber(raw.rir, 0),
    effortSelected: Boolean(raw.effortSelected),
    isPR: Boolean(raw.isPR),
    completedAtMs: typeof raw.completedAtMs === 'number' ? raw.completedAtMs : null,
    // v3 optional fields: absent in older backups, preserved & deduplicated when present.
    loadMode:
      typeof raw.loadMode === 'string' && (LOAD_MODES as readonly string[]).includes(raw.loadMode)
        ? (raw.loadMode as LoadMode)
        : null,
    bodyweightKgSnapshot:
      typeof raw.bodyweightKgSnapshot === 'number' &&
      Number.isFinite(raw.bodyweightKgSnapshot) &&
      raw.bodyweightKgSnapshot > 0
        ? raw.bodyweightKgSnapshot
        : null,
    contextTags: Array.isArray(raw.contextTags)
      ? Array.from(
          new Set(
            raw.contextTags.filter(
              (t): t is SetContextTag =>
                typeof t === 'string' && (SET_CONTEXT_TAGS as readonly string[]).includes(t)
            )
          )
        )
      : undefined,
  };
}

function normalizeWorkoutExercise(raw: Record<string, unknown>, exIdx: number, workoutId: string): WorkoutExercise {
  const rawSets = Array.isArray(raw.sets) ? (raw.sets as Record<string, unknown>[]) : [];
  return {
    id: asString(raw.id) || `${workoutId}_e${exIdx}`,
    exerciseId: asString(raw.exerciseId) || asString(raw.id) || `ex_${exIdx}`,
    name: asString(raw.name) || 'Exercise',
    primaryMuscle: (asString(raw.primaryMuscle) || undefined) as WorkoutExercise['primaryMuscle'],
    secondaryMuscle: (asString(raw.secondaryMuscle) || null) as WorkoutExercise['secondaryMuscle'],
    equipment: (asString(raw.equipment) || undefined) as WorkoutExercise['equipment'],
    bodyweight: Boolean(raw.bodyweight),
    targetSets: raw.targetSets !== undefined ? asNumber(raw.targetSets, 3) : undefined,
    targetReps: typeof raw.targetReps === 'string' ? raw.targetReps : undefined,
    restSeconds: raw.restSeconds !== undefined ? asNumber(raw.restSeconds, 90) : undefined,
    incrementKg: raw.incrementKg !== undefined ? asNumber(raw.incrementKg, 2.5) : undefined,
    cue: typeof raw.cue === 'string' ? raw.cue : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    sets: rawSets.map((s, idx) => normalizeSet(s, idx, workoutId, exIdx)),
  };
}

export function normalizeWorkoutRecord(raw: Record<string, unknown>, fallbackIdx = 0): WorkoutRecord {
  const id = asString(raw.id) || `wk_imported_${fallbackIdx}`;
  const rawExercises = Array.isArray(raw.exercises) ? (raw.exercises as Record<string, unknown>[]) : [];
  return {
    id,
    profileId: asString(raw.profileId) || undefined,
    dateKey: asString(raw.dateKey) || asString(raw.startTime).slice(0, 10) || '1970-01-01',
    name: asString(raw.name) || 'Workout',
    programId: typeof raw.programId === 'string' ? raw.programId : null,
    programDayId: typeof raw.programDayId === 'string' ? raw.programDayId : null,
    startTime: typeof raw.startTime === 'string' ? raw.startTime : null,
    endTime: typeof raw.endTime === 'string' ? raw.endTime : null,
    durationMinutes: Math.max(0, Math.round(asNumber(raw.durationMinutes, 0))),
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    exercises: rawExercises.map((ex, idx) => normalizeWorkoutExercise(ex, idx, id)),
  };
}

function normalizeWeightEntry(raw: Record<string, unknown>, idx: number): WeightEntry | null {
  const weightKg = asNumber(raw.weightKg, 0);
  const dateKey = asString(raw.dateKey);
  if (weightKg <= 0 || !dateKey) return null;
  return {
    id: asString(raw.id) || `wt_${dateKey}_${idx}`,
    dateKey,
    weightKg,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
  };
}

function normalizeMeasurementEntry(raw: Record<string, unknown>, idx: number): MeasurementEntry | null {
  const dateKey = asString(raw.dateKey);
  if (!dateKey) return null;
  return {
    id: asString(raw.id) || `ms_${dateKey}_${idx}`,
    dateKey,
    waistCm: raw.waistCm !== undefined && raw.waistCm !== null ? asNumber(raw.waistCm, 0) : null,
    chestCm: raw.chestCm !== undefined && raw.chestCm !== null ? asNumber(raw.chestCm, 0) : null,
    armsCm: raw.armsCm !== undefined && raw.armsCm !== null ? asNumber(raw.armsCm, 0) : null,
    thighsCm: raw.thighsCm !== undefined && raw.thighsCm !== null ? asNumber(raw.thighsCm, 0) : null,
    shouldersCm: raw.shouldersCm !== undefined && raw.shouldersCm !== null ? asNumber(raw.shouldersCm, 0) : null,
    neckCm: raw.neckCm !== undefined && raw.neckCm !== null ? asNumber(raw.neckCm, 0) : null,
    calvesCm: raw.calvesCm !== undefined && raw.calvesCm !== null ? asNumber(raw.calvesCm, 0) : null,
    bodyFatPct:
      raw.bodyFatPct !== undefined && raw.bodyFatPct !== null ? asNumber(raw.bodyFatPct, 0) : null,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
  };
}

function normalizeProfile(raw: Record<string, unknown>, fallbackId = 'default'): UserProfile {
  const customExercises = Array.isArray(raw.customExercises)
    ? (raw.customExercises as ExerciseDefinition[])
    : [];

  const rawProgram = raw.program && typeof raw.program === 'object' ? (raw.program as Record<string, unknown>) : null;
  const program = rawProgram
    ? {
        id: asString(rawProgram.id) || 'fullbody-3day-v1',
        name: asString(rawProgram.name) || 'Full Body 3-Day',
        version: asNumber(rawProgram.version, 1),
        weekSchedule: (rawProgram.weekSchedule as UserProfile['program'] extends infer P
          ? P extends { weekSchedule: infer W }
            ? W
            : never
          : never) ?? {},
        days: Array.isArray(rawProgram.days) ? (rawProgram.days as NonNullable<UserProfile['program']>['days']) : [],
        block: {
          startDate:
            rawProgram.block && typeof rawProgram.block === 'object' && typeof (rawProgram.block as Record<string, unknown>).startDate === 'string'
              ? ((rawProgram.block as Record<string, unknown>).startDate as string)
              : null,
          lengthWeeks:
            rawProgram.block && typeof rawProgram.block === 'object'
              ? Math.max(1, asNumber((rawProgram.block as Record<string, unknown>).lengthWeeks, 8))
              : 8,
          deload:
            rawProgram.block && typeof rawProgram.block === 'object'
              ? Boolean((rawProgram.block as Record<string, unknown>).deload)
              : false,
        },
        targets:
          rawProgram.targets && typeof rawProgram.targets === 'object'
            ? (rawProgram.targets as NonNullable<UserProfile['program']>['targets'])
            : deriveProgramTargets(
                {
                  weekSchedule: (rawProgram.weekSchedule as NonNullable<UserProfile['program']>['weekSchedule']) ?? {},
                  days: Array.isArray(rawProgram.days) ? (rawProgram.days as NonNullable<UserProfile['program']>['days']) : [],
                },
                customExercises
              ),
      }
    : createFullBody3DayProgram(null, customExercises);

  const rawWorkouts = Array.isArray(raw.workouts) ? (raw.workouts as Record<string, unknown>[]) : [];
  const rawWeights = Array.isArray(raw.weights) ? (raw.weights as Record<string, unknown>[]) : [];
  const rawMeasurements = Array.isArray(raw.measurements) ? (raw.measurements as Record<string, unknown>[]) : [];

  return {
    id: asString(raw.id) || fallbackId,
    name: asString(raw.name) || 'Lifter',
    tagline: typeof raw.tagline === 'string' ? raw.tagline : undefined,
    unit: raw.unit === 'lb' ? 'lb' : 'kg',
    defaultRestSeconds: Math.max(15, Math.round(asNumber(raw.defaultRestSeconds, 90))),
    autoStartRest: raw.autoStartRest !== false,
    hapticsEnabled: raw.hapticsEnabled !== false,
    soundEnabled: Boolean(raw.soundEnabled),
    weightIncrementKg: asNumber(raw.weightIncrementKg, 2.5),
    weightIncrementLb: asNumber(raw.weightIncrementLb, 5),
    hasCompletedSetup: raw.hasCompletedSetup !== false,
    hasDismissedEffortTip: Boolean(raw.hasDismissedEffortTip),
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
    createdAt: asString(raw.createdAt) || new Date(0).toISOString(),
    schemaVersion: asNumber(raw.schemaVersion, 3),
    activeProgramId: asString(raw.activeProgramId) || program.id,
    program,
    split:
      raw.split && typeof raw.split === 'object'
        ? (raw.split as UserProfile['split'])
        : programToSplitShape(program, customExercises),
    weightGoal:
      raw.weightGoal && typeof raw.weightGoal === 'object'
        ? (raw.weightGoal as UserProfile['weightGoal'])
        : null,
    muscleTargets:
      raw.muscleTargets && typeof raw.muscleTargets === 'object'
        ? (raw.muscleTargets as UserProfile['muscleTargets'])
        : program.targets,
    customExercises,
    workouts: rawWorkouts.map((w, idx) => normalizeWorkoutRecord(w, idx)),
    weights: rawWeights
      .map((w, idx) => normalizeWeightEntry(w, idx))
      .filter((w): w is WeightEntry => w !== null),
    measurements: rawMeasurements
      .map((m, idx) => normalizeMeasurementEntry(m, idx))
      .filter((m): m is MeasurementEntry => m !== null),
  };
}

export function normalizeIncomingVaultPayload(raw: Record<string, unknown>): {
  readonly bundle: VaultBundle;
  readonly sourceApp: string;
} {
  const sourceApp = asString(raw.app) || 'haki';
  const rawProfiles = Array.isArray(raw.profiles) ? (raw.profiles as Record<string, unknown>[]) : [];

  let profiles: UserProfile[];
  if (rawProfiles.length > 0) {
    profiles = rawProfiles.map((p, idx) => normalizeProfile(p, idx === 0 ? 'default' : `profile_${idx}`));
  } else {
    const profileMeta = raw.profile && typeof raw.profile === 'object' ? (raw.profile as Record<string, unknown>) : {};
    profiles = [
      normalizeProfile(
        {
          ...profileMeta,
          program: raw.program ?? profileMeta.program,
          activeProgramId: raw.activeProgramId ?? profileMeta.activeProgramId,
          weightGoal: raw.weightGoal ?? profileMeta.weightGoal,
          muscleTargets: raw.muscleTargets ?? profileMeta.muscleTargets,
          customExercises: raw.customExercises ?? profileMeta.customExercises,
          workouts: raw.workouts ?? profileMeta.workouts,
          weights: raw.weights ?? profileMeta.weights,
          measurements: raw.measurements ?? profileMeta.measurements,
        },
        asString(profileMeta.id) || 'default'
      ),
    ];
  }

  const activeProfileId =
    asString(raw.activeProfileId) && profiles.some((p) => p.id === raw.activeProfileId)
      ? asString(raw.activeProfileId)
      : profiles[0]!.id;

  const rawSettings =
    raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
      ? (raw.settings as Record<string, unknown>)
      : undefined;

  const exportedAt = asString(raw.exportedAt) || new Date(0).toISOString();
  const parsedExportMs = Date.parse(exportedAt);
  const exportedAtMs =
    typeof raw.exportedAtMs === 'number' && Number.isFinite(raw.exportedAtMs)
      ? raw.exportedAtMs
      : Number.isFinite(parsedExportMs)
        ? parsedExportMs
        : 0;

  return {
    sourceApp,
    bundle: {
      app: 'haki',
      version: asString(raw.version) || '4.0.0',
      schemaVersion: asNumber(raw.schemaVersion, 3),
      exportedAt,
      exportedAtMs,
      ...(typeof raw.checksum === 'string' && raw.checksum.trim()
        ? { checksum: raw.checksum.trim().toLowerCase() }
        : {}),
      theme: raw.theme === 'light' ? 'light' : 'dark',
      activeProfileId,
      profiles,
      ...(rawSettings ? { settings: rawSettings } : {}),
    },
  };
}

function workoutTimestampMs(w: WorkoutRecord): number {
  const iso = w.endTime || w.startTime || `${w.dateKey}T00:00:00.000Z`;
  const ms = Date.parse(iso);
  if (Number.isFinite(ms)) return ms;
  const fallback = Date.parse(`${w.dateKey}T00:00:00.000Z`);
  return Number.isFinite(fallback) ? fallback : 0;
}

function countSets(workouts: readonly WorkoutRecord[]): number {
  let total = 0;
  for (const w of workouts) {
    for (const ex of w.exercises) {
      total += ex.sets.length;
    }
  }
  return total;
}

export interface RestorePlan {
  readonly mode: RestoreMode;
  readonly summary: BackupDryRunSummary;
  readonly resultingBundle: VaultBundle;
}

/**
 * Computes a deterministic dry-run restore plan BEFORE touching persistence.
 * Defaults to `mode = 'merge'` (ID deduplication preferring newer workout timestamps).
 */
export function planVaultRestore(
  existingBundle: VaultBundle,
  incomingRaw: Record<string, unknown>,
  mode: RestoreMode = 'merge'
): RestorePlan {
  const checksumCheck = verifyVaultPayloadChecksum(incomingRaw);
  if (checksumCheck.status === 'mismatch') {
    throw new Error(
      'Backup integrity check failed (SHA-256 checksum mismatch). Your saved workouts were not modified.'
    );
  }

  const { bundle: incoming, sourceApp } = normalizeIncomingVaultPayload(incomingRaw);
  const existingWorkoutsTotal = existingBundle.profiles.reduce((sum, p) => sum + p.workouts.length, 0);

  if (mode === 'replace') {
    const incomingWorkouts = incoming.profiles.flatMap((p) => p.workouts);
    const incomingWeights = incoming.profiles.flatMap((p) => p.weights);
    const incomingMeasurements = incoming.profiles.flatMap((p) => p.measurements);
    const incomingCustom = incoming.profiles.flatMap((p) => p.customExercises);

    return {
      mode: 'replace',
      resultingBundle: incoming,
      summary: {
        mode: 'replace',
        schemaVersion: incoming.schemaVersion,
        sourceApp,
        exportedAt: incoming.exportedAt || null,
        checksumStatus: checksumCheck.status,
        profilesCount: incoming.profiles.length,
        workoutsAdded: incomingWorkouts.length,
        workoutsUpdated: 0,
        workoutsSkipped: 0,
        setsAdded: countSets(incomingWorkouts),
        weighInsAdded: incomingWeights.length,
        measurementsAdded: incomingMeasurements.length,
        customExercisesAdded: incomingCustom.length,
        existingWorkoutsCount: existingWorkoutsTotal,
        willOverwriteExisting: existingWorkoutsTotal > 0,
      },
    };
  }

  // Merge mode: merge every incoming profile by ID (or add new profile if missing)
  const existingProfileMap = new Map(existingBundle.profiles.map((p) => [p.id, p]));
  let workoutsAdded = 0;
  let workoutsUpdated = 0;
  let workoutsSkipped = 0;
  let setsAdded = 0;
  let weighInsAdded = 0;
  let measurementsAdded = 0;
  let customExercisesAdded = 0;

  for (const incProfile of incoming.profiles) {
    const cur = existingProfileMap.get(incProfile.id);
    if (!cur) {
      existingProfileMap.set(incProfile.id, incProfile);
      workoutsAdded += incProfile.workouts.length;
      setsAdded += countSets(incProfile.workouts);
      weighInsAdded += incProfile.weights.length;
      measurementsAdded += incProfile.measurements.length;
      customExercisesAdded += incProfile.customExercises.length;
      continue;
    }

    // Merge workouts by ID (keep newer endTime/startTime/dateKey)
    const workoutMap = new Map(cur.workouts.map((w) => [w.id, w]));
    for (const incW of incProfile.workouts) {
      const prev = workoutMap.get(incW.id);
      if (!prev) {
        workoutMap.set(incW.id, incW);
        workoutsAdded += 1;
        setsAdded += countSets([incW]);
      } else if (workoutTimestampMs(incW) > workoutTimestampMs(prev)) {
        workoutMap.set(incW.id, incW);
        workoutsUpdated += 1;
      } else {
        workoutsSkipped += 1;
      }
    }

    const weightMap = new Map(cur.weights.map((w) => [w.id, w]));
    for (const incWt of incProfile.weights) {
      if (!weightMap.has(incWt.id)) {
        weightMap.set(incWt.id, incWt);
        weighInsAdded += 1;
      }
    }

    const measMap = new Map(cur.measurements.map((m) => [m.id, m]));
    for (const incMs of incProfile.measurements) {
      if (!measMap.has(incMs.id)) {
        measMap.set(incMs.id, incMs);
        measurementsAdded += 1;
      }
    }

    const customMap = new Map(cur.customExercises.map((c) => [c.id, c]));
    for (const incEx of incProfile.customExercises) {
      if (!customMap.has(incEx.id)) {
        customMap.set(incEx.id, incEx);
        customExercisesAdded += 1;
      }
    }

    existingProfileMap.set(cur.id, {
      ...cur,
      workouts: Array.from(workoutMap.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
      weights: Array.from(weightMap.values()).sort((a, b) => {
        const byDate = b.dateKey.localeCompare(a.dateKey);
        if (byDate !== 0) return byDate;
        const byCreated = (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
        if (byCreated !== 0) return byCreated;
        return b.id.localeCompare(a.id);
      }),
      measurements: Array.from(measMap.values()).sort((a, b) => {
        const byDate = b.dateKey.localeCompare(a.dateKey);
        if (byDate !== 0) return byDate;
        const byCreated = (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
        if (byCreated !== 0) return byCreated;
        return b.id.localeCompare(a.id);
      }),
      customExercises: Array.from(customMap.values()),
    });
  }

  const mergedSettings =
    existingBundle.settings || incoming.settings
      ? {
          ...(existingBundle.settings ?? {}),
          ...(incoming.settings ?? {}),
        }
      : undefined;

  return {
    mode: 'merge',
    resultingBundle: {
      ...existingBundle,
      profiles: Array.from(existingProfileMap.values()),
      ...(mergedSettings ? { settings: mergedSettings } : {}),
    },
    summary: {
      mode: 'merge',
      schemaVersion: incoming.schemaVersion,
      sourceApp,
      exportedAt: incoming.exportedAt || null,
      checksumStatus: checksumCheck.status,
      profilesCount: incoming.profiles.length,
      workoutsAdded,
      workoutsUpdated,
      workoutsSkipped,
      setsAdded,
      weighInsAdded,
      measurementsAdded,
      customExercisesAdded,
      existingWorkoutsCount: existingWorkoutsTotal,
      willOverwriteExisting: false,
    },
  };
}
