/** Canonical integer unit / quarter-kg load snapping & display-unit stepping (zero float drift per B1, B15). */

import { kgToUnit, unitToKg } from '../formatters';
import type { ExerciseDefinition, WeightUnit, WorkoutExercise, WorkoutSet } from '../types';

const SCALE = 4;
const HUNDREDTHS = 100;
const TENTHS = 10;

export function toQuarterUnits(kg: number): number {
  return Math.round(kg * SCALE);
}
export function fromQuarterUnits(units: number): number {
  return units / SCALE;
}

export type SnapDirection = 'nearest' | 'down' | 'up';

/**
 * Snaps `kg` to a multiple of `stepKg`.
 * - In `'kg'` (or omitted): exact quarter-kg (`>= 0.25 kg`) integer arithmetic.
 * - In `'lb'`: snaps cleanly in the user's `lb` display unit (`0.25 lb` grid) with float-noise
 *   tolerance (`1e-3`) so `+5 lb` from `220 lb` never overshoots to `226` or `230` (`B1`, `B15`).
 */
export function snapToStepKg(
  kg: number,
  stepKg: number,
  direction: SnapDirection = 'nearest',
  unit: WeightUnit = 'kg'
): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  if (unit === 'lb') {
    const stepLb = Math.max(
      0.25,
      Math.round(kgToUnit(Number.isFinite(stepKg) && stepKg > 0 ? stepKg : unitToKg(5, 'lb'), 'lb') * SCALE) /
        SCALE
    );
    const valLb = kgToUnit(kg, 'lb');
    const q = valLb / stepLb;
    const snappedLb =
      direction === 'down'
        ? Math.floor(q + 1e-3)
        : direction === 'up'
          ? Math.ceil(q - 1e-3)
          : Math.round(q);
    return Math.max(0, unitToKg(snappedLb * stepLb, 'lb'));
  }
  const stepUnits = Math.max(1, toQuarterUnits(Number.isFinite(stepKg) && stepKg > 0 ? stepKg : 2.5));
  const units = toQuarterUnits(kg);
  const q = units / stepUnits;
  const snapped =
    direction === 'down' ? Math.floor(q + 1e-3) : direction === 'up' ? Math.ceil(q - 1e-3) : Math.round(q);
  return fromQuarterUnits(Math.max(0, snapped) * stepUnits);
}

/**
 * Steps load cleanly using integer hundredths in the active display unit (`lb` or `kg`),
 * preventing cumulative roundtrip drift (`220 lb + 5 lb === 225 lb`, `B15`).
 */
export function stepLoadInDisplayUnit(params: {
  readonly currentKg: number | null;
  readonly direction: -1 | 1;
  readonly stepKg: number;
  readonly unit: WeightUnit;
  readonly maxKg?: number;
}): { readonly nextKg: number; readonly clamped: boolean } {
  const { currentKg, direction, stepKg, unit, maxKg = 600 } = params;
  const safeBaseKg = currentKg !== null && Number.isFinite(currentKg) && currentKg >= 0 ? currentKg : 0;

  if (unit === 'lb') {
    const rawStepLb = kgToUnit(Number.isFinite(stepKg) && stepKg > 0 ? stepKg : unitToKg(5, 'lb'), 'lb');
    const stepCents = Math.max(25, Math.round(rawStepLb * HUNDREDTHS / 25) * 25);
    const currentCents = Math.round(kgToUnit(safeBaseKg, 'lb') * HUNDREDTHS);
    const alignedCents = Math.round(currentCents / stepCents) * stepCents;
    const rawNextCents =
      direction > 0 && alignedCents > currentCents
        ? alignedCents
        : direction < 0 && alignedCents < currentCents
          ? alignedCents
          : alignedCents + direction * stepCents;
    const maxCents = Math.round(kgToUnit(maxKg, 'lb') * HUNDREDTHS);
    const clampedCents = Math.max(0, Math.min(maxCents, rawNextCents));
    return {
      nextKg: unitToKg(clampedCents / HUNDREDTHS, 'lb'),
      clamped: clampedCents === currentCents || clampedCents === 0 || clampedCents === maxCents,
    };
  }

  const safeStepKg = Number.isFinite(stepKg) && stepKg > 0 ? stepKg : 2.5;
  const stepCents = Math.max(25, Math.round(safeStepKg * HUNDREDTHS));
  const currentCents = Math.round(safeBaseKg * HUNDREDTHS);
  const alignedCents = Math.round(currentCents / stepCents) * stepCents;
  const rawNextCents =
    direction > 0 && alignedCents > currentCents
      ? alignedCents
      : direction < 0 && alignedCents < currentCents
        ? alignedCents
        : alignedCents + direction * stepCents;
  const maxCents = Math.round(maxKg * HUNDREDTHS);
  const clampedCents = Math.max(0, Math.min(maxCents, rawNextCents));
  return {
    nextKg: clampedCents / HUNDREDTHS,
    clamped: clampedCents === currentCents || clampedCents === 0 || clampedCents === maxCents,
  };
}

/**
 * Steps body weight in tenths of the active display unit (`0.1 kg` or `0.2 lb`) with integer math (`B14`, `B15`).
 */
export function stepBodyweightInDisplayUnit(params: {
  readonly currentKg: number;
  readonly direction: -1 | 1;
  readonly unit: WeightUnit;
  readonly minKg?: number;
  readonly maxKg?: number;
}): { readonly nextKg: number; readonly clamped: boolean } {
  const { currentKg, direction, unit, minKg = 25, maxKg = 300 } = params;
  const safeBase = Number.isFinite(currentKg) ? currentKg : 72;

  if (unit === 'lb') {
    const curTenths = Math.round(kgToUnit(safeBase, 'lb') * TENTHS);
    const minTenths = Math.round(kgToUnit(minKg, 'lb') * TENTHS);
    const maxTenths = Math.round(kgToUnit(maxKg, 'lb') * TENTHS);
    const nextTenths = Math.max(minTenths, Math.min(maxTenths, curTenths + direction * 2));
    return {
      nextKg: unitToKg(nextTenths / TENTHS, 'lb'),
      clamped: nextTenths === minTenths || nextTenths === maxTenths,
    };
  }

  const curTenths = Math.round(safeBase * TENTHS);
  const minTenths = Math.round(minKg * TENTHS);
  const maxTenths = Math.round(maxKg * TENTHS);
  const nextTenths = Math.max(minTenths, Math.min(maxTenths, curTenths + direction));
  return {
    nextKg: nextTenths / TENTHS,
    clamped: nextTenths === minTenths || nextTenths === maxTenths,
  };
}

/**
 * Resolves initial Logger load cleanly (`B6`):
 * - Bodyweight exercises use last added load or `0` (displayed as `BW`).
 * - Weighted / machine / cable / barbell exercises use last logged working load, or `null` (`"—"`)
 *   so non-bodyweight exercises NEVER silently start at `BW`.
 */
export function defaultLoad(
  exercise: Pick<ExerciseDefinition | WorkoutExercise, 'bodyweight'>,
  lastSet?: Pick<WorkoutSet, 'weightKg'> | null
): number | null {
  const prevKg = lastSet?.weightKg ?? null;
  if (exercise.bodyweight) {
    return prevKg !== null && Number.isFinite(prevKg) && prevKg > 0 ? prevKg : 0;
  }
  return prevKg !== null && Number.isFinite(prevKg) && prevKg > 0 ? prevKg : null;
}
