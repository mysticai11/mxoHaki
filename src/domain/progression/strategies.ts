/**
 * Selectable progression algorithms, assignable per exercise.
 *
 *   standard_double  — one load for all sets; add reps until every set hits the top of the range, then add load.
 *   dynamic_double   — each set progresses on its own (per-set double progression).
 *   total_rep_goal   — hit a total-rep goal at one load across as few sets as needed, then add load.
 *   top_set_backoff  — one heavy top set, then back-off sets at −10 % or −15 %.
 *
 * Each strategy returns a structured prescription plus a plain-English next-session summary.
 */

import { getExerciseHistorySeries } from '../analytics';
import { snapToStepKg } from '../core/load';
import { formatLoadWithUnit } from '../formatters';
import type { ExerciseDefinition, WeightUnit, WorkoutRecord } from '../types';
import { resolveEquipmentStepKg } from './index';
import type { ProgressionStatus } from './index';
import { getExerciseById } from '../exercises/catalog';

export type StrategyId = 'standard_double' | 'dynamic_double' | 'total_rep_goal' | 'top_set_backoff';

export const STRATEGY_IDS: readonly StrategyId[] = [
  'standard_double',
  'dynamic_double',
  'total_rep_goal',
  'top_set_backoff',
];

export interface StrategySetResult {
  readonly weightKg: number;
  readonly reps: number;
  readonly rir?: number | null;
}

export interface StrategyContext {
  readonly exerciseId: string;
  readonly repMin: number;
  readonly repMax: number;
  readonly targetSets: number;
  readonly stepKg: number;
  readonly unit: WeightUnit;
  readonly isBodyweight?: boolean;
  /** Working sets from the most recent session of this lift (warm-ups excluded), in order. */
  readonly lastSets: readonly StrategySetResult[];
  /** Desired reps in reserve on the top / working sets. Default 1. */
  readonly targetRir?: number;
  /** total_rep_goal: total reps to accumulate at one load. Default targetSets * repMax. */
  readonly totalRepGoal?: number;
  /** top_set_backoff: 0.10 or 0.15. Default 0.10. */
  readonly backoffPct?: 0.1 | 0.15;
  /** top_set_backoff: number of back-off sets. Default targetSets - 1. */
  readonly backoffSets?: number;
}

export type PlannedSetKind = 'top' | 'working' | 'backoff';

export interface PlannedSet {
  readonly setNumber: number;
  readonly weightKg: number | null;
  readonly reps: number;
  readonly kind: PlannedSetKind;
}

export interface StrategyPrescription {
  readonly strategyId: StrategyId;
  readonly status: ProgressionStatus;
  readonly sets: readonly PlannedSet[];
  /** Plain-English next-session instruction. */
  readonly summary: string;
  readonly reason: string;
  readonly totalRepGoal?: number;
  readonly lastTotalReps?: number;
}

export interface ProgressionStrategy {
  readonly id: StrategyId;
  readonly label: string;
  readonly description: string;
  readonly evaluate: (ctx: StrategyContext) => StrategyPrescription;
}

function baseline(id: StrategyId, ctx: StrategyContext): StrategyPrescription {
  const sets: PlannedSet[] = Array.from({ length: Math.max(1, ctx.targetSets) }, (_, i) => ({
    setNumber: i + 1,
    weightKg: null,
    reps: ctx.repMin,
    kind: 'working' as const,
  }));
  return {
    strategyId: id,
    status: 'baseline',
    sets,
    summary: `Pick a challenging load and aim for ${ctx.repMin}-${ctx.repMax} reps. Log it to unlock a target.`,
    reason: 'No previous working sets for this lift.',
  };
}

function loadLabel(ctx: StrategyContext, kg: number | null): string {
  if (ctx.isBodyweight && (kg === null || kg <= 0)) return 'bodyweight';
  return formatLoadWithUnit(kg, ctx.unit);
}

function listReps(sets: readonly StrategySetResult[]): string {
  return sets.map((s) => String(s.reps)).join(', ');
}

function workingLoad(sets: readonly StrategySetResult[]): number {
  // Heaviest set is the intended working load; lighter later sets are usually fatigue drops.
  return sets.reduce((m, s) => Math.max(m, s.weightKg), 0);
}

