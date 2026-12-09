/**
 * Bodyweight goal projection: "a window, not a date".
 *
 * - Time-aware EWMA trend (gap-adjusted smoothing, so a week-long break doesn't distort it).
 * - Rate from a 28-day regression on raw weigh-ins, with the slope's standard error.
 * - Arrival window = [fastest, slowest] date at +/- 1.28 standard errors (~80% band). Never a single date.
 * - Returns an explicit status instead of a date when the data is thin or the trend is moving away.
 */

import { addDaysToDateKey, diffDateKeys } from '../core/dateKey';
import { linearFit, mean, round1, round2, stdDev } from '../core/stats';
import type { WeightEntry } from '../types';

export type BodyTrendStatus = 'insufficient_data' | 'reached' | 'on_track' | 'slow' | 'off_track' | 'too_slow';
export type RateWarning = 'too_fast_loss' | 'fast_gain' | null;

export interface TrendPoint {
  readonly dateKey: string;
  readonly rawKg: number;
  readonly trendKg: number;
}

export interface ConePoint {
  readonly dateKey: string;
  readonly centerKg: number;
  readonly lowKg: number;
  readonly highKg: number;
}

export interface BodyTrendResult {
  readonly status: BodyTrendStatus;
  readonly points: readonly TrendPoint[];
  readonly trendKg: number | null;
  /** kg per week (negative = losing). */
  readonly weeklyRateKg: number | null;
  readonly weeklyRateStdErrKg: number | null;
  readonly noiseKg: number | null;
  readonly goalKg: number | null;
  readonly remainingKg: number | null;
  readonly arrival: {
    readonly earliestDateKey: string;
    /** null = open-ended (the slow end of the band never converges). */
    readonly latestDateKey: string | null;
    readonly medianDateKey: string;
  } | null;
  readonly cone: readonly ConePoint[];
  readonly rateWarning: RateWarning;
  /** Healthy weekly rate range toward the goal, in kg/week (absolute values). */
  readonly suggestedWeeklyRangeKg: { readonly min: number; readonly max: number } | null;
  readonly stale: boolean;
  readonly message: string;
}

export interface BodyTrendParams {
  readonly entries: readonly WeightEntry[];
  readonly goalKg?: number | null;
  readonly todayKey: string;
  /** Smoothing per day. Default 0.1 (about a 10 day half-life). */
  readonly alpha?: number;
  readonly regressionWindowDays?: number;
  /** Horizon for the cone in weeks. Default 12. */
  readonly coneWeeks?: number;
}

const Z80 = 1.28;
const MAX_HORIZON_DAYS = 730;

