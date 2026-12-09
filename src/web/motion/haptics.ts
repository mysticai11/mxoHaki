import {
  playMechanicalDetent,
  playRigSound,
  playSoundPreview,
  playSwitchPressThud,
  playSwitchReleaseClick,
  type MechanicalDetentKind,
  type RigSoundKind,
  type SoundLevel,
} from '../../native/audio';
import { vibrateWithCooldown } from '../../native/haptics';

function triggerFeedback(
  pattern: number | number[],
  soundKind: MechanicalDetentKind,
  options: { readonly bypassCooldown?: boolean; readonly fastSpin?: boolean } = {},
): void {
  // Gym-safe hardware detent audio (respects Settings Off/Subtle/Crisp level independently)
  playMechanicalDetent(soundKind, { fastSpin: options.fastSpin });
  // Unified 70ms global haptic cooldown gate in src/native/haptics.ts
  vibrateWithCooldown(pattern, Boolean(options.bypassCooldown));
}

/**
 * Unified hardware tactile grammar for HAKI motion primitives.
 * - Dual-phase switch actuation (load-weighted pressDown thud + releaseClick on commit)
 * - Fast flywheel spin ticks (24ms acoustic floor + 70ms global haptic cooldown)
 * - Rig-matched acoustic feedback across all 6 equipment types
 * - Distinct error double-tick and earned milestone harmonic triad
 */
export const haptic = {
  /** Phase 1: Muted 6ms housing press-in thud on pointerdown, pitched by load massFactor. */
  pressDown(pitchJitter = 0, massFactor = 1): void {
    playSwitchPressThud(pitchJitter, massFactor);
    const vibMs = massFactor > 1.35 ? 6 : 4;
    vibrateWithCooldown(vibMs);
  },
  /** Phase 2: Crisp filtered actuation click on genuine commit. */
  releaseClick(pitchJitter = 0): void {
    playSwitchReleaseClick(pitchJitter);
    vibrateWithCooldown(8);
  },
  /** Immediate calibrated acoustic preview when switching Off / Subtle / Crisp in Settings. */
  previewSoundLevel(level: SoundLevel): void {
    playSoundPreview(level);
    if (level !== 'off') {
      vibrateWithCooldown(7, true);
    }
  },
  /** Equipment-rig matched physical acoustic + subtle haptic pulse. */
  rig(kind: RigSoundKind, weightKg = 40): void {
    playRigSound(kind, weightKg);
    const vib =
      kind === 'plate_clank' || kind === 'dumbbell_thud' || kind === 'kettlebell_thunk'
        ? 9
        : kind === 'sled_slide'
          ? 8
          : 6;
    vibrateWithCooldown(vib);
  },
  /** Rapid counter-wheel spin micro-detent (1450Hz 6ms, 24ms acoustic spacing + 70ms haptic gate). */
  spinTick(): void {
    triggerFeedback(6, 'tick', { fastSpin: true });
  },
  /** Knurled dial micro-detent — steppers, hold-repeats, rail detents, toggle flips (70ms gate). */
  tick(): void {
    triggerFeedback(7, 'tick');
  },
  /** Weighted switch actuation — set logged, chip selected, confirm press. */
  light(): void {
    triggerFeedback(12, 'light');
  },
  /** Solid magnetic latch — theme reveal, anatomy 90deg flip, sheet snap. */
  medium(): void {
    triggerFeedback(18, 'medium');
  },
  /** Heavy mechanical lock — destructive confirmation, long hold release. */
  heavy(): void {
    triggerFeedback(26, 'heavy');
  },
  /** Validation rejection — double-tick haptic + muted low chassis tap (e.g. empty weighted Log Set). */
  error(): void {
    playSwitchPressThud(-24, 1.5);
    vibrateWithCooldown([12, 34, 14], true);
  },
  /** Earned milestone triad — New PR, Finish Workout, Plan Built, Rest Complete. */
  success(): void {
    triggerFeedback([16, 40, 26], 'success', { bypassCooldown: true });
  },
} as const;
