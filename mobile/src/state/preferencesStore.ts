/**
 * HAKI Native Preferences Store (100% Zero-DOM / React Native Pure Zustand)
 *
 * SQLite app_settings hydration/persistence wires in Phase 2 via expo-sqlite.
 * Keeps `soundLevel` (`off` | `subtle` | `crisp`) and derived `soundEnabled`
 * in strict lockstep, including legacy backup fallback.
 */

import { create } from 'zustand';
import {
  DEFAULT_BAR_WEIGHT_KG,
  STANDARD_METRIC_PLATES_KG,
} from '../domain/plates';
import type { VolumeLandmarkPreset } from '../domain/fatigue';
import type {
  GymSetup,
  ProfileGoal,
  ThemeMode,
  ThemePreference,
  WeightUnit,
} from '../domain/types';

export type SoundLevel = 'off' | 'subtle' | 'crisp';

type PersistablePrefKey =
  | 'themePreference'
  | 'unit'
  | 'weightIncrementKg'
  | 'weightIncrementLb'
  | 'defaultRestSeconds'
  | 'autoStartRest'
  | 'autoAdvanceExercise'
  | 'trainingInsightsEnabled'
  | 'hapticsEnabled'
  | 'soundLevel'
  | 'soundEnabled'
  | 'barWeightKg'
  | 'availablePlatesKg'
  | 'volumeLandmarkPreset'
  | 'profileDisplayName'
  | 'profileAvatarUri'
  | 'profileGoal'
  | 'gymSetup'
  | 'onboardingCompleted';

export function sanitizeSoundLevel(raw: unknown, fallback: SoundLevel = 'subtle'): SoundLevel {
  if (raw === 'off' || raw === 'subtle' || raw === 'crisp') return raw;
  return fallback;
}

export function resolveSystemThemeMode(): ThemeMode {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rn = require('react-native') as {
      Appearance?: { getColorScheme?: () => 'light' | 'dark' | null | undefined };
    };
    const scheme = rn?.Appearance?.getColorScheme?.();
    if (scheme === 'light') return 'light';
  } catch {
    // Node test runtime without React Native bridge defaults cleanly to Dark Carbon
  }
  return 'dark';
}

export function resolveThemePreference(pref: ThemePreference): ThemeMode {
  return pref === 'system' ? resolveSystemThemeMode() : pref;
}

/**
 * Subscribes to native OS light/dark appearance changes for `themePreference === 'system'`.
 * Returns an unsubscribe function; safe no-op outside React Native runtime.
 */
export function subscribeToSystemTheme(): () => void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rn = require('react-native') as {
      Appearance?: {
        addChangeListener?: (
          listener: (preferences: { colorScheme: 'light' | 'dark' | null | undefined }) => void
        ) => { remove: () => void };
      };
    };
    const sub = rn?.Appearance?.addChangeListener?.(({ colorScheme }) => {
      const resolved: ThemeMode = colorScheme === 'light' ? 'light' : 'dark';
      usePreferencesStore.getState().syncSystemTheme(resolved);
    });
    return () => {
      sub?.remove();
    };
  } catch {
    return () => {};
  }
}

type AvatarCleanupHandler = (oldUri: string) => void;
let avatarCleanupHandler: AvatarCleanupHandler | null = null;

/**
 * Registers the native file cleanup callback (e.g. `deletePersistedMediaFile`) so replacing
 * or clearing `profileAvatarUri` automatically removes orphaned files in `Paths.document`.
 */
export function registerAvatarCleanupHandler(handler: AvatarCleanupHandler | null): void {
  avatarCleanupHandler = handler;
}

function sanitizeThemePreference(pref?: unknown): ThemePreference {
  if (pref === 'system' || pref === 'light' || pref === 'dark') return pref;
  return 'system';
}

function sanitizeBarWeight(kg?: number): number {
  if (typeof kg === 'number' && Number.isFinite(kg) && kg >= 5 && kg <= 50) {
    return Math.round(kg * 4) / 4;
  }
  return DEFAULT_BAR_WEIGHT_KG;
}

function sanitizePlates(plates?: readonly number[]): readonly number[] {
  if (!Array.isArray(plates) || plates.length === 0) {
    return STANDARD_METRIC_PLATES_KG;
  }
  const cleaned = Array.from(
    new Set(
      plates
        .filter((p) => typeof p === 'number' && Number.isFinite(p) && p > 0 && p <= 50)
        .map((p) => Math.round(p * 4) / 4)
    )
  ).sort((a, b) => b - a);
  return cleaned.length > 0 ? cleaned : STANDARD_METRIC_PLATES_KG;
}

