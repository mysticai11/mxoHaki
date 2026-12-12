/**
 * HAKI Native Motion Tokens — Reanimated v4.7.1 Critically-Damped & Asymmetric Springs
 *
 * Every preset honors `ReduceMotion.System` and follows physical hardware inertia:
 * quick authoritative press-down, weighted detent releases, and zero-bounce sheet settle.
 */

import { ReduceMotion, type WithSpringConfig } from 'react-native-reanimated';

export const SPRING_PRESETS = {
  /** Fast, grounded finger press-down with zero overshoot */
  pressDown: {
    stiffness: 620,
    damping: 36,
    mass: 0.55,
    overshootClamping: true,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Crisp light release for chips, icons, and compact controls */
  pressReleaseQuick: {
    stiffness: 460,
    damping: 26,
    mass: 0.64,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Weighted mechanical release for primary hardware CTAs and cards */
  pressReleaseHeavy: {
    stiffness: 380,
    damping: 24,
    mass: 0.84,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Velocity-aware ScrubbableRail & dock pill glide */
  thumb: {
    stiffness: 450,
    damping: 33,
    mass: 0.72,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Micro-tilt return for static hero/hub MachinedCards */
  tilt: {
    stiffness: 380,
    damping: 28,
    mass: 0.62,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Odometer rolling digit drum */
  drum: {
    stiffness: 500,
    damping: 38,
    mass: 0.58,
    overshootClamping: true,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Elastic recoil for flywheel coast boundary or button commit punch */
  recoil: {
    stiffness: 400,
    damping: 27,
    mass: 0.78,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Critically-damped zero-bounce settle for PhysicsSheet and backdrop recession */
  settle: {
    stiffness: 320,
    damping: 32,
    mass: 0.85,
    overshootClamping: true,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,

  /** Controlled emphasis pop for earned completion markers */
  pop: {
    stiffness: 440,
    damping: 22,
    mass: 0.72,
    reduceMotion: ReduceMotion.System,
  } satisfies WithSpringConfig,
} as const;

export const MOTION_DURATIONS = {
  /** Specular sweep across Tier-1 CTA on commit */
  specularSweepMs: 320,
  /** Circular Skia clip theme transition */
  wavefrontRevealMs: 460,
  /** Automatic clean full-screen crossfade fallback if snapshot capture is unavailable */
  themeCrossfadeFallbackMs: 200,
  /** Scroll-intent cancellation window on interactive MachinedCards */
  scrollCancelMs: 35,
  /** Strict tap-vs-drag guard ceiling on FlywheelStepper */
  flywheelTapMaxMs: 240,
  /** Long-press hold-repeat cadence on FlywheelStepper keycaps */
  holdRepeatInitialMs: 360,
  holdRepeatIntervalMs: 85,
} as const;

export const MOTION_THRESHOLDS = {
  /** Maximum architectural string-wave displacement in dp */
  maxWaveDisplacementDp: 8,
  /** Maximum card micro-tilt angle in degrees (only when allowTilt is true on static cards) */
  cardMaxTiltDeg: 1.4,
  /** Card press-down Z-travel in dp */
  cardPressTravelDp: 1.5,
  /** TactileButton press-down Z-travel in dp */
  buttonPressTravelDp: 2.2,
  /** Scroll-intent travel threshold before cancelling card tilt/press */
  scrollCancelDp: 8,
  /** Flywheel tap-vs-drag maximum travel in dp */
  flywheelTapMaxDp: 6,
  /** SwipeableRow drag threshold before revealing Delete tray */
  swipeRevealMinDp: 12,
  /** ScrubbableRail velocity projection factor (seconds) */
  railVelocityProjectionSec: 0.085,
  /** PhysicsSheet velocity projection factor (seconds) */
  sheetVelocityProjectionSec: 0.12,
  /** PhysicsSheet swipe-to-dismiss ratio of sheet height */
  sheetDismissHeightRatio: 0.34,
  /** Background viewport scale when root-portal sheet is open */
  viewportRecedeScale: 0.976,
  /** Background viewport border radius when root-portal sheet is open */
  viewportRecedeRadius: 20,
} as const;
