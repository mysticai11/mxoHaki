import {
  addDaysToDateKey,
  buildExerciseSummaryIndex,
  computeE1RM,
  getIsoWeekStartKey,
  getWorkingSetsCount,
  isWorkingSet,
} from '../analytics';
import { getExerciseById, normalizeExerciseName } from '../exercises/catalog';
import { formatSetCount } from '../formatters';
import type {
  ExerciseBaseline,
  ExerciseDefinition,
  WeightEntry,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

export interface WeeklyHardSetSeriesPoint {
  readonly id: string;
  readonly dateKey: string;
  readonly value: number;
  readonly label: string;
}

export function selectWeeklyHardSetSeries(
  workouts: readonly WorkoutRecord[],
  todayKey: string,
  weeksCount = 6
): WeeklyHardSetSeriesPoint[] {
  const currentWeek = getIsoWeekStartKey(todayKey);
  const safeWeeks = Math.max(1, weeksCount);
  const earliestWeek = addDaysToDateKey(currentWeek, -(safeWeeks - 1) * 7);
  const countsByWeek = new Map<string, number>();
  const weekCache = new Map<string, string>();

  for (const workout of workouts) {
    if (workout.dateKey < earliestWeek) continue;
    const sets = getWorkingSetsCount(workout);
    if (sets === 0) continue;
    let wk = weekCache.get(workout.dateKey);
    if (wk === undefined) {
      wk = getIsoWeekStartKey(workout.dateKey);
      weekCache.set(workout.dateKey, wk);
    }
    countsByWeek.set(wk, (countsByWeek.get(wk) ?? 0) + sets);
  }

  return Array.from({ length: safeWeeks }, (_, index) => {
    const weekStart = addDaysToDateKey(currentWeek, (index - (safeWeeks - 1)) * 7);
    const sets = countsByWeek.get(weekStart) ?? 0;
    return {
      id: weekStart,
      dateKey: weekStart,
      value: sets,
      label: formatSetCount(sets),
    };
  });
}

export interface RecentPRSummaryItem {
  readonly id: string;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly isBodyweight: boolean;
  readonly weightKg: number | null;
  readonly reps: number;
  readonly e1rmKg: number | null;
  readonly dateKey: string;
}

export function selectRecentPRItems(
  workouts: readonly WorkoutRecord[],
  limit = 6
): RecentPRSummaryItem[] {
  const items: RecentPRSummaryItem[] = [];
  for (const w of workouts) {
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        if (!isWorkingSet(s) || !s.isPR) continue;
        items.push({
          id: `${w.id}_${ex.id}_${s.id}`,
          exerciseId: ex.exerciseId,
          exerciseName: ex.name,
          isBodyweight: Boolean(ex.bodyweight),
          weightKg: s.weightKg,
          reps: s.reps,
          e1rmKg: computeE1RM(s.weightKg, s.reps),
          dateKey: w.dateKey,
        });
      }
    }
  }
  return items.slice(0, Math.max(0, limit));
}

export interface CalendarDayLookup {
  readonly workoutsByDate: ReadonlyMap<string, readonly WorkoutRecord[]>;
  readonly prDateSet: ReadonlySet<string>;
  readonly weighInDateSet: ReadonlySet<string>;
}

export function selectCalendarDayLookup(
  workouts: readonly WorkoutRecord[],
  weights: readonly WeightEntry[]
): CalendarDayLookup {
  const workoutsByDate = new Map<string, WorkoutRecord[]>();
  const prDateSet = new Set<string>();

  for (const w of workouts) {
    const list = workoutsByDate.get(w.dateKey);
    if (list) {
      list.push(w);
    } else {
      workoutsByDate.set(w.dateKey, [w]);
    }
    if (w.exercises.some((ex) => ex.sets.some((s) => isWorkingSet(s) && s.isPR))) {
      prDateSet.add(w.dateKey);
    }
  }

  const weighInDateSet = new Set<string>();
  for (const wt of weights) {
    weighInDateSet.add(wt.dateKey);
  }

  return { workoutsByDate, prDateSet, weighInDateSet };
}

