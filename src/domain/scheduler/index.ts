/**
 * Dynamic Catch-Up & Rolling Cycle Scheduler.
 *
 * Works on calendar dates only (YYYY-MM-DD). The app stores two small arrays (overrides and resolved
 * misses) and passes them back in; nothing here mutates or persists anything.
 *
 * Catch-up actions for a missed session:
 *   shift_forward  the missed session runs today and every following session slides one day later,
 *                  until a rest day absorbs the shift. No session is lost.
 *   run_today      the missed session runs today; today's own session swaps into the next rest day
 *                  (within 7 days). If there is none, it is reported as dropped, never silently lost.
 *   skip           the miss is excused: streaks and adherence are untouched, the volume lost is reported.
 */

import { isWorkingSet } from '../analytics';
import { addDaysToDateKey, diffDateKeys, enumerateDateKeys } from '../core/dateKey';
import { getExerciseById } from '../exercises/catalog';
import { getCanonicalContributions } from '../exercises/meta';
import { computeWeightedWeeklyVolume, type VolumeLandmarkPreset } from '../fatigue';
import { getScheduledProgramDay } from '../program';
import type { CanonicalMuscleId, ExerciseDefinition, ProgramDay, TrainingProgram, WorkoutRecord } from '../types';

export interface RollingCycle {
  readonly id: string;
  /** One slot per day: a ProgramDay id or 'rest'. */
  readonly pattern: readonly string[];
  /** The date key where pattern[0] falls. Shifting a cycle moves this, never `startDateKey`. */
  readonly anchorDateKey: string;
  /** First date the cycle applies to. Dates before it have no planned session. Defaults to the creation anchor. */
  readonly startDateKey?: string;
}

export type ScheduleSource =
  | { readonly kind: 'weekly'; readonly program: TrainingProgram }
  | { readonly kind: 'rolling'; readonly cycle: RollingCycle; readonly days: readonly ProgramDay[] };

export type CatchUpAction = 'shift_forward' | 'run_today' | 'skip';

/** dayId = null means "rest" on that date. */
export interface ScheduleOverride {
  readonly dateKey: string;
  readonly dayId: string | null;
  readonly reason: CatchUpAction;
}

export interface ResolvedMiss {
  readonly dateKey: string;
  readonly dayId: string;
  readonly resolution: CatchUpAction;
}

export const ROLLING_PRESETS: Readonly<Record<string, { readonly name: string; readonly pattern: readonly string[] }>> = {
  upper_lower_rest: { name: 'Upper / Lower / Rest', pattern: ['U', 'L', 'rest'] },
  ppl_rest: { name: 'Push / Pull / Legs / Rest', pattern: ['PUSH', 'PULL', 'LEGS', 'rest'] },
  ppl_continuous: { name: 'Push / Pull / Legs (no fixed rest)', pattern: ['PUSH', 'PULL', 'LEGS'] },
};

export function createRollingCycle(id: string, pattern: readonly string[], anchorDateKey: string): RollingCycle {
  return { id, pattern: pattern.length ? [...pattern] : ['rest'], anchorDateKey, startDateKey: anchorDateKey };
}

export function getRollingSlot(cycle: RollingCycle, dateKey: string): { readonly index: number; readonly dayId: string | null } {
  const n = cycle.pattern.length;
  const diff = diffDateKeys(cycle.anchorDateKey, dateKey);
  const index = ((diff % n) + n) % n;
  const slot = cycle.pattern[index] ?? 'rest';
  return { index, dayId: slot === 'rest' ? null : slot };
}

/** Moves the cycle forward (positive) or back so that a missed day pushes the loop without touching history. */
export function shiftRollingCycle(cycle: RollingCycle, days: number): RollingCycle {
  return { ...cycle, anchorDateKey: addDaysToDateKey(cycle.anchorDateKey, days) };
}

export function getBasePlannedDayId(source: ScheduleSource, dateKey: string): string | null {
  if (source.kind === 'weekly') return getScheduledProgramDay(source.program, dateKey)?.id ?? null;
  if (dateKey < (source.cycle.startDateKey ?? source.cycle.anchorDateKey)) return null;
  return getRollingSlot(source.cycle, dateKey).dayId;
}

function overrideFor(overrides: readonly ScheduleOverride[], dateKey: string): ScheduleOverride | null {
  let found: ScheduleOverride | null = null;
  for (const o of overrides) if (o.dateKey === dateKey) found = o; // last write wins
  return found;
}

