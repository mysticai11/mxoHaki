/**
 * HAKI Native Motion Engine — Pure Worklet Math & Flat Numeric SharedValue Field
 *
 * Architectural Law:
 * - Zero per-frame JS object allocations on the UI thread.
 * - All ambient touch/scroll/sheet telemetry lives in flat numeric `SharedValue<number>`s
 *   so `RootTouchObserver`, `useScrollStringHandler`, `AmbientWaveCanvas`, and `PhysicsSheet`
 *   communicate strictly on the Reanimated UI worklet thread.
 * - Pure math helpers (`rubberBand`, `squashX`, `computeLoadMassFactor`, `projectVelocity`)
 *   are safe to execute in both Hermes UI worklets and Node unit tests.
 */

import React, { createContext, useContext, useMemo } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import {
  clampNumber,
  computeLoadMassFactor,
  projectVelocity,
  rubberBand,
  squashX,
} from './math';

export {
  clampNumber,
  computeLoadMassFactor,
  projectVelocity,
  rubberBand,
  squashX,
};

export interface MotionField {
  /** Last touch X in screen coordinates */
  readonly touchX: SharedValue<number>;
  /** Last touch Y in screen coordinates */
  readonly touchY: SharedValue<number>;
  /** Last horizontal touch velocity (dp/s) */
  readonly touchVx: SharedValue<number>;
  /** Last vertical touch velocity (dp/s) */
  readonly touchVy: SharedValue<number>;
  /** 1 while any pointer is touching the root canvas, 0 when lifted */
  readonly touchActive: SharedValue<number>;
  /** Current normalized kinetic energy [0..1] driving AmbientWaveCanvas */
  readonly impulseEnergy: SharedValue<number>;
  /** Monotonic wake counter incremented whenever energy is injected (wakes thermal sleep) */
  readonly wakeToken: SharedValue<number>;
  /** Normalized scroll impulse [-1..1] injected by useScrollStringHandler */
  readonly scrollImpulse: SharedValue<number>;
  /** Root-portal bottom sheet openness [0..1] driving Layer 10 viewport Z-recession */
  readonly sheetProgress: SharedValue<number>;
}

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

const MotionFieldContext = createContext<MotionField | null>(null);

export interface MotionFieldProviderProps {
  readonly children: React.ReactNode;
}

export function MotionFieldProvider({
  children,
}: MotionFieldProviderProps): React.ReactElement {
  const touchX = useSharedValue(180);
  const touchY = useSharedValue(320);
  const touchVx = useSharedValue(0);
  const touchVy = useSharedValue(0);
  const touchActive = useSharedValue(0);
  const impulseEnergy = useSharedValue(0);
  const wakeToken = useSharedValue(0);
  const scrollImpulse = useSharedValue(0);
  const sheetProgress = useSharedValue(0);

  const field = useMemo<MotionField>(
    () => ({
      touchX,
      touchY,
      touchVx,
      touchVy,
      touchActive,
      impulseEnergy,
      wakeToken,
      scrollImpulse,
      sheetProgress,
    }),
    [
      touchX,
      touchY,
      touchVx,
      touchVy,
      touchActive,
      impulseEnergy,
      wakeToken,
      scrollImpulse,
      sheetProgress,
    ]
  );

  return React.createElement(MotionFieldContext.Provider, { value: field }, children);
}

export function useMotionField(): MotionField {
  const ctx = useContext(MotionFieldContext);
  if (!ctx) {
    throw new Error('useMotionField() must be called inside <MotionFieldProvider>.');
  }
  return ctx;
}
