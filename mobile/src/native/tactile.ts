/**
 * HAKI Native Unified Tactile Acoustics & Haptics Engine (`expo-audio` ~58.0.12 + `expo-haptics` ~58.0.8)
 *
 * Architecture:
 * - Single screen-facing facade for synchronized mechanical audio + tactile haptics.
 * - Strictly Node test-runner safe: ZERO top-level `require('*.wav')` calls; bundled `.wav` assets
 *   are loaded lazily inside `loadBundledAudioAssets()` ONLY when `preload()` runs on native.
 * - Spotify / Apple Music safe: configures `interruptionMode: 'mixWithOthers'`,
 *   `interruptionModeAndroid: 'mixWithOthers'`, `playsInSilentMode: false`,
 *   `shouldPlayInBackground: false`, `allowsRecording: false`.
 * - Dual-voice `tickPool` (`[detent_tick.wav, detent_tick.wav]`) plus dedicated `glidePlayer`,
 *   `latchPlayer`, and `chimePlayer` with per-player 35 ms in-flight retrigger guards and atomic
 *   `dispose()` cleanup on partial preload failure.
 * - Respects `Off / Subtle / Crisp` gain scaling (`0.0x / 0.62x / 1.0x`) and `70 ms / 24 ms`
 *   haptic cooldown windows.
 */

import { usePreferencesStore, type SoundLevel } from '../state/preferencesStore';

export type { SoundLevel };

export const TACTILE_SOUND_LEVEL_GAIN: Readonly<Record<SoundLevel, number>> = {
  off: 0.0,
  subtle: 0.45,
  crisp: 0.78,
};

export const TACTILE_HAPTIC_GLOBAL_COOLDOWN_MS = 70;
export const TACTILE_HAPTIC_SPIN_COOLDOWN_MS = 24;
export const TACTILE_PLAYER_INFLIGHT_GUARD_MS = 35;

export interface TactileAudioModeConfig {
  readonly playsInSilentMode: false;
  readonly interruptionMode: 'mixWithOthers';
  readonly interruptionModeAndroid: 'mixWithOthers';
  readonly shouldPlayInBackground: false;
  readonly allowsRecording: false;
  readonly shouldRouteThroughEarpiece: false;
}

export const TACTILE_AUDIO_MODE: TactileAudioModeConfig = {
  playsInSilentMode: false,
  interruptionMode: 'mixWithOthers',
  interruptionModeAndroid: 'mixWithOthers',
  shouldPlayInBackground: false,
  allowsRecording: false,
  shouldRouteThroughEarpiece: false,
};

export interface TactilePlayerLike {
  volume: number;
  playbackRate?: number;
  shouldCorrectPitch?: boolean;
  setPlaybackRate?: (rate: number) => void;
  seekTo(seconds: number): Promise<void>;
  play(): void;
  remove(): void;
}

export type TactileAssetSlot = 'detent_tick' | 'air_glide' | 'steel_latch' | 'pr_chime';

export interface TactileBundledAssets {
  readonly detent_tick: number;
  readonly air_glide: number;
  readonly steel_latch: number;
  readonly pr_chime: number;
}

export interface TactileAudioDriver {
  readonly setAudioMode: (mode: TactileAudioModeConfig) => Promise<void>;
  readonly createPlayer: (slot: TactileAssetSlot) => TactilePlayerLike;
}

export interface TactileHapticDriver {
  readonly selection: () => Promise<void>;
  readonly impactLight: () => Promise<void>;
  readonly impactMedium: () => Promise<void>;
  readonly impactHeavy: () => Promise<void>;
  readonly notificationSuccess: () => Promise<void>;
  readonly notificationError: () => Promise<void>;
}