const standardDouble: ProgressionStrategy = {
  id: 'standard_double',
  label: 'Standard double progression',
  description: 'Add reps on every set until all sets hit the top of the range, then add weight and restart.',
  evaluate(ctx) {
    if (ctx.lastSets.length === 0) return baseline('standard_double', ctx);
    const load = workingLoad(ctx.lastSets);
    const atLoad = ctx.lastSets.filter((s) => s.weightKg >= load - 1e-6);
    const minReps = Math.min(...atLoad.map((s) => s.reps));
    const n = Math.max(ctx.targetSets, atLoad.length);
    const mk = (kg: number, reps: number): PlannedSet[] =>
      Array.from({ length: n }, (_, i) => ({ setNumber: i + 1, weightKg: kg, reps, kind: 'working' as const }));

    if (atLoad.length >= Math.min(ctx.targetSets, 2) && minReps >= ctx.repMax) {
      const next = snapToStepKg(load + ctx.stepKg, ctx.stepKg, 'nearest', ctx.unit);
      return {
        strategyId: 'standard_double',
        status: 'progress_load',
        sets: mk(next, ctx.repMin),
        summary: `Add weight: ${loadLabel(ctx, next)} for ${n} × ${ctx.repMin}. Every set hit ${ctx.repMax} last time.`,
        reason: 'All working sets reached the top of the rep range.',
      };
    }
    if (minReps < ctx.repMin) {
      return {
        strategyId: 'standard_double',
        status: 'hold',
        sets: mk(load, ctx.repMin),
        summary: `Stay at ${loadLabel(ctx, load)} and build back to ${ctx.repMin} reps on every set (last: ${listReps(ctx.lastSets)}).`,
        reason: 'At least one set fell below the bottom of the rep range.',
      };
    }
    const nextReps = Math.min(ctx.repMax, minReps + 1);
    return {
      strategyId: 'standard_double',
      status: 'progress_reps',
      sets: mk(load, nextReps),
      summary: `Keep ${loadLabel(ctx, load)} and aim for ${nextReps} reps on every set (last: ${listReps(ctx.lastSets)}).`,
      reason: 'Add one rep to the weakest set before adding weight.',
    };
  },
};

const dynamicDouble: ProgressionStrategy = {
  id: 'dynamic_double',
  label: 'Dynamic double progression',
  description: 'Each set progresses independently: a set that tops the range gains weight, the others gain reps.',
  evaluate(ctx) {
    if (ctx.lastSets.length === 0) return baseline('dynamic_double', ctx);
    let anyLoadJump = false;
    const sets: PlannedSet[] = ctx.lastSets.map((s, i) => {
      if (s.reps >= ctx.repMax) {
        anyLoadJump = true;
        return { setNumber: i + 1, weightKg: snapToStepKg(s.weightKg + ctx.stepKg, ctx.stepKg, 'nearest', ctx.unit), reps: ctx.repMin, kind: 'working' as const };
      }
      if (s.reps < ctx.repMin) {
        return { setNumber: i + 1, weightKg: s.weightKg, reps: ctx.repMin, kind: 'working' as const };
      }
      return { setNumber: i + 1, weightKg: s.weightKg, reps: Math.min(ctx.repMax, s.reps + 1), kind: 'working' as const };
    });
    const parts = sets.map((s) => `${loadLabel(ctx, s.weightKg)} × ${s.reps}`);
    return {
      strategyId: 'dynamic_double',
      status: anyLoadJump ? 'progress_load' : 'progress_reps',
      sets,
      summary: `Per set: ${parts.join(', ')}.`,
      reason: 'Every set moves on its own: top-of-range sets gain weight, others gain a rep.',
    };
  },
};

const totalRepGoal: ProgressionStrategy = {
  id: 'total_rep_goal',
  label: 'Total rep goal',
  description: 'Accumulate a total-rep goal at one load in as few sets as needed; hit it and the load goes up.',
  evaluate(ctx) {
    if (ctx.lastSets.length === 0) return baseline('total_rep_goal', ctx);
    const goal = Math.max(ctx.repMin, Math.round(ctx.totalRepGoal ?? ctx.targetSets * ctx.repMax));
    const load = workingLoad(ctx.lastSets);
    const total = ctx.lastSets.filter((s) => s.weightKg >= load - 1e-6).reduce((t, s) => t + s.reps, 0);
    const toSets = (kg: number): PlannedSet[] =>
      Array.from({ length: Math.max(1, Math.ceil(goal / ctx.repMax)) }, (_, i) => ({
        setNumber: i + 1,
        weightKg: kg,
        reps: Math.min(ctx.repMax, goal - i * ctx.repMax),
        kind: 'working' as const,
      }));
    if (total >= goal) {
      const next = snapToStepKg(load + ctx.stepKg, ctx.stepKg, 'nearest', ctx.unit);
      return {
        strategyId: 'total_rep_goal',
        status: 'progress_load',
        sets: toSets(next),
        totalRepGoal: goal,
        lastTotalReps: total,
        summary: `Goal hit (${total}/${goal}). Move to ${loadLabel(ctx, next)} and chase ${goal} total reps again.`,
        reason: 'Total-rep goal reached at the current load.',
      };
    }
    return {
      strategyId: 'total_rep_goal',
      status: total === 0 ? 'hold' : 'progress_reps',
      sets: toSets(load),
      totalRepGoal: goal,
      lastTotalReps: total,
      summary: `Stay at ${loadLabel(ctx, load)} and reach ${goal} total reps (last time ${total}). Rest as needed between sets.`,
      reason: 'Still short of the total-rep goal.',
    };
  },
};

