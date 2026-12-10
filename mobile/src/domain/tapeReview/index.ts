/**
 * "Tape Review": post-workout head-to-head against the previous run of the same template,
 * pacing / RIR drop-off analysis and set context tags (Belt, Straps, Paused, Grinder).
 */

import { isWorkingSet } from '../analytics';
import { computeEffortE1RM } from '../core/e1rm';
import { mean, round1, round2 } from '../core/stats';
import { SET_CONTEXT_TAGS, type SetContextTag } from '../core/types';
import { normalizeExerciseName } from '../exercises/catalog';
import { formatLoadDelta } from '../formatters';
import { getSetEffectiveLoad, getWorkoutTonnageWithModes, type LoadContext } from '../progression/loadModes';
import type { WeightUnit, WorkoutExercise, WorkoutRecord, WorkoutSet } from '../types';

export interface GhostSet {
  readonly setNumber: number;
  readonly current: { readonly weightKg: number | null; readonly reps: number; readonly rir: number | null };
  readonly ghost: { readonly weightKg: number | null; readonly reps: number; readonly rir: number | null } | null;
  readonly weightDeltaKg: number | null;
  readonly repsDelta: number | null;
}

export interface ExerciseDiff {
  readonly exerciseId: string;
  readonly name: string;
  readonly tonnageDeltaKg: number;
  readonly e1rmDeltaKg: number | null;
  readonly sets: readonly GhostSet[];
  /** Avg RIR of the first working set minus the last (positive = effort rose through the exercise). */
  readonly rirDropoff: number | null;
}

export interface Pacing {
  readonly totalMinutes: number | null;
  readonly avgRestSeconds: number | null;
  readonly restIntervalsSeconds: readonly number[];
  readonly firstThirdAvgRir: number | null;
  readonly lastThirdAvgRir: number | null;
  /** firstThird - lastThird. Positive: you got closer to failure as the session went on. */
  readonly rirDropoff: number | null;
  readonly label: 'steady' | 'building' | 'grinder' | 'unknown';
}

export interface TapeReview {
  readonly previous: { readonly workoutId: string; readonly dateKey: string; readonly matchedBy: 'program_day' | 'name' | 'exercises' } | null;
  readonly tonnageKg: number;
  readonly tonnageDeltaKg: number | null;
  /** Negative = faster than last time. */
  readonly durationDeltaMinutes: number | null;
  /** current avg RIR - previous avg RIR (negative = harder). */
  readonly avgRirDelta: number | null;
  readonly setsDelta: number | null;
  readonly headline: string;
  readonly exercises: readonly ExerciseDiff[];
  readonly pacing: Pacing;
  readonly tagCounts: Readonly<Record<SetContextTag, number>>;
}

function workingSets(w: WorkoutRecord): WorkoutSet[] {
  return w.exercises.flatMap((e) => e.sets.filter(isWorkingSet));
}

function avgRir(sets: readonly WorkoutSet[]): number | null {
  const v = sets.filter((s) => typeof s.rir === 'number').map((s) => s.rir as number);
  return v.length ? mean(v) : null;
}

export function findPreviousRun(
  current: WorkoutRecord,
  history: readonly WorkoutRecord[]
): { workout: WorkoutRecord; matchedBy: 'program_day' | 'name' | 'exercises' } | null {
  const before = history
    .filter((w) => w.id !== current.id && w.dateKey <= current.dateKey && w.exercises.some((e) => e.sets.some(isWorkingSet)))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || (b.startTime ?? '').localeCompare(a.startTime ?? ''));
  if (current.programDayId) {
    const m = before.find((w) => w.programDayId === current.programDayId);
    if (m) return { workout: m, matchedBy: 'program_day' };
  }
  const name = normalizeExerciseName(current.name);
  const byName = before.find((w) => normalizeExerciseName(w.name) === name);
  if (byName) return { workout: byName, matchedBy: 'name' };
  const ids = new Set(current.exercises.map((e) => e.exerciseId));
  let best: { w: WorkoutRecord; j: number } | null = null;
  for (const w of before) {
    const other = new Set(w.exercises.map((e) => e.exerciseId));
    const inter = [...ids].filter((i) => other.has(i)).length;
    const j = inter / (ids.size + other.size - inter || 1);
    if (j >= 0.6 && (!best || j > best.j)) best = { w, j };
  }
  return best ? { workout: best.w, matchedBy: 'exercises' } : null;
}

