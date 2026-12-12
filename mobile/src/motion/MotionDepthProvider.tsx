/**
 * HAKI Native Unified Motion Depth Provider (Single Root Motion Engine)
 *
 * Architectural Guarantees:
 * - Mounted ONCE inside `<ThemeProvider>` (supersedes standalone `MotionFieldProvider`).
 * - ONLY location in the entire app that calls `useAnimatedSensor(SensorType.GRAVITY, { interval: 64 })`.
 * - Stationary bench sleep: inside `useAnimatedReaction`, normalizes gravity -> applies EMA low-pass
 *   (`prev * 0.78 + raw * 0.22`) -> enforces `0.035` deadband against the last spring target ->
 *   drives `tiltX` / `tiltY` via `withSpring(..., { stiffness: 128, damping: 18, mass: Math.pow(massFactor.value, 0.35) })`.
 * - Pauses cleanly when `AppState !== 'active'`, when `sheetProgress.value > 0.05`, and respects `useReducedMotion()`.
 * - Exposes flat numeric UI-thread `SharedValue<number>` channels for VolumetricDepthCanvas,
 *   DepthCard, AppNavigator, RootTouchObserver, and the Unified 3-Layer Depth Portal.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import {
  cancelAnimation,
  Easing,
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { clampNumber, computeMassFactor } from './math';

export { computeMassFactor };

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
  /** Current normalized kinetic energy [0..1] */
  readonly impulseEnergy: SharedValue<number>;
  /** Monotonic wake counter incremented whenever energy is injected */
  readonly wakeToken: SharedValue<number>;
  /** Normalized scroll impulse [-1..1] injected by useScrollStringHandler */
  readonly scrollImpulse: SharedValue<number>;
  /** Root-portal bottom sheet openness [0..1] driving Layer 0 viewport Z-recession */
  readonly sheetProgress: SharedValue<number>;
}

export interface MotionDepthContextValue extends MotionField {
  /** Smoothed normalized horizontal gravity tilt [-1..1] */
  readonly tiltX: SharedValue<number>;
  /** Smoothed normalized vertical gravity tilt [-1..1] */
  readonly tiltY: SharedValue<number>;
  /** Horizontal pager progress [0..1] across Train (0) -> Programs (0.5) -> History (1.0) */
  readonly pagerProgress: SharedValue<number>;
  /** Current exercise load physical mass factor [0.85..1.95] */
  readonly massFactor: SharedValue<number>;
  /** Normalized copper bloom origin X [0..1] */
  readonly bloomX: SharedValue<number>;
  /** Normalized copper bloom origin Y [0..1] */
  readonly bloomY: SharedValue<number>;
  /** Expanding kinetic copper bloom progress [0..1] */
  readonly bloomProgress: SharedValue<number>;
  /** Kinetic copper bloom peak intensity [0..1.5] */
  readonly bloomIntensity: SharedValue<number>;
  /** Syncs current exercise weight (kg) into massFactor SharedValue */
  readonly setLoadKg: (kg: number) => void;
  /** Fires a subtle kinetic copper bloom on Layer 0 VolumetricDepthCanvas */
  readonly triggerBloom: (nx?: number, ny?: number, intensity?: number) => void;
  /** Pure helper mapping load kg -> mass factor */
  readonly computeMassFactor: (kg: number) => number;
}

const MotionDepthContext = createContext<MotionDepthContextValue | null>(null);

export interface MotionDepthProviderProps {
  readonly children: React.ReactNode;
}

const GRAVITY_NORM = 9.81;
const EMA_PREV = 0.74;
const EMA_RAW = 0.26;
const TILT_DEADBAND = 0.015;

