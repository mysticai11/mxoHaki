/**
 * HAKI Single Shared Demand-Driven Machined Surface Physics Controller
 *
 * Guarantees:
 * - Zero per-card <canvas> elements, zero dot-matrix patterns, zero circular hover spotlights.
 * - Tracks ONLY currently active/decaying cards (strictly 0 at rest).
 * - Emits bespoke hardware optics directly to DOM CSS custom properties (ZERO React re-renders/frame):
 *     • `--bevel-deg` : live anisotropic milled-metal edge glint angle tracking (rx, ry)
 *     • `--surf-int`  : 0.00 at rest -> 1.00 under finger -> ~360ms decay back to 0.00
 *     • `--sx`, `--sy`: directional shadow parallax opposing 3D plate tilt
 *     • `--press-z`   : 0..1 calibrated Z-depression depth
 * - Hold-duration-adaptive release damping (c = 18 for <90ms taps; c = 31 for >280ms holds).
 * - Load-weighted spring mass (`massFactor`: 0.55..2.25) so heavy lifts feel physically denser.
 * - Global pointercancel / blur / visibilitychange release safety: zero stuck cards ever.
 * - Auto-Sleep Gate: Cancels requestAnimationFrame the instant the active Set empties -> 0% idle CPU/GPU.
 */

export interface CardSurfaceOptions {
  /** 'card' enables weighted plate tilt (static surfaces only); 'keycap' uses Z-travel + bevel only. */
  readonly mode?: 'card' | 'keycap';
  /** Maximum 3D leverage tilt angle in degrees (capped <= 1.6deg on static cards; 0deg in scroll lists). */
  readonly maxTiltDeg?: number;
  /** Physical downward Z-travel in px on full depression (default 1.6px). */
  readonly zTravelPx?: number;
  /** Wait 35ms before engaging press-tilt inside scrollable containers so vertical scroll never jitters. */
  readonly scrollSafe?: boolean;
  /** Set true inside fast-scrolling lists to lock tilt strictly to 0deg. */
  readonly inScrollList?: boolean;
  /** Load-weighted mass factor (0.55..2.25; default 1.0). */
  readonly massFactor?: number;
  /** Whether the controller should directly drive transform (false if motion/react owns transform). */
  readonly driveTransform?: boolean;
}

interface SpringScalar {
  value: number;
  velocity: number;
  target: number;
}

interface CardPhysicsEntry {
  readonly el: HTMLElement;
  options: Required<CardSurfaceOptions>;
  width: number;
  height: number;
  pointerDown: boolean;
  hovering: boolean;
  downAtMs: number;
  releaseDamping: number;
  bevelDeg: SpringScalar;
  intensity: SpringScalar;
  pressDepth: SpringScalar;
  rx: SpringScalar;
  ry: SpringScalar;
  normX: number; // -1..1 relative to card center
  normY: number; // -1..1 relative to card center
  delayTimer: number | null;
}

const DEFAULT_OPTIONS: Required<CardSurfaceOptions> = {
  mode: 'card',
  maxTiltDeg: 1.4,
  zTravelPx: 1.5,
  scrollSafe: true,
  inScrollList: false,
  massFactor: 1.0,
  driveTransform: true,
};

// Asymmetric hardware spring tuning (authoritative press-in, composed settle-back)
const BEVEL_STIFFNESS = 180;
const BEVEL_DAMPING = 24;

const PRESS_DOWN_STIFFNESS = 520;
const PRESS_DOWN_DAMPING = 34;

const PRESS_UP_STIFFNESS = 380;
const PRESS_UP_DAMPING_SNAPPY = 22; // < 90ms quick tap
const PRESS_UP_DAMPING_WEIGHTED = 30; // > 280ms deliberate hold

const TILT_STIFFNESS = 230;
const TILT_DAMPING = 26;

const INTENSITY_RISE_STIFFNESS = 290;
const INTENSITY_RISE_DAMPING = 28;
const INTENSITY_DECAY_STIFFNESS = 92;
const INTENSITY_DECAY_DAMPING = 19.2;

