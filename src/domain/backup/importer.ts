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
  EquipmentType,
  ExerciseDefinition,
  MeasurementEntry,
  MuscleId,
  RestoreMode,
  UserProfile,
  VaultBundle,
  WeightEntry,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_SANITIZE_DEPTH = 64;

const VALID_MUSCLE_IDS: ReadonlySet<string> = new Set([
  'chest',
  'back',
  'shoulders',
  'quads',
  'hamstrings',
  'glutes',
  'biceps',
  'triceps',
  'calves',
  'core',
  'other',
]);

const VALID_EQUIPMENT_TYPES: ReadonlySet<string> = new Set([
  'barbell',
  'dumbbell',
  'cable',
  'machine',
  'bodyweight',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > MAX_SANITIZE_DEPTH) {
    throw new Error(`Backup payload nesting depth exceeded maximum limit (${MAX_SANITIZE_DEPTH}).`);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }
  const src = value as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(src[key], depth + 1);
  }
  return clean;
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function asStringArray(v: unknown): readonly string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const filtered = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return filtered.length > 0 ? filtered : undefined;
}

function normalizeCustomExercise(raw: Record<string, unknown>, idx: number): ExerciseDefinition | null {
  const id = asString(raw.id).trim();
  const name = asString(raw.name).trim();
  if (!id || !name) return null;

  const rawPrimary = asString(raw.primaryMuscle);
  const primaryMuscle: MuscleId = VALID_MUSCLE_IDS.has(rawPrimary) ? (rawPrimary as MuscleId) : 'other';

  const rawSecondary = asString(raw.secondaryMuscle);
  const secondaryMuscle: MuscleId | null =
    rawSecondary && VALID_MUSCLE_IDS.has(rawSecondary) ? (rawSecondary as MuscleId) : null;

  const rawEq = asString(raw.equipment);
  const equipment: EquipmentType = VALID_EQUIPMENT_TYPES.has(rawEq) ? (rawEq as EquipmentType) : 'machine';

  const rawLoadMode = asString(raw.loadMode);
  const loadMode =
    rawLoadMode && (LOAD_MODES as readonly string[]).includes(rawLoadMode)
      ? (rawLoadMode as LoadMode)
      : undefined;

  const rawBwFactor = raw.bodyweightFactor;
  const bodyweightFactor =
    typeof rawBwFactor === 'number' && Number.isFinite(rawBwFactor)
      ? clamp(rawBwFactor, 0.1, 2)
      : undefined;

  return {
    id: id.slice(0, 120),
    name: name.slice(0, 120),
    primaryMuscle,
    secondaryMuscle,
    movementPattern: asString(raw.movementPattern).trim().slice(0, 60) || 'isolation',
    equipment,
    swapGroup: asString(raw.swapGroup).trim().slice(0, 60) || `custom_${idx}`,
    sets: Math.round(clamp(asNumber(raw.sets, 3), 1, 20)),
    reps: asString(raw.reps).trim().slice(0, 24) || '8-12',
    rest: Math.round(clamp(asNumber(raw.rest, 90), 15, 600)),
    cue: asString(raw.cue).slice(0, 240),
    bodyweight: Boolean(raw.bodyweight),
    bilateralDumbbell: Boolean(raw.bilateralDumbbell),
    isCustom: true,
    ...(asStringArray(raw.legacyIds) ? { legacyIds: asStringArray(raw.legacyIds) } : {}),
    ...(asStringArray(raw.legacyNames) ? { legacyNames: asStringArray(raw.legacyNames) } : {}),
    ...(asStringArray(raw.aliases) ? { aliases: asStringArray(raw.aliases) } : {}),
    ...(raw.unilateral !== undefined ? { unilateral: Boolean(raw.unilateral) } : {}),
    ...(bodyweightFactor !== undefined ? { bodyweightFactor } : {}),
    ...(loadMode ? { loadMode } : {}),
  };
}

