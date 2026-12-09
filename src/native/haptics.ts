export type HapticsEngineMode = 'web' | 'disabled';

const HAPTIC_COOLDOWN_MS = 70;

let hapticsEnabled = true;
let lastHapticAtMs = 0;

export function getHapticsEngineMode(): HapticsEngineMode {
  return hapticsEnabled ? 'web' : 'disabled';
}

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = Boolean(enabled);
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

export function resetHapticsCooldownForTest(): void {
  lastHapticAtMs = 0;
}

/**
 * Unified global 70ms cooldown-gated vibration primitive shared across all HAKI tactile surfaces.
 * Milestones (`success`, `error`, `prPulse`, `restComplete`, `workoutSaved`) bypass the cooldown.
 */
export function vibrateWithCooldown(
  pattern: number | number[],
  bypassCooldown = false,
): boolean {
  if (!hapticsEnabled) return false;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!bypassCooldown && now - lastHapticAtMs < HAPTIC_COOLDOWN_MS) {
    return false;
  }
  lastHapticAtMs = now;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
      return true;
    }
  } catch {
    // ignore on unsupported browsers
  }
  return false;
}

export function triggerWorkletHaptic(_type: string): void {
  vibrateWithCooldown(10);
}

export const haptics = {
  keyTap(): void {
    vibrateWithCooldown(8);
  },
  clockTick(): void {
    vibrateWithCooldown(6);
  },
  lightTick(): void {
    vibrateWithCooldown(6);
  },
  confirm(): void {
    vibrateWithCooldown(14);
  },
  logSet(): void {
    vibrateWithCooldown(18);
  },
  error(): void {
    vibrateWithCooldown([12, 34, 14], true);
  },
  restComplete(): void {
    vibrateWithCooldown([30, 50, 30, 50, 30], true);
  },
  prPulse(): void {
    vibrateWithCooldown([18, 40, 28], true);
  },
  personalRecord(): void {
    this.prPulse();
  },
  workoutSaved(): void {
    vibrateWithCooldown([16, 36, 24], true);
  },
  warning(): void {
    vibrateWithCooldown([18, 30, 18], true);
  },
  destructiveConfirm(): void {
    vibrateWithCooldown([24, 36, 24], true);
  },
};