export interface TactileConfigOptions {
  readonly soundLevel?: SoundLevel;
  readonly soundEnabled?: boolean;
  readonly hapticsEnabled?: boolean;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Pure Node-Safe Helpers
 * ─────────────────────────────────────────────────────────────────────────── */

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Computes physical playback rate modulated by massFactor (`0.5..2.0`) and scrub direction (`-1 | 0 | 1`).
 * Heavier loads drop pitch slightly for mechanical gravitas; upward scrubs brighten slightly.
 */
export function resolveTactileRate(massFactor = 1.0, direction = 0): number {
  const safeMass = clampNum(massFactor, 0.5, 2.0);
  const safeDir = direction > 0 ? 1 : direction < 0 ? -1 : 0;
  const massShift = (1.0 - safeMass) * 0.16;
  const dirShift = safeDir * 0.04;
  return Math.round(clampNum(1.0 + massShift + dirShift, 0.78, 1.28) * 1000) / 1000;
}

/**
 * Scales a cue's base gain by the user's `Off / Subtle / Crisp` level (`0.0 / 0.62 / 1.0`).
 */
export function resolveTactileVolume(baseVolume: number, level: SoundLevel): number {
  const levelGain = TACTILE_SOUND_LEVEL_GAIN[level] ?? 0.0;
  if (levelGain <= 0 || !Number.isFinite(baseVolume) || baseVolume <= 0) return 0;
  return Math.round(clampNum(baseVolume * levelGain, 0, 1) * 1000) / 1000;
}

/**
 * Returns `true` when a haptic pulse should be suppressed (gated) because `cooldownMs`
 * has not yet elapsed since `lastFiredMs`.
 */
export function shouldGateHaptic(
  lastFiredMs: number,
  nowMs: number,
  cooldownMs: number
): boolean {
  if (!Number.isFinite(lastFiredMs)) return false;
  return nowMs - lastFiredMs < cooldownMs;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Lazy Native Asset Loader (NEVER invoked at module top level)
 * ─────────────────────────────────────────────────────────────────────────── */

function loadBundledAudioAssets(): TactileBundledAssets {
  let detentTick: number;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    detentTick = require('../../assets/audio/detent_tick.wav') as number;
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    detentTick = require('../../assets/audio/tick.wav') as number;
  }

  let airGlide: number;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    airGlide = require('../../assets/audio/air_glide.wav') as number;
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    airGlide = require('../../assets/audio/light.wav') as number;
  }

  let steelLatch: number;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    steelLatch = require('../../assets/audio/steel_latch.wav') as number;
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    steelLatch = require('../../assets/audio/heavy.wav') as number;
  }

  let prChime: number;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    prChime = require('../../assets/audio/pr_chime.wav') as number;
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    prChime = require('../../assets/audio/success.wav') as number;
  }

  return {
    detent_tick: detentTick,
    air_glide: airGlide,
    steel_latch: steelLatch,
    pr_chime: prChime,
  };
}

/* ───────────────────────────────────────────────────────────────────────────
 * Engine Runtime State
 * ─────────────────────────────────────────────────────────────────────────── */

let overrideAudioDriver: TactileAudioDriver | null = null;
let overrideHapticDriver: TactileHapticDriver | null = null;
let cachedDefaultAudioDriver: TactileAudioDriver | null = null;
let cachedDefaultHapticDriver: TactileHapticDriver | null = null;
let nowProvider: () => number = () => Date.now();

let tickPool: TactilePlayerLike[] = [];
let tickVoiceCursor = 0;
let glidePlayer: TactilePlayerLike | null = null;
let latchPlayer: TactilePlayerLike | null = null;
let chimePlayer: TactilePlayerLike | null = null;

let isPreloaded = false;
let preloadPromise: Promise<void> | null = null;

const playerLastTriggerMs = new WeakMap<TactilePlayerLike, number>();
const playerInFlight = new WeakSet<TactilePlayerLike>();

let lastStandardHapticMs = -Infinity;
let lastSpinHapticMs = -Infinity;
let restSecondPulseTimer: ReturnType<typeof setTimeout> | null = null;

let configOverride: TactileConfigOptions | null = null;

function getDefaultAudioDriver(): TactileAudioDriver {
  if (cachedDefaultAudioDriver) return cachedDefaultAudioDriver;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExpoAudio = require('expo-audio') as typeof import('expo-audio');
  const assets = loadBundledAudioAssets();
  cachedDefaultAudioDriver = {
    setAudioMode: (mode) => ExpoAudio.setAudioModeAsync(mode),
    createPlayer: (slot) => ExpoAudio.createAudioPlayer(assets[slot]),
  };
  return cachedDefaultAudioDriver;
}

function getDefaultHapticDriver(): TactileHapticDriver {
  if (cachedDefaultHapticDriver) return cachedDefaultHapticDriver;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExpoHaptics = require('expo-haptics') as typeof import('expo-haptics');
  cachedDefaultHapticDriver = {
    selection: () => ExpoHaptics.selectionAsync(),
    impactLight: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light),
    impactMedium: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium),
    impactHeavy: () => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Heavy),
    notificationSuccess: () =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success),
    notificationError: () =>
      ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Error),
  };
  return cachedDefaultHapticDriver;
}

function getEffectivePrefs(): {
  readonly soundLevel: SoundLevel;
  readonly soundEnabled: boolean;
  readonly hapticsEnabled: boolean;
} {
  const store = usePreferencesStore.getState();
  const soundLevel = configOverride?.soundLevel ?? store.soundLevel;
  const soundEnabled = configOverride?.soundEnabled ?? store.soundEnabled;
  const hapticsEnabled = configOverride?.hapticsEnabled ?? store.hapticsEnabled;
  return { soundLevel, soundEnabled, hapticsEnabled };
}