function exerciseE1rm(ex: WorkoutExercise, ctx: LoadContext): number | null {
  let best: number | null = null;
  for (const s of ex.sets) {
    if (!isWorkingSet(s)) continue;
    const load = getSetEffectiveLoad(s, ex, ctx);
    const e = computeEffortE1RM(load.comparableKg, s.reps, s.rir);
    if (e !== null && (best === null || e > best)) best = e;
  }
  return best;
}

function setTonnage(ex: WorkoutExercise, ctx: LoadContext): number {
  return ex.sets.reduce((t, s) => (isWorkingSet(s) ? t + getSetEffectiveLoad(s, ex, ctx).totalKg * (s.reps ?? 0) : t), 0);
}

export function computePacing(workout: WorkoutRecord): Pacing {
  const sets = workingSets(workout).filter((s) => typeof s.completedAtMs === 'number').sort((a, b) => a.completedAtMs! - b.completedAtMs!);
  const intervals: number[] = [];
  for (let i = 1; i < sets.length; i++) {
    const sec = Math.round((sets[i]!.completedAtMs! - sets[i - 1]!.completedAtMs!) / 1000);
    if (sec >= 10 && sec <= 900) intervals.push(sec);
  }
  const ordered = workingSets(workout).filter((s) => typeof s.rir === 'number');
  let first: number | null = null;
  let last: number | null = null;
  if (ordered.length >= 6) {
    const third = Math.floor(ordered.length / 3);
    first = mean(ordered.slice(0, third).map((s) => s.rir as number));
    last = mean(ordered.slice(-third).map((s) => s.rir as number));
  }
  const dropoff = first !== null && last !== null ? round1(first - last) : null;
  return {
    totalMinutes: workout.durationMinutes > 0 ? workout.durationMinutes : null,
    avgRestSeconds: intervals.length ? Math.round(mean(intervals)) : null,
    restIntervalsSeconds: intervals,
    firstThirdAvgRir: first === null ? null : round1(first),
    lastThirdAvgRir: last === null ? null : round1(last),
    rirDropoff: dropoff,
    label: dropoff === null ? 'unknown' : dropoff >= 2 ? 'grinder' : dropoff >= 0.75 ? 'building' : 'steady',
  };
}

export function summarizeSetTags(workout: WorkoutRecord): Record<SetContextTag, number> {
  const counts = { belt: 0, straps: 0, paused: 0, grinder: 0 } as Record<SetContextTag, number>;
  for (const e of workout.exercises) {
    for (const s of e.sets) for (const t of s.contextTags ?? []) if (t in counts) counts[t] += 1;
  }
  return counts;
}

export function toggleSetContextTag(set: WorkoutSet, tag: SetContextTag): WorkoutSet {
  if (!SET_CONTEXT_TAGS.includes(tag)) return set;
  const has = (set.contextTags ?? []).includes(tag);
  const next = has ? (set.contextTags ?? []).filter((t) => t !== tag) : [...(set.contextTags ?? []), tag];
  return { ...set, contextTags: next };
}

