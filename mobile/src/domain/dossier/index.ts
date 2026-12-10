/**
 * Deep Lift Dossier: everything the "tap any exercise name" sheet needs, in one pure call.
 */

import { isWorkingSet } from '../analytics';
import { createBodyweightResolver } from '../core/bodyweight';
import { addDaysToDateKey, diffDateKeys } from '../core/dateKey';
import { buildRepMaxEstimates, computeEffortE1RM, REP_MAX_MATRIX_REPS, type RepMaxReps } from '../core/e1rm';
import { round2 } from '../core/stats';
import { getExerciseById } from '../exercises/catalog';
import { formatLoadWithUnit } from '../formatters';
import { getSetEffectiveLoad } from '../progression/loadModes';
import type { ExerciseDefinition, WeightEntry, WeightUnit, WorkoutExercise, WorkoutRecord } from '../types';
import { evaluateStrengthStandard, type StandardsSex, type StrengthStandardResult } from './standards';

export * from './standards';

export type DossierRange = '1M' | '3M' | '6M' | '1Y' | 'All';
export const DOSSIER_RANGES: readonly DossierRange[] = ['1M', '3M', '6M', '1Y', 'All'];

const RANGE_DAYS: Readonly<Record<Exclude<DossierRange, 'All'>, number>> = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365 };

export interface E1rmCurvePoint {
  readonly dateKey: string;
  readonly e1rmKg: number;
  readonly topWeightKg: number;
  readonly topReps: number;
  /** True when this session set a new all-time e1RM high up to that date. */
  readonly isPR: boolean;
}

export interface RepMaxCell {
  readonly reps: RepMaxReps;
  /** Formula estimate from the current e1RM. Always an estimate. */
  readonly estimateKg: number;
  /** Heaviest real set of at least this many reps (within history), if any. */
  readonly actualBest: { readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
}

export type PlateauStatus = 'insufficient_data' | 'progressing' | 'plateau' | 'regressing';

export interface PlateauAlert {
  readonly status: PlateauStatus;
  readonly sessionsSincePR: number;
  readonly daysSincePR: number | null;
  readonly message: string;
}

export interface LiftDossier {
  readonly exerciseId: string;
  readonly name: string;
  readonly range: DossierRange;
  readonly sessionCount: number;
  readonly lastTrainedDateKey: string | null;
  readonly daysSinceLastTrained: number | null;
  readonly curve: readonly E1rmCurvePoint[];
  readonly rangeChange: { readonly startKg: number; readonly endKg: number; readonly deltaKg: number; readonly deltaPct: number } | null;
  readonly currentE1rmKg: number | null;
  /** True when no set in the last 90 days produced the current value. */
  readonly currentIsStale: boolean;
  readonly peakE1rmKg: number | null;
  readonly repMaxMatrix: readonly RepMaxCell[];
  readonly standards: StrengthStandardResult | null;
  readonly plateau: PlateauAlert;
}

interface SessionBest {
  readonly dateKey: string;
  readonly e1rmKg: number;
  readonly topWeightKg: number;
  readonly topReps: number;
}

export interface DossierParams {
  readonly workouts: readonly WorkoutRecord[];
  readonly exerciseId: string;
  readonly nowDateKey: string;
  readonly range?: DossierRange;
  readonly unit?: WeightUnit;
  readonly bodyweightKg?: number | null;
  readonly weights?: readonly WeightEntry[];
  readonly sex?: StandardsSex;
  readonly customExercises?: readonly ExerciseDefinition[];
  /** Use reps + RIR for e1RM (default true). */
  readonly useRir?: boolean;
  /** Plateau tolerance: sessions within this fraction of the prior best count as "no progress". Default 1%. */
  readonly plateauTolerance?: number;
}

export function buildLiftDossier(params: DossierParams): LiftDossier {
  const {
    workouts, exerciseId, nowDateKey, range = 'All', unit = 'kg', weights, sex = 'unspecified',
    customExercises = [], useRir = true, plateauTolerance = 0.01,
  } = params;
  const cat = getExerciseById(exerciseId, customExercises);
  const id = cat?.id ?? exerciseId;
  const resolveBw = createBodyweightResolver(weights);
  const bodyweightKg = params.bodyweightKg ?? resolveBw(nowDateKey);

  const sessions: SessionBest[] = [];
  const actualByReps = new Map<RepMaxReps, { weightKg: number; reps: number; dateKey: string }>();
  const resolvedCache = new Map<string, ExerciseDefinition | null>();
  const lookupEx = (ex: WorkoutExercise) => {
    const k = ex.exerciseId || ex.name;
    let found = resolvedCache.get(k);
    if (found === undefined) {
      found = getExerciseById(k, customExercises) ?? null;
      resolvedCache.set(k, found);
    }
    return found;
  };

  let isOrdered = true;
  for (let i = 1; i < workouts.length; i++) {
    if (workouts[i - 1]!.dateKey.localeCompare(workouts[i]!.dateKey) > 0) {
      isOrdered = false;
      break;
    }
  }
  const orderedWorkouts = isOrdered
    ? workouts
    : [...workouts].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  for (const w of orderedWorkouts) {
    let best: SessionBest | null = null;
    const workoutBw = weights ? resolveBw(w.dateKey) : bodyweightKg;
    for (const ex of w.exercises) {
      const def = lookupEx(ex);
      if ((def?.id ?? ex.exerciseId) !== id) continue;
      const setCtx = {
        customExercises,
        fallbackBodyweightKg: bodyweightKg,
        resolvedBodyweightKg: workoutBw,
        resolvedExerciseDef: def,
      };
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        const load = getSetEffectiveLoad(s, ex, setCtx);
        const comparable = load.comparableKg;
        if (comparable <= 0 || !s.reps || s.reps < 1) continue;
        const e1rm = computeEffortE1RM(comparable, s.reps, useRir ? s.rir : null);
        if (e1rm !== null && (best === null || e1rm > best.e1rmKg)) {
          best = { dateKey: w.dateKey, e1rmKg: e1rm, topWeightKg: round2(comparable), topReps: s.reps };
        }
        for (const target of REP_MAX_MATRIX_REPS) {
          if (s.reps >= target) {
            const prev = actualByReps.get(target);
            if (!prev || comparable > prev.weightKg) actualByReps.set(target, { weightKg: round2(comparable), reps: s.reps, dateKey: w.dateKey });
          }
        }
      }
    }
    if (best) sessions.push(best);
  }