export function getPlannedDayId(source: ScheduleSource, overrides: readonly ScheduleOverride[], dateKey: string): string | null {
  const o = overrideFor(overrides, dateKey);
  return o ? o.dayId : getBasePlannedDayId(source, dateKey);
}

function dayList(source: ScheduleSource): readonly ProgramDay[] {
  return source.kind === 'weekly' ? source.program.days : source.days;
}

export function getPlannedDay(source: ScheduleSource, overrides: readonly ScheduleOverride[], dateKey: string): ProgramDay | null {
  const id = getPlannedDayId(source, overrides, dateKey);
  return id ? dayList(source).find((d) => d.id === id) ?? null : null;
}

// ----------------------------- Missed detection ------------------------------------------------

export interface MissedWorkout {
  readonly dateKey: string;
  readonly dayId: string;
  readonly dayTitle: string;
  readonly daysAgo: number;
}

export interface OccurrenceStatus {
  readonly dateKey: string;
  readonly dayId: string;
  readonly status: 'done' | 'excused' | 'missed';
  readonly completedOn: string | null;
}

export interface DetectParams {
  readonly source: ScheduleSource;
  readonly overrides?: readonly ScheduleOverride[];
  readonly resolved?: readonly ResolvedMiss[];
  readonly workouts: readonly WorkoutRecord[];
  readonly todayKey: string;
  readonly lookbackDays?: number;
  /** A planned session still counts as done if the same day was trained up to this many days later. Default 3. */
  readonly graceDays?: number;
}

/** Classifies every planned session in the window. Each logged workout satisfies at most one occurrence. */
export function classifyOccurrences(params: DetectParams): OccurrenceStatus[] {
  const { source, overrides = [], resolved = [], workouts, todayKey, lookbackDays = 28, graceDays = 3 } = params;
  const start = addDaysToDateKey(todayKey, -lookbackDays);
  const yesterday = addDaysToDateKey(todayKey, -1);
  const used = new Set<string>();
  const byDay = new Map<string, WorkoutRecord[]>();
  for (const w of workouts) {
    if (!w.programDayId) continue;
    byDay.set(w.programDayId, [...(byDay.get(w.programDayId) ?? []), w]);
  }
  for (const list of byDay.values()) list.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const out: OccurrenceStatus[] = [];
  for (const dateKey of enumerateDateKeys(start, yesterday)) {
    const dayId = getPlannedDayId(source, overrides, dateKey);
    if (!dayId) continue;
    const limit = addDaysToDateKey(dateKey, graceDays);
    const hit = (byDay.get(dayId) ?? []).find((w) => !used.has(w.id) && w.dateKey >= dateKey && w.dateKey <= limit && hasWork(w));
    if (hit) {
      used.add(hit.id);
      out.push({ dateKey, dayId, status: 'done', completedOn: hit.dateKey });
      continue;
    }
    const res = resolved.find((r) => r.dateKey === dateKey && r.dayId === dayId);
    out.push({ dateKey, dayId, status: res ? 'excused' : 'missed', completedOn: null });
  }
  return out;
}

function hasWork(w: WorkoutRecord): boolean {
  return w.exercises.some((e) => e.sets.some((s) => isWorkingSet(s)));
}

export function detectMissedWorkouts(params: DetectParams): MissedWorkout[] {
  const lookback = params.lookbackDays ?? 7;
  const days = dayList(params.source);
  return classifyOccurrences({ ...params, lookbackDays: lookback })
    .filter((o) => o.status === 'missed')
    .map((o) => ({
      dateKey: o.dateKey,
      dayId: o.dayId,
      dayTitle: days.find((d) => d.id === o.dayId)?.title ?? o.dayId,
      daysAgo: diffDateKeys(o.dateKey, params.todayKey),
    }));
}

// ----------------------------- Catch-up options --------------------------------------------------

export interface VolumeImpact {
  readonly setsLost: number;
  readonly byMuscle: Readonly<Partial<Record<CanonicalMuscleId, number>>>;
}