export function buildTapeReview(params: {
  readonly current: WorkoutRecord;
  readonly history: readonly WorkoutRecord[];
  readonly unit?: WeightUnit;
  readonly ctx?: LoadContext;
}): TapeReview {
  const { current, history, unit = 'kg', ctx = {} } = params;
  const lctx: LoadContext = { ...ctx, dateKey: current.dateKey };
  const tonnage = getWorkoutTonnageWithModes(current, ctx);
  const pacing = computePacing(current);
  const tagCounts = summarizeSetTags(current);
  const match = findPreviousRun(current, history);

  if (!match) {
    return {
      previous: null, tonnageKg: tonnage, tonnageDeltaKg: null, durationDeltaMinutes: null, avgRirDelta: null, setsDelta: null,
      headline: 'First run of this session. Next time you will see a head-to-head.', exercises: [], pacing, tagCounts,
    };
  }
  const prev = match.workout;
  const pctx: LoadContext = { ...ctx, dateKey: prev.dateKey };
  const tonnageDelta = round2(tonnage - getWorkoutTonnageWithModes(prev, ctx));
  const durationDelta = current.durationMinutes > 0 && prev.durationMinutes > 0 ? current.durationMinutes - prev.durationMinutes : null;
  const curRir = avgRir(workingSets(current));
  const prevRir = avgRir(workingSets(prev));
  const rirDelta = curRir !== null && prevRir !== null ? round2(curRir - prevRir) : null;
  const setsDelta = workingSets(current).length - workingSets(prev).length;

  const exercises: ExerciseDiff[] = current.exercises.map((ex) => {
    const prevEx = prev.exercises.find((p) => p.exerciseId === ex.exerciseId) ?? null;
    const cw = ex.sets.filter(isWorkingSet);
    const pw = prevEx ? prevEx.sets.filter(isWorkingSet) : [];
    const sets: GhostSet[] = cw.map((s, i) => {
      const g = pw[i] ?? null;
      const cl = getSetEffectiveLoad(s, ex, lctx).comparableKg;
      const gl = g && prevEx ? getSetEffectiveLoad(g, prevEx, pctx).comparableKg : null;
      return {
        setNumber: i + 1,
        current: { weightKg: s.weightKg, reps: s.reps, rir: s.rir ?? null },
        ghost: g ? { weightKg: g.weightKg, reps: g.reps, rir: g.rir ?? null } : null,
        weightDeltaKg: gl === null ? null : round2(cl - gl),
        repsDelta: g ? s.reps - g.reps : null,
      };
    });
    const e1 = exerciseE1rm(ex, lctx);
    const e0 = prevEx ? exerciseE1rm(prevEx, pctx) : null;
    const rirs = cw.filter((s) => typeof s.rir === 'number');
    return {
      exerciseId: ex.exerciseId,
      name: ex.name,
      tonnageDeltaKg: round2(setTonnage(ex, lctx) - (prevEx ? setTonnage(prevEx, pctx) : 0)),
      e1rmDeltaKg: e1 !== null && e0 !== null ? round2(e1 - e0) : null,
      sets,
      rirDropoff: rirs.length >= 2 ? round1((rirs[0]!.rir as number) - (rirs[rirs.length - 1]!.rir as number)) : null,
    };
  });

  const parts: string[] = [formatLoadDelta(tonnageDelta, unit)];
  if (durationDelta !== null && durationDelta !== 0) {
    parts.push(String(Math.abs(durationDelta)) + ' min ' + (durationDelta < 0 ? 'faster' : 'slower'));
  }
  if (rirDelta !== null && rirDelta !== 0) parts.push('avg RIR ' + (rirDelta > 0 ? '+' : '\u2212') + String(Math.abs(rirDelta)));
  return {
    previous: { workoutId: prev.id, dateKey: prev.dateKey, matchedBy: match.matchedBy },
    tonnageKg: tonnage, tonnageDeltaKg: tonnageDelta, durationDeltaMinutes: durationDelta, avgRirDelta: rirDelta, setsDelta,
    headline: parts.filter((p) => p !== '\u2014').join(' \u00b7 ') || 'Matched your last run.',
    exercises, pacing, tagCounts,
  };
}