  // Full-history curve with PR flags, then filter to the requested range.
  let running = 0;
  const full: E1rmCurvePoint[] = sessions.map((s) => {
    const isPR = s.e1rmKg > running + 1e-9;
    if (isPR) running = s.e1rmKg;
    return { dateKey: s.dateKey, e1rmKg: s.e1rmKg, topWeightKg: s.topWeightKg, topReps: s.topReps, isPR };
  });
  const cutoff = range === 'All' ? null : addDaysToDateKey(nowDateKey, -RANGE_DAYS[range]);
  const curve = cutoff ? full.filter((p) => p.dateKey >= cutoff) : full;

  const rangeChange =
    curve.length >= 2
      ? (() => {
          const startKg = curve[0]!.e1rmKg;
          const endKg = curve[curve.length - 1]!.e1rmKg;
          return { startKg, endKg, deltaKg: round2(endKg - startKg), deltaPct: startKg > 0 ? round2(((endKg - startKg) / startKg) * 100) : 0 };
        })()
      : null;

  const recentCut = addDaysToDateKey(nowDateKey, -90);
  const recent = sessions.filter((s) => s.dateKey >= recentCut);
  const currentSource = recent.length ? recent : sessions;
  const currentE1rmKg = currentSource.length ? Math.max(...currentSource.map((s) => s.e1rmKg)) : null;
  const peakE1rmKg = sessions.length ? Math.max(...sessions.map((s) => s.e1rmKg)) : null;

  const estimates = buildRepMaxEstimates(currentE1rmKg);
  const repMaxMatrix: RepMaxCell[] = estimates.map((e) => ({
    reps: e.reps,
    estimateKg: e.weightKg,
    actualBest: actualByReps.get(e.reps) ?? null,
  }));

  const last = sessions[sessions.length - 1] ?? null;
  const standards = evaluateStrengthStandard({ exerciseId: id, e1rmKg: currentE1rmKg, bodyweightKg, sex });

  return {
    exerciseId: id,
    name: cat?.name ?? exerciseId,
    range,
    sessionCount: sessions.length,
    lastTrainedDateKey: last?.dateKey ?? null,
    daysSinceLastTrained: last ? diffDateKeys(last.dateKey, nowDateKey) : null,
    curve,
    rangeChange,
    currentE1rmKg,
    currentIsStale: recent.length === 0 && sessions.length > 0,
    peakE1rmKg,
    repMaxMatrix,
    standards,
    plateau: detectLiftPlateau(sessions, nowDateKey, unit, plateauTolerance),
  };
}

/**
 * 3-session plateau alert. The last three sessions must all fail to beat the prior best by more than
 * the tolerance band, and there must be enough earlier history to call it a plateau (>= 4 sessions).
 */
export function detectLiftPlateau(
  sessions: readonly { readonly dateKey: string; readonly e1rmKg: number }[],
  nowDateKey: string,
  unit: WeightUnit = 'kg',
  tolerance = 0.01
): PlateauAlert {
  if (sessions.length < 4) {
    return { status: 'insufficient_data', sessionsSincePR: 0, daysSincePR: null, message: 'Log a few more sessions to unlock plateau tracking.' };
  }
  let prIdx = 0;
  let best = 0;
  sessions.forEach((s, i) => {
    if (s.e1rmKg > best * (1 + 1e-9)) {
      best = s.e1rmKg;
      prIdx = i;
    }
  });
  const sessionsSincePR = sessions.length - 1 - prIdx;
  const daysSincePR = diffDateKeys(sessions[prIdx]!.dateKey, nowDateKey);
  const lastThree = sessions.slice(-3);
  const priorBest = Math.max(...sessions.slice(0, -3).map((s) => s.e1rmKg));
  const noneBeatPrior = lastThree.every((s) => s.e1rmKg <= priorBest * (1 + tolerance));
  const allWellBelow = lastThree.every((s) => s.e1rmKg < priorBest * 0.95);

  if (noneBeatPrior && allWellBelow) {
    return {
      status: 'regressing',
      sessionsSincePR,
      daysSincePR,
      message: 'Your last 3 sessions are more than 5% below your best (' + formatLoadWithUnit(priorBest, unit) + ' e1RM). Check recovery and sleep.',
    };
  }
  if (noneBeatPrior) {
    return {
      status: 'plateau',
      sessionsSincePR,
      daysSincePR,
      message: 'No new e1RM high in 3 sessions (best ' + formatLoadWithUnit(priorBest, unit) + '). Try a deload, a rep-range change or a different progression style.',
    };
  }
  return { status: 'progressing', sessionsSincePR, daysSincePR, message: 'Trending up. Keep going.' };
}