function sanitizeVolumePreset(preset?: string): VolumeLandmarkPreset {
  if (preset === 'beginner' || preset === 'intermediate' || preset === 'advanced') {
    return preset;
  }
  return 'intermediate';
}

function sanitizeProfileGoal(goal?: string): ProfileGoal {
  if (goal === 'Strength' || goal === 'Hypertrophy' || goal === 'Recomp' || goal === 'General') {
    return goal;
  }
  return 'Strength';
}

function sanitizeGymSetup(setup?: unknown): GymSetup {
  if (setup === 'full_gym' || setup === 'barbell_db' || setup === 'home_db') {
    return setup;
  }
  return 'full_gym';
}

function sanitizeDisplayName(name?: string): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed.length > 0 ? trimmed.slice(0, 32) : 'Athlete';
}

function sanitizeRestSeconds(seconds?: number): number {
  if (typeof seconds === 'number' && Number.isFinite(seconds)) {
    return Math.max(15, Math.min(600, Math.round(seconds)));
  }
  return 90;
}

export interface PreferencesState {
  readonly themePreference: ThemePreference;
  readonly theme: ThemeMode;
  readonly unit: WeightUnit;
  readonly weightIncrementKg: number;
  readonly weightIncrementLb: number;
  readonly defaultRestSeconds: number;
  readonly autoStartRest: boolean;
  readonly autoAdvanceExercise: boolean;
  readonly trainingInsightsEnabled: boolean;
  readonly hapticsEnabled: boolean;
  readonly soundLevel: SoundLevel;
  readonly soundEnabled: boolean;
  readonly barWeightKg: number;
  readonly availablePlatesKg: readonly number[];
  readonly volumeLandmarkPreset: VolumeLandmarkPreset;
  readonly profileDisplayName: string;
  readonly profileAvatarUri: string | null;
  readonly profileGoal: ProfileGoal;
  readonly gymSetup: GymSetup;
  readonly onboardingCompleted: boolean;
  setThemePreference: (pref: ThemePreference) => void;
  syncSystemTheme: (resolvedMode: ThemeMode) => void;
  setTheme: (theme: ThemeMode) => void;
  setUnit: (unit: WeightUnit) => void;
  setWeightIncrement: (step: number) => void;
  setDefaultRestSeconds: (seconds: number) => void;
  setAutoStartRest: (enabled: boolean) => void;
  setAutoAdvanceExercise: (enabled: boolean) => void;
  setTrainingInsightsEnabled: (enabled: boolean) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setSoundLevel: (level: SoundLevel) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setBarWeightKg: (kg: number) => void;
  setAvailablePlatesKg: (plates: readonly number[]) => void;
  setVolumeLandmarkPreset: (preset: VolumeLandmarkPreset) => void;
  setProfileDisplayName: (name: string) => void;
  setProfileAvatarUri: (uri: string | null) => void;
  setProfileGoal: (goal: ProfileGoal) => void;
  setGymSetup: (setup: GymSetup) => void;
  setOnboardingCompleted: (completed: boolean) => void;
  hydrateFromProfile: (
    prefs: {
      readonly themePreference?: ThemePreference;
      readonly theme?: ThemeMode;
      readonly unit: WeightUnit;
      readonly weightIncrementKg: number;
      readonly weightIncrementLb: number;
      readonly defaultRestSeconds: number;
      readonly autoStartRest: boolean;
      readonly autoAdvanceExercise?: boolean;
      readonly trainingInsightsEnabled?: boolean;
      readonly hapticsEnabled: boolean;
      readonly soundLevel?: SoundLevel | null;
      readonly soundEnabled: boolean;
      readonly barWeightKg?: number;
      readonly availablePlatesKg?: readonly number[];
      readonly volumeLandmarkPreset?: VolumeLandmarkPreset;
      readonly profileDisplayName?: string;
      readonly profileAvatarUri?: string | null;
      readonly profileGoal?: ProfileGoal;
      readonly gymSetup?: GymSetup;
      readonly onboardingCompleted?: boolean;
    },
    options?: { readonly force?: boolean }
  ) => void;
}

const lockedKeySet = new Set<PersistablePrefKey>();