/**
 * Single-pass `O(total_sets)` PR exercise counter (`B5` compliant — replaces `O(E*W*S)` loops).
 */
export function selectPRTrackedExerciseCount(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): number {
  const index = buildExerciseSummaryIndex(workouts, customExercises);
  let count = 0;
  for (const entry of index.values()) {
    if (entry.bestE1rmKg !== null || entry.workingSetsCount > 0) {
      count += 1;
    }
  }
  return count;
}

export interface PRLedgerRepMaxChip {
  readonly repTarget: 1 | 3 | 5 | 8 | 10;
  readonly weightKg: number | null;
}

export interface PRLedgerEntry {
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly isBodyweight: boolean;
  readonly e1rmKg: number | null;
  readonly topWeightKg: number | null;
  readonly topReps: number;
  readonly dateKey: string;
  readonly repMaxes: readonly PRLedgerRepMaxChip[];
}

interface PRLedgerAcc {
  exerciseId: string;
  exerciseName: string;
  latestDateKey: string;
  isBodyweight: boolean;
  bestE1rmKg: number;
  bestE1rmWeightKg: number;
  bestE1rmReps: number;
  bestE1rmDateKey: string;
  heaviestKg: number;
  heaviestReps: number;
  heaviestDateKey: string;
  bestRepsBW: number;
  bestRepsBWDateKey: string;
  rm1Kg: number;
  rm3Kg: number;
  rm5Kg: number;
  rm8Kg: number;
  rm10Kg: number;
}

/**
 * Monomorphic inner-loop accumulator keeping stack locals out of the outer map lookup.
 */
function accumulatePRLedgerSets(
  acc: PRLedgerAcc,
  sets: readonly WorkoutSet[],
  wDateKey: string
): boolean {
  let hasValid = false;
  let bestE1rm = acc.bestE1rmKg;
  let bestE1rmW = acc.bestE1rmWeightKg;
  let bestE1rmR = acc.bestE1rmReps;
  let bestE1rmDate = acc.bestE1rmDateKey;
  let heaviestKg = acc.heaviestKg;
  let heaviestReps = acc.heaviestReps;
  let heaviestDate = acc.heaviestDateKey;
  let bestBW = acc.bestRepsBW;
  let bestBWDate = acc.bestRepsBWDateKey;
  let rm3 = acc.rm3Kg;
  let rm5 = acc.rm5Kg;
  let rm8 = acc.rm8Kg;
  let rm10 = acc.rm10Kg;

  for (let i = 0; i < sets.length; i += 1) {
    const s = sets[i];
    if (!s || !s.isCompleted || s.setType === 'warmup') continue;
    const reps = s.reps ?? 0;
    if (reps <= 0 || !Number.isFinite(reps)) continue;
    hasValid = true;
    const wKg = s.weightKg ?? 0;

    if (wKg <= 0) {
      if (
        reps > bestBW ||
        (reps === bestBW && (bestBWDate === '' || wDateKey < bestBWDate))
      ) {
        bestBW = reps;
        bestBWDate = wDateKey;
      }
      continue;
    }

    if (reps <= 10 && Number.isFinite(wKg)) {
      const raw = reps === 1 ? wKg : wKg * (1 + reps / 30);
      if (raw >= bestE1rm - 0.01) {
        const e1rm = Math.round(raw * 100) / 100;
        if (
          e1rm > bestE1rm ||
          (e1rm === bestE1rm && (bestE1rmDate === '' || wDateKey < bestE1rmDate))
        ) {
          bestE1rm = e1rm;
          bestE1rmW = wKg;
          bestE1rmR = reps;
          bestE1rmDate = wDateKey;
        }
      }
    }

    if (wKg >= heaviestKg) {
      if (
        wKg > heaviestKg ||
        reps > heaviestReps ||
        (reps === heaviestReps && (heaviestDate === '' || wDateKey < heaviestDate))
      ) {
        heaviestKg = wKg;
        heaviestReps = reps;
        heaviestDate = wDateKey;
      }
    }

    if (reps >= 3) {
      if (wKg > rm3) rm3 = wKg;
      if (reps >= 5) {
        if (wKg > rm5) rm5 = wKg;
        if (reps >= 8) {
          if (wKg > rm8) rm8 = wKg;
          if (reps >= 10 && wKg > rm10) rm10 = wKg;
        }
      }
    }
  }

  if (!hasValid) return false;
  acc.bestE1rmKg = bestE1rm;
  acc.bestE1rmWeightKg = bestE1rmW;
  acc.bestE1rmReps = bestE1rmR;
  acc.bestE1rmDateKey = bestE1rmDate;
  acc.rm1Kg = bestE1rm;
  acc.heaviestKg = heaviestKg;
  acc.heaviestReps = heaviestReps;
  acc.heaviestDateKey = heaviestDate;
  acc.bestRepsBW = bestBW;
  acc.bestRepsBWDateKey = bestBWDate;
  acc.rm3Kg = rm3;
  acc.rm5Kg = rm5;
  acc.rm8Kg = rm8;
  acc.rm10Kg = rm10;
  return true;
}