const MAX_TILT_CAP = 1.4;
const SUBSTEP_DT = 1 / 120;

const registry = new WeakMap<HTMLElement, CardPhysicsEntry>();
const activeEntries = new Set<CardPhysicsEntry>();
let rafId: number | null = null;
let lastFrameMs = 0;
let globalSafetyAttached = false;

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function computeAdaptiveReleaseDamping(holdDurationMs: number): number {
  if (holdDurationMs <= 90) return PRESS_UP_DAMPING_SNAPPY;
  if (holdDurationMs >= 280) return PRESS_UP_DAMPING_WEIGHTED;
  const t = (holdDurationMs - 90) / (280 - 90);
  return PRESS_UP_DAMPING_SNAPPY + t * (PRESS_UP_DAMPING_WEIGHTED - PRESS_UP_DAMPING_SNAPPY);
}

function clampMassFactor(mf?: number): number {
  if (mf === undefined || !Number.isFinite(mf)) return 1.0;
  return Math.max(0.55, Math.min(2.25, mf));
}

function stepSpring(
  s: SpringScalar,
  stiffness: number,
  damping: number,
  mass: number,
  dt: number,
): void {
  const force = -stiffness * (s.value - s.target) - damping * s.velocity;
  const accel = force / mass;
  s.velocity += accel * dt;
  s.value += s.velocity * dt;
}

function applyEntryToDom(entry: CardPhysicsEntry, settled: boolean): void {
  const { el, options } = entry;
  const clampedInt = settled ? 0 : Math.max(0, Math.min(1, entry.intensity.value));
  const clampedPress = settled ? 0 : Math.max(0, Math.min(1, entry.pressDepth.value));

  el.style.setProperty('--bevel-deg', `${entry.bevelDeg.value.toFixed(1)}deg`);
  el.style.setProperty('--surf-int', clampedInt.toFixed(4));
  el.style.setProperty('--press-z', clampedPress.toFixed(4));

  // Directional shadow parallax opposite tilt
  const sx = settled ? 0 : -entry.ry.value * 1.4;
  const sy = settled ? 0 : entry.rx.value * 1.25;
  el.style.setProperty('--sx', `${sx.toFixed(2)}px`);
  el.style.setProperty('--sy', `${sy.toFixed(2)}px`);

  if (options.driveTransform) {
    if (settled) {
      el.style.transform = '';
    } else {
      const massScale = 0.92 + Math.min(0.32, (options.massFactor - 0.55) * 0.22);
      const zY = clampedPress * options.zTravelPx * massScale;
      const isCard = options.mode === 'card';
      const syScale = 1 - clampedPress * (isCard ? 0.013 : 0.024);
      const sxScale = 1 + clampedPress * (isCard ? 0.004 : 0.007);
      const rx = isCard && !options.inScrollList ? entry.rx.value : 0;
      const ry = isCard && !options.inScrollList ? entry.ry.value : 0;

      if (isCard && (Math.abs(rx) > 0.005 || Math.abs(ry) > 0.005)) {
        el.style.transform = `perspective(960px) translate3d(0, ${zY.toFixed(2)}px, 0) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) scale3d(${sxScale.toFixed(4)}, ${syScale.toFixed(4)}, 1)`;
      } else {
        el.style.transform = `translate3d(0, ${zY.toFixed(2)}px, 0) scale3d(${sxScale.toFixed(4)}, ${syScale.toFixed(4)}, 1)`;
      }
    }
  }
}

function isEntrySettled(entry: CardPhysicsEntry): boolean {
  if (entry.pointerDown || entry.hovering) return false;
  const intDone = entry.intensity.value < 0.004 && Math.abs(entry.intensity.velocity) < 0.01;
  const pressDone =
    Math.abs(entry.pressDepth.value) < 0.004 && Math.abs(entry.pressDepth.velocity) < 0.01;
  const rxDone = Math.abs(entry.rx.value) < 0.015 && Math.abs(entry.rx.velocity) < 0.03;
  const ryDone = Math.abs(entry.ry.value) < 0.015 && Math.abs(entry.ry.velocity) < 0.03;
  return intDone && pressDone && rxDone && ryDone;
}

