import { formatBodyweight, formatDateShort, kgToUnit } from '../formatters';
import type { MeasurementEntry, WeightEntry, WeightUnit } from '../types';

export type BodyMeasurementSiteKey =
  | 'waistCm'
  | 'chestCm'
  | 'shouldersCm'
  | 'armsCm'
  | 'thighsCm'
  | 'calvesCm'
  | 'neckCm'
  | 'bodyFatPct';

export interface BodySiteSpec {
  readonly key: BodyMeasurementSiteKey;
  readonly label: string;
  readonly unitLabel: 'cm' | '%';
  readonly defaultVal: number;
  readonly min: number;
  readonly max: number;
  readonly isBilateral?: boolean;
}

export const BODY_MEASUREMENT_SITES: readonly BodySiteSpec[] = [
  { key: 'waistCm', label: 'Waist', unitLabel: 'cm', defaultVal: 80.0, min: 40, max: 180 },
  { key: 'chestCm', label: 'Chest', unitLabel: 'cm', defaultVal: 100.0, min: 55, max: 180 },
  { key: 'shouldersCm', label: 'Shoulders', unitLabel: 'cm', defaultVal: 118.0, min: 70, max: 200 },
  { key: 'armsCm', label: 'Arms', unitLabel: 'cm', defaultVal: 36.0, min: 18, max: 70, isBilateral: true },
  { key: 'thighsCm', label: 'Thighs', unitLabel: 'cm', defaultVal: 58.0, min: 30, max: 110, isBilateral: true },
  { key: 'calvesCm', label: 'Calves', unitLabel: 'cm', defaultVal: 37.0, min: 20, max: 70, isBilateral: true },
  { key: 'neckCm', label: 'Neck', unitLabel: 'cm', defaultVal: 38.0, min: 22, max: 65 },
  { key: 'bodyFatPct', label: 'Body Fat', unitLabel: '%', defaultVal: 15.0, min: 3, max: 55 },
];

export interface BodySiteLoggedRow {
  readonly entry: MeasurementEntry;
  readonly val: number;
}

export interface BodySiteSummary {
  readonly spec: BodySiteSpec;
  readonly entries: readonly BodySiteLoggedRow[];
  readonly latest: BodySiteLoggedRow | null;
  readonly delta: number | null;
}

export function selectBodySiteSummaries(
  measurements: readonly MeasurementEntry[]
): BodySiteSummary[] {
  return BODY_MEASUREMENT_SITES.map((spec) => {
    const entries = measurements
      .map((entry) => ({ entry, val: entry[spec.key] ?? null }))
      .filter(
        (row): row is BodySiteLoggedRow =>
          row.val !== null && Number.isFinite(row.val) && row.val > 0
      );
    const latest = entries[0] ?? null;
    const previous = entries[1] ?? null;
    const delta = latest && previous ? latest.val - previous.val : null;
    return {
      spec,
      entries,
      latest,
      delta,
    };
  });
}

export interface WeightSparklineSeriesPoint {
  readonly dateKey: string;
  readonly value: number;
  readonly formattedValue: string;
  readonly formattedDate: string;
}

export function selectRecentWeightSeries(
  weights: readonly WeightEntry[],
  unit: WeightUnit,
  limit = 14
): WeightSparklineSeriesPoint[] {
  if (weights.length < 2) return [];
  return weights
    .slice()
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .slice(-Math.max(2, limit))
    .map((entry) => ({
      dateKey: entry.dateKey,
      value: kgToUnit(entry.weightKg, unit),
      formattedValue: formatBodyweight(entry.weightKg, unit),
      formattedDate: formatDateShort(entry.dateKey),
    }));
}