export function clearPersistedPreferences(): void {
  lockedKeySet.clear();
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  themePreference: 'dark',
  theme: 'dark',
  unit: 'kg',
  weightIncrementKg: 2.5,
  weightIncrementLb: 5,
  defaultRestSeconds: 90,
  autoStartRest: true,
  autoAdvanceExercise: true,
  trainingInsightsEnabled: true,
  hapticsEnabled: true,
  soundLevel: 'subtle',
  soundEnabled: true,
  barWeightKg: DEFAULT_BAR_WEIGHT_KG,
  availablePlatesKg: STANDARD_METRIC_PLATES_KG,
  volumeLandmarkPreset: 'intermediate',
  profileDisplayName: 'Athlete',
  profileAvatarUri: null,
  profileGoal: 'Strength',
  gymSetup: 'full_gym',
  onboardingCompleted: false,

  setThemePreference: (pref) => {
    const clean = sanitizeThemePreference(pref);
    lockedKeySet.add('themePreference');
    set({ themePreference: clean, theme: resolveThemePreference(clean) });
  },

  syncSystemTheme: (resolvedMode) => {
    if (get().themePreference !== 'system') return;
    if (get().theme === resolvedMode) return;
    set({ theme: resolvedMode });
  },

  setTheme: (theme) => {
    lockedKeySet.add('themePreference');
    set({ themePreference: theme, theme });
  },

  setUnit: (unit) => {
    const clean: WeightUnit = unit === 'lb' ? 'lb' : 'kg';
    lockedKeySet.add('unit');
    set({ unit: clean });
  },

  setWeightIncrement: (step) => {
    if (!Number.isFinite(step) || step <= 0) return;
    if (get().unit === 'lb') {
      lockedKeySet.add('weightIncrementLb');
      set({ weightIncrementLb: step });
    } else {
      lockedKeySet.add('weightIncrementKg');
      set({ weightIncrementKg: step });
    }
  },

  setDefaultRestSeconds: (defaultRestSeconds) => {
    lockedKeySet.add('defaultRestSeconds');
    set({ defaultRestSeconds: sanitizeRestSeconds(defaultRestSeconds) });
  },

  setAutoStartRest: (autoStartRest) => {
    lockedKeySet.add('autoStartRest');
    set({ autoStartRest });
  },

  setAutoAdvanceExercise: (autoAdvanceExercise) => {
    lockedKeySet.add('autoAdvanceExercise');
    set({ autoAdvanceExercise });
  },

  setTrainingInsightsEnabled: (trainingInsightsEnabled) => {
    lockedKeySet.add('trainingInsightsEnabled');
    set({ trainingInsightsEnabled });
  },

  setHapticsEnabled: (enabled) => {
    lockedKeySet.add('hapticsEnabled');
    set({ hapticsEnabled: enabled });
  },

  setSoundLevel: (level) => {
    const clean = sanitizeSoundLevel(level, 'subtle');
    lockedKeySet.add('soundLevel');
    lockedKeySet.add('soundEnabled');
    set({ soundLevel: clean, soundEnabled: clean !== 'off' });
  },

  setSoundEnabled: (enabled) => {
    const cur = get().soundLevel;
    const nextLevel: SoundLevel = !enabled ? 'off' : cur === 'off' ? 'subtle' : cur;
    lockedKeySet.add('soundLevel');
    lockedKeySet.add('soundEnabled');
    set({ soundLevel: nextLevel, soundEnabled: nextLevel !== 'off' });
  },

  setBarWeightKg: (kg) => {
    lockedKeySet.add('barWeightKg');
    set({ barWeightKg: sanitizeBarWeight(kg) });
  },

  setAvailablePlatesKg: (plates) => {
    lockedKeySet.add('availablePlatesKg');
    set({ availablePlatesKg: sanitizePlates(plates) });
  },

  setVolumeLandmarkPreset: (preset) => {
    lockedKeySet.add('volumeLandmarkPreset');
    set({ volumeLandmarkPreset: sanitizeVolumePreset(preset) });
  },

  setProfileDisplayName: (name) => {
    lockedKeySet.add('profileDisplayName');
    set({ profileDisplayName: sanitizeDisplayName(name) });
  },

  setProfileAvatarUri: (uri) => {
    const prevUri = get().profileAvatarUri;
    const nextUri = uri && uri.trim().length > 0 ? uri : null;
    lockedKeySet.add('profileAvatarUri');
    set({ profileAvatarUri: nextUri });
    if (prevUri && prevUri !== nextUri && avatarCleanupHandler) {
      try {
        avatarCleanupHandler(prevUri);
      } catch {
        // Non-fatal file cleanup
      }
    }
  },

  setProfileGoal: (goal) => {
    lockedKeySet.add('profileGoal');
    set({ profileGoal: sanitizeProfileGoal(goal) });
  },

  setGymSetup: (setup) => {
    lockedKeySet.add('gymSetup');
    set({ gymSetup: sanitizeGymSetup(setup) });
  },

  setOnboardingCompleted: (onboardingCompleted) => {
    lockedKeySet.add('onboardingCompleted');
    set({ onboardingCompleted });
  },

  hydrateFromProfile: (prefs, options) => {
    const force = Boolean(options?.force);
    if (force) {
      lockedKeySet.clear();
    }
    const cur = get();
    const canOverwrite = (key: PersistablePrefKey): boolean => force || !lockedKeySet.has(key);

    const nextThemePref = canOverwrite('themePreference')
      ? prefs.themePreference
        ? sanitizeThemePreference(prefs.themePreference)
        : prefs.theme
          ? sanitizeThemePreference(prefs.theme)
          : cur.themePreference
      : cur.themePreference;

    const nextTheme = resolveThemePreference(nextThemePref);
    const nextUnit = canOverwrite('unit') ? prefs.unit : cur.unit;
    const nextIncKg = canOverwrite('weightIncrementKg')
      ? prefs.weightIncrementKg
      : cur.weightIncrementKg;
    const nextIncLb = canOverwrite('weightIncrementLb')
      ? prefs.weightIncrementLb
      : cur.weightIncrementLb;
    const nextRest = canOverwrite('defaultRestSeconds')
      ? sanitizeRestSeconds(prefs.defaultRestSeconds)
      : cur.defaultRestSeconds;
    const nextAutoRest = canOverwrite('autoStartRest') ? prefs.autoStartRest : cur.autoStartRest;
    const nextAutoAdv = canOverwrite('autoAdvanceExercise')
      ? (prefs.autoAdvanceExercise ?? cur.autoAdvanceExercise)
      : cur.autoAdvanceExercise;
    const nextInsights = canOverwrite('trainingInsightsEnabled')
      ? (prefs.trainingInsightsEnabled ?? cur.trainingInsightsEnabled)
      : cur.trainingInsightsEnabled;
    const nextHaptics = canOverwrite('hapticsEnabled') ? prefs.hapticsEnabled : cur.hapticsEnabled;
    const canOverwriteSound = canOverwrite('soundLevel') && canOverwrite('soundEnabled');
    const resolvedIncomingLevel: SoundLevel =
      prefs.soundLevel !== undefined && prefs.soundLevel !== null
        ? sanitizeSoundLevel(prefs.soundLevel, prefs.soundEnabled ? 'subtle' : 'off')
        : prefs.soundEnabled
          ? cur.soundLevel === 'off'
            ? 'subtle'
            : cur.soundLevel
          : 'off';
    const nextSoundLevel: SoundLevel = canOverwriteSound ? resolvedIncomingLevel : cur.soundLevel;
    const nextSound = nextSoundLevel !== 'off';
    const nextBar = canOverwrite('barWeightKg')
      ? sanitizeBarWeight(prefs.barWeightKg)
      : cur.barWeightKg;
    const nextPlates = canOverwrite('availablePlatesKg')
      ? sanitizePlates(prefs.availablePlatesKg)
      : cur.availablePlatesKg;
    const nextPreset = canOverwrite('volumeLandmarkPreset')
      ? sanitizeVolumePreset(prefs.volumeLandmarkPreset ?? cur.volumeLandmarkPreset)
      : cur.volumeLandmarkPreset;
    const nextDisplayName =
      canOverwrite('profileDisplayName') && prefs.profileDisplayName !== undefined
        ? sanitizeDisplayName(prefs.profileDisplayName)
        : cur.profileDisplayName;
    const nextAvatar =
      canOverwrite('profileAvatarUri') && prefs.profileAvatarUri !== undefined
        ? prefs.profileAvatarUri
        : cur.profileAvatarUri;
    const nextGoal =
      canOverwrite('profileGoal') && prefs.profileGoal !== undefined
        ? sanitizeProfileGoal(prefs.profileGoal)
        : cur.profileGoal;
    const nextGymSetup =
      canOverwrite('gymSetup') && prefs.gymSetup !== undefined
        ? sanitizeGymSetup(prefs.gymSetup)
        : cur.gymSetup;
    const nextOnboarding =
      canOverwrite('onboardingCompleted') && prefs.onboardingCompleted !== undefined
        ? Boolean(prefs.onboardingCompleted)
        : cur.onboardingCompleted;

    set({
      themePreference: nextThemePref,
      theme: nextTheme,
      unit: nextUnit,
      weightIncrementKg: nextIncKg,
      weightIncrementLb: nextIncLb,
      defaultRestSeconds: nextRest,
      autoStartRest: nextAutoRest,
      autoAdvanceExercise: nextAutoAdv,
      trainingInsightsEnabled: nextInsights,
      hapticsEnabled: nextHaptics,
      soundLevel: nextSoundLevel,
      soundEnabled: nextSound,
      barWeightKg: nextBar,
      availablePlatesKg: nextPlates,
      volumeLandmarkPreset: nextPreset,
      profileDisplayName: nextDisplayName,
      profileAvatarUri: nextAvatar,
      profileGoal: nextGoal,
      gymSetup: nextGymSetup,
      onboardingCompleted: nextOnboarding,
    });
  },
}));