const topSetBackoff: ProgressionStrategy = {
  id: 'top_set_backoff',
  label: 'Top set + back-offs',
  description: 'One heavy top set, then lighter back-off sets 10 % or 15 % below it.',
  evaluate(ctx) {
    if (ctx.lastSets.length === 0) return baseline('top_set_backoff', ctx);
    const pct = ctx.backoffPct ?? 0.1;
    const backoffCount = Math.max(1, ctx.backoffSets ?? Math.max(1, ctx.targetSets - 1));
    const top = ctx.lastSets.reduce((best, s) => (s.weightKg > best.weightKg || (s.weightKg === best.weightKg && s.reps > best.reps) ? s : best), ctx.lastSets[0]!);
    const hitTop = top.reps >= ctx.repMax && (top.rir === null || top.rir === undefined || top.rir >= 0);
    const clearlyFailed = top.reps < ctx.repMin;
    const topKg = hitTop ? snapToStepKg(top.weightKg + ctx.stepKg, ctx.stepKg, 'nearest', ctx.unit) : top.weightKg;
    const topReps = hitTop ? ctx.repMin : clearlyFailed ? ctx.repMin : Math.min(ctx.repMax, top.reps + 1);
    const backKg = snapToStepKg(topKg * (1 - pct), ctx.stepKg, 'nearest', ctx.unit);
    const sets: PlannedSet[] = [
      { setNumber: 1, weightKg: topKg, reps: topReps, kind: 'top' },
      ...Array.from({ length: backoffCount }, (_, i) => ({
        setNumber: i + 2,
        weightKg: backKg,
        reps: ctx.repMax,
        kind: 'backoff' as const,
      })),
    ];
    const status: ProgressionStatus = hitTop ? 'progress_load' : clearlyFailed ? 'hold' : 'progress_reps';
    return {
      strategyId: 'top_set_backoff',
      status,
      sets,
      summary: `Top set: ${loadLabel(ctx, topKg)} × ${topReps}. Then ${backoffCount} back-off ${backoffCount === 1 ? 'set' : 'sets'} at ${loadLabel(ctx, backKg)} × ${ctx.repMax} (about ${Math.round(pct * 100)}% lighter).`,
      reason: hitTop ? 'Top set reached the top of the range.' : 'Build the top set toward the top of the range first.',
    };
  },
};

export const PROGRESSION_STRATEGIES: Readonly<Record<StrategyId, ProgressionStrategy>> = {
  standard_double: standardDouble,
  dynamic_double: dynamicDouble,
  total_rep_goal: totalRepGoal,
  top_set_backoff: topSetBackoff,
};

export const DEFAULT_STRATEGY_ID: StrategyId = 'standard_double';

export function isStrategyId(value: unknown): value is StrategyId {
  return typeof value === 'string' && (STRATEGY_IDS as readonly string[]).includes(value);
}

export function getStrategy(id: StrategyId | null | undefined): ProgressionStrategy {
  return PROGRESSION_STRATEGIES[id ?? DEFAULT_STRATEGY_ID] ?? standardDouble;
}

/** Per-exercise assignment map (persist in profile settings). Unknown/missing -> standard double. */
export type StrategyAssignments = Readonly<Record<string, StrategyId>>;

export function resolveStrategyForExercise(
  assignments: StrategyAssignments | null | undefined,
  exerciseId: string
): ProgressionStrategy {
  const id = assignments?.[exerciseId];
  return getStrategy(isStrategyId(id) ? id : DEFAULT_STRATEGY_ID);
}

export function evaluateWithStrategy(id: StrategyId, ctx: StrategyContext): StrategyPrescription {
  return getStrategy(id).evaluate(ctx);
}

/** Convenience: builds a context straight from workout history (last session's working sets). */
export function buildStrategyContext(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly exerciseId: string;
  readonly repMin: number;
  readonly repMax: number;
  readonly targetSets: number;
  readonly unit: WeightUnit;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly availablePlatesKg?: readonly number[];
  readonly explicitIncrementKg?: number | null;
  readonly targetRir?: number;
  readonly totalRepGoal?: number;
  readonly backoffPct?: 0.1 | 0.15;
  readonly backoffSets?: number;
}): StrategyContext {
  const custom = params.customExercises ?? [];
  const cat = getExerciseById(params.exerciseId, custom);
  const series = getExerciseHistorySeries(params.workouts, params.exerciseId, custom);
  const last = series[series.length - 1] ?? null;
  const lastSets: StrategySetResult[] = last
    ? last.sets.map((s) => ({ weightKg: s.weightKg ?? 0, reps: s.reps ?? 0, rir: s.rir ?? null }))
    : [];
  const heaviest = lastSets.reduce((m, s) => Math.max(m, s.weightKg), 0);
  const stepKg = resolveEquipmentStepKg({
    equipment: cat?.equipment ?? 'barbell',
    currentWeightKg: heaviest || null,
    availablePlatesKg: params.availablePlatesKg,
    explicitIncrementKg: params.explicitIncrementKg ?? null,
  });
  return {
    exerciseId: params.exerciseId,
    repMin: params.repMin,
    repMax: params.repMax,
    targetSets: params.targetSets,
    stepKg,
    unit: params.unit,
    isBodyweight: Boolean(cat?.bodyweight),
    lastSets,
    targetRir: params.targetRir,
    totalRepGoal: params.totalRepGoal,
    backoffPct: params.backoffPct,
    backoffSets: params.backoffSets,
  };
}
