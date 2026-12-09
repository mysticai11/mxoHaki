import { KG_TO_LB } from '../../domain/formatters';
import type { WeightUnit } from '../../domain/types';

export { KG_TO_LB };

/**
 * Strict singular/plural grammar formatter (never produces "1 sessions" or "1 sets").
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Consistent 1-decimal bodyweight display ("72.0 kg" or "158.7 lb").
 */
export function formatBodyweightOneDecimal(kg: number | null | undefined, unit: WeightUnit): string {
  if (kg == null || !Number.isFinite(kg)) return '—';
  if (unit === 'lb') {
    return `${(kg * KG_TO_LB).toFixed(1)}\u00A0lb`;
  }
  return `${kg.toFixed(1)}\u00A0kg`;
}

/**
 * Display-unit load value rounded cleanly to avoid float drift in lb mode.
 */
export function kgToDisplayLoad(kg: number, unit: WeightUnit): number {
  if (unit === 'lb') {
    return Math.round(kg * KG_TO_LB * 2) / 2;
  }
  return Math.round(kg * 4) / 4;
}

/**
 * Pure fuzz-proof numeric parser:
 * - Normalizes European comma decimals ("72,5" -> "72.5")
 * - Rejects empty strings, non-numeric text ("abc", emojis), NaN, Infinity
 * - Clamps to [min, max] and rounds to specified decimal places
 */
export function parseSanitizedNumber(
  raw: string,
  options: {
    readonly min: number;
    readonly max: number;
    readonly decimals?: number;
  },
): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;
  // Require strict finite decimal syntax (optional leading sign, digits, optional single dot)
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  const clamped = Math.max(options.min, Math.min(options.max, parsed));
  const decimals = options.decimals ?? 1;
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

/**
 * Convert an exact display-unit value back to canonical kg for domain storage.
 */
export function displayLoadToKg(displayVal: number, unit: WeightUnit): number {
  if (!Number.isFinite(displayVal)) return 0;
  const maxDisplay = unit === 'lb' ? 2200 : 1000;
  const clamped = Math.max(0, Math.min(maxDisplay, displayVal));
  if (unit === 'lb') {
    return Math.round((clamped / KG_TO_LB) * 10000) / 10000;
  }
  return Math.round(clamped * 10000) / 10000;
}

/**
 * Exact display-unit stepping (defaults to 2.5 kg / 5 lb, or user's configured step)
 * preserving 0.5 lb micro-plates cleanly without float drift.
 */
export function stepLoadInDisplayUnit(
  currentKg: number,
  deltaSteps: number,
  unit: WeightUnit,
  customStep?: number
): number {
  const safeKg = Number.isFinite(currentKg) ? Math.max(0, currentKg) : 0;
  const stepSize =
    typeof customStep === 'number' && Number.isFinite(customStep) && customStep > 0
      ? customStep
      : unit === 'lb'
        ? 5
        : 2.5;
  const maxDisplay = unit === 'lb' ? 2200 : 1000;
  const currentDisplay =
    unit === 'lb'
      ? Math.round(safeKg * KG_TO_LB * 4) / 4
      : Math.round(safeKg * 4) / 4;
  const nextDisplay = Math.max(
    0,
    Math.min(maxDisplay, Math.round((currentDisplay + deltaSteps * stepSize) * 4) / 4)
  );
  return displayLoadToKg(nextDisplay, unit);
}

/**
 * Inline load string locked together with a non-breaking space so "80 kg" or "62.5 lb" never breaks across lines.
 */
export function formatInlineLoad(kg: number, unit: WeightUnit): string {
  if (!Number.isFinite(kg)) return '—';
  if (unit === 'lb') {
    const lbs = Math.round(kg * KG_TO_LB * 4) / 4;
    const str = lbs.toFixed(2).replace(/\.?0+$/, '');
    return `${str}\u00A0lb`;
  }
  const rounded = Math.round(kg * 100) / 100;
  const str = rounded.toFixed(2).replace(/\.?0+$/, '');
  return `${str}\u00A0kg`;
}

/**
 * Format tonnage with non-breaking space so units never wrap onto orphan lines.
 */
export function formatInlineTonnage(volumeKg: number, unit: WeightUnit): string {
  const value = unit === 'lb' ? Math.round(volumeKg * KG_TO_LB) : Math.round(volumeKg);
  return `${value.toLocaleString()}\u00A0${unit}`;
}

export function formatClockMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
