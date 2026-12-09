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
import {
  sanitizeSoundLevel,
  setSoundLevel as setNativeSoundLevel,
  type SoundLevel,
} from '../native/audio';
import { setHapticsEnabled } from '../native/haptics';

export type { SoundLevel };

export const PREFS_STORAGE_KEY = 'haki_user_prefs_v2';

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

interface StoredPrefsPayload {
  themePreference?: ThemePreference;
  unit?: WeightUnit;
  weightIncrementKg?: number;
  weightIncrementLb?: number;
  defaultRestSeconds?: number;
  autoStartRest?: boolean;
  autoAdvanceExercise?: boolean;
  trainingInsightsEnabled?: boolean;
  hapticsEnabled?: boolean;
  soundLevel?: SoundLevel;
  soundEnabled?: boolean;
  barWeightKg?: number;
  availablePlatesKg?: readonly number[];
  volumeLandmarkPreset?: VolumeLandmarkPreset;
  profileDisplayName?: string;
  profileAvatarUri?: string | null;
  profileGoal?: ProfileGoal;
  gymSetup?: GymSetup;
  onboardingCompleted?: boolean;
  lockedKeys?: Partial<Record<PersistablePrefKey, boolean>>;
}

export function resolveSystemThemeMode(): ThemeMode {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  }
  return 'dark';
}

export function resolveThemePreference(pref: ThemePreference): ThemeMode {
  return pref === 'system' ? resolveSystemThemeMode() : pref;
}

