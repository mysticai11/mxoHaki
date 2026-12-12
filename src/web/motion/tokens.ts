/**
 * HAKI Next-Gen Motion & Spring Grammar
 * Expressive physical stiffness/damping/mass presets tuned for unmistakable,
 * zero-lag native mobile feel across taps, steppers, tabs, and sheets.
 */

export interface SpringSpec {
  type: 'spring';
  stiffness: number;
  damping: number;
  mass: number;
}

export const SPRING = {
  /** Phase 1 Press-down: Fast, weighted, critically damped solid aluminum stop (~45ms, zero bounce). */
  pressDown: { type: 'spring', stiffness: 680, damping: 42, mass: 0.78 } as const,
  /** Phase 2 Release: Crisp Sakuga actuation rebound carrying subtle overshoot (~1.035 -> 1.0). */
  pressRelease: { type: 'spring', stiffness: 460, damping: 18, mass: 0.76 } as const,
  /** Critically damped 180-deg anatomy flip spring (zeta ~ 1.01, matching mobile FLIP_SPRING). */
  anatomyFlip: { type: 'spring', stiffness: 260, damping: 31, mass: 0.9 } as const,
  /** Sakuga smear-stretch settle for dock pill & scrubbable rails. */
  smearSettle: { type: 'spring', stiffness: 420, damping: 24, mass: 0.72 } as const,
  /** Weighted ceramic/metal plate leverage tilt (<= 2.2deg max). */
  plateTilt: { type: 'spring', stiffness: 260, damping: 26, mass: 1.0 } as const,
  /** Primary button / card press-down compression (crisp physical snap). */
  press: { type: 'spring', stiffness: 520, damping: 24, mass: 0.68 } as const,
  /** Scrubbable rail thumb tracking & magnetic detent snap. */
  thumb: { type: 'spring', stiffness: 540, damping: 30, mass: 0.64 } as const,
  /** Micro 3D tilt for tactile hero cards. */
  tilt: { type: 'spring', stiffness: 260, damping: 26, mass: 1.0 } as const,
  /** Per-digit vertical mechanical drum roll inside OdometerNumber. */
  drum: { type: 'spring', stiffness: 460, damping: 30, mass: 0.7 } as const,
  /** Pronounced sympathetic mechanical recoil when Log Set fires. */
  recoil: { type: 'spring', stiffness: 460, damping: 18, mass: 0.78 } as const,
  /** Native mobile sheet settle. */
  settle: { type: 'spring', stiffness: 360, damping: 30, mass: 0.86 } as const,
  /** Silky critically damped exercise deck slide (~380ms). */
  deckSlide: { type: 'spring', stiffness: 280, damping: 32, mass: 0.9 } as const,
  /** Native tab cross-slide & screen push transition. */
  tab: { type: 'spring', stiffness: 420, damping: 34, mass: 0.82 } as const,
  /** Floating muscle callout / inline hint reveal. */
  callout: { type: 'spring', stiffness: 420, damping: 28, mass: 0.74 } as const,
  /** Tactile micro-pop for set chips, lift pills, and completed checks. */
  pop: { type: 'spring', stiffness: 580, damping: 20, mass: 0.64 } as const,
  /** Staggered barbell plate slide-on clink. */
  plate: { type: 'spring', stiffness: 500, damping: 26, mass: 0.72 } as const,
  /** Weighted chronometer sweep for Onboarding Step 3 seal. */
  chronometer: { type: 'spring', stiffness: 95, damping: 18, mass: 1.1 } as const,
  /** Subtle living pulse for active timers and selected anatomy. */
  heartbeat: { type: 'spring', stiffness: 240, damping: 16, mass: 0.92 } as const,
} as const;

export const DUR = {
  ctaCheckMorph: 260,
  autoNextSet: 380,
  autoNextExercise: 3200,
  wavefrontReveal: 580,
  sheetScrim: 220,
  chipFill: 280,
  cardSlide: 380,
  onboardingFloor: 960,
} as const;

export const EASE = {
  outExpo: [0.16, 1, 0.3, 1] as const,
  outCubic: [0.22, 1, 0.36, 1] as const,
  inOutCubic: [0.65, 0, 0.35, 1] as const,
} as const;

export const DEPTH = {
  viewportRecessedScale: 0.962,
  viewportRecessedRadius: 22,
  sheetScrimOpacityDark: 0.64,
  sheetScrimOpacityLight: 0.38,
} as const;

/**
 * Concentric corner math: guarantees nested pills/thumbs never clash with outer containers.
 */
export function concentricRadius(outerRadius: number, padding: number): number {
  return Math.max(4, outerRadius - padding);
}
