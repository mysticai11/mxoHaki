/**
 * HAKI Native Mechanical Acoustic Engine (`expo-audio` ~58.0.12)
 *
 * Guarantees:
 * - Non-interrupting audio session (`interruptionMode: 'mixWithOthers'`, `playsInSilentMode: false`)
 *   so background Spotify/Apple Music/podcasts never pause or duck and muted devices stay silent.
 * - Eagerly preloads the 5 bundled 44.1 kHz PCM `.wav` cues (`tick`, `light`, `medium`, `heavy`, `success`).
 * - Gain scaling strictly matches HAKI's 3-step control: `off = 0.0`, `subtle = 0.62`, `crisp = 1.0`.
 * - Every playback resets cleanly (`await player.seekTo(0); player.play();`) inside `try/catch`
 *   so short cues replay reliably on tap #1, #2, #3, and #100, and guards against calling `play()`
 *   before preload completes.
 */

import type { MechanicalCueKey } from '../assets/audioMap';
import { usePreferencesStore, type SoundLevel } from '../state/preferencesStore';

export type { SoundLevel };

export const SOUND_LEVEL_GAIN: Readonly<Record<SoundLevel, number>> = {
  off: 0.0,
  subtle: 0.62,
  crisp: 1.0,
};

export const MECHANICAL_CUE_KEYS: readonly MechanicalCueKey[] = [
  'tick',
  'light',
  'medium',
  'heavy',
  'success',
] as const;

export interface AudioPlayerLike {
  volume: number;
  seekTo(seconds: number): Promise<void>;
  play(): void;
  remove(): void;
}

export interface AudioModeConfig {
  readonly playsInSilentMode: false;
  readonly interruptionMode: 'mixWithOthers';
  readonly shouldPlayInBackground: false;
  readonly allowsRecording: false;
  readonly shouldRouteThroughEarpiece: false;
}

export const HAKI_NATIVE_AUDIO_MODE: AudioModeConfig = {
  playsInSilentMode: false,
  interruptionMode: 'mixWithOthers',
  shouldPlayInBackground: false,
  allowsRecording: false,
  shouldRouteThroughEarpiece: false,
};

export interface AudioDriver {
  readonly configureAudioMode: (mode: AudioModeConfig) => Promise<void>;
  readonly createPlayer: (cue: MechanicalCueKey) => AudioPlayerLike;
}

let cachedDefaultDriver: AudioDriver | null = null;
let overrideDriver: AudioDriver | null = null;

const players = new Map<MechanicalCueKey, AudioPlayerLike>();
let isPreloaded = false;
let preloadPromise: Promise<void> | null = null;

function getDefaultExpoAudioDriver(): AudioDriver {
  if (cachedDefaultDriver) return cachedDefaultDriver;
  // Lazy require ensures Metro bundles all 5 static `.wav` assets via audioMap while Node tests can inject a mock driver.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExpoAudio = require('expo-audio') as typeof import('expo-audio');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { HAKI_AUDIO_CUES } = require('../assets/audioMap') as typeof import('../assets/audioMap');

  cachedDefaultDriver = {
    configureAudioMode: (mode) => ExpoAudio.setAudioModeAsync(mode),
    createPlayer: (cue) => ExpoAudio.createAudioPlayer(HAKI_AUDIO_CUES[cue]),
  };
  return cachedDefaultDriver;
}

function getActiveDriver(): AudioDriver {
  return overrideDriver ?? getDefaultExpoAudioDriver();
}

export function resolveCueGain(level: SoundLevel): number {
  return SOUND_LEVEL_GAIN[level] ?? 0.0;
}

export function isAudioPreloaded(): boolean {
  return isPreloaded;
}

/**
 * Configures non-interrupting audio mode (`mixWithOthers` + `playsInSilentMode: false`) and
 * preloads all 5 bundled PCM `.wav` cues. Idempotent and concurrency-safe.
 */
export async function preloadAudioCues(): Promise<void> {
  if (isPreloaded) return;
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    try {
      const driver = getActiveDriver();
      await driver.configureAudioMode(HAKI_NATIVE_AUDIO_MODE);
      for (const key of MECHANICAL_CUE_KEYS) {
        if (!players.has(key)) {
          const player = driver.createPlayer(key);
          player.volume = resolveCueGain(usePreferencesStore.getState().soundLevel);
          players.set(key, player);
        }
      }
      isPreloaded = true;
    } catch {
      // Audio initialization failure must never crash workout logging
      isPreloaded = false;
    } finally {
      preloadPromise = null;
    }
  })();

  return preloadPromise;
}

/**
 * Releases every preloaded `AudioPlayer` and frees native memory.
 */
export function unloadAudioCues(): void {
  for (const player of players.values()) {
    try {
      player.remove();
    } catch {
      // Ignore release errors during teardown
    }
  }
  players.clear();
  isPreloaded = false;
  preloadPromise = null;
}

async function replayPlayerAtGain(cue: MechanicalCueKey, gain: number): Promise<boolean> {
  if (gain <= 0) return false;
  if (!isPreloaded) {
    // Guard: never call play() before preload finishes; kick off lazy preload for subsequent taps
    void preloadAudioCues();
    return false;
  }

  const player = players.get(cue);
  if (!player) return false;

  try {
    player.volume = gain;
    await player.seekTo(0);
    player.play();
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a preloaded mechanical cue at the user's persisted `soundLevel` gain (`0.0 / 0.62 / 1.0`).
 */
export function playCue(cue: MechanicalCueKey): Promise<boolean> {
  const { soundLevel, soundEnabled } = usePreferencesStore.getState();
  if (!soundEnabled || soundLevel === 'off') {
    return Promise.resolve(false);
  }
  return replayPlayerAtGain(cue, resolveCueGain(soundLevel));
}

/**
 * Instant acoustic preview for the 3-step Settings control (`Off / Subtle / Crisp`).
 * Uses the explicitly requested level's gain (`0.0 / 0.62 / 1.0`) rather than waiting on store state.
 */
export async function playSoundPreview(
  level: SoundLevel,
  cue: MechanicalCueKey = 'medium'
): Promise<boolean> {
  const gain = resolveCueGain(level);
  if (gain <= 0) return false;
  if (!isPreloaded) {
    await preloadAudioCues();
  }
  return replayPlayerAtGain(cue, gain);
}

export const audio = {
  preload: preloadAudioCues,
  unload: unloadAudioCues,
  isPreloaded: isAudioPreloaded,
  playCue,
  playSoundPreview,
  tick: () => playCue('tick'),
  light: () => playCue('light'),
  medium: () => playCue('medium'),
  heavy: () => playCue('heavy'),
  success: () => playCue('success'),
};

/** Test hooks for deterministic gain/replay verification in Node. */
export function setAudioDriverForTest(driver: AudioDriver | null): void {
  unloadAudioCues();
  overrideDriver = driver;
}