/**
 * Single-pass `O(total_sets)` PR Vault & Rep-Max Table selector (`B2` & `B5` compliant).
 * Replaces `O(E * W * S)` per-exercise history scans while preserving strict `1 <= reps <= 10`
 * E1RM bounds, warm-up exclusion, and bodyweight-only isolation.
 */
export function selectPRLedgerEntries(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = [],
  exerciseBaselines: Readonly<Record<string, ExerciseBaseline>> = {}
): PRLedgerEntry[] {
  const resolvedCatCache = new Map<string, ExerciseDefinition | null>();
  const accByKey = new Map<string, PRLedgerAcc>();

  for (let wi = 0; wi < workouts.length; wi += 1) {
    const w = workouts[wi];
    if (!w) continue;
    const wDateKey = w.dateKey;
    const exercises = w.exercises;

    for (let ei = 0; ei < exercises.length; ei += 1) {
      const ex = exercises[ei];
      if (!ex) continue;
      const sets = ex.sets;
      if (sets.length === 0) continue;

      const lookupKey = ex.exerciseId || ex.name;
      let cat = resolvedCatCache.get(lookupKey);
      if (cat === undefined) {
        cat = getExerciseById(lookupKey, customExercises) ?? null;
        resolvedCatCache.set(lookupKey, cat);
      }
      const key = cat?.id ?? (ex.exerciseId || normalizeExerciseName(ex.name));
      let acc = accByKey.get(key);
      let created = false;

      if (!acc) {
        acc = {
          exerciseId: cat?.id ?? ex.exerciseId,
          exerciseName: ex.name || cat?.name || key,
          latestDateKey: wDateKey,
          isBodyweight: Boolean(ex.bodyweight || cat?.bodyweight),
          bestE1rmKg: 0,
          bestE1rmWeightKg: 0,
          bestE1rmReps: 0,
          bestE1rmDateKey: '',
          heaviestKg: 0,
          heaviestReps: 0,
          heaviestDateKey: '',
          bestRepsBW: 0,
          bestRepsBWDateKey: '',
          rm1Kg: 0,
          rm3Kg: 0,
          rm5Kg: 0,
          rm8Kg: 0,
          rm10Kg: 0,
        };
        created = true;
      }

      if (accumulatePRLedgerSets(acc, sets, wDateKey)) {
        if (created) {
          accByKey.set(key, acc);
        } else if (ex.name && wDateKey >= acc.latestDateKey) {
          acc.exerciseName = ex.name;
          acc.latestDateKey = wDateKey;
        }
      }
    }
  }

  // Merge Smart Import / Manual seeded PR baselines (seedPR === true) so History -> Bests
  // reflects seeded baseline records immediately and clears cleanly on Undo Import.
  const baselineEntries = Object.values(exerciseBaselines);
  for (let bi = 0; bi < baselineEntries.length; bi += 1) {
    const base = baselineEntries[bi];
    if (!base || !base.seedPR) continue;
    const wKg = base.workingWeightKg;
    const reps = base.workingReps;
    if (!Number.isFinite(wKg) || wKg <= 0 || !Number.isFinite(reps) || reps <= 0) continue;

    const lookupKey = base.exerciseId;
    let cat = resolvedCatCache.get(lookupKey);
    if (cat === undefined) {
      cat = getExerciseById(lookupKey, customExercises) ?? null;
      resolvedCatCache.set(lookupKey, cat);
    }
    const key = cat?.id ?? base.exerciseId;
    const dateKey =
      typeof base.updatedAt === 'string' && base.updatedAt.length >= 10
        ? base.updatedAt.slice(0, 10)
        : '';

    let acc = accByKey.get(key);
    let created = false;
    if (!acc) {
      acc = {
        exerciseId: cat?.id ?? base.exerciseId,
        exerciseName: cat?.name ?? base.exerciseId,
        latestDateKey: dateKey,
        isBodyweight: Boolean(cat?.bodyweight),
        bestE1rmKg: 0,
        bestE1rmWeightKg: 0,
        bestE1rmReps: 0,
        bestE1rmDateKey: '',
        heaviestKg: 0,
        heaviestReps: 0,
        heaviestDateKey: '',
        bestRepsBW: 0,
        bestRepsBWDateKey: '',
        rm1Kg: 0,
        rm3Kg: 0,
        rm5Kg: 0,
        rm8Kg: 0,
        rm10Kg: 0,
      };
      created = true;
    }

    const syntheticSet: WorkoutSet = {
      id: `baseline_${key}`,
      weightKg: wKg,
      reps,
      isCompleted: true,
      setType: 'normal',
    };
    if (accumulatePRLedgerSets(acc, [syntheticSet], dateKey)) {
      if (created) {
        accByKey.set(key, acc);
      }
    }
  }

  const out: PRLedgerEntry[] = [];
  for (const acc of accByKey.values()) {
    const repMaxes: PRLedgerRepMaxChip[] = [];
    if (acc.rm1Kg > 0) repMaxes.push({ repTarget: 1, weightKg: acc.rm1Kg });
    if (acc.rm3Kg > 0) repMaxes.push({ repTarget: 3, weightKg: acc.rm3Kg });
    if (acc.rm5Kg > 0) repMaxes.push({ repTarget: 5, weightKg: acc.rm5Kg });
    if (acc.rm8Kg > 0) repMaxes.push({ repTarget: 8, weightKg: acc.rm8Kg });
    if (acc.rm10Kg > 0) repMaxes.push({ repTarget: 10, weightKg: acc.rm10Kg });

    if (acc.bestE1rmKg > 0) {
      out.push({
        exerciseId: acc.exerciseId,
        exerciseName: acc.exerciseName,
        isBodyweight: acc.isBodyweight,
        e1rmKg: acc.bestE1rmKg,
        topWeightKg: acc.bestE1rmWeightKg,
        topReps: acc.bestE1rmReps,
        dateKey: acc.bestE1rmDateKey,
        repMaxes,
      });
    } else if (acc.heaviestKg > 0) {
      out.push({
        exerciseId: acc.exerciseId,
        exerciseName: acc.exerciseName,
        isBodyweight: acc.isBodyweight,
        e1rmKg: null,
        topWeightKg: acc.heaviestKg,
        topReps: acc.heaviestReps,
        dateKey: acc.heaviestDateKey,
        repMaxes,
      });
    } else if (acc.bestRepsBW > 0) {
      out.push({
        exerciseId: acc.exerciseId,
        exerciseName: acc.exerciseName,
        isBodyweight: true,
        e1rmKg: null,
        topWeightKg: 0,
        topReps: acc.bestRepsBW,
        dateKey: acc.bestRepsBWDateKey,
        repMaxes,
      });
    }
  }

  return out.sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0));
}