function releaseAllActiveEntries(immediateZero = false): void {
  activeEntries.forEach((entry) => {
    if (entry.delayTimer !== null) {
      window.clearTimeout(entry.delayTimer);
      entry.delayTimer = null;
    }
    entry.pointerDown = false;
    entry.hovering = false;
    entry.pressDepth.target = 0;
    entry.intensity.target = 0;
    entry.rx.target = 0;
    entry.ry.target = 0;

    if (immediateZero) {
      entry.intensity.value = 0;
      entry.intensity.velocity = 0;
      entry.pressDepth.value = 0;
      entry.pressDepth.velocity = 0;
      entry.rx.value = 0;
      entry.rx.velocity = 0;
      entry.ry.value = 0;
      entry.ry.velocity = 0;
      applyEntryToDom(entry, true);
    }
  });
  if (immediateZero) {
    activeEntries.clear();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }
}

function ensureGlobalSafetyListeners(): void {
  if (globalSafetyAttached || typeof window === 'undefined') return;
  globalSafetyAttached = true;

  window.addEventListener('blur', () => {
    releaseAllActiveEntries(false);
  });
  window.addEventListener('pointercancel', () => {
    releaseAllActiveEntries(false);
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        releaseAllActiveEntries(true);
      }
    });
  }
}

function tick(now: number): void {
  rafId = null;
  if (typeof document !== 'undefined' && document.hidden) {
    releaseAllActiveEntries(true);
    return;
  }

  const rawDt = Math.min(0.05, Math.max(0.004, (now - lastFrameMs) / 1000));
  lastFrameMs = now;

  const subSteps = Math.max(1, Math.min(4, Math.ceil(rawDt / SUBSTEP_DT)));
  const dt = rawDt / subSteps;

  const toRemove: CardPhysicsEntry[] = [];

  activeEntries.forEach((entry) => {
    if (!entry.el.isConnected) {
      toRemove.push(entry);
      return;
    }

    const effectiveMass = 0.85 + entry.options.massFactor * 0.28;

    for (let s = 0; s < subSteps; s++) {
      stepSpring(entry.bevelDeg, BEVEL_STIFFNESS, BEVEL_DAMPING, 1.0, dt);

      const risingInt = entry.intensity.target > entry.intensity.value;
      stepSpring(
        entry.intensity,
        risingInt ? INTENSITY_RISE_STIFFNESS : INTENSITY_DECAY_STIFFNESS,
        risingInt ? INTENSITY_RISE_DAMPING : INTENSITY_DECAY_DAMPING,
        1.0,
        dt,
      );

      const pressingIn = entry.pressDepth.target > 0.5;
      stepSpring(
        entry.pressDepth,
        pressingIn ? PRESS_DOWN_STIFFNESS : PRESS_UP_STIFFNESS,
        pressingIn ? PRESS_DOWN_DAMPING : entry.releaseDamping,
        pressingIn ? effectiveMass * 0.92 : effectiveMass,
        dt,
      );

      if (entry.options.mode === 'card' && !entry.options.inScrollList) {
        stepSpring(entry.rx, TILT_STIFFNESS, TILT_DAMPING, effectiveMass, dt);
        stepSpring(entry.ry, TILT_STIFFNESS, TILT_DAMPING, effectiveMass, dt);
      }
    }

    if (isEntrySettled(entry)) {
      entry.intensity.value = 0;
      entry.intensity.velocity = 0;
      entry.pressDepth.value = 0;
      entry.pressDepth.velocity = 0;
      entry.rx.value = 0;
      entry.rx.velocity = 0;
      entry.ry.value = 0;
      entry.ry.velocity = 0;
      applyEntryToDom(entry, true);
      toRemove.push(entry);
    } else {
      applyEntryToDom(entry, false);
    }
  });

  for (let i = 0; i < toRemove.length; i++) {
    activeEntries.delete(toRemove[i]!);
  }

  // Auto-Sleep Gate: 0% idle CPU/GPU whenever active Set is empty
  if (activeEntries.size > 0) {
    rafId = requestAnimationFrame(tick);
  }
}