function normalizeSet(raw: Record<string, unknown>, index: number, workoutId: string, exIdx: number): WorkoutSet {
  const rawWeight = raw.weightKg;
  const weightKg =
    rawWeight === null || rawWeight === undefined || rawWeight === ''
      ? null
      : Number.isFinite(Number(rawWeight))
        ? clamp(Number(rawWeight), 0, 2000)
        : null;

  return {
    id: asString(raw.id) || `${workoutId}_e${exIdx}_s${index + 1}`,
    setNumber: Math.max(1, Math.floor(asNumber(raw.setNumber, index + 1))),
    weightKg,
    reps: clamp(Math.floor(asNumber(raw.reps, 0)), 0, 1000),
    setType:
      raw.setType === 'warmup' || raw.setType === 'drop' || raw.setType === 'failure'
        ? raw.setType
        : 'working',
    isCompleted: raw.isCompleted !== false,
    rir: raw.rir === null || raw.rir === undefined ? null : clamp(asNumber(raw.rir, 0), 0, 10),
    effortSelected: Boolean(raw.effortSelected),
    isPR: Boolean(raw.isPR),
    completedAtMs: typeof raw.completedAtMs === 'number' && Number.isFinite(raw.completedAtMs) ? raw.completedAtMs : null,
    // v3 optional fields: absent in older backups, preserved & deduplicated when present.
    loadMode:
      typeof raw.loadMode === 'string' && (LOAD_MODES as readonly string[]).includes(raw.loadMode)
        ? (raw.loadMode as LoadMode)
        : null,
    bodyweightKgSnapshot:
      typeof raw.bodyweightKgSnapshot === 'number' &&
      Number.isFinite(raw.bodyweightKgSnapshot) &&
      raw.bodyweightKgSnapshot > 0
        ? clamp(raw.bodyweightKgSnapshot, 0, 2000)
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
  const rawSets = Array.isArray(raw.sets) ? raw.sets.filter(isPlainObject) : [];
  return {
    id: asString(raw.id) || `${workoutId}_e${exIdx}`,
    exerciseId: asString(raw.exerciseId) || asString(raw.id) || `ex_${exIdx}`,
    name: asString(raw.name) || 'Exercise',
    primaryMuscle: (asString(raw.primaryMuscle) || undefined) as WorkoutExercise['primaryMuscle'],
    secondaryMuscle: (asString(raw.secondaryMuscle) || null) as WorkoutExercise['secondaryMuscle'],
    equipment: (asString(raw.equipment) || undefined) as WorkoutExercise['equipment'],
    bodyweight: Boolean(raw.bodyweight),
    targetSets: raw.targetSets !== undefined ? clamp(asNumber(raw.targetSets, 3), 1, 20) : undefined,
    targetReps: typeof raw.targetReps === 'string' ? raw.targetReps : undefined,
    restSeconds: raw.restSeconds !== undefined ? clamp(asNumber(raw.restSeconds, 90), 15, 600) : undefined,
    incrementKg: raw.incrementKg !== undefined ? clamp(asNumber(raw.incrementKg, 2.5), 0.25, 25) : undefined,
    cue: typeof raw.cue === 'string' ? raw.cue : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    sets: rawSets.map((s, idx) => normalizeSet(s, idx, workoutId, exIdx)),
  };
}

export function normalizeWorkoutRecord(raw: Record<string, unknown>, fallbackIdx = 0): WorkoutRecord {
  const safeRaw = isPlainObject(raw) ? (stripDangerousKeys(raw) as Record<string, unknown>) : {};
  const id = asString(safeRaw.id) || `wk_imported_${fallbackIdx}`;
  const rawExercises = Array.isArray(safeRaw.exercises) ? safeRaw.exercises.filter(isPlainObject) : [];
  return {
    id,
    profileId: asString(safeRaw.profileId) || undefined,
    dateKey: asString(safeRaw.dateKey) || asString(safeRaw.startTime).slice(0, 10) || '1970-01-01',
    name: asString(safeRaw.name) || 'Workout',
    programId: typeof safeRaw.programId === 'string' ? safeRaw.programId : null,
    programDayId: typeof safeRaw.programDayId === 'string' ? safeRaw.programDayId : null,
    startTime: typeof safeRaw.startTime === 'string' ? safeRaw.startTime : null,
    endTime: typeof safeRaw.endTime === 'string' ? safeRaw.endTime : null,
    durationMinutes: Math.max(0, Math.round(asNumber(safeRaw.durationMinutes, 0))),
    notes: typeof safeRaw.notes === 'string' ? safeRaw.notes : undefined,
    exercises: rawExercises.map((ex, idx) => normalizeWorkoutExercise(ex, idx, id)),
  };
}

function normalizeWeightEntry(raw: Record<string, unknown>, idx: number): WeightEntry | null {
  const rawWeightKg = asNumber(raw.weightKg, 0);
  const dateKey = asString(raw.dateKey);
  if (rawWeightKg <= 0 || !dateKey) return null;
  const weightKg = clamp(rawWeightKg, 0, 2000);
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
  const customExercises: ExerciseDefinition[] = Array.isArray(raw.customExercises)
    ? raw.customExercises
        .filter(isPlainObject)
        .map((c, idx) => normalizeCustomExercise(c, idx))
        .filter((c): c is ExerciseDefinition => c !== null)
    : [];

  const rawProgram = isPlainObject(raw.program) ? raw.program : null;
  const rawProgramDays =
    rawProgram && Array.isArray(rawProgram.days)
      ? (rawProgram.days.filter(isPlainObject) as unknown as NonNullable<UserProfile['program']>['days'])
      : [];
  const rawProgramBlock = rawProgram && isPlainObject(rawProgram.block) ? rawProgram.block : null;

  const program = rawProgram
    ? {
        id: asString(rawProgram.id) || 'fullbody-3day-v1',
        name: asString(rawProgram.name) || 'Full Body 3-Day',
        version: asNumber(rawProgram.version, 1),
        weekSchedule: (isPlainObject(rawProgram.weekSchedule)
          ? rawProgram.weekSchedule
          : {}) as NonNullable<UserProfile['program']>['weekSchedule'],
        days: rawProgramDays,
        block: {
          startDate:
            rawProgramBlock && typeof rawProgramBlock.startDate === 'string'
              ? rawProgramBlock.startDate
              : null,
          lengthWeeks: rawProgramBlock
            ? Math.max(1, asNumber(rawProgramBlock.lengthWeeks, 8))
            : 8,
          deload: rawProgramBlock ? Boolean(rawProgramBlock.deload) : false,
        },
        targets: isPlainObject(rawProgram.targets)
          ? (rawProgram.targets as NonNullable<UserProfile['program']>['targets'])
          : deriveProgramTargets(
              {
                weekSchedule: (isPlainObject(rawProgram.weekSchedule)
                  ? rawProgram.weekSchedule
                  : {}) as NonNullable<UserProfile['program']>['weekSchedule'],
                days: rawProgramDays,
              },
              customExercises
            ),
      }
    : createFullBody3DayProgram(null, customExercises);

  const rawWorkouts = Array.isArray(raw.workouts) ? raw.workouts.filter(isPlainObject) : [];
  const rawWeights = Array.isArray(raw.weights) ? raw.weights.filter(isPlainObject) : [];
  const rawMeasurements = Array.isArray(raw.measurements) ? raw.measurements.filter(isPlainObject) : [];

  return {
    id: asString(raw.id) || fallbackId,
    name: asString(raw.name) || 'Lifter',
    tagline: typeof raw.tagline === 'string' ? raw.tagline : undefined,
    unit: raw.unit === 'lb' ? 'lb' : 'kg',
    defaultRestSeconds: Math.max(15, Math.round(asNumber(raw.defaultRestSeconds, 90))),
    autoStartRest: raw.autoStartRest !== false,
    hapticsEnabled: raw.hapticsEnabled !== false,
    soundEnabled: Boolean(raw.soundEnabled),
    weightIncrementKg: clamp(asNumber(raw.weightIncrementKg, 2.5), 0.25, 25),
    weightIncrementLb: clamp(asNumber(raw.weightIncrementLb, 5), 0.5, 50),
    hasCompletedSetup: raw.hasCompletedSetup !== false,
    hasDismissedEffortTip: Boolean(raw.hasDismissedEffortTip),
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
    createdAt: asString(raw.createdAt) || new Date(0).toISOString(),
    schemaVersion: asNumber(raw.schemaVersion, 3),
    activeProgramId: asString(raw.activeProgramId) || program.id,
    program,
    split: isPlainObject(raw.split)
      ? (raw.split as unknown as UserProfile['split'])
      : programToSplitShape(program, customExercises),
    weightGoal: isPlainObject(raw.weightGoal)
      ? (raw.weightGoal as unknown as UserProfile['weightGoal'])
      : null,
    muscleTargets: isPlainObject(raw.muscleTargets)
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

export function normalizeIncomingVaultPayload(rawInput: Record<string, unknown>): {
  readonly bundle: VaultBundle;
  readonly sourceApp: string;
} {
  const raw = isPlainObject(rawInput)
    ? (stripDangerousKeys(rawInput) as Record<string, unknown>)
    : {};
  const sourceApp = asString(raw.app) || 'haki';
  const rawProfiles = Array.isArray(raw.profiles) ? raw.profiles.filter(isPlainObject) : [];

  let profiles: UserProfile[];
  if (rawProfiles.length > 0) {
    profiles = rawProfiles.map((p, idx) => normalizeProfile(p, idx === 0 ? 'default' : `profile_${idx}`));
  } else {
    const profileMeta = isPlainObject(raw.profile) ? raw.profile : {};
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

  const rawSettings = isPlainObject(raw.settings) ? raw.settings : undefined;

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
