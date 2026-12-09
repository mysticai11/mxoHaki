/**
 * HAKI 2026 Vernier Ruler Domain Math (Pure TypeScript — 100% unit-tested)
 *
 * Calibrated for both:
 * - Bodyweight hardware dial (`0.1` step, `1.0` major ticks, `0.5` mid ticks)
 * - Session duration hardware dial (`1 min` step, `5 min` major ticks, `1 min` minor ticks)
 */

export type VernierTickKind = 'major' | 'mid' | 'minor';

export interface VernierSpec {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly majorEvery: number;
  readonly midEvery?: number;
  readonly pxPerStep: number;
}

export function clampVernierValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Snaps a raw numeric value onto the exact step grid without floating-point drift
 * (e.g., `72.40000000000001 -> 72.4`).
 */
export function snapVernierValue(
  value: number,
  min: number,
  max: number,
  step: number
): number {
  const safeStep = step > 0 ? step : 1;
  const clamped = clampVernierValue(value, min, max);
  const steps = Math.round((clamped - min) / safeStep);
  const snapped = min + steps * safeStep;
  const precision = safeStep < 1 ? Math.ceil(-Math.log10(safeStep)) + 1 : 0;
  const factor = Math.pow(10, precision);
  return clampVernierValue(Math.round(snapped * factor) / factor, min, max);
}

/**
 * Converts a horizontal drag delta (in dp, where dragging LEFT increases value like a
 * physical vernier scale sliding past a fixed center needle) into a snapped value.
 */
export function vernierOffsetToValue(
  startValue: number,
  translationX: number,
  spec: Pick<VernierSpec, 'min' | 'max' | 'step' | 'pxPerStep'>
): number {
  const px = spec.pxPerStep > 0 ? spec.pxPerStep : 12;
  const deltaSteps = -translationX / px;
  const raw = startValue + deltaSteps * spec.step;
  return snapVernierValue(raw, spec.min, spec.max, spec.step);
}

/**
 * Converts a value into the ruler's step index relative to `min`.
 */
export function valueToVernierStepIndex(
  value: number,
  min: number,
  step: number
): number {
  const safeStep = step > 0 ? step : 1;
  return Math.round((value - min) / safeStep);
}

/**
 * Converts a value into horizontal pixel offset relative to `min`.
 */
export function valueToVernierOffset(
  value: number,
  spec: Pick<VernierSpec, 'min' | 'max' | 'step' | 'pxPerStep'>
): number {
  const clamped = clampVernierValue(value, spec.min, spec.max);
  return ((clamped - spec.min) / spec.step) * spec.pxPerStep;
}

/**
 * Classifies a step index relative to `min` as `major`, `mid`, or `minor`.
 */
export function getVernierTickKind(
  stepIndex: number,
  majorEvery: number,
  midEvery?: number
): VernierTickKind {
  const safeMajor = Math.max(1, Math.round(majorEvery));
  const modMajor = ((stepIndex % safeMajor) + safeMajor) % safeMajor;
  if (modMajor === 0) return 'major';
  if (midEvery && midEvery > 0) {
    const safeMid = Math.max(1, Math.round(midEvery));
    const modMid = ((stepIndex % safeMid) + safeMid) % safeMid;
    if (modMid === 0) return 'mid';
  }
  return 'minor';
}