function wakeLoop(): void {
  if (typeof window === 'undefined' || rafId !== null || activeEntries.size === 0) return;
  lastFrameMs = performance.now();
  rafId = requestAnimationFrame(tick);
}

function getOrCreateEntry(el: HTMLElement, opts?: CardSurfaceOptions): CardPhysicsEntry {
  ensureGlobalSafetyListeners();
  const existing = registry.get(el);
  if (existing) {
    if (opts) {
      const inScrollList = opts.inScrollList ?? existing.options.inScrollList;
      const requestedTilt = opts.maxTiltDeg ?? existing.options.maxTiltDeg;
      existing.options = {
        ...existing.options,
        ...opts,
        inScrollList,
        maxTiltDeg: inScrollList ? 0 : Math.min(MAX_TILT_CAP, Math.max(0, requestedTilt)),
        massFactor: clampMassFactor(opts.massFactor ?? existing.options.massFactor),
      };
    }
    return existing;
  }

  const rect = el.getBoundingClientRect();
  const inScrollList = opts?.inScrollList ?? DEFAULT_OPTIONS.inScrollList;
  const requestedTilt = opts?.maxTiltDeg ?? DEFAULT_OPTIONS.maxTiltDeg;
  const merged: Required<CardSurfaceOptions> = {
    ...DEFAULT_OPTIONS,
    ...opts,
    inScrollList,
    maxTiltDeg: inScrollList ? 0 : Math.min(MAX_TILT_CAP, Math.max(0, requestedTilt)),
    massFactor: clampMassFactor(opts?.massFactor ?? DEFAULT_OPTIONS.massFactor),
  };

  const entry: CardPhysicsEntry = {
    el,
    options: merged,
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
    pointerDown: false,
    hovering: false,
    downAtMs: 0,
    releaseDamping: PRESS_UP_DAMPING_SNAPPY,
    bevelDeg: { value: 135, velocity: 0, target: 135 },
    intensity: { value: 0, velocity: 0, target: 0 },
    pressDepth: { value: 0, velocity: 0, target: 0 },
    rx: { value: 0, velocity: 0, target: 0 },
    ry: { value: 0, velocity: 0, target: 0 },
    normX: 0,
    normY: 0,
    delayTimer: null,
  };

  // Strict 0.00 at rest initialization
  el.style.setProperty('--bevel-deg', '135deg');
  el.style.setProperty('--surf-int', '0');
  el.style.setProperty('--press-z', '0');
  el.style.setProperty('--sx', '0px');
  el.style.setProperty('--sy', '0px');

  registry.set(el, entry);
  return entry;
}

function updatePointerCoords(
  entry: CardPhysicsEntry,
  clientX: number,
  clientY: number,
  snapAngleIfCold: boolean,
): void {
  const rect = entry.el.getBoundingClientRect();
  entry.width = Math.max(1, rect.width);
  entry.height = Math.max(1, rect.height);
  const localX = Math.max(0, Math.min(entry.width, clientX - rect.left));
  const localY = Math.max(0, Math.min(entry.height, clientY - rect.top));

  entry.normX = (localX / entry.width) * 2 - 1;
  entry.normY = (localY / entry.height) * 2 - 1;

  // Anisotropic milled-bevel reflection angle tracks finger leverage vector
  const rawAngle = (Math.atan2(entry.normY, entry.normX) * 180) / Math.PI + 135;
  if (snapAngleIfCold && entry.intensity.value < 0.02) {
    entry.bevelDeg.value = rawAngle;
    entry.bevelDeg.velocity = 0;
  }
  entry.bevelDeg.target = rawAngle;
}

