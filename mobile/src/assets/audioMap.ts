/**
 * HAKI Native Mechanical Tactile Audio Asset Map (Phase 0)
 *
 * 5 calibrated 44.1 kHz 16-bit mono PCM WAV cues bundled offline for expo-audio
 * (configured with mixWithOthers: true in Phase 2 so background music never pauses).
 */

export type MechanicalCueKey = 'tick' | 'light' | 'medium' | 'heavy' | 'success';

export const HAKI_AUDIO_CUES: Record<MechanicalCueKey, number> = {
  tick: require('../../assets/audio/tick.wav'),
  light: require('../../assets/audio/light.wav'),
  medium: require('../../assets/audio/medium.wav'),
  heavy: require('../../assets/audio/heavy.wav'),
  success: require('../../assets/audio/success.wav'),
};