function fireHapticSafe(fn: () => Promise<void>): void {
  try {
    const res = fn();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {
        // Silent degradation on unsupported simulators/devices
      });
    }
  } catch {
    // Silent degradation on unsupported simulators/devices
  }
}

function triggerHaptic(
  kind: 'spin' | 'selection' | 'light' | 'medium' | 'heavy' | 'success' | 'error'
): boolean {
  const { hapticsEnabled } = getEffectivePrefs();
  if (!hapticsEnabled) return false;
  const now = nowProvider();

  if (kind === 'spin') {
    if (shouldGateHaptic(lastSpinHapticMs, now, TACTILE_HAPTIC_SPIN_COOLDOWN_MS)) {
      return false;
    }
    lastSpinHapticMs = now;
    try {
      const driver = overrideHapticDriver ?? getDefaultHapticDriver();
      fireHapticSafe(driver.selection);
      return true;
    } catch {
      return false;
    }
  }

  if (shouldGateHaptic(lastStandardHapticMs, now, TACTILE_HAPTIC_GLOBAL_COOLDOWN_MS)) {
    return false;
  }
  lastStandardHapticMs = now;

  try {
    const driver = overrideHapticDriver ?? getDefaultHapticDriver();
    switch (kind) {
      case 'selection':
        fireHapticSafe(driver.selection);
        return true;
      case 'light':
        fireHapticSafe(driver.impactLight);
        return true;
      case 'medium':
        fireHapticSafe(driver.impactMedium);
        return true;
      case 'heavy':
        fireHapticSafe(driver.impactHeavy);
        return true;
      case 'success':
        fireHapticSafe(driver.notificationSuccess);
        return true;
      case 'error':
        fireHapticSafe(driver.notificationError);
        return true;
    }
  } catch {
    return false;
  }
}

async function triggerPlayer(
  player: TactilePlayerLike | null,
  baseVolume: number,
  rate = 1.0,
  explicitLevel?: SoundLevel
): Promise<boolean> {
  if (!player) return false;
  const prefs = getEffectivePrefs();
  const level = explicitLevel ?? (prefs.soundEnabled ? prefs.soundLevel : 'off');
  const volume = resolveTactileVolume(baseVolume, level);
  if (volume <= 0) return false;

  const now = nowProvider();
  const lastMs = playerLastTriggerMs.get(player) ?? -Infinity;
  if (playerInFlight.has(player) || now - lastMs < TACTILE_PLAYER_INFLIGHT_GUARD_MS) {
    return false;
  }

  playerLastTriggerMs.set(player, now);
  playerInFlight.add(player);
  try {
    player.volume = volume;
    if (typeof player.shouldCorrectPitch === 'boolean') {
      player.shouldCorrectPitch = false;
    }
    if (typeof player.setPlaybackRate === 'function') {
      player.setPlaybackRate(rate);
    } else if (typeof player.playbackRate === 'number') {
      player.playbackRate = rate;
    }
    await player.seekTo(0);
    player.play();
    return true;
  } catch {
    return false;
  } finally {
    playerInFlight.delete(player);
  }
}

function nextTickPlayer(): TactilePlayerLike | null {
  if (tickPool.length === 0) return null;
  const player = tickPool[tickVoiceCursor % tickPool.length] ?? null;
  tickVoiceCursor = (tickVoiceCursor + 1) % tickPool.length;
  return player;
}

function safeRemove(player: TactilePlayerLike | null): void {
  if (!player) return;
  try {
    player.remove();
  } catch {
    // Ignore native release errors
  }
}

export function disposeTactile(): void {
  if (restSecondPulseTimer !== null) {
    clearTimeout(restSecondPulseTimer);
    restSecondPulseTimer = null;
  }

  for (const p of tickPool) {
    safeRemove(p);
  }
  tickPool = [];
  tickVoiceCursor = 0;

  safeRemove(glidePlayer);
  glidePlayer = null;

  safeRemove(latchPlayer);
  latchPlayer = null;

  safeRemove(chimePlayer);
  chimePlayer = null;

  isPreloaded = false;
  preloadPromise = null;
}

export async function preloadTactile(): Promise<void> {
  if (isPreloaded) return;
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    try {
      const driver = overrideAudioDriver ?? getDefaultAudioDriver();
      await driver.setAudioMode(TACTILE_AUDIO_MODE);

      const { soundLevel } = getEffectivePrefs();
      const initialVol = resolveTactileVolume(1.0, soundLevel);

      const tickA = driver.createPlayer('detent_tick');
      tickA.volume = initialVol;
      tickPool.push(tickA);

      const tickB = driver.createPlayer('detent_tick');
      tickB.volume = initialVol;
      tickPool.push(tickB);

      glidePlayer = driver.createPlayer('air_glide');
      glidePlayer.volume = initialVol;

      latchPlayer = driver.createPlayer('steel_latch');
      latchPlayer.volume = initialVol;

      chimePlayer = driver.createPlayer('pr_chime');
      chimePlayer.volume = initialVol;

      isPreloaded = true;
    } catch {
      // Partial initialization MUST release any already-allocated native players cleanly
      disposeTactile();
    } finally {
      preloadPromise = null;
    }
  })();

  return preloadPromise;
}