function collapseByDay(entries: readonly WeightEntry[]): { dateKey: string; kg: number }[] {
  const by = new Map<string, number[]>();
  for (const e of entries) {
    if (!Number.isFinite(e.weightKg) || e.weightKg < 20 || e.weightKg > 400 || !e.dateKey) continue;
    by.set(e.dateKey, [...(by.get(e.dateKey) ?? []), e.weightKg]);
  }
  return [...by.entries()]
    .map(([dateKey, v]) => ({ dateKey, kg: mean(v) }))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export function computeTrendSeries(entries: readonly WeightEntry[], alpha = 0.1): TrendPoint[] {
  const days = collapseByDay(entries);
  const out: TrendPoint[] = [];
  let trend = 0;
  days.forEach((d, i) => {
    if (i === 0) trend = d.kg;
    else {
      const gap = Math.max(1, diffDateKeys(days[i - 1]!.dateKey, d.dateKey));
      const a = 1 - Math.pow(1 - alpha, gap);
      trend += a * (d.kg - trend);
    }
    out.push({ dateKey: d.dateKey, rawKg: round2(d.kg), trendKg: round2(trend) });
  });
  return out;
}

function suggestedRange(direction: 'loss' | 'gain', bodyKg: number): { min: number; max: number } {
  return direction === 'loss'
    ? { min: round2(bodyKg * 0.0025), max: round2(bodyKg * 0.0075) }
    : { min: round2(bodyKg * 0.001), max: round2(bodyKg * 0.0035) };
}

export function computeBodyTrend(params: BodyTrendParams): BodyTrendResult {
  const { entries, todayKey, alpha = 0.1, regressionWindowDays = 28, coneWeeks = 12 } = params;
  const goalKg = params.goalKg ?? null;
  const points = computeTrendSeries(entries, alpha);
  const empty = (status: BodyTrendStatus, message: string): BodyTrendResult => ({
    status, points, trendKg: points.length ? points[points.length - 1]!.trendKg : null, weeklyRateKg: null,
    weeklyRateStdErrKg: null, noiseKg: null, goalKg, remainingKg: null, arrival: null, cone: [], rateWarning: null,
    suggestedWeeklyRangeKg: null, stale: false, message,
  });

  if (points.length === 0) return empty('insufficient_data', 'Log your weight to see a trend.');
  const last = points[points.length - 1]!;
  const windowStart = addDaysToDateKey(last.dateKey, -regressionWindowDays);
  const win = points.filter((p) => p.dateKey >= windowStart);
  const span = win.length >= 2 ? diffDateKeys(win[0]!.dateKey, last.dateKey) : 0;
  if (win.length < 5 || span < 14) {
    return empty('insufficient_data', 'Log at least 5 weigh-ins over 2 weeks to project a window.');
  }

  const fit = linearFit(win.map((p) => ({ x: diffDateKeys(win[0]!.dateKey, p.dateKey), y: p.rawKg })));
  const slopeKgPerDay = fit.slope;
  const seKgPerDay = fit.slopeStdErr;
  const weeklyRateKg = round2(slopeKgPerDay * 7);
  const noiseKg = round2(stdDev(win.map((p) => p.rawKg - p.trendKg)));
  const stale = diffDateKeys(last.dateKey, todayKey) > 7;
  const trendNow = last.trendKg;
  const bw = trendNow;

  const rateWarning: RateWarning =
    weeklyRateKg < 0 && Math.abs(weeklyRateKg) / bw > 0.01 ? 'too_fast_loss' : weeklyRateKg > 0 && weeklyRateKg / bw > 0.005 ? 'fast_gain' : null;

  const base: Omit<BodyTrendResult, 'status' | 'arrival' | 'cone' | 'message' | 'remainingKg' | 'suggestedWeeklyRangeKg'> = {
    points, trendKg: trendNow, weeklyRateKg, weeklyRateStdErrKg: round2(seKgPerDay * 7), noiseKg, goalKg, rateWarning, stale,
  };

  if (goalKg === null) {
    return { ...base, status: 'on_track', remainingKg: null, arrival: null, cone: buildCone(last.dateKey, trendNow, slopeKgPerDay, seKgPerDay, noiseKg, coneWeeks), suggestedWeeklyRangeKg: null, message: 'Set a goal weight to see your arrival window.' };
  }

  const gap = goalKg - trendNow;
  const direction = gap < 0 ? 'loss' : 'gain';
  const suggested = suggestedRange(direction, bw);
  if (Math.abs(gap) <= 0.3) {
    return { ...base, status: 'reached', remainingKg: round1(gap), arrival: null, cone: [], suggestedWeeklyRangeKg: null, message: 'You are right at your goal weight.' };
  }

  const toward = direction === 'loss' ? -slopeKgPerDay : slopeKgPerDay; // kg/day moving toward the goal
  const cone = buildCone(last.dateKey, trendNow, slopeKgPerDay, seKgPerDay, noiseKg, coneWeeks);
  const common = { ...base, remainingKg: round1(gap), cone, suggestedWeeklyRangeKg: suggested };

  if (toward <= 0.003) {
    return { ...common, status: 'off_track', arrival: null, message: 'Your trend is moving away from (or flat to) your goal, so there is no arrival window yet.' };
  }

  const need = Math.abs(gap);
  const fastRate = toward + Z80 * seKgPerDay;
  const slowRate = toward - Z80 * seKgPerDay;
  const centerDays = need / toward;
  const earliestDays = need / fastRate;
  const latestDays = slowRate > 0.003 ? need / slowRate : null;

  if (centerDays > MAX_HORIZON_DAYS) {
    return { ...common, status: 'too_slow', arrival: null, message: 'At this pace the goal is over two years away.' };
  }

  const anchor = last.dateKey;
  const arrival = {
    earliestDateKey: addDaysToDateKey(anchor, Math.round(earliestDays)),
    latestDateKey: latestDays !== null && latestDays <= MAX_HORIZON_DAYS ? addDaysToDateKey(anchor, Math.round(latestDays)) : null,
    medianDateKey: addDaysToDateKey(anchor, Math.round(centerDays)),
  };
  const slow = toward * 7 < suggested.min;
  return {
    ...common,
    status: slow ? 'slow' : 'on_track',
    arrival,
    message: slow ? 'You are heading the right way, just slower than a typical healthy pace.' : 'On track. Treat the window as a range, not a promise.',
  };
}

function buildCone(
  anchorKey: string,
  trendNow: number,
  slopePerDay: number,
  slopeSePerDay: number,
  noiseKg: number,
  weeks: number
): ConePoint[] {
  const out: ConePoint[] = [];
  for (let w = 0; w <= weeks; w++) {
    const d = w * 7;
    const center = trendNow + slopePerDay * d;
    const sd = Math.sqrt(Math.pow(slopeSePerDay * d, 2) + Math.pow(noiseKg * 0.5, 2));
    out.push({ dateKey: addDaysToDateKey(anchorKey, d), centerKg: round2(center), lowKg: round2(center - Z80 * sd), highKg: round2(center + Z80 * sd) });
  }
  return out;
}
