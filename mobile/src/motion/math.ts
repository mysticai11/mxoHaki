/**
 * HAKI Native Motion Pure Worklet Math Helpers (Zero React Native Runtime Dependency)
 *
 * Safe to execute both inside Reanimated v4 UI worklets on Hermes and inside pure
 * Node `tsx` verification suites.
 */

/**
 * Hyperbolic rubber-band resistance for overscrolling past hard physical boundaries.
 * Smoothly approaches `limit` without abrupt hard clamping.
 */
export function rubberBand(overscroll: number, limit: number, stiffness = 0.55): number {
  'worklet';
  if (limit <= 0 || overscroll === 0) return 0;
  const sign = overscroll < 0 ? -1 : 1;
  const abs = Math.abs(overscroll);
  const damped = (abs * stiffness * limit) / (limit + abs * stiffness);
  return sign * damped;
}

/**
 * Volume-preserving horizontal squash companion for vertical compression (`scaleY`).
 */
export function squashX(scaleY: number, intensity = 0.45): number {
  'worklet';
  if (scaleY <= 0.1) return 1;
  const delta = 1 - scaleY;
  return 1 + delta * intensity;
}

/**
 * Computes load-weighted tactile mass factor for `FlywheelStepper` (heavier loads
 * feel perceptibly denser under the thumb while light loads spin crisply).
 */
export function computeLoadMassFactor(value: number, maxReference = 220): number {
  'worklet';
  if (!Number.isFinite(value) || value <= 0) return 1;
  const ratio = Math.min(1, Math.max(0, value / Math.max(1, maxReference)));
  return 1 + ratio * 0.42;
}

/**
 * Pure Node-safe and UI-worklet-safe mass factor mapping exercise load (kg) to physical
 * spring inertia (`[0.85 .. 1.95]`). Lighter loads feel crisp; heavy iron feels denser.
 */
export function computeMassFactor(kg: number): number {
  'worklet';
  if (!Number.isFinite(kg) || kg <= 0) return 0.85;
  const normalized = Math.min(1, Math.max(0, kg / 220));
  return Math.round((0.85 + normalized * 1.1) * 1000) / 1000;
}

/**
 * Projects a coordinate forward using gesture velocity (dp/sec) and a lookahead horizon.
 */
export function projectVelocity(
  position: number,
  velocityPerSec: number,
  horizonSec: number
): number {
  'worklet';
  return position + velocityPerSec * horizonSec;
}

export function clampNumber(value: number, min: number, max: number): number {
  'worklet';
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Pure Layer-0 pause gate: freezes dynamic shader/sensor ticks when app is backgrounded,
 * a modal bottom sheet covers the viewport (`sheetProgress > 0.05`), or OS Reduce Motion is on.
 */
export function shouldPauseLayer0Ticks(
  isAppActive: boolean,
  sheetProgress: number,
  reducedMotion: boolean
): boolean {
  'worklet';
  return !isAppActive || reducedMotion || sheetProgress > 0.05;
}

/**
 * Pure Layer-0 wake/decay invariant:
 * - While a finger is touching (`touchActive === 1`), hold wake at `1` without restarting decay timers.
 * - On touch release (`touchActive === 0`), schedule a single decay back to `0`.
 */
export function resolveLayer0WakeTarget(
  touchActive: number,
  paused: boolean
): { readonly holdWake: boolean; readonly shouldStartDecay: boolean } {
  'worklet';
  if (paused) {
    return { holdWake: false, shouldStartDecay: false };
  }
  if (touchActive > 0.5) {
    return { holdWake: true, shouldStartDecay: false };
  }
  return { holdWake: false, shouldStartDecay: true };
}

/**
 * Sakuga directional smear-stretch calculation for sliding dock & segmented rail pills.
 * Velocity-driven elongation (`scaleX: 1.0 -> 1.20`, `scaleY: 1.0 -> 0.86`) mid-flight,
 * snapping cleanly to `1.0` at rest or under Reduce Motion.
 */
export function computePillSmearScales(
  velocityPxPerFrame: number,
  reducedMotion: boolean
): { readonly scaleX: number; readonly scaleY: number } {
  'worklet';
  if (reducedMotion) {
    return { scaleX: 1, scaleY: 1 };
  }
  const speed = Math.min(1, Math.abs(velocityPxPerFrame) / 26);
  const stretch = speed * 0.20;
  return {
    scaleX: 1 + stretch,
    scaleY: 1 - stretch * 0.68,
  };
}
