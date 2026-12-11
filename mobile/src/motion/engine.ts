/**
 * HAKI Native Motion Engine — Pure Worklet Math & Unified MotionDepth Compatibility Layer
 *
 * Architectural Law:
 * - Zero per-frame JS object allocations on the UI thread.
 * - `MotionDepthProvider` is the SINGLE root motion provider; `MotionFieldProvider` and
 *   `useMotionField` are clean aliases backed by `MotionDepthProvider` so there is never a
 *   duplicate motion context or duplicate sensor subscription.
 */

import {
  clampNumber,
  computeLoadMassFactor,
  computeMassFactor,
  projectVelocity,
  rubberBand,
  squashX,
} from './math';
import {
  MotionDepthProvider,
  useMotionDepth,
  type MotionDepthContextValue,
  type MotionDepthProviderProps,
  type MotionField,
} from './MotionDepthProvider';

export {
  MotionDepthProvider,
  clampNumber,
  computeLoadMassFactor,
  computeMassFactor,
  projectVelocity,
  rubberBand,
  squashX,
  useMotionDepth,
  type MotionDepthContextValue,
  type MotionDepthProviderProps,
  type MotionField,
};

/** Backward-compatible alias for the single unified MotionDepthProvider. */
export const MotionFieldProvider = MotionDepthProvider;
export type MotionFieldProviderProps = MotionDepthProviderProps;

/**
 * UI-thread worklet helper to inject touch wave energy without JS bridge overhead.
 */
export function injectTouchImpulseWorklet(
  field: MotionField,
  x: number,
  y: number,
  vx: number,
  vy: number,
  energyBoost: number
): void {
  'worklet';
  field.touchX.value = x;
  field.touchY.value = y;
  field.touchVx.value = vx;
  field.touchVy.value = vy;
  const nextEnergy = Math.min(1, Math.max(field.impulseEnergy.value, energyBoost));
  field.impulseEnergy.value = nextEnergy;
  field.wakeToken.value = field.wakeToken.value + 1;
}

/**
 * UI-thread worklet helper to inject vertical scroll string deflection.
 */
export function injectScrollImpulseWorklet(
  field: MotionField,
  deltaY: number,
  viewportMidX: number,
  viewportMidY: number
): void {
  'worklet';
  const clamped = clampNumber(deltaY / 28, -1, 1);
  if (Math.abs(clamped) < 0.04) return;
  field.scrollImpulse.value = clamped;
  field.touchX.value = viewportMidX;
  field.touchY.value = viewportMidY;
  field.impulseEnergy.value = Math.min(
    1,
    Math.max(field.impulseEnergy.value, Math.min(0.68, Math.abs(clamped) * 0.65))
  );
  field.wakeToken.value = field.wakeToken.value + 1;
}

export function useMotionField(): MotionDepthContextValue {
  return useMotionDepth();
}