export interface CatchUpOption {
  readonly action: CatchUpAction;
  readonly label: string;
  readonly description: string;
  readonly overridesToAdd: readonly ScheduleOverride[];
  readonly resolved: ResolvedMiss;
  /** Sessions that could not be placed (run_today with no rest day available). */
  readonly droppedDayIds: readonly string[];
  /** For rolling sources, the equivalent anchor shift (shift_forward only). */
  readonly rollingShiftDays: number;
  readonly volumeImpact: VolumeImpact;
  /** Always 'none': catch-up actions never break an adherence streak. */
  readonly streakImpact: 'none';
  /** True when this option produces the exact same plan as run_today (today is a rest day). */
  readonly isRedundant: boolean;
}

function volumeOf(day: ProgramDay | null, custom: readonly ExerciseDefinition[]): VolumeImpact {
  const by: Partial<Record<CanonicalMuscleId, number>> = {};
  let sets = 0;
  for (const lift of day?.lifts ?? []) {
    const def = getExerciseById(lift.exerciseId, custom);
    if (!def) continue;
    sets += lift.sets;
    for (const [m, w] of Object.entries(getCanonicalContributions(def)) as [CanonicalMuscleId, number][]) {
      by[m] = Math.round(((by[m] ?? 0) + lift.sets * w) * 10) / 10;
    }
  }
  return { setsLost: sets, byMuscle: by };
}

export function computeCatchUpOptions(params: {
  readonly missed: MissedWorkout;
  readonly source: ScheduleSource;
  readonly overrides?: readonly ScheduleOverride[];
  readonly todayKey: string;
  readonly customExercises?: readonly ExerciseDefinition[];
}): CatchUpOption[] {
  const { missed, source, overrides = [], todayKey, customExercises = [] } = params;
  const missedDay = dayList(source).find((d) => d.id === missed.dayId) ?? null;
  const horizon = enumerateDateKeys(todayKey, addDaysToDateKey(todayKey, 13));
  const plan = horizon.map((d) => getPlannedDayId(source, overrides, d));
  const todayRest = plan[0] === null;

  // shift_forward: insert at today, cascade each displaced session one day later until a rest day absorbs it.
  const shifted: (string | null)[] = [...plan];
  let carry: string | null = missed.dayId;
  let k = 0;
  while (carry !== null && k < shifted.length) {
    const displaced: string | null = shifted[k] ?? null;
    shifted[k] = carry;
    carry = displaced;
    k += 1;
  }
  const shiftOverrides: ScheduleOverride[] = [];
  const shiftDropped: string[] = carry !== null ? [carry] : [];
  horizon.forEach((d, i) => {
    if (shifted[i] !== plan[i]) shiftOverrides.push({ dateKey: d, dayId: shifted[i] ?? null, reason: 'shift_forward' });
  });

  // run_today: missed runs today; today's session swaps into the next rest day within 7 days.
  const runOverrides: ScheduleOverride[] = [{ dateKey: todayKey, dayId: missed.dayId, reason: 'run_today' }];
  const runDropped: string[] = [];
  if (!todayRest) {
    const restIdx = plan.findIndex((p, i) => i > 0 && i <= 7 && p === null);
    if (restIdx > 0) runOverrides.push({ dateKey: horizon[restIdx]!, dayId: plan[0]!, reason: 'run_today' });
    else runDropped.push(plan[0]!);
  }

  const lost = volumeOf(missedDay, customExercises);
  const emptyImpact: VolumeImpact = { setsLost: 0, byMuscle: {} };
  const mk = (action: CatchUpAction) => ({ dateKey: missed.dateKey, dayId: missed.dayId, resolution: action });

  return [
    {
      action: 'shift_forward',
      label: 'Shift forward',
      description: shiftDropped.length
        ? 'Do ' + missed.dayTitle + ' today and slide the plan back a day. The last session in view falls outside two weeks.'
        : todayRest
          ? 'Do ' + missed.dayTitle + ' today. Nothing else moves.'
          : 'Do ' + missed.dayTitle + ' today and slide the next sessions back one day until a rest day absorbs it.',
      overridesToAdd: shiftOverrides,
      resolved: mk('shift_forward'),
      droppedDayIds: shiftDropped,
      rollingShiftDays: source.kind === 'rolling' ? 1 : 0,
      volumeImpact: emptyImpact,
      streakImpact: 'none',
      isRedundant: todayRest,
    },
    {
      action: 'run_today',
      label: 'Run today',
      description: todayRest
        ? 'Do ' + missed.dayTitle + ' today. Nothing else moves.'
        : runDropped.length
          ? 'Do ' + missed.dayTitle + ' today. No rest day is free this week, so today\u2019s planned session would be dropped.'
          : 'Do ' + missed.dayTitle + ' today and move today\u2019s planned session to your next rest day.',
      overridesToAdd: runOverrides,
      resolved: mk('run_today'),
      droppedDayIds: runDropped,
      rollingShiftDays: 0,
      volumeImpact: emptyImpact,
      streakImpact: 'none',
      isRedundant: false,
    },
    {
      action: 'skip',
      label: 'Skip it',
      description: 'Excuse ' + missed.dayTitle + '. Your streak is safe and the plan carries on unchanged.',
      overridesToAdd: [],
      resolved: mk('skip'),
      droppedDayIds: [],
      rollingShiftDays: 0,
      volumeImpact: lost,
      streakImpact: 'none',
      isRedundant: false,
    },
  ];
}

