/**
 * HAKI Native Tactile Haptics Adapter (`expo-haptics` ~58.0.8)
 *
 * Guarantees:
 * - Unified 70 ms global cooldown across all standard cues (`tick`, `light`, `medium`, `heavy`, `success`, `error`).
 * - Dedicated 24 ms cadence strictly for `spinTick` (high-precision dial detent scrolling).
 * - Respects `usePreferencesStore.getState().hapticsEnabled` at all times.
 * - Fails silently on simulators or devices without haptic hardware.
 */

import { usePreferencesStore } from '../state/preferencesStore';
import {
  shouldGateHaptic,
  TACTILE_HAPTIC_GLOBAL_COOLDOWN_MS,
  TACTILE_HAPTIC_SPIN_COOLDOWN_MS,
} from './tactile';

export const HAPTIC_GLOBAL_COOLDOWN_MS = TACTILE_HAPTIC_GLOBAL_COOLDOWN_MS;
export const HAPTIC_SPIN_TICK_COOLDOWN_MS = TACTILE_HAPTIC_SPIN_COOLDOWN_MS;

export type HapticCue =
  | 'tick'
  | 'spinTick'
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'error';

export interface HapticsDriver {
  readonly selection: () => Promise<void>;
  readonly impactLight: () => Promise<void>;
  readonly impactMedium: () => Promise<void>;
  readonly impactHeavy: () => Promise<void>;
  readonly notificationSuccess: () => Promise<void>;
  readonly notificationError: () => Promise<void>;
}

let cachedDefaultDriver: HapticsDriver | null = null;
let overrideDriver: HapticsDriver | null = null;
let nowProvider: () => number = () => Date.now();

let lastGlobalPulseMs = -Infinity;
let lastSpinTickMs = -Infinity;

function getDefaultExpoHapticsDriver(): HapticsDriver {
  if (cachedDefaultDriver) return cachedDefaultDriver;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExpoHaptics = require('expo-haptics') as typeof import('expo-haptics');
  cachedDefaultDriver = {
    selection: () => ExpoHaptics.selectionAsync(),
    impactLight: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light),
    impactMedium: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium),
    impactHeavy: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Heavy),
    notificationSuccess: () =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success),
    notificationError: () =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Error),
  };
  return cachedDefaultDriver;
}

function getActiveDriver(): HapticsDriver {
  return overrideDriver ?? getDefaultExpoHapticsDriver();
}

function isHapticsEnabled(): boolean {
  return usePreferencesStore.getState().hapticsEnabled;
}

function fireSafe(fn: () => Promise<void>): void {
  try {
    const res = fn();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {
        // Silent degradation on unsupported devices/simulators
      });
    }
  } catch {
    // Silent degradation on unsupported devices/simulators
  }
}

function canFireStandard(now: number): boolean {
  if (shouldGateHaptic(lastGlobalPulseMs, now, HAPTIC_GLOBAL_COOLDOWN_MS)) {
    return false;
  }
  lastGlobalPulseMs = now;
  return true;
}

function canFireSpinTick(now: number): boolean {
  if (shouldGateHaptic(lastSpinTickMs, now, HAPTIC_SPIN_TICK_COOLDOWN_MS)) {
    return false;
  }
  lastSpinTickMs = now;
  return true;
}

function dispatchCue(cue: HapticCue): boolean {
  if (!isHapticsEnabled()) return false;
  const now = nowProvider();

  if (cue === 'spinTick') {
    if (!canFireSpinTick(now)) return false;
    const driver = getActiveDriver();
    fireSafe(driver.selection);
    return true;
  }

  if (!canFireStandard(now)) return false;
  const driver = getActiveDriver();

  switch (cue) {
    case 'tick':
      fireSafe(driver.selection);
      return true;
    case 'light':
      fireSafe(driver.impactLight);
      return true;
    case 'medium':
      fireSafe(driver.impactMedium);
      return true;
    case 'heavy':
      fireSafe(driver.impactHeavy);
      return true;
    case 'success':
      fireSafe(driver.notificationSuccess);
      return true;
    case 'error':
      fireSafe(driver.notificationError);
      return true;
  }
}

export const haptics = {
  tick(): boolean {
    return dispatchCue('tick');
  },
  spinTick(): boolean {
    return dispatchCue('spinTick');
  },
  light(): boolean {
    return dispatchCue('light');
  },
  medium(): boolean {
    return dispatchCue('medium');
  },
  heavy(): boolean {
    return dispatchCue('heavy');
  },
  success(): boolean {
    return dispatchCue('success');
  },
  error(): boolean {
    return dispatchCue('error');
  },
};

/** Test hooks for deterministic cooldown & driver verification in Node. */
export function setHapticsTestHooks(options: {
  readonly driver?: HapticsDriver | null;
  readonly now?: (() => number) | null;
}): void {
  if ('driver' in options) {
    overrideDriver = options.driver ?? null;
  }
  if ('now' in options) {
    nowProvider = options.now ?? (() => Date.now());
  }
}

export function resetHapticsStateForTest(): void {
  lastGlobalPulseMs = -Infinity;
  lastSpinTickMs = -Infinity;
  overrideDriver = null;
  nowProvider = () => Date.now();
}