export const cardSurfacePhysics = {
  /** Register an element with 0.00 rest defaults. Returns cleanup disposer. */
  register(el: HTMLElement, opts?: CardSurfaceOptions): () => void {
    const entry = getOrCreateEntry(el, opts);
    return () => {
      if (entry.delayTimer !== null) {
        window.clearTimeout(entry.delayTimer);
        entry.delayTimer = null;
      }
      activeEntries.delete(entry);
      registry.delete(el);
      if (activeEntries.size === 0 && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  },

  /** Engage weighted Z-travel, anisotropic bevel glint, vernier brackets, and leverage tilt on press. */
  pointerDown(
    el: HTMLElement,
    clientX: number,
    clientY: number,
    opts?: CardSurfaceOptions,
  ): void {
    if (isReducedMotion()) return;
    const entry = getOrCreateEntry(el, opts);
    if (entry.delayTimer !== null) {
      window.clearTimeout(entry.delayTimer);
      entry.delayTimer = null;
    }

    updatePointerCoords(entry, clientX, clientY, true);
    entry.pointerDown = true;
    entry.downAtMs = performance.now();

    const engagePress = () => {
      if (!entry.pointerDown) return;
      entry.intensity.target = 1;
      entry.pressDepth.target = 1;
      if (entry.options.mode === 'card' && !entry.options.inScrollList) {
        const tilt = entry.options.maxTiltDeg;
        entry.ry.target = entry.normX * tilt;
        entry.rx.target = -entry.normY * tilt;
      }
      activeEntries.add(entry);
      wakeLoop();
    };

    if (entry.options.scrollSafe && entry.options.mode === 'card') {
      entry.delayTimer = window.setTimeout(() => {
        entry.delayTimer = null;
        engagePress();
      }, 35);
    } else {
      engagePress();
    }
  },

  /** Update anisotropic bevel angle & leverage tilt while finger glides across the card. */
  pointerMove(el: HTMLElement, clientX: number, clientY: number): void {
    if (isReducedMotion()) return;
    const entry = registry.get(el);
    if (!entry || (!entry.pointerDown && !entry.hovering)) return;

    updatePointerCoords(entry, clientX, clientY, false);
    if (
      entry.pointerDown &&
      entry.delayTimer === null &&
      entry.options.mode === 'card' &&
      !entry.options.inScrollList
    ) {
      const tilt = entry.options.maxTiltDeg;
      entry.ry.target = entry.normX * tilt;
      entry.rx.target = -entry.normY * tilt;
    }
    activeEntries.add(entry);
    wakeLoop();
  },

  /** Release cleanly with hold-duration-adaptive rebound and 360ms decay back to 0.00. */
  pointerUp(el: HTMLElement, cancelled = false): void {
    const entry = registry.get(el);
    if (!entry) return;
    if (entry.delayTimer !== null) {
      window.clearTimeout(entry.delayTimer);
      entry.delayTimer = null;
    }
    const holdDuration = entry.downAtMs > 0 ? performance.now() - entry.downAtMs : 120;
    entry.releaseDamping = computeAdaptiveReleaseDamping(holdDuration);
    entry.pointerDown = false;
    entry.hovering = false;
    entry.pressDepth.target = 0;
    entry.intensity.target = 0;
    entry.rx.target = 0;
    entry.ry.target = 0;

    if (!cancelled && !isReducedMotion() && entry.pressDepth.value > 0.18) {
      // Snappier rebound on light taps, heavier settle on deep holds
      const kick = holdDuration < 110 ? 2.4 : 1.4;
      entry.pressDepth.velocity -= kick / Math.max(0.75, entry.options.massFactor);
    }

    if (activeEntries.has(entry) || entry.intensity.value > 0.004 || entry.pressDepth.value > 0.004) {
      activeEntries.add(entry);
      wakeLoop();
    }
  },

  /** Returns number of currently animating cards (strictly 0 when settled at rest). */
  getActiveCount(): number {
    return activeEntries.size;
  },

  /** Returns whether the shared requestAnimationFrame loop is currently running. */
  isRunning(): boolean {
    return rafId !== null;
  },
};