export interface CatchUpState {
  readonly overrides: readonly ScheduleOverride[];
  readonly resolved: readonly ResolvedMiss[];
  readonly cycle?: RollingCycle;
}

/** Applies a chosen option. Drops stale overrides on affected dates so the latest decision wins. */
export function applyCatchUp(state: CatchUpState, option: CatchUpOption): CatchUpState {
  const touched = new Set(option.overridesToAdd.map((o) => o.dateKey));
  const overrides = [...state.overrides.filter((o) => !touched.has(o.dateKey)), ...option.overridesToAdd];
  const resolved = [...state.resolved.filter((r) => !(r.dateKey === option.resolved.dateKey && r.dayId === option.resolved.dayId)), option.resolved];
  return { ...state, overrides, resolved };
}

/** Housekeeping: forget overrides and resolutions older than `keepDays`. */
export function pruneCatchUpState(state: CatchUpState, todayKey: string, keepDays = 60): CatchUpState {
  const cutoff = addDaysToDateKey(todayKey, -keepDays);
  return {
    ...state,
    overrides: state.overrides.filter((o) => o.dateKey >= cutoff),
    resolved: state.resolved.filter((r) => r.dateKey >= cutoff),
  };
}

// ----------------------------- Adherence + streak ------------------------------------------------

export interface Adherence {
  readonly scheduled: number;
  readonly completed: number;
  readonly excused: number;
  readonly missed: number;
  /** completed / (scheduled - excused), 0..100. */
  readonly adherencePct: number;
  /** Consecutive planned sessions (most recent first) that were completed or excused. */
  readonly streak: number;
  readonly longestStreak: number;
}

export function computeAdherence(params: DetectParams): Adherence {
  const occ = classifyOccurrences({ ...params, lookbackDays: params.lookbackDays ?? 28 });
  const completed = occ.filter((o) => o.status === 'done').length;
  const excused = occ.filter((o) => o.status === 'excused').length;
  const missed = occ.filter((o) => o.status === 'missed').length;
  let streak = 0;
  for (let i = occ.length - 1; i >= 0 && occ[i]!.status !== 'missed'; i--) streak += 1;
  let longest = 0;
  let run = 0;
  for (const o of occ) {
    run = o.status === 'missed' ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  const denom = occ.length - excused;
  return {
    scheduled: occ.length,
    completed,
    excused,
    missed,
    adherencePct: denom > 0 ? Math.round((completed / denom) * 100) : 100,
    streak,
    longestStreak: longest,
  };
}

/** Rolling 7-day weighted volume window (any anchor date, any cycle length). */
export function getRollingWindowVolume(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly anchorDateKey: string;
  readonly preset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
}) {
  return computeWeightedWeeklyVolume(params);
}

/** Next `count` planned sessions from `fromDateKey` (inclusive), honoring overrides. */
export function getUpcomingSessions(params: {
  readonly source: ScheduleSource;
  readonly overrides?: readonly ScheduleOverride[];
  readonly fromDateKey: string;
  readonly count?: number;
  readonly searchDays?: number;
}): { readonly dateKey: string; readonly day: ProgramDay }[] {
  const { source, overrides = [], fromDateKey, count = 7, searchDays = 28 } = params;
  const out: { dateKey: string; day: ProgramDay }[] = [];
  for (const d of enumerateDateKeys(fromDateKey, addDaysToDateKey(fromDateKey, searchDays))) {
    const day = getPlannedDay(source, overrides, d);
    if (day) out.push({ dateKey: d, day });
    if (out.length >= count) break;
  }
  return out;
}