function sanitizeThemePreference(pref?: unknown): ThemePreference {
  if (pref === 'system' || pref === 'light' || pref === 'dark') {
    return pref;
  }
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

function readStoredPrefs(): StoredPrefsPayload {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredPrefsPayload;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeStoredPrefs(payload: StoredPrefsPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Gracefully handle storage quota overflow: retry without avatar URI if needed
    if (payload.profileAvatarUri) {
      try {
        window.localStorage.setItem(
          PREFS_STORAGE_KEY,
          JSON.stringify({ ...payload, profileAvatarUri: null })
        );
      } catch {
        // Ignore restricted storage environments
      }
    }
  }
}

export function clearPersistedPreferences(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PREFS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// Synchronous pre-mount hydration so zero UI flashes or settings overturns can occur
const initialStored = readStoredPrefs();
const initialLockedKeys: Partial<Record<PersistablePrefKey, boolean>> = {
  ...(initialStored.lockedKeys ?? {}),
};

const initialThemePreference: ThemePreference = initialStored.themePreference
  ? sanitizeThemePreference(initialStored.themePreference)
  : 'dark';
const initialTheme: ThemeMode = resolveThemePreference(initialThemePreference);
const initialUnit: WeightUnit = initialStored.unit === 'lb' ? 'lb' : 'kg';
const initialHapticsEnabled =
  typeof initialStored.hapticsEnabled === 'boolean' ? initialStored.hapticsEnabled : true;
const initialSoundLevel: SoundLevel =
  initialStored.soundLevel !== undefined
    ? sanitizeSoundLevel(initialStored.soundLevel, 'subtle')
    : initialStored.soundEnabled === false
      ? 'off'
      : 'subtle';
const initialSoundEnabled = initialSoundLevel !== 'off';

// Immediately synchronize native hardware singletons with persisted preferences at startup
setHapticsEnabled(initialHapticsEnabled);
setNativeSoundLevel(initialSoundLevel);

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

const lockedKeySet = new Set<PersistablePrefKey>(
  Object.entries(initialLockedKeys)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k as PersistablePrefKey)
);

function persistCurrentState(
  state: PreferencesState,
  lockKeys: readonly PersistablePrefKey[] = []
): void {
  for (const key of lockKeys) {
    lockedKeySet.add(key);
  }
  const lockedRecord: Partial<Record<PersistablePrefKey, boolean>> = {};
  lockedKeySet.forEach((k) => {
    lockedRecord[k] = true;
  });
  writeStoredPrefs({
    themePreference: state.themePreference,
    unit: state.unit,
    weightIncrementKg: state.weightIncrementKg,
    weightIncrementLb: state.weightIncrementLb,
    defaultRestSeconds: state.defaultRestSeconds,
    autoStartRest: state.autoStartRest,
    autoAdvanceExercise: state.autoAdvanceExercise,
    trainingInsightsEnabled: state.trainingInsightsEnabled,
    hapticsEnabled: state.hapticsEnabled,
    soundLevel: state.soundLevel,
    soundEnabled: state.soundLevel !== 'off',
    barWeightKg: state.barWeightKg,
    availablePlatesKg: state.availablePlatesKg,
    volumeLandmarkPreset: state.volumeLandmarkPreset,
    profileDisplayName: state.profileDisplayName,
    profileAvatarUri: state.profileAvatarUri,
    profileGoal: state.profileGoal,
    gymSetup: state.gymSetup,
    onboardingCompleted: state.onboardingCompleted,
    lockedKeys: lockedRecord,
  });
}

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  themePreference: initialThemePreference,
  theme: initialTheme,
  unit: initialUnit,
  weightIncrementKg:
    typeof initialStored.weightIncrementKg === 'number' &&
    Number.isFinite(initialStored.weightIncrementKg) &&
    initialStored.weightIncrementKg > 0
      ? initialStored.weightIncrementKg
      : 2.5,
  weightIncrementLb:
    typeof initialStored.weightIncrementLb === 'number' &&
    Number.isFinite(initialStored.weightIncrementLb) &&
    initialStored.weightIncrementLb > 0
      ? initialStored.weightIncrementLb
      : 5,
  defaultRestSeconds: sanitizeRestSeconds(initialStored.defaultRestSeconds),
  autoStartRest:
    typeof initialStored.autoStartRest === 'boolean' ? initialStored.autoStartRest : true,
  autoAdvanceExercise:
    typeof initialStored.autoAdvanceExercise === 'boolean'
      ? initialStored.autoAdvanceExercise
      : true,
  trainingInsightsEnabled:
    typeof initialStored.trainingInsightsEnabled === 'boolean'
      ? initialStored.trainingInsightsEnabled
      : true,
  hapticsEnabled: initialHapticsEnabled,
  soundLevel: initialSoundLevel,
  soundEnabled: initialSoundEnabled,
  barWeightKg: sanitizeBarWeight(initialStored.barWeightKg),
  availablePlatesKg: sanitizePlates(initialStored.availablePlatesKg),
  volumeLandmarkPreset: sanitizeVolumePreset(initialStored.volumeLandmarkPreset),
  profileDisplayName: sanitizeDisplayName(initialStored.profileDisplayName),
  profileAvatarUri:
    typeof initialStored.profileAvatarUri === 'string' &&
    initialStored.profileAvatarUri.trim().length > 0
      ? initialStored.profileAvatarUri
      : null,
  profileGoal: sanitizeProfileGoal(initialStored.profileGoal),
  gymSetup: sanitizeGymSetup(initialStored.gymSetup),
  onboardingCompleted: Boolean(initialStored.onboardingCompleted),

  setThemePreference: (pref) => {
    const clean = sanitizeThemePreference(pref);
    const resolved = resolveThemePreference(clean);
    set({ themePreference: clean, theme: resolved });
    persistCurrentState(get(), ['themePreference']);
  },

  syncSystemTheme: (resolvedMode) => {
    if (get().themePreference !== 'system') return;
    if (get().theme === resolvedMode) return;
    set({ theme: resolvedMode });
  },

  setTheme: (theme) => {
    set({ themePreference: theme, theme });
    persistCurrentState(get(), ['themePreference']);
  },

  setUnit: (unit) => {
    const clean: WeightUnit = unit === 'lb' ? 'lb' : 'kg';
    set({ unit: clean });
    persistCurrentState(get(), ['unit']);
  },

  setWeightIncrement: (step) => {
    if (!Number.isFinite(step) || step <= 0) return;
    if (get().unit === 'lb') {
      set({ weightIncrementLb: step });
      persistCurrentState(get(), ['weightIncrementLb']);
    } else {
      set({ weightIncrementKg: step });
      persistCurrentState(get(), ['weightIncrementKg']);
    }
  },

  setDefaultRestSeconds: (defaultRestSeconds) => {
    set({ defaultRestSeconds: sanitizeRestSeconds(defaultRestSeconds) });
    persistCurrentState(get(), ['defaultRestSeconds']);
  },

  setAutoStartRest: (autoStartRest) => {
    set({ autoStartRest });
    persistCurrentState(get(), ['autoStartRest']);
  },

  setAutoAdvanceExercise: (autoAdvanceExercise) => {
    set({ autoAdvanceExercise });
    persistCurrentState(get(), ['autoAdvanceExercise']);
  },

  setTrainingInsightsEnabled: (trainingInsightsEnabled) => {
    set({ trainingInsightsEnabled });
    persistCurrentState(get(), ['trainingInsightsEnabled']);
  },

  setHapticsEnabled: (enabled) => {
    setHapticsEnabled(enabled);
    set({ hapticsEnabled: enabled });
    persistCurrentState(get(), ['hapticsEnabled']);
  },

  setSoundLevel: (level) => {
    const clean = sanitizeSoundLevel(level, 'subtle');
    setNativeSoundLevel(clean);
    set({ soundLevel: clean, soundEnabled: clean !== 'off' });
    persistCurrentState(get(), ['soundLevel', 'soundEnabled']);
  },

  setSoundEnabled: (enabled) => {
    const cur = get().soundLevel;
    const nextLevel: SoundLevel = !enabled ? 'off' : cur === 'off' ? 'subtle' : cur;
    setNativeSoundLevel(nextLevel);
    set({ soundLevel: nextLevel, soundEnabled: nextLevel !== 'off' });
    persistCurrentState(get(), ['soundLevel', 'soundEnabled']);
  },

  setBarWeightKg: (kg) => {
    set({ barWeightKg: sanitizeBarWeight(kg) });
    persistCurrentState(get(), ['barWeightKg']);
  },

  setAvailablePlatesKg: (plates) => {
    set({ availablePlatesKg: sanitizePlates(plates) });
    persistCurrentState(get(), ['availablePlatesKg']);
  },

  setVolumeLandmarkPreset: (preset) => {
    set({ volumeLandmarkPreset: sanitizeVolumePreset(preset) });
    persistCurrentState(get(), ['volumeLandmarkPreset']);
  },

  setProfileDisplayName: (name) => {
    set({ profileDisplayName: sanitizeDisplayName(name) });
    persistCurrentState(get(), ['profileDisplayName']);
  },

  setProfileAvatarUri: (uri) => {
    set({ profileAvatarUri: uri && uri.trim().length > 0 ? uri : null });
    persistCurrentState(get(), ['profileAvatarUri']);
  },

  setProfileGoal: (goal) => {
    set({ profileGoal: sanitizeProfileGoal(goal) });
    persistCurrentState(get(), ['profileGoal']);
  },

  setGymSetup: (setup) => {
    set({ gymSetup: sanitizeGymSetup(setup) });
    persistCurrentState(get(), ['gymSetup']);
  },

  setOnboardingCompleted: (onboardingCompleted) => {
    set({ onboardingCompleted });
    persistCurrentState(get(), ['onboardingCompleted']);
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

    // Keep native singletons in exact lockstep with the resolved state
    setHapticsEnabled(nextHaptics);
    setNativeSoundLevel(nextSoundLevel);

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

    if (force) {
      persistCurrentState(get(), []);
    }
  },
}));
