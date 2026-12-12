/**
 * Lock-free shared interaction & seismic field for HAKI's Layer-0 Knurl-Grid Canvas.
 *
 * Uses flat typed arrays + mutable scalar state so pointer tracking, scroll parallax,
 * tab pager drift, and seismic tap/commit wavefronts allocate zero objects and trigger
 * zero React re-renders. Sleeps at 0% idle CPU/GPU when settled.
 */

export const IMPULSE = {
  SHOCK: 0,
  SEAL_RING: 1,
  CELEBRATION: 2,
  WAVEFRONT: 3,
  MICRO_RING: 4,
} as const;

export type ImpulseMode = (typeof IMPULSE)[keyof typeof IMPULSE];

export const TINT = {
  INK: 0,
  POSITIVE: 1,
  GOLD: 2,
} as const;

export type ImpulseTint = (typeof TINT)[keyof typeof TINT];

export const RING_SLOTS = 8;
export const RING_STRIDE = 6; // [seq, x, y, power, mode, tint]

export const impulseRing = new Float64Array(RING_SLOTS * RING_STRIDE);

export const fieldState = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  down: false,
  downAt: 0,
  lastMoveAt: 0,
  touchEnergy: 0,
  scrollVy: 0,
  scrollOffset: 0,
  pagerTarget: 0,
  pagerCurrent: 0,
  seq: 0,
  wakeSeq: 0,
};

type WakeListener = () => void;
const waveWakeListeners = new Set<WakeListener>();

export function subscribeWaveWake(listener: WakeListener): () => void {
  waveWakeListeners.add(listener);
  return () => {
    waveWakeListeners.delete(listener);
  };
}

export function wakeWaveCanvas(): void {
  fieldState.wakeSeq += 1;
  waveWakeListeners.forEach((fn) => fn());
}

/**
 * Inform Layer-0 knurl-grid of active tab index (0..1 normalized) for calm parallax drift.
 */
export function setLayer0PagerProgress(normalizedProgress: number): void {
  const clamped = Math.max(0, Math.min(1, normalizedProgress));
  if (Math.abs(fieldState.pagerTarget - clamped) > 0.001) {
    fieldState.pagerTarget = clamped;
    wakeWaveCanvas();
  }
}

/**
 * Emit a spatial seismic impulse into the lock-free ring buffer for Layer-0 Knurl-Grid Canvas.
 */
export function emitImpulse(
  x: number,
  y: number,
  power = 0.8,
  mode: ImpulseMode = IMPULSE.SHOCK,
  tint: ImpulseTint = TINT.GOLD,
): void {
  fieldState.seq += 1;
  const slot = (fieldState.seq % RING_SLOTS) * RING_STRIDE;
  impulseRing[slot] = fieldState.seq;
  impulseRing[slot + 1] = x;
  impulseRing[slot + 2] = y;
  impulseRing[slot + 3] = Math.max(0.15, Math.min(1.8, power));
  impulseRing[slot + 4] = mode;
  impulseRing[slot + 5] = tint;

  wakeWaveCanvas();
}

/**
 * Hold charge curve (0 -> 1) with a crisp 70ms deadzone so quick taps stay snappy.
 */
export function getHoldCharge(nowMs: number, downAtMs: number, maxMs = 420): number {
  if (downAtMs <= 0) return 0;
  const elapsed = nowMs - downAtMs - 70;
  if (elapsed <= 0) return 0;
  return Math.min(1, elapsed / maxMs);
}

/**
 * Hyperbolic rubber-band resistance for overscrolling rails, cards, and bottom sheets.
 */
export function rubberBand(overshoot: number, limit: number, factor = 0.55): number {
  const abs = Math.abs(overshoot);
  if (abs === 0 || limit <= 0) return 0;
  const resisted = (abs * limit * factor) / (abs * factor + limit);
  return overshoot < 0 ? -resisted : resisted;
}

/**
 * Volume-preserving squash: compressing Y stretches X subtly for tactile physical mass.
 */
export function squashX(scaleY: number, elasticity = 0.52): number {
  return 1 + (1 - scaleY) * elasticity;
}

/**
 * Respect OS-level prefers-reduced-motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