export const tactile = {
  preload: preloadTactile,
  dispose: disposeTactile,

  isPreloaded(): boolean {
    return isPreloaded;
  },

  configure(options?: TactileConfigOptions | null): void {
    configOverride = options ? { ...options } : null;
  },

  scrubDetent(
    massFactor = 1.0,
    direction = 0,
    options?: { readonly silentAudio?: boolean }
  ): void {
    triggerHaptic('spin');
    if (!isPreloaded || options?.silentAudio) return;
    const rate = resolveTactileRate(massFactor, direction);
    void triggerPlayer(nextTickPlayer(), 0.72, rate);
  },

  /** Whisper-light haptic-only cue for tabs, onboarding steps, overlays, and non-logging UI navigation. */
  navTap(): void {
    triggerHaptic('selection');
  },

  magneticSnap(): void {
    triggerHaptic('medium');
    if (!isPreloaded) return;
    void triggerPlayer(nextTickPlayer(), 0.85, 1.06);
  },

  /** Muted sheet/overlay transition: soft haptic only (zero air_glide audio chatter). */
  glide(_opening = true): void {
    triggerHaptic('light');
  },

  setLatch(massFactor = 1.0, isPR = false): void {
    triggerHaptic(isPR ? 'success' : 'heavy');
    if (!isPreloaded) return;
    const rate = resolveTactileRate(massFactor, 0);
    void triggerPlayer(latchPlayer, 0.92, rate);
    if (isPR) {
      void triggerPlayer(chimePlayer, 0.9, 1.0);
    }
  },

  /** Dedicated rest timer natural 0:00 expiration: double-haptic + gentle detent tick (never pr_chime). */
  restComplete(): void {
    triggerHaptic('light');
    if (restSecondPulseTimer !== null) {
      clearTimeout(restSecondPulseTimer);
      restSecondPulseTimer = null;
    }
    const { hapticsEnabled } = getEffectivePrefs();
    if (hapticsEnabled) {
      restSecondPulseTimer = setTimeout(() => {
        restSecondPulseTimer = null;
        if (!getEffectivePrefs().hapticsEnabled) return;
        try {
          const driver = overrideHapticDriver ?? getDefaultHapticDriver();
          fireHapticSafe(driver.impactMedium);
        } catch {
          // Silent degradation on unsupported devices
        }
      }, 95);
    }
    if (!isPreloaded) return;
    void triggerPlayer(nextTickPlayer(), 0.55, 1.04);
  },

  /** Muted release/undo transition: soft haptic only (zero air_glide audio chatter). */
  hydraulicRelease(): void {
    triggerHaptic('light');
  },

  calibrationStep(step: 0 | 1 | 2): void {
    triggerHaptic(step === 2 ? 'medium' : 'selection');
    if (!isPreloaded) return;
    const stepRates: readonly [number, number, number] = [0.94, 1.02, 1.12];
    const stepVolumes: readonly [number, number, number] = [0.72, 0.84, 0.96];
    void triggerPlayer(nextTickPlayer(), stepVolumes[step], stepRates[step]);
  },

  validationReject(): void {
    triggerHaptic('error');
    if (!isPreloaded) return;
    void triggerPlayer(nextTickPlayer(), 0.8, 0.78);
  },

  async previewSoundLevel(level: SoundLevel): Promise<boolean> {
    if (level === 'off') return false;
    if (!isPreloaded) {
      await preloadTactile();
    }
    if (!isPreloaded) return false;
    return triggerPlayer(latchPlayer, 0.92, 1.0, level);
  },
};

/** Deterministic Node test hooks for verifying audio mode, pooling, cooldowns, and disposal. */
export function setTactileTestHooks(options: {
  readonly audioDriver?: TactileAudioDriver | null;
  readonly hapticDriver?: TactileHapticDriver | null;
  readonly now?: (() => number) | null;
}): void {
  if ('audioDriver' in options) {
    disposeTactile();
    overrideAudioDriver = options.audioDriver ?? null;
  }
  if ('hapticDriver' in options) {
    overrideHapticDriver = options.hapticDriver ?? null;
  }
  if ('now' in options) {
    nowProvider = options.now ?? (() => Date.now());
  }
}

export function resetTactileStateForTest(): void {
  disposeTactile();
  overrideAudioDriver = null;
  overrideHapticDriver = null;
  configOverride = null;
  lastStandardHapticMs = -Infinity;
  lastSpinHapticMs = -Infinity;
  nowProvider = () => Date.now();
}