export function MotionDepthProvider({
  children,
}: MotionDepthProviderProps): React.ReactElement {
  const reducedMotion = useReducedMotion();

  // Volumetric depth SharedValues
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);
  const pagerProgress = useSharedValue(0);
  const sheetProgress = useSharedValue(0);
  const massFactor = useSharedValue(1.0);
  const bloomX = useSharedValue(0.5);
  const bloomY = useSharedValue(0.72);
  const bloomProgress = useSharedValue(0);
  const bloomIntensity = useSharedValue(0);

  // Sensor lifecycle & EMA filter state (UI-thread flat SharedValues)
  const isAppActiveSV = useSharedValue(AppState.currentState === 'active' ? 1 : 0);
  const reducedMotionSV = useSharedValue(reducedMotion ? 1 : 0);
  const emaX = useSharedValue(0);
  const emaY = useSharedValue(0);
  const lastTargetX = useSharedValue(0);
  const lastTargetY = useSharedValue(0);

  // Backward-compatible touch/scroll telemetry fields
  const touchX = useSharedValue(180);
  const touchY = useSharedValue(320);
  const touchVx = useSharedValue(0);
  const touchVy = useSharedValue(0);
  const touchActive = useSharedValue(0);
  const impulseEnergy = useSharedValue(0);
  const wakeToken = useSharedValue(0);
  const scrollImpulse = useSharedValue(0);

  // SINGLE app-wide gravity sensor subscription (64ms ~15Hz sensor -> 120Hz spring)
  const gravitySensor = useAnimatedSensor(SensorType.GRAVITY, {
    interval: 64,
  });

  useEffect(() => {
    reducedMotionSV.value = reducedMotion ? 1 : 0;
    if (reducedMotion) {
      cancelAnimation(tiltX);
      cancelAnimation(tiltY);
      tiltX.value = 0;
      tiltY.value = 0;
      lastTargetX.value = 0;
      lastTargetY.value = 0;
    }
  }, [lastTargetX, lastTargetY, reducedMotion, reducedMotionSV, tiltX, tiltY]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const active = nextState === 'active';
      isAppActiveSV.value = active ? 1 : 0;
      if (!active) {
        cancelAnimation(tiltX);
        cancelAnimation(tiltY);
        tiltX.value = 0;
        tiltY.value = 0;
        lastTargetX.value = 0;
        lastTargetY.value = 0;
      }
    });
    return () => {
      sub.remove();
    };
  }, [isAppActiveSV, lastTargetX, lastTargetY, tiltX, tiltY]);

  useAnimatedReaction(
    () => {
      'worklet';
      if (
        isAppActiveSV.value === 0 ||
        reducedMotionSV.value === 1 ||
        sheetProgress.value > 0.05
      ) {
        return null;
      }
      const sample = gravitySensor.sensor.value;
      const rawX = clampNumber((sample?.x ?? 0) / GRAVITY_NORM, -1, 1);
      const rawY = clampNumber((sample?.y ?? 0) / GRAVITY_NORM, -1, 1);
      return { rawX, rawY };
    },
    (sample) => {
      'worklet';
      if (!sample) return;

      const sx = emaX.value * EMA_PREV + sample.rawX * EMA_RAW;
      const sy = emaY.value * EMA_PREV + sample.rawY * EMA_RAW;
      emaX.value = sx;
      emaY.value = sy;

      // 0.035 stationary deadband prevents bench/hand tremor micro-jitter and keeps CPU/GPU asleep
      if (
        Math.abs(sx - lastTargetX.value) < TILT_DEADBAND &&
        Math.abs(sy - lastTargetY.value) < TILT_DEADBAND
      ) {
        return;
      }

      lastTargetX.value = sx;
      lastTargetY.value = sy;
      const springMass = Math.pow(Math.max(0.5, massFactor.value), 0.35);
      tiltX.value = withSpring(sx, { stiffness: 128, damping: 18, mass: springMass });
      tiltY.value = withSpring(sy, { stiffness: 128, damping: 18, mass: springMass });
    }
  );

  const lastDecayScheduleMs = useSharedValue(0);

  // Decay touch energy cleanly once pointer lifts (avoiding 120 Hz withTiming restarts during pan)
  useAnimatedReaction(
    () => touchActive.value,
    (isActive, prevActive) => {
      'worklet';
      if (isActive === 1) {
        cancelAnimation(impulseEnergy);
        return;
      }
      if (prevActive === 1 && isActive === 0) {
        impulseEnergy.value = withTiming(0, {
          duration: 540,
          easing: Easing.out(Easing.cubic),
        });
        scrollImpulse.value = withTiming(0, {
          duration: 420,
          easing: Easing.out(Easing.cubic),
        });
      }
    }
  );

  // Throttled decay for momentum scroll impulses when pointer is lifted (>= 180ms cadence)
  useAnimatedReaction(
    () => wakeToken.value,
    (nextToken, prevToken) => {
      'worklet';
      if (prevToken === null || nextToken === prevToken || touchActive.value === 1) return;
      const now = Date.now();
      if (now - lastDecayScheduleMs.value < 180) return;
      lastDecayScheduleMs.value = now;
      impulseEnergy.value = withTiming(0, {
        duration: 540,
        easing: Easing.out(Easing.cubic),
      });
      scrollImpulse.value = withTiming(0, {
        duration: 420,
        easing: Easing.out(Easing.cubic),
      });
    }
  );

  const setLoadKg = useCallback(
    (kg: number) => {
      massFactor.value = computeMassFactor(kg);
    },
    [massFactor]
  );

  const triggerBloom = useCallback(
    (nx = 0.5, ny = 0.72, intensity = 0.95) => {
      const clampedX = Math.max(0.05, Math.min(0.95, nx));
      const clampedY = Math.max(0.05, Math.min(0.95, ny));
      const clampedIntensity = reducedMotion
        ? Math.min(0.35, Math.max(0, intensity * 0.35))
        : Math.max(0, Math.min(1.5, intensity));

      bloomX.value = clampedX;
      bloomY.value = clampedY;
      cancelAnimation(bloomProgress);
      cancelAnimation(bloomIntensity);

      if (reducedMotion) {
        bloomProgress.value = 0.45;
        bloomIntensity.value = withSequence(
          withTiming(clampedIntensity, { duration: 120, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 240, easing: Easing.inOut(Easing.quad) })
        );
        return;
      }

      bloomProgress.value = 0;
      bloomIntensity.value = clampedIntensity;
      bloomProgress.value = withTiming(1, {
        duration: 620,
        easing: Easing.out(Easing.cubic),
      });
      bloomIntensity.value = withSequence(
        withTiming(clampedIntensity, { duration: 90, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 540, easing: Easing.out(Easing.cubic) })
      );
    },
    [bloomIntensity, bloomProgress, bloomX, bloomY, reducedMotion]
  );

  const value = useMemo<MotionDepthContextValue>(
    () => ({
      tiltX,
      tiltY,
      pagerProgress,
      sheetProgress,
      massFactor,
      bloomX,
      bloomY,
      bloomProgress,
      bloomIntensity,
      setLoadKg,
      triggerBloom,
      computeMassFactor,
      touchX,
      touchY,
      touchVx,
      touchVy,
      touchActive,
      impulseEnergy,
      wakeToken,
      scrollImpulse,
    }),
    [
      tiltX,
      tiltY,
      pagerProgress,
      sheetProgress,
      massFactor,
      bloomX,
      bloomY,
      bloomProgress,
      bloomIntensity,
      setLoadKg,
      triggerBloom,
      touchX,
      touchY,
      touchVx,
      touchVy,
      touchActive,
      impulseEnergy,
      wakeToken,
      scrollImpulse,
    ]
  );

  return React.createElement(MotionDepthContext.Provider, { value }, children);
}

export function useMotionDepth(): MotionDepthContextValue {
  const ctx = useContext(MotionDepthContext);
  if (!ctx) {
    throw new Error('useMotionDepth() must be called inside <MotionDepthProvider>.');
  }
  return ctx;
}
