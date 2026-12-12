/**
 * Scoped Zustand Vault & Active Session Store (Sprint 1 & 2 Hardened)
 *
 * Guarantees:
 * - Immediate SQLite WAL persistence on structural mutations (`logSet`, `toggleSetCompleted`,
 *   `insertWarmupRamp`, `swapExercise`, `moveExercise`, `pauseSession`, `finishWorkout`).
 * - Latest-state-wins ~200 ms coalesced write queue (`1.3b`) for rapid value steppers (`updateSetValues`),
 *   force-flushed on app backgrounding, finish, and discard, serialized over a single write chain.
 * - Atomic `finishWorkout` (`finalizeWorkoutTransaction`) + derived PR recomputation on edit/delete (`1.5`).
 * - Equipment-compatible swap preservation (`2.6`), ID-anchored set undo (`2.6`), and live reorder (`2.5`).
 */

import { create } from 'zustand';
import type { VaultRepository } from '../data/vaultRepository';
import {
  computeE1RM,
  loadModes,
  resolveBodyweightKgAt,
  tapeReview,
  type LoadMode,
  type SetContextTag,
} from '../domain';
import { getExerciseById } from '../domain/exercises/catalog';
import type { VolumeLandmarkPreset } from '../domain/fatigue';
import {
  DEFAULT_BAR_WEIGHT_KG,
  STANDARD_METRIC_PLATES_KG,
} from '../domain/plates';
import { getLocalDateKey } from '../domain/program';
import {
  acknowledgeRestTimer,
  adjustRestTimer,
  createIdleRestTimerState,
  pauseActiveSession,
  resumeActiveSession,
  startRestTimer,
} from '../domain/timers';
import type {
  ActiveSession,
  EquipmentType,
  ExerciseDefinition,
  GymSetup,
  MeasurementEntry,
  ProfileGoal,
  ProgramDay,
  RestTimerState,
  SetType,
  ThemeMode,
  ThemePreference,
  TrainingProgram,
  UserProfile,
  WeightEntry,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../domain/types';
import {
  buildWarmupRampSets,
  createActiveSessionFromProgramDay,
  createEmptyActiveSession,
  finalizeActiveSessionToWorkout,
  getPreviousExerciseSets,
  recomputePRsForWorkouts,
  renumberSets,
} from '../domain/workout';
import {
  buildWorkoutRecordsFromParsedSessions,
  extractBaselinesFromParsedSessions,
  resolveExercisePrefill,
  type ExerciseBaseline,
  type ImportBatchRecord,
  type ImportMode,
  type ParsedSession,
} from '../domain/textImport';
import type { SessionDraftLift } from '../domain/splitBalancer';
import type { SoundLevel } from '../native/audio';
import { restTimerService } from '../native/restTimerService';
import { vaultBackupService } from '../native/vaultBackupService';
import { clearPersistedPreferences, usePreferencesStore } from './preferencesStore';
import { useSheetStore } from './sheetStore';

export interface DeletedSetUndoSnapshot {
  readonly exerciseIndex: number;
  readonly exerciseId: string;
  readonly anchorAfterSetId: string | null;
  readonly fallbackIndex: number;
  readonly setRow: WorkoutSet;
  readonly exerciseName: string;
}

export interface LastLoggedSetCursor {
  readonly exerciseIndex: number;
  readonly exerciseId: string;
  readonly setIndex: number;
  readonly setId: string;
  readonly exerciseName: string;
  readonly prevIsCompleted: boolean;
  readonly prevCompletedAtMs: number | null;
  readonly prevWeightKg: number | null;
  readonly prevReps: number;
  readonly prevRir: number | null;
  readonly prevEffortSelected: boolean;
  readonly prevSetType: SetType;
  readonly prevSetsSnapshot: readonly WorkoutSet[];
  readonly didAutoStartRest: boolean;
  readonly prevRestTimer: RestTimerState;
  readonly autoAdvancedToExerciseIndex?: number | null;
}

export interface CompletedWorkoutSummary {
  readonly workout: WorkoutRecord;
  readonly prCount: number;
}

export interface LogAllExerciseSetsResult {
  readonly loggedCount: number;
  readonly skippedCount: number;
  readonly exerciseCompleted: boolean;
}

export interface ActiveSessionStoreState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly errorMessage: string | null;
  readonly factsVersion: number;
  readonly profile: UserProfile | null;
  readonly activeSession: ActiveSession | null;
  readonly restTimer: RestTimerState;
  readonly lastDeletedSet: DeletedSetUndoSnapshot | null;
  readonly lastLoggedSetCursor: LastLoggedSetCursor | null;
  readonly lastDeletedWorkout: WorkoutRecord | null;
  readonly lastDeletedWeight: WeightEntry | null;
  readonly lastDeletedMeasurement: MeasurementEntry | null;
  readonly lastCompletedSummary: CompletedWorkoutSummary | null;
  readonly exerciseStickyNotes: Readonly<Record<string, string>>;
  readonly exerciseSetupPins: Readonly<Record<string, string>>;
  readonly exerciseBaselines: Readonly<Record<string, ExerciseBaseline>>;
  readonly importBatches: readonly ImportBatchRecord[];
  readonly lastImportBatchId: string | null;
  readonly lastEditedWorkoutSnapshot: { readonly prev: WorkoutRecord; readonly label: string } | null;
  readonly focusedExerciseIndex: number;
  readonly focusedSetIndex: number;

  setActiveFocusCursor: (exerciseIndex: number, setIndex: number) => void;
  bindRepository: (repo: VaultRepository) => void;
  getRepository: () => VaultRepository | null;
  hydrate: (options?: { readonly forcePreferences?: boolean }) => Promise<void>;
  flushPendingSessionWrites: () => Promise<void>;

  startProgramDaySession: (
    day: ProgramDay,
    dateKey: string,
    nowMs?: number,
    isExtra?: boolean
  ) => Promise<ActiveSession>;
  startCustomDraftSession: (params: {
    readonly dayTitle: string;
    readonly programId: string | null;
    readonly programDayId: string | null;
    readonly draftLifts: readonly SessionDraftLift[];
    readonly dateKey: string;
    readonly nowMs?: number;
    readonly alsoUpdateRoutine?: boolean;
  }) => Promise<ActiveSession>;
  swapActiveSessionToProgramDay: (
    day: ProgramDay,
    dateKey: string,
    nowMs?: number
  ) => Promise<ActiveSession>;
  startEmptySession: (name: string, dateKey: string, nowMs?: number) => Promise<ActiveSession>;
  repeatWorkoutSession: (
    source: WorkoutRecord,
    dateKey: string,
    nowMs?: number
  ) => Promise<ActiveSession>;

  logSet: (params: {
    readonly exerciseIndex: number;
    readonly setIndex: number;
    readonly weightKg: number | null;
    readonly reps: number;
    readonly rir?: number | null;
    readonly setType?: SetType;
    readonly nowMs?: number;
    readonly autoStartRest?: boolean;
  }) => Promise<void>;

  applyExercisePrescription: (
    exerciseIndex: number,
    params: {
      readonly weightKg: number | null;
      readonly reps: number;
      readonly rir?: number | null;
    }
  ) => Promise<void>;

  updateSetValues: (
    exerciseIndex: number,
    setIndex: number,
    patch: { readonly weightKg?: number | null; readonly reps?: number; readonly rir?: number | null }
  ) => Promise<void>;

  toggleSetCompleted: (exerciseIndex: number, setIndex: number, nowMs?: number) => Promise<void>;
  updateSetType: (exerciseIndex: number, setIndex: number, setType: SetType) => Promise<void>;
  updateSetLoadMode: (exerciseIndex: number, setIndex: number, loadMode: LoadMode | null) => Promise<void>;
  toggleSetContextTag: (exerciseIndex: number, setIndex: number, tag: SetContextTag) => Promise<void>;
  duplicateSet: (exerciseIndex: number, setIndex: number) => Promise<void>;
  deleteSet: (exerciseIndex: number, setIndex: number) => Promise<void>;
  undoDeleteSet: () => Promise<void>;
  unlogLastCompletedSet: () => Promise<void>;
  clearUndoBanner: () => void;

  addSetToExercise: (exerciseIndex: number) => Promise<void>;
  insertWarmupRamp: (exerciseIndex: number, workingWeightKg: number) => Promise<void>;
  logAllExerciseSets: (exerciseIndex: number, nowMs?: number) => Promise<LogAllExerciseSetsResult>;
  swapExercise: (exerciseIndex: number, newExerciseId: string) => Promise<void>;
  swapExerciseWithLoad: (
    exerciseIndex: number,
    newExerciseId: string,
    convertedWeightKg: number | null,
    perSide?: boolean
  ) => Promise<void>;
  moveExercise: (fromIndex: number, toIndex: number) => Promise<void>;
  togglePairSuperset: (exerciseIndex: number) => Promise<void>;
  addExerciseToSession: (exerciseId: string) => Promise<void>;
  removeExercise: (exerciseIndex: number) => Promise<void>;

  pauseSession: (nowMs?: number) => Promise<void>;
  resumeSession: (nowMs?: number) => Promise<void>;

  startRest: (durationSeconds: number, exerciseName: string | null, nowMs?: number) => Promise<void>;
  adjustRest: (deltaSeconds: number, nowMs?: number) => Promise<void>;
  dismissRest: () => Promise<void>;

  finishWorkout: (params: {
    readonly overrideDurationMinutes?: number;
    readonly overrideCompletedAtMs?: number;
    readonly notes?: string;
    readonly nowMs?: number;
  }) => Promise<CompletedWorkoutSummary | null>;
  discardWorkout: () => Promise<void>;
  clearCompletedSummary: () => void;

  updateWorkoutRecord: (workout: WorkoutRecord) => Promise<void>;
  editCompletedWorkoutRecord: (workout: WorkoutRecord) => Promise<void>;
  undoEditWorkoutRecord: () => Promise<void>;
  clearEditedWorkoutUndo: () => void;
  deleteWorkoutRecord: (workoutId: string) => Promise<WorkoutRecord | null>;
  restoreWorkout: (snapshot?: WorkoutRecord) => Promise<void>;
  clearDeletedWorkoutUndo: () => void;
  logWeightEntry: (params: {
    readonly weightKg: number;
    readonly dateKey: string;
    readonly note?: string;
  }) => Promise<WeightEntry | null>;
  deleteWeightEntry: (entryId: string) => Promise<void>;
  undoDeleteWeight: () => Promise<void>;
  logMeasurementEntry: (
    entry: Omit<MeasurementEntry, 'id' | 'createdAt'>
  ) => Promise<MeasurementEntry | null>;
  deleteMeasurementEntry: (entryId: string) => Promise<void>;
  undoDeleteMeasurement: () => Promise<void>;
  updateProfile: (
    patch: Partial<
      Pick<
        UserProfile,
        | 'name'
        | 'tagline'
        | 'unit'
        | 'defaultRestSeconds'
        | 'autoStartRest'
        | 'hapticsEnabled'
        | 'soundEnabled'
        | 'weightIncrementKg'
        | 'weightIncrementLb'
        | 'hasCompletedSetup'
        | 'lastBackupAt'
        | 'weightGoal'
      >
    >
  ) => Promise<void>;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setSoundLevel: (level: SoundLevel) => Promise<void>;
  setBarWeightKg: (kg: number) => Promise<void>;
  setAvailablePlatesKg: (plates: readonly number[]) => Promise<void>;
  setVolumeLandmarkPreset: (preset: VolumeLandmarkPreset) => Promise<void>;
  setAutoAdvanceExercise: (enabled: boolean) => Promise<void>;
  setTrainingInsightsEnabled: (enabled: boolean) => Promise<void>;
  setProfileDisplayName: (name: string) => Promise<void>;
  setProfileAvatarUri: (uri: string | null) => Promise<void>;
  setProfileGoal: (goal: ProfileGoal) => Promise<void>;
  setGymSetup: (setup: GymSetup) => Promise<void>;
  setOnboardingCompleted: (completed: boolean) => Promise<void>;
  saveExerciseStickyNote: (exerciseId: string, note: string) => Promise<void>;
  saveExerciseSetupPin: (exerciseId: string, pinText: string) => Promise<void>;
  setManualExerciseBaseline: (params: {
    readonly exerciseId: string;
    readonly weightKg: number;
    readonly reps?: number;
    readonly nowIso?: string;
  }) => Promise<ExerciseBaseline | null>;
  clearExerciseBaseline: (exerciseId: string) => Promise<void>;
  updateProgram: (program: TrainingProgram) => Promise<void>;
  addCustomExercise: (def: ExerciseDefinition) => Promise<void>;
  commitImportedWorkouts: (params: {
    readonly workouts: readonly WorkoutRecord[];
    readonly newCustomExercises?: readonly ExerciseDefinition[];
  }) => Promise<WorkoutRecord[]>;
  commitSmartImport: (params: {
    readonly mode: ImportMode;
    readonly sessions: readonly ParsedSession[];
    readonly newCustomExercises?: readonly ExerciseDefinition[];
    readonly customIdByBlockId?: Readonly<Record<string, string>>;
    readonly seedPR?: boolean;
    readonly markTodayComplete?: boolean;
    readonly programId?: string | null;
    readonly programDayId?: string | null;
    readonly nowIso?: string;
  }) => Promise<{ readonly batchId: string; readonly workoutsAdded: number; readonly baselinesUpdated: number }>;
  undoImportBatch: (batchId: string) => Promise<boolean>;
  clearLastImportBatchBanner: () => void;
  resetAllData: () => Promise<void>;
}

const SESSION_COALESCE_DEBOUNCE_MS = 200;

let boundRepo: VaultRepository | null = null;
let sessionWriteChain: Promise<void> = Promise.resolve();
let profileMutationChain: Promise<void> = Promise.resolve();
let pendingCoalescedSession: { session: ActiveSession; nowMs: number } | null = null;
let pendingCoalescedTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlushWaiters: Array<() => void> = [];
const overlayResetHandlers = new Set<() => void>();

/**
 * Registers a root overlay/navigation reset callback invoked synchronously
 * during `resetAllData()` so Phase 5/6 sheets and overlays cannot stay mounted
 * over a freshly wiped vault.
 */
export function registerOverlayResetHandler(fn: () => void): () => void {
  overlayResetHandlers.add(fn);
  return () => {
    overlayResetHandlers.delete(fn);
  };
}

function enqueueSessionWrite(fn: () => Promise<void>): Promise<void> {
  const next = sessionWriteChain.then(fn, fn);
  sessionWriteChain = next.catch(() => undefined);
  return next;
}

function enqueueProfileMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = profileMutationChain.then(fn, fn);
  profileMutationChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function clearPendingDebounceTimer(): void {
  if (pendingCoalescedTimer !== null) {
    clearTimeout(pendingCoalescedTimer);
    pendingCoalescedTimer = null;
  }
}

function resolveFlushWaiters(): void {
  if (pendingFlushWaiters.length === 0) return;
  const waiters = pendingFlushWaiters;
  pendingFlushWaiters = [];
  for (const resolve of waiters) resolve();
}

async function flushPendingSessionWriteQueue(): Promise<void> {
  clearPendingDebounceTimer();
  const payload = pendingCoalescedSession;
  pendingCoalescedSession = null;
  if (payload && boundRepo) {
    const repo = boundRepo;
    await enqueueSessionWrite(async () => {
      await repo.saveActiveSession(payload.session, payload.nowMs);
    });
  } else {
    await sessionWriteChain;
  }
  resolveFlushWaiters();
}

function scheduleCoalescedSessionWrite(session: ActiveSession, nowMs: number): Promise<void> {
  pendingCoalescedSession = { session, nowMs };
  clearPendingDebounceTimer();
  return new Promise<void>((resolve) => {
    pendingFlushWaiters.push(resolve);
    pendingCoalescedTimer = setTimeout(() => {
      pendingCoalescedTimer = null;
      void flushPendingSessionWriteQueue();
    }, SESSION_COALESCE_DEBOUNCE_MS);
  });
}

async function persistSessionWriteThrough(session: ActiveSession, nowMs: number): Promise<void> {
  clearPendingDebounceTimer();
  pendingCoalescedSession = null;
  if (!boundRepo) {
    resolveFlushWaiters();
    return;
  }
  const repo = boundRepo;
  await enqueueSessionWrite(async () => {
    await repo.saveActiveSession(session, nowMs);
  });
  resolveFlushWaiters();
}

async function persistRestWriteThrough(state: RestTimerState, nowMs: number): Promise<void> {
  if (!boundRepo) return;
  await boundRepo.saveRestTimerState(state, nowMs);
}

function makeUid(prefix: string, nowMs: number): string {
  return `${prefix}_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
}

function equipmentCompatibilityGroup(
  equipment?: EquipmentType,
  isBodyweight?: boolean
): 'free_bar' | 'dumbbell' | 'cable_machine' | 'bodyweight' {
  if (isBodyweight || equipment === 'bodyweight') return 'bodyweight';
  if (equipment === 'barbell') return 'free_bar';
  if (equipment === 'dumbbell') return 'dumbbell';
  return 'cable_machine';
}

function parseFirstRepMin(targetReps?: string): number {
  const match = /^(\d+)/.exec((targetReps ?? '').trim());
  const val = match ? Number(match[1]) : 8;
  return Number.isFinite(val) && val > 0 ? val : 8;
}

function cleanupOrphanedSupersetGroups(exercises: WorkoutExercise[]): WorkoutExercise[] {
  const counts = new Map<string, number>();
  for (const ex of exercises) {
    if (ex.supersetGroupId) {
      counts.set(ex.supersetGroupId, (counts.get(ex.supersetGroupId) ?? 0) + 1);
    }
  }
  return exercises.map((ex, idx) => {
    if (!ex.supersetGroupId) return ex;
    const count = counts.get(ex.supersetGroupId) ?? 0;
    const prevSame = exercises[idx - 1]?.supersetGroupId === ex.supersetGroupId;
    const nextSame = exercises[idx + 1]?.supersetGroupId === ex.supersetGroupId;
    if (count < 2 || (!prevSame && !nextSame)) {
      return { ...ex, supersetGroupId: null };
    }
    return ex;
  });
}

export const useActiveSessionStore = create<ActiveSessionStoreState>((rawSet, get) => {
  const set: typeof rawSet = (partial, replace) => {
    if (typeof partial === 'function') {
      return rawSet((state) => {
        const next = partial(state);
        if (!next || typeof next !== 'object') return next;
        const touchesFacts =
          'profile' in next || 'exerciseBaselines' in next || 'exerciseSetupPins' in next;
        return touchesFacts ? { ...next, factsVersion: state.factsVersion + 1 } : next;
      }, replace as never);
    }
    if (partial && typeof partial === 'object') {
      const touchesFacts =
        'profile' in partial || 'exerciseBaselines' in partial || 'exerciseSetupPins' in partial;
      if (touchesFacts) {
        return rawSet(
          (state) => ({ ...partial, factsVersion: state.factsVersion + 1 }),
          replace as never
        );
      }
    }
    return rawSet(partial, replace as never);
  };

  return {
  status: 'loading',
  errorMessage: null,
  factsVersion: 0,
  profile: null,
  activeSession: null,
  restTimer: createIdleRestTimerState(),
  lastDeletedSet: null,
  lastLoggedSetCursor: null,
  lastDeletedWorkout: null,
  lastDeletedWeight: null,
  lastDeletedMeasurement: null,
  lastCompletedSummary: null,
  exerciseStickyNotes: {},
  exerciseSetupPins: {},
  exerciseBaselines: {},
  importBatches: [],
  lastImportBatchId: null,
  lastEditedWorkoutSnapshot: null,
  focusedExerciseIndex: 0,
  focusedSetIndex: 0,

  setActiveFocusCursor: (exerciseIndex, setIndex) =>
    set({
      focusedExerciseIndex: Math.max(0, exerciseIndex),
      focusedSetIndex: Math.max(0, setIndex),
    }),

  bindRepository: (repo) => {
    clearPendingDebounceTimer();
    pendingCoalescedSession = null;
    resolveFlushWaiters();
    boundRepo = repo;
  },

  getRepository: () => boundRepo,

  flushPendingSessionWrites: () => flushPendingSessionWriteQueue(),

  hydrate: async (options) => {
    if (!boundRepo) {
      set({ status: 'error', errorMessage: 'Vault repository not initialized.' });
      return;
    }
    try {
      if (get().status !== 'ready') {
        set({ status: 'loading', errorMessage: null });
      }
      const profile = await boundRepo.ensureDefaultProfile();
      const [activeSession, restTimer] = await Promise.all([
        boundRepo.loadActiveSession(),
        boundRepo.loadRestTimerState(),
      ]);
      const [
        themePreferenceSetting,
        theme,
        barWeightKg,
        availablePlatesKg,
        volumeLandmarkPreset,
        exerciseStickyNotes,
        autoAdvanceExercise,
        trainingInsightsEnabled,
        profileDisplayName,
        profileAvatarUri,
        profileGoal,
        gymSetup,
        onboardingCompletedSetting,
        exerciseSetupPins,
        exerciseBaselines,
        importBatches,
        soundLevelSetting,
      ] = await Promise.all([
        boundRepo.getSetting<ThemePreference | null>('theme_preference', null),
        boundRepo.getSetting<'dark' | 'light'>('theme', 'dark'),
        boundRepo.getSetting<number>('bar_weight_kg', DEFAULT_BAR_WEIGHT_KG),
        boundRepo.getSetting<readonly number[]>('available_plates_kg', STANDARD_METRIC_PLATES_KG),
        boundRepo.getSetting<VolumeLandmarkPreset>('volume_landmark_preset', 'intermediate'),
        boundRepo.getSetting<Record<string, string>>('exercise_sticky_notes', {}),
        boundRepo.getSetting<boolean>('auto_advance_exercise', true),
        boundRepo.getSetting<boolean>('training_insights_enabled', true),
        boundRepo.getSetting<string>(
          'profile_display_name',
          profile.name && profile.name !== 'Lifter' ? profile.name : 'Athlete'
        ),
        boundRepo.getSetting<string | null>('profile_avatar_uri', null),
        boundRepo.getSetting<ProfileGoal>('profile_goal', 'Strength'),
        boundRepo.getSetting<GymSetup>('gym_setup', 'full_gym'),
        boundRepo.getSetting<boolean>('onboarding_completed', false),
        boundRepo.getSetting<Record<string, string>>('exercise_setup_pins', {}),
        boundRepo.getSetting<Record<string, ExerciseBaseline>>('exercise_baselines', {}),
        boundRepo.getSetting<ImportBatchRecord[]>('import_batches', []),
        boundRepo.getSetting<SoundLevel | null>('sound_level', null),
      ]);

      const resolvedOnboardingCompleted =
        onboardingCompletedSetting || Boolean(profile.hasCompletedSetup);

      usePreferencesStore.getState().hydrateFromProfile(
        {
          themePreference: themePreferenceSetting ?? theme,
          theme,
          unit: profile.unit,
          weightIncrementKg: profile.weightIncrementKg,
          weightIncrementLb: profile.weightIncrementLb,
          defaultRestSeconds: profile.defaultRestSeconds,
          autoStartRest: profile.autoStartRest,
          autoAdvanceExercise,
          trainingInsightsEnabled,
          hapticsEnabled: profile.hapticsEnabled,
          soundLevel: soundLevelSetting,
          soundEnabled: profile.soundEnabled,
          barWeightKg,
          availablePlatesKg,
          volumeLandmarkPreset,
          profileDisplayName,
          profileAvatarUri,
          profileGoal,
          gymSetup,
          onboardingCompleted: resolvedOnboardingCompleted,
        },
        { force: Boolean(options?.forcePreferences) }
      );

      let initialExIdx = 0;
      let initialSetIdx = 0;
      if (activeSession) {
        const foundEx = activeSession.exercises.findIndex((ex) => ex.sets.some((s) => !s.isCompleted));
        if (foundEx >= 0) {
          initialExIdx = foundEx;
          const foundSet = activeSession.exercises[foundEx]?.sets.findIndex((s) => !s.isCompleted) ?? 0;
          initialSetIdx = Math.max(0, foundSet);
        }
      }

      set({
        status: 'ready',
        errorMessage: null,
        profile,
        activeSession,
        restTimer,
        focusedExerciseIndex: initialExIdx,
        focusedSetIndex: initialSetIdx,
        exerciseStickyNotes:
          exerciseStickyNotes && typeof exerciseStickyNotes === 'object' ? exerciseStickyNotes : {},
        exerciseSetupPins:
          exerciseSetupPins && typeof exerciseSetupPins === 'object' ? exerciseSetupPins : {},
        exerciseBaselines:
          exerciseBaselines && typeof exerciseBaselines === 'object' ? exerciseBaselines : {},
        importBatches: Array.isArray(importBatches) ? importBatches : [],
      });
    } catch (err) {
      set({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Failed to hydrate vault.',
      });
    }
  },

  startProgramDaySession: async (day, dateKey, nowMs = Date.now(), isExtra = false) => {
    const profile = get().profile;
    const session = createActiveSessionFromProgramDay({
      sessionId: makeUid('wk', nowMs),
      profileId: profile?.id ?? 'default',
      dateKey,
      nowMs,
      program: profile?.program ?? null,
      day,
      workouts: profile?.workouts ?? [],
      customExercises: profile?.customExercises ?? [],
      baselines: get().exerciseBaselines,
      isExtra,
    });
    set({
      activeSession: session,
      focusedExerciseIndex: 0,
      focusedSetIndex: 0,
      lastDeletedSet: null,
      lastCompletedSummary: null,
    });
    void persistSessionWriteThrough(session, nowMs);
    return session;
  },

  startCustomDraftSession: async ({
    dayTitle,
    programId,
    programDayId,
    draftLifts,
    dateKey,
    nowMs = Date.now(),
    alsoUpdateRoutine = false,
  }) => {
    const profile = get().profile;
    const custom = profile?.customExercises ?? [];
    const synthDay: ProgramDay = {
      id: programDayId ?? makeUid('day', nowMs),
      title: dayTitle,
      lifts: draftLifts.map((l) => ({
        exerciseId: l.exerciseId,
        sets: Math.max(1, l.sets),
        repMin: Math.max(1, l.repMin),
        repMax: Math.max(l.repMin, l.repMax),
        restSec: Math.max(30, l.restSec),
        ...(l.increment ? { increment: l.increment } : {}),
        ...(l.cue ? { cue: l.cue } : {}),
      })),
    };

    const session = createActiveSessionFromProgramDay({
      sessionId: makeUid('wk', nowMs),
      profileId: profile?.id ?? 'default',
      dateKey,
      nowMs,
      program: programId && profile?.program?.id === programId ? profile.program : null,
      day: synthDay,
      workouts: profile?.workouts ?? [],
      customExercises: custom,
      baselines: get().exerciseBaselines,
      isExtra: false,
    });

    // Apply any explicit pre-workout override weights from swaps
    const patchedExercises = session.exercises.map((ex, idx) => {
      const draft = draftLifts[idx];
      if (!draft || draft.prefillWeightKg === undefined || draft.prefillWeightKg === null) return ex;
      const overrideW = draft.prefillWeightKg;
      return {
        ...ex,
        sets: ex.sets.map((s) => ({
          ...s,
          weightKg: overrideW,
          plannedWeightKg: overrideW,
        })),
      };
    });

    const finalSession: ActiveSession = {
      ...session,
      exercises: patchedExercises,
    };

    // Publish session state synchronously first so ActiveWorkoutScreen opens on the next frame (<16ms)
    set({
      activeSession: finalSession,
      focusedExerciseIndex: 0,
      focusedSetIndex: 0,
      lastDeletedSet: null,
      lastCompletedSummary: null,
    });

    if (alsoUpdateRoutine && profile?.program && programDayId) {
      const updatedProgram: TrainingProgram = {
        ...profile.program,
        days: profile.program.days.map((d) =>
          d.id === programDayId ? { ...d, lifts: synthDay.lifts } : d
        ),
      };
      void get().updateProgram(updatedProgram).catch(() => {});
    }

    void persistSessionWriteThrough(finalSession, nowMs);
    return finalSession;
  },

  swapActiveSessionToProgramDay: async (day, dateKey, nowMs = Date.now()) => {
    const idle = createIdleRestTimerState();
    set({ restTimer: idle });
    await persistRestWriteThrough(idle, nowMs);
    await restTimerService.stop();
    return get().startProgramDaySession(day, dateKey, nowMs, false);
  },

  startEmptySession: async (name, dateKey, nowMs = Date.now()) => {
    const profile = get().profile;
    const session = createEmptyActiveSession({
      sessionId: makeUid('wk', nowMs),
      profileId: profile?.id ?? 'default',
      dateKey,
      nowMs,
      name,
    });
    set({
      activeSession: session,
      focusedExerciseIndex: 0,
      focusedSetIndex: 0,
      lastDeletedSet: null,
      lastCompletedSummary: null,
    });
    await persistSessionWriteThrough(session, nowMs);
    return session;
  },

  repeatWorkoutSession: async (source, dateKey, nowMs = Date.now()) => {
    const profile = get().profile;
    const sessionId = makeUid('wk', nowMs);
    const exercises: WorkoutExercise[] = source.exercises.map((ex, eIdx) => ({
      ...ex,
      id: `${sessionId}_e${eIdx}`,
      sets: ex.sets.map((s, sIdx) => ({
        ...s,
        id: `${sessionId}_e${eIdx}_s${sIdx + 1}`,
        setNumber: sIdx + 1,
        plannedWeightKg: s.weightKg,
        plannedReps: s.reps,
        isCompleted: false,
        isPR: false,
        completedAtMs: null,
      })),
    }));
    const session: ActiveSession = {
      id: sessionId,
      profileId: profile?.id ?? 'default',
      name: source.name,
      dateKey,
      programId: source.programId ?? null,
      programDayId: source.programDayId ?? null,
      isExtra: false,
      startedAtMs: nowMs,
      isPaused: false,
      pausedAtMs: null,
      accumulatedPausedMs: 0,
      exercises,
    };
    set({
      activeSession: session,
      focusedExerciseIndex: 0,
      focusedSetIndex: 0,
      lastDeletedSet: null,
      lastLoggedSetCursor: null,
      lastCompletedSummary: null,
    });
    await persistSessionWriteThrough(session, nowMs);
    return session;
  },

  logSet: async ({
    exerciseIndex,
    setIndex,
    weightKg,
    reps,
    rir,
    setType,
    nowMs = Date.now(),
    autoStartRest = true,
  }) => {
    const current = get().activeSession;
    if (!current) return;
    const targetEx = current.exercises[exerciseIndex];
    const targetSet = targetEx?.sets[setIndex];
    if (!targetEx || !targetSet) return;

    const baseSession = current.isPaused ? resumeActiveSession(current, nowMs) : current;
    const profile = get().profile;
    const bwSnapshot =
      targetSet.bodyweightKgSnapshot ??
      resolveBodyweightKgAt(profile?.weights, baseSession.dateKey) ??
      null;
    const defaultLoadMode = loadModes.resolveSetLoadMode(
      { loadMode: undefined },
      targetEx,
      profile?.customExercises ?? []
    );
    const resolvedMode = targetSet.loadMode ?? loadModes.inferModeFromEntry(defaultLoadMode, weightKg);
    const explicitLoadMode = resolvedMode !== defaultLoadMode ? resolvedMode : targetSet.loadMode ?? null;

    const safeReps = Math.max(1, Math.min(200, Math.round(Number.isFinite(reps) ? reps : 1)));
    const resolvedTypeForCarry = setType ?? targetSet.setType;
    // Warm-up (W) sets MUST NEVER overwrite heavier working weights on subsequent sets.
    const shouldCarryWeight =
      resolvedTypeForCarry !== 'warmup' &&
      weightKg !== null &&
      Number.isFinite(weightKg) &&
      weightKg > 0;
    const baselinePrefillKg =
      targetSet.plannedWeightKg !== undefined && targetSet.plannedWeightKg !== null
        ? targetSet.plannedWeightKg
        : targetSet.weightKg !== null && targetSet.weightKg > 0
          ? targetSet.weightKg
          : null;
    const userAdjustedFromPrefill =
      shouldCarryWeight &&
      baselinePrefillKg !== null &&
      Math.abs((weightKg as number) - baselinePrefillKg) > 0.001;

    const updatedExercises = baseSession.exercises.map((ex, eIdx) => {
      if (eIdx !== exerciseIndex) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s, sIdx) => {
          if (sIdx === setIndex) {
            const nextRir = rir !== undefined ? rir : s.rir ?? null;
            return {
              ...s,
              weightKg,
              reps: safeReps,
              rir: nextRir,
              effortSelected: nextRir !== null,
              setType: setType ?? s.setType,
              isCompleted: true,
              completedAtMs: nowMs,
              ...(bwSnapshot !== null ? { bodyweightKgSnapshot: bwSnapshot } : {}),
              ...(explicitLoadMode !== null ? { loadMode: explicitLoadMode } : {}),
            };
          }
          // Carry live working-set weight forward into subsequent unlogged working sets when empty,
          // when the lifter adjusted away from prefill, or when a subsequent set holds a lower stale prefill.
          if (
            shouldCarryWeight &&
            sIdx > setIndex &&
            !s.isCompleted &&
            s.setType !== 'warmup'
          ) {
            const isEmpty = s.weightKg === null || s.weightKg <= 0;
            const isUntouchedPrefill =
              s.weightKg !== null &&
              ((baselinePrefillKg !== null &&
                Math.abs(s.weightKg - baselinePrefillKg) < 0.001) ||
                (s.plannedWeightKg !== undefined &&
                  s.plannedWeightKg !== null &&
                  Math.abs(s.weightKg - s.plannedWeightKg) < 0.001));
            const isStaleLowerPrefill =
              s.weightKg !== null && s.weightKg < (weightKg as number) && isUntouchedPrefill;
            if (isEmpty || (userAdjustedFromPrefill && isUntouchedPrefill) || isStaleLowerPrefill) {
              return {
                ...s,
                weightKg,
                plannedWeightKg: s.plannedWeightKg ?? weightKg,
              };
            }
          }
          return s;
        }),
      };
    });

    const prevSetsSnapshot: WorkoutSet[] = targetEx.sets.map((s) => ({ ...s }));
    const prevRestTimer: RestTimerState = { ...get().restTimer };
    const prefs = usePreferencesStore.getState();
    const resolvedType = setType ?? targetSet.setType;
    const didAutoStartRest = Boolean(autoStartRest && prefs.autoStartRest && resolvedType !== 'warmup');

    const nextSession: ActiveSession = { ...baseSession, exercises: updatedExercises };
    const updatedTargetEx = updatedExercises[exerciseIndex];
    let nextFocusExIdx = get().focusedExerciseIndex;
    let nextFocusSetIdx = get().focusedSetIndex;
    let autoAdvancedToExerciseIndex: number | null = null;

    if (!targetSet.isCompleted && updatedTargetEx && get().focusedExerciseIndex === exerciseIndex) {
      const nextAfterIdx = updatedTargetEx.sets.findIndex((s, idx) => idx > setIndex && !s.isCompleted);
      const nextAnyInExIdx =
        nextAfterIdx >= 0
          ? nextAfterIdx
          : updatedTargetEx.sets.findIndex((s, idx) => idx !== setIndex && !s.isCompleted);

      if (nextAnyInExIdx >= 0) {
        nextFocusSetIdx = nextAnyInExIdx;
      } else {
        // Current exercise has zero uncompleted sets left — auto-advance to next uncompleted exercise
        const exCount = updatedExercises.length;
        for (let offset = 1; offset < exCount; offset += 1) {
          const candIdx = (exerciseIndex + offset) % exCount;
          const candEx = updatedExercises[candIdx];
          if (!candEx) continue;
          const firstOpenSetIdx = candEx.sets.findIndex((s) => !s.isCompleted);
          if (firstOpenSetIdx >= 0) {
            nextFocusExIdx = candIdx;
            nextFocusSetIdx = firstOpenSetIdx;
            autoAdvancedToExerciseIndex = candIdx;
            break;
          }
        }
      }
    }

    const cursorSnapshot: LastLoggedSetCursor = {
      exerciseIndex,
      exerciseId: targetEx.exerciseId,
      setIndex,
      setId: targetSet.id,
      exerciseName: targetEx.name,
      prevIsCompleted: targetSet.isCompleted,
      prevCompletedAtMs: targetSet.completedAtMs ?? null,
      prevWeightKg: targetSet.weightKg ?? null,
      prevReps: targetSet.reps,
      prevRir: targetSet.rir ?? null,
      prevEffortSelected: Boolean(targetSet.effortSelected),
      prevSetType: targetSet.setType,
      prevSetsSnapshot,
      didAutoStartRest,
      prevRestTimer,
      autoAdvancedToExerciseIndex,
    };

    set({
      activeSession: nextSession,
      lastDeletedSet: null,
      lastLoggedSetCursor: cursorSnapshot,
      focusedExerciseIndex: nextFocusExIdx,
      focusedSetIndex: nextFocusSetIdx,
    });
    await persistSessionWriteThrough(nextSession, nowMs);

    if (didAutoStartRest) {
      await get().startRest(
        targetEx.restSeconds ?? prefs.defaultRestSeconds,
        targetEx.name,
        nowMs
      );
    }
  },

  applyExercisePrescription: async (exerciseIndex, { weightKg, reps, rir = null }) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    if (!ex) return;
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s) => {
          if (s.isCompleted || s.setType === 'warmup') return s;
          return {
            ...s,
            weightKg: weightKg !== null ? weightKg : s.weightKg,
            reps: reps > 0 ? reps : s.reps,
            plannedWeightKg: weightKg !== null ? weightKg : s.plannedWeightKg,
            plannedReps: reps > 0 ? reps : s.plannedReps,
            rir: rir !== undefined ? rir : s.rir,
            isCompleted: false,
          };
        }),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  updateSetValues: async (exerciseIndex, setIndex, patch) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    const targetSet = ex?.sets[setIndex];
    if (!ex || !targetSet) return;
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s, sIdx) =>
          sIdx === setIndex
            ? {
                ...s,
                ...(patch.weightKg !== undefined ? { weightKg: patch.weightKg } : {}),
                ...(patch.reps !== undefined
                  ? { reps: Math.max(1, Math.min(200, Math.round(Number.isFinite(patch.reps) ? patch.reps : 1))) }
                  : {}),
                ...(patch.rir !== undefined
                  ? { rir: patch.rir, effortSelected: patch.rir !== null }
                  : {}),
              }
            : s
        ),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await scheduleCoalescedSessionWrite(nextSession, nowMs);
  },

  toggleSetCompleted: async (exerciseIndex, setIndex, nowMs = Date.now()) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    const target = ex?.sets[setIndex];
    if (!ex || !target) return;

    const nextCompleted = !target.isCompleted;
    const baseSession =
      nextCompleted && current.isPaused ? resumeActiveSession(current, nowMs) : current;
    const profile = get().profile;
    const bwSnapshot = nextCompleted
      ? target.bodyweightKgSnapshot ?? resolveBodyweightKgAt(profile?.weights, baseSession.dateKey) ?? null
      : target.bodyweightKgSnapshot;

    const updatedExercises = baseSession.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s, sIdx) =>
          sIdx === setIndex
            ? {
                ...s,
                isCompleted: nextCompleted,
                completedAtMs: nextCompleted ? nowMs : null,
                ...(nextCompleted && bwSnapshot !== null ? { bodyweightKgSnapshot: bwSnapshot } : {}),
              }
            : s
        ),
      };
    });

    const nextSession: ActiveSession = { ...baseSession, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);

    if (
      nextCompleted &&
      target.setType !== 'warmup' &&
      usePreferencesStore.getState().autoStartRest
    ) {
      await get().startRest(
        ex.restSeconds ?? usePreferencesStore.getState().defaultRestSeconds,
        ex.name,
        nowMs
      );
    }
  },

  updateSetType: async (exerciseIndex, setIndex, setType) => {
    const current = get().activeSession;
    if (!current) return;
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s, sIdx) => (sIdx === setIndex ? { ...s, setType } : s)),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  updateSetLoadMode: async (exerciseIndex, setIndex, loadMode) => {
    const current = get().activeSession;
    if (!current) return;
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s, sIdx) => (sIdx === setIndex ? { ...s, loadMode } : s)),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  toggleSetContextTag: async (exerciseIndex, setIndex, tag) => {
    const current = get().activeSession;
    if (!current) return;
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      return {
        ...item,
        sets: item.sets.map((s, sIdx) => (sIdx === setIndex ? tapeReview.toggleSetContextTag(s, tag) : s)),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  duplicateSet: async (exerciseIndex, setIndex) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    const src = ex?.sets[setIndex];
    if (!ex || !src) return;
    const nowMs = Date.now();
    const copy: WorkoutSet = {
      ...src,
      id: makeUid('set', nowMs),
      isCompleted: false,
      isPR: false,
      completedAtMs: null,
    };
    const nextSets = [...ex.sets.slice(0, setIndex + 1), copy, ...ex.sets.slice(setIndex + 1)];
    const updatedExercises = current.exercises.map((item, eIdx) =>
      eIdx === exerciseIndex ? { ...item, sets: renumberSets(nextSets) } : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  deleteSet: async (exerciseIndex, setIndex) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    const target = ex?.sets[setIndex];
    if (!ex || !target) return;
    const nowMs = Date.now();
    const anchorAfterSetId = setIndex > 0 ? ex.sets[setIndex - 1]?.id ?? null : null;
    const remaining = ex.sets.filter((_, idx) => idx !== setIndex);
    const updatedExercises = current.exercises.map((item, eIdx) =>
      eIdx === exerciseIndex ? { ...item, sets: renumberSets(remaining) } : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({
      activeSession: nextSession,
      lastDeletedSet: {
        exerciseIndex,
        exerciseId: ex.id,
        anchorAfterSetId,
        fallbackIndex: setIndex,
        setRow: target,
        exerciseName: ex.name,
      },
    });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  undoDeleteSet: async () => {
    const snapshot = get().lastDeletedSet;
    const current = get().activeSession;
    if (!snapshot || !current) return;
    const exIdx = current.exercises.findIndex((item) => item.id === snapshot.exerciseId);
    const resolvedExIdx = exIdx >= 0 ? exIdx : snapshot.exerciseIndex;
    const ex = current.exercises[resolvedExIdx];
    if (!ex) return;

    const nowMs = Date.now();
    let insertAt: number;
    if (snapshot.anchorAfterSetId === null) {
      // Restore after any leading sets inserted before original anchor? If leading warmup sets exist
      // and the deleted set was a working set, preserve original boundary before first existing working set
      if (snapshot.setRow.setType !== 'warmup') {
        const firstWorkingIdx = ex.sets.findIndex((s) => s.setType !== 'warmup');
        insertAt = firstWorkingIdx >= 0 ? firstWorkingIdx : ex.sets.length;
      } else {
        insertAt = 0;
      }
    } else {
      const anchorIdx = ex.sets.findIndex((s) => s.id === snapshot.anchorAfterSetId);
      insertAt =
        anchorIdx >= 0 ? anchorIdx + 1 : Math.min(snapshot.fallbackIndex, ex.sets.length);
    }

    const restored = [
      ...ex.sets.slice(0, insertAt),
      snapshot.setRow,
      ...ex.sets.slice(insertAt),
    ];
    const updatedExercises = current.exercises.map((item, eIdx) =>
      eIdx === resolvedExIdx ? { ...item, sets: renumberSets(restored) } : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession, lastDeletedSet: null });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  clearUndoBanner: () => set({ lastDeletedSet: null, lastLoggedSetCursor: null }),

  unlogLastCompletedSet: async () => {
    const current = get().activeSession;
    const cursor = get().lastLoggedSetCursor;
    if (!current || !cursor) return;
    let resolvedExIdx = current.exercises.findIndex((ex) =>
      ex.sets.some((s) => s.id === cursor.setId)
    );
    if (resolvedExIdx < 0 && cursor.exerciseIndex >= 0 && cursor.exerciseIndex < current.exercises.length) {
      resolvedExIdx = cursor.exerciseIndex;
    }
    if (resolvedExIdx < 0) {
      set({ lastLoggedSetCursor: null });
      return;
    }
    const ex = current.exercises[resolvedExIdx];
    if (!ex) {
      set({ lastLoggedSetCursor: null });
      return;
    }
    const resolvedSetIdx = ex.sets.findIndex((s) => s.id === cursor.setId);
    const targetSetIdx =
      resolvedSetIdx >= 0
        ? resolvedSetIdx
        : cursor.setIndex >= 0 && cursor.setIndex < ex.sets.length
          ? cursor.setIndex
          : -1;
    if (targetSetIdx < 0) {
      set({ lastLoggedSetCursor: null });
      return;
    }
    const nowMs = Date.now();
    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== resolvedExIdx) return item;
      if (cursor.prevSetsSnapshot && cursor.prevSetsSnapshot.length > 0) {
        return {
          ...item,
          sets: cursor.prevSetsSnapshot.map((s) => ({ ...s })),
        };
      }
      return {
        ...item,
        sets: item.sets.map((s, sIdx) =>
          sIdx === targetSetIdx
            ? {
                ...s,
                weightKg: cursor.prevWeightKg,
                reps: cursor.prevReps,
                rir: cursor.prevRir,
                effortSelected: cursor.prevEffortSelected,
                setType: cursor.prevSetType,
                isCompleted: cursor.prevIsCompleted,
                completedAtMs: cursor.prevCompletedAtMs,
              }
            : s
        ),
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({
      activeSession: nextSession,
      lastLoggedSetCursor: null,
      focusedExerciseIndex: resolvedExIdx,
      focusedSetIndex: targetSetIdx,
    });
    await persistSessionWriteThrough(nextSession, nowMs);
    if (cursor.didAutoStartRest) {
      const restoredRest: RestTimerState = { ...cursor.prevRestTimer };
      set({ restTimer: restoredRest });
      await persistRestWriteThrough(restoredRest, nowMs);
      if (restoredRest.endsAtMs !== null && restoredRest.endsAtMs > nowMs) {
        await restTimerService.update(restoredRest.endsAtMs, restoredRest.totalSeconds);
      } else {
        await restTimerService.stop();
      }
    }
  },

  addSetToExercise: async (exerciseIndex) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    if (!ex) return;
    const nowMs = Date.now();
    const prev = ex.sets[ex.sets.length - 1];
    const newSet: WorkoutSet = {
      id: makeUid('set', nowMs),
      setNumber: ex.sets.length + 1,
      weightKg: prev?.weightKg ?? null,
      reps: prev?.reps ?? parseFirstRepMin(ex.targetReps),
      plannedWeightKg: prev?.weightKg ?? null,
      plannedReps: prev?.reps ?? parseFirstRepMin(ex.targetReps),
      setType: 'working',
      isCompleted: false,
      rir: null,
      effortSelected: false,
      isPR: false,
      completedAtMs: null,
    };
    const updatedExercises = current.exercises.map((item, eIdx) =>
      eIdx === exerciseIndex ? { ...item, sets: [...item.sets, newSet] } : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  insertWarmupRamp: async (exerciseIndex, workingWeightKg) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    if (!ex) return;
    const nowMs = Date.now();
    const step = ex.incrementKg ?? usePreferencesStore.getState().weightIncrementKg;
    const ramp = buildWarmupRampSets(workingWeightKg, step, makeUid('wu', nowMs));
    const nonWarmupExisting = ex.sets.filter((s) => s.setType !== 'warmup');
    const updatedExercises = current.exercises.map((item, eIdx) =>
      eIdx === exerciseIndex ? { ...item, sets: renumberSets([...ramp, ...nonWarmupExisting]) } : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({
      activeSession: nextSession,
      ...(get().focusedExerciseIndex === exerciseIndex ? { focusedSetIndex: 0 } : {}),
    });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  logAllExerciseSets: async (exerciseIndex, nowMs = Date.now()) => {
    const current = get().activeSession;
    const targetEx = current?.exercises[exerciseIndex];
    if (!current || !targetEx) {
      return { loggedCount: 0, skippedCount: 0, exerciseCompleted: false };
    }

    let loggedCount = 0;
    let skippedCount = 0;
    let loggedWorkingSet = false;

    const nextSets = targetEx.sets.map((s) => {
      if (s.isCompleted) return s;
      const validLoad = targetEx.bodyweight
        ? s.weightKg === null || (Number.isFinite(s.weightKg) && s.weightKg >= 0)
        : s.weightKg !== null && Number.isFinite(s.weightKg) && s.weightKg > 0;
      const validReps = Number.isInteger(s.reps) && s.reps > 0 && s.reps <= 999;
      if (!validLoad || !validReps) {
        skippedCount += 1;
        return s;
      }
      loggedCount += 1;
      if (s.setType !== 'warmup') {
        loggedWorkingSet = true;
      }
      return {
        ...s,
        isCompleted: true,
        completedAtMs: nowMs,
      };
    });

    if (loggedCount === 0) {
      return { loggedCount: 0, skippedCount, exerciseCompleted: false };
    }

    const baseSession = current.isPaused ? resumeActiveSession(current, nowMs) : current;
    const updatedExercises = baseSession.exercises.map((item, eIdx) =>
      eIdx === exerciseIndex ? { ...item, sets: nextSets } : item
    );
    const nextSession: ActiveSession = { ...baseSession, exercises: updatedExercises };
    set({ activeSession: nextSession, lastDeletedSet: null, lastLoggedSetCursor: null });
    await persistSessionWriteThrough(nextSession, nowMs);

    const prefs = usePreferencesStore.getState();
    if (loggedWorkingSet && prefs.autoStartRest) {
      await get().startRest(
        targetEx.restSeconds ?? prefs.defaultRestSeconds,
        targetEx.name,
        nowMs
      );
    }

    const workingSets = nextSets.filter((s) => s.setType !== 'warmup');
    const exerciseCompleted =
      workingSets.length > 0
        ? workingSets.every((s) => s.isCompleted)
        : nextSets.length > 0 && nextSets.every((s) => s.isCompleted);

    return { loggedCount, skippedCount, exerciseCompleted };
  },

  swapExercise: async (exerciseIndex, newExerciseId) => {
    const current = get().activeSession;
    const profile = get().profile;
    if (!current) return;
    const cat = getExerciseById(newExerciseId, profile?.customExercises ?? []);
    if (!cat) return;
    const nowMs = Date.now();
    const targetRepsFallback = parseFirstRepMin(cat.reps);

    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      const compatible =
        equipmentCompatibilityGroup(item.equipment, item.bodyweight) ===
        equipmentCompatibilityGroup(cat.equipment, cat.bodyweight);

      const nextSets: readonly WorkoutSet[] = compatible
        ? item.sets
        : item.sets.map((s, sIdx) => ({
            ...s,
            setNumber: sIdx + 1,
            weightKg: cat.bodyweight ? 0 : null,
            plannedWeightKg: cat.bodyweight ? 0 : null,
            reps: targetRepsFallback,
            plannedReps: targetRepsFallback,
            isCompleted: false,
            rir: null,
            effortSelected: false,
            isPR: false,
            completedAtMs: null,
          }));

      return {
        ...item,
        exerciseId: cat.id,
        name: cat.name,
        primaryMuscle: cat.primaryMuscle,
        secondaryMuscle: cat.secondaryMuscle ?? null,
        equipment: cat.equipment,
        bodyweight: Boolean(cat.bodyweight),
        targetReps: cat.reps,
        restSeconds: cat.rest,
        cue: cat.cue,
        sets: nextSets,
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession, lastDeletedSet: null });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  swapExerciseWithLoad: async (exerciseIndex, newExerciseId, convertedWeightKg, perSide = false) => {
    const current = get().activeSession;
    const profile = get().profile;
    if (!current) return;
    const cat = getExerciseById(newExerciseId, profile?.customExercises ?? []);
    if (!cat) return;
    const nowMs = Date.now();
    const targetRepsFallback = parseFirstRepMin(cat.reps);
    const loadKg =
      convertedWeightKg !== null && Number.isFinite(convertedWeightKg) && convertedWeightKg >= 0
        ? convertedWeightKg
        : cat.bodyweight
          ? 0
          : null;

    const updatedExercises = current.exercises.map((item, eIdx) => {
      if (eIdx !== exerciseIndex) return item;
      const nextSets: readonly WorkoutSet[] = item.sets.map((s, sIdx) => {
        if (s.isCompleted) return s;
        return {
          ...s,
          setNumber: sIdx + 1,
          weightKg: loadKg,
          plannedWeightKg: loadKg,
          reps: s.reps > 0 ? s.reps : targetRepsFallback,
          plannedReps: s.reps > 0 ? s.reps : targetRepsFallback,
          ...(perSide ? { loadMode: 'per_side' as LoadMode } : {}),
          isCompleted: false,
          isPR: false,
          completedAtMs: null,
        };
      });
      return {
        ...item,
        exerciseId: cat.id,
        name: cat.name,
        primaryMuscle: cat.primaryMuscle,
        secondaryMuscle: cat.secondaryMuscle ?? null,
        equipment: cat.equipment,
        bodyweight: Boolean(cat.bodyweight),
        targetReps: cat.reps,
        restSeconds: cat.rest,
        cue: cat.cue,
        sets: nextSets,
      };
    });
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession, lastDeletedSet: null });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  moveExercise: async (fromIndex, toIndex) => {
    const current = get().activeSession;
    if (!current) return;
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= current.exercises.length ||
      toIndex >= current.exercises.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const nowMs = Date.now();
    const reordered = [...current.exercises];
    const [moved] = reordered.splice(fromIndex, 1);
    if (!moved) return;
    reordered.splice(toIndex, 0, moved);
    const cleaned = cleanupOrphanedSupersetGroups(reordered);

    const nextSession: ActiveSession = { ...current, exercises: cleaned };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  togglePairSuperset: async (exerciseIndex) => {
    const current = get().activeSession;
    if (!current) return;
    const ex = current.exercises[exerciseIndex];
    const nextEx = current.exercises[exerciseIndex + 1];
    if (!ex) return;
    const nowMs = Date.now();

    if (ex.supersetGroupId) {
      const targetGroup = ex.supersetGroupId;
      const updatedExercises = current.exercises.map((item) =>
        item.supersetGroupId === targetGroup ? { ...item, supersetGroupId: null } : item
      );
      const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
      set({ activeSession: nextSession });
      await persistSessionWriteThrough(nextSession, nowMs);
      return;
    }

    if (!nextEx) return;
    const groupId = makeUid('ss', nowMs);
    const updatedExercises = current.exercises.map((item, idx) =>
      idx === exerciseIndex || idx === exerciseIndex + 1
        ? { ...item, supersetGroupId: groupId }
        : item
    );
    const nextSession: ActiveSession = { ...current, exercises: updatedExercises };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  addExerciseToSession: async (exerciseId) => {
    const current = get().activeSession;
    const profile = get().profile;
    if (!current) return;
    const custom = profile?.customExercises ?? [];
    const cat = getExerciseById(exerciseId, custom);
    if (!cat) return;
    const nowMs = Date.now();
    const exIdx = current.exercises.length;
    const setCount = Math.max(1, cat.sets || 3);
    const prevSets = getPreviousExerciseSets(profile?.workouts ?? [], cat.id, custom);
    const resolvedPrefill = resolveExercisePrefill({
      exerciseId: cat.id,
      workouts: profile?.workouts ?? [],
      baselines: get().exerciseBaselines,
      customExercises: custom,
      setIndex: 0,
    });
    const defaultRepMin = parseFirstRepMin(cat.reps);

    const sets: WorkoutSet[] = Array.from({ length: setCount }, (_, sIdx) => {
      const prev = prevSets[sIdx] ?? prevSets[prevSets.length - 1] ?? null;
      const useBaseline = resolvedPrefill.source === 'baseline';
      const prefillReps = useBaseline
        ? resolvedPrefill.reps ?? defaultRepMin
        : prev?.reps && prev.reps > 0
          ? prev.reps
          : defaultRepMin;
      const prefillWeight = useBaseline
        ? resolvedPrefill.weightKg
        : prev?.weightKg ?? (cat.bodyweight ? 0 : null);
      return {
        id: `${current.id}_e${exIdx}_s${sIdx + 1}_${nowMs}`,
        setNumber: sIdx + 1,
        weightKg: prefillWeight,
        reps: prefillReps,
        plannedWeightKg: prefillWeight,
        plannedReps: prefillReps,
        setType: 'working',
        ...(useBaseline && resolvedPrefill.loadMode ? { loadMode: resolvedPrefill.loadMode } : {}),
        isCompleted: false,
        rir: null,
        effortSelected: false,
        isPR: false,
        completedAtMs: null,
      };
    });
    const newEx: WorkoutExercise = {
      id: `${current.id}_e${exIdx}_${nowMs}`,
      exerciseId: cat.id,
      name: cat.name,
      primaryMuscle: cat.primaryMuscle,
      secondaryMuscle: cat.secondaryMuscle ?? null,
      equipment: cat.equipment,
      bodyweight: Boolean(cat.bodyweight),
      targetSets: setCount,
      targetReps: cat.reps,
      restSeconds: cat.rest,
      cue: cat.cue,
      supersetGroupId: null,
      sets,
    };
    const nextSession: ActiveSession = {
      ...current,
      exercises: [...current.exercises, newEx],
    };
    set({ activeSession: nextSession });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  removeExercise: async (exerciseIndex) => {
    const current = get().activeSession;
    if (!current || exerciseIndex < 0 || exerciseIndex >= current.exercises.length) return;
    const nowMs = Date.now();
    const filtered = current.exercises.filter((_, idx) => idx !== exerciseIndex);
    const cleaned = cleanupOrphanedSupersetGroups(filtered);
    const nextSession: ActiveSession = {
      ...current,
      exercises: cleaned,
    };
    const nextFocus = Math.max(0, Math.min(get().focusedExerciseIndex, cleaned.length - 1));
    set({
      activeSession: nextSession,
      focusedExerciseIndex: nextFocus,
      focusedSetIndex: 0,
      lastDeletedSet: null,
    });
    await persistSessionWriteThrough(nextSession, nowMs);
  },

  pauseSession: async (nowMs = Date.now()) => {
    const current = get().activeSession;
    if (!current || current.isPaused) return;
    const paused = pauseActiveSession(current, nowMs);
    set({ activeSession: paused });
    await persistSessionWriteThrough(paused, nowMs);
  },

  resumeSession: async (nowMs = Date.now()) => {
    const current = get().activeSession;
    if (!current || !current.isPaused) return;
    const resumed = resumeActiveSession(current, nowMs);
    set({ activeSession: resumed });
    await persistSessionWriteThrough(resumed, nowMs);
  },

  startRest: async (durationSeconds, exerciseName, nowMs = Date.now()) => {
    const next = startRestTimer(durationSeconds, nowMs, exerciseName);
    set({ restTimer: next });
    await persistRestWriteThrough(next, nowMs);
    if (next.endsAtMs !== null) {
      await restTimerService.start(next.endsAtMs, next.totalSeconds, next.exerciseName);
    }
  },

  adjustRest: async (deltaSeconds, nowMs = Date.now()) => {
    const next = adjustRestTimer(get().restTimer, deltaSeconds, nowMs);
    set({ restTimer: next });
    await persistRestWriteThrough(next, nowMs);
    if (next.endsAtMs !== null && next.endsAtMs > nowMs) {
      await restTimerService.update(next.endsAtMs, next.totalSeconds);
    } else {
      await restTimerService.stop();
    }
  },

  dismissRest: async () => {
    const nowMs = Date.now();
    const next = acknowledgeRestTimer(get().restTimer);
    set({ restTimer: next });
    await persistRestWriteThrough(next, nowMs);
    await restTimerService.stop();
  },

  finishWorkout: async ({
    overrideDurationMinutes,
    overrideCompletedAtMs,
    notes,
    nowMs = Date.now(),
  }) => {
    await flushPendingSessionWriteQueue();
    return enqueueProfileMutation(async () => {
      const current = get().activeSession;
      const profile = get().profile;
      if (!current || !profile) return null;

      const { workout, prCount } = finalizeActiveSessionToWorkout({
        session: current,
        nowMs,
        overrideDurationMinutes,
        overrideCompletedAtMs,
        notes,
        priorWorkouts: profile.workouts,
        customExercises: profile.customExercises,
      });

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.finalizeWorkoutTransaction({
          profileId: profile.id,
          workout,
          customExercises: profile.customExercises,
          nowMs,
        });
      } else {
        nextWorkouts = recomputePRsForWorkouts({
          workouts: [workout, ...profile.workouts.filter((w) => w.id !== workout.id)],
          customExercises: profile.customExercises,
        }).workouts;
      }

      await restTimerService.stop();

      const savedWorkout = nextWorkouts.find((w) => w.id === workout.id) ?? workout;
      const latestProfile = get().profile ?? profile;
      const updatedProfile: UserProfile = {
        ...latestProfile,
        workouts: nextWorkouts,
      };

      const summary: CompletedWorkoutSummary = { workout: savedWorkout, prCount };
      set({
        profile: updatedProfile,
        activeSession: null,
        focusedExerciseIndex: 0,
        focusedSetIndex: 0,
        restTimer: createIdleRestTimerState(),
        lastDeletedSet: null,
        lastCompletedSummary: summary,
      });

      if (boundRepo && vaultBackupService.isAutoBackupEnabled()) {
        const repoRef = boundRepo;
        void (async () => {
          try {
            const bundle = await repoRef.exportVaultBundle(new Date(nowMs).toISOString());
            const writeRes = await vaultBackupService.runAutoBackupIfConfigured(
              JSON.stringify(bundle),
              nowMs
            );
            if (writeRes.status === 'written') {
              await get().updateProfile({ lastBackupAt: new Date(nowMs).toISOString() });
            }
          } catch {
            // Never interrupt session completion if SAF backup fails
          }
        })();
      }

      return summary;
    });
  },

  discardWorkout: async () => {
    clearPendingDebounceTimer();
    pendingCoalescedSession = null;
    resolveFlushWaiters();
    const nowMs = Date.now();
    await enqueueSessionWrite(async () => {
      if (boundRepo) {
        await boundRepo.clearActiveSession();
        await boundRepo.saveRestTimerState(createIdleRestTimerState(), nowMs);
      }
    });
    await restTimerService.stop();
    set({
      activeSession: null,
      focusedExerciseIndex: 0,
      focusedSetIndex: 0,
      restTimer: createIdleRestTimerState(),
      lastDeletedSet: null,
    });
  },

  clearCompletedSummary: () => set({ lastCompletedSummary: null }),

  updateWorkoutRecord: async (workout) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.saveWorkoutAndRecomputePRs(
          profile.id,
          workout,
          profile.customExercises
        );
      } else {
        const replaced = profile.workouts.map((w) => (w.id === workout.id ? workout : w));
        nextWorkouts = recomputePRsForWorkouts({
          workouts: replaced,
          customExercises: profile.customExercises,
        }).workouts;
      }
      const latestProfile = get().profile ?? profile;
      set({ profile: { ...latestProfile, workouts: nextWorkouts } });
    }),

  editCompletedWorkoutRecord: async (workoutInput) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      const prev = profile.workouts.find((w) => w.id === workoutInput.id) ?? null;

      // Guardrail #5: clamp duration 1..360 min, completedAt <= now, sync startTime
      const nowCap = Date.now();
      const clampedDuration = Math.max(
        1,
        Math.min(360, Math.round(Number.isFinite(workoutInput.durationMinutes) ? workoutInput.durationMinutes : 45))
      );
      const rawEnd = workoutInput.endTime ? Date.parse(workoutInput.endTime) : nowCap;
      const clampedEndMs = Math.min(nowCap, Number.isFinite(rawEnd) ? rawEnd : nowCap);
      const syncedStartMs = clampedEndMs - clampedDuration * 60_000;

      const sanitized: WorkoutRecord = {
        ...workoutInput,
        dateKey: workoutInput.endTime ? getLocalDateKey(clampedEndMs) : workoutInput.dateKey,
        durationMinutes: clampedDuration,
        endTime: new Date(clampedEndMs).toISOString(),
        startTime: new Date(syncedStartMs).toISOString(),
        exercises: workoutInput.exercises
          .map((ex) => ({
            ...ex,
            sets: renumberSets(ex.sets),
          }))
          .filter((ex) => ex.sets.length > 0),
      };

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.saveWorkoutAndRecomputePRs(
          profile.id,
          sanitized,
          profile.customExercises
        );
      } else {
        const replaced = profile.workouts.map((w) => (w.id === sanitized.id ? sanitized : w));
        nextWorkouts = recomputePRsForWorkouts({
          workouts: replaced,
          customExercises: profile.customExercises,
        }).workouts;
      }

      const latestProfile = get().profile ?? profile;
      set({
        profile: { ...latestProfile, workouts: nextWorkouts },
        lastEditedWorkoutSnapshot: prev ? { prev, label: prev.name } : null,
      });
    }),

  undoEditWorkoutRecord: async () =>
    enqueueProfileMutation(async () => {
      const snap = get().lastEditedWorkoutSnapshot;
      const profile = get().profile;
      if (!snap || !profile) return;

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.saveWorkoutAndRecomputePRs(
          profile.id,
          snap.prev,
          profile.customExercises
        );
      } else {
        const replaced = profile.workouts.map((w) => (w.id === snap.prev.id ? snap.prev : w));
        nextWorkouts = recomputePRsForWorkouts({
          workouts: replaced,
          customExercises: profile.customExercises,
        }).workouts;
      }
      const latestProfile = get().profile ?? profile;
      set({
        profile: { ...latestProfile, workouts: nextWorkouts },
        lastEditedWorkoutSnapshot: null,
      });
    }),

  clearEditedWorkoutUndo: () => set({ lastEditedWorkoutSnapshot: null }),

  deleteWorkoutRecord: async (workoutId) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return null;
      const snapshot = profile.workouts.find((w) => w.id === workoutId) ?? null;

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.deleteWorkoutAndRecomputePRs(
          profile.id,
          workoutId,
          profile.customExercises
        );
      } else {
        nextWorkouts = recomputePRsForWorkouts({
          workouts: profile.workouts.filter((w) => w.id !== workoutId),
          customExercises: profile.customExercises,
        }).workouts;
      }
      const latestProfile = get().profile ?? profile;
      set({
        profile: { ...latestProfile, workouts: nextWorkouts },
        lastDeletedWorkout: snapshot,
      });
      return snapshot;
    }),

  restoreWorkout: async (snapshotArg) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      const target = snapshotArg ?? get().lastDeletedWorkout;
      if (!profile || !target) return;

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.saveWorkoutAndRecomputePRs(
          profile.id,
          target,
          profile.customExercises
        );
      } else {
        const merged = [target, ...profile.workouts.filter((w) => w.id !== target.id)].sort(
          (a, b) =>
            b.dateKey.localeCompare(a.dateKey) ||
            (b.endTime ?? '').localeCompare(a.endTime ?? '')
        );
        nextWorkouts = recomputePRsForWorkouts({
          workouts: merged,
          customExercises: profile.customExercises,
        }).workouts;
      }
      const latestProfile = get().profile ?? profile;
      set({
        profile: { ...latestProfile, workouts: nextWorkouts },
        lastDeletedWorkout: null,
      });
    }),

  clearDeletedWorkoutUndo: () => set({ lastDeletedWorkout: null }),

  logWeightEntry: async ({ weightKg, dateKey, note }) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile || !Number.isFinite(weightKg) || weightKg <= 0) return null;
      const nowMs = Date.now();
      const entry: WeightEntry = {
        id: makeUid('wt', nowMs),
        dateKey,
        weightKg: Math.round(weightKg * 100) / 100,
        note: note?.trim() || undefined,
        createdAt: new Date(nowMs).toISOString(),
      };
      if (boundRepo) {
        await boundRepo.saveWeightEntry(profile.id, entry);
      }
      const latestProfile = get().profile ?? profile;
      const nextWeights = [entry, ...latestProfile.weights].sort(
        (a, b) =>
          b.dateKey.localeCompare(a.dateKey) ||
          (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
          b.id.localeCompare(a.id)
      );
      set({ profile: { ...latestProfile, weights: nextWeights }, lastDeletedWeight: null });
      return entry;
    }),

  deleteWeightEntry: async (entryId) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      const target = profile.weights.find((w) => w.id === entryId) ?? null;
      if (!target) return;
      if (boundRepo) {
        await boundRepo.deleteWeightEntry(entryId);
      }
      const latestProfile = get().profile ?? profile;
      const remainingWeights = latestProfile.weights
        .filter((w) => w.id !== entryId)
        .sort(
          (a, b) =>
            b.dateKey.localeCompare(a.dateKey) ||
            (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
            b.id.localeCompare(a.id)
        );
      set({
        profile: {
          ...latestProfile,
          weights: remainingWeights,
        },
        lastDeletedWeight: target,
      });
    }),

  undoDeleteWeight: async () =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      const target = get().lastDeletedWeight;
      if (!profile || !target) return;
      if (boundRepo) {
        await boundRepo.saveWeightEntry(profile.id, target);
      }
      const latestProfile = get().profile ?? profile;
      const nextWeights = [target, ...latestProfile.weights].sort(
        (a, b) =>
          b.dateKey.localeCompare(a.dateKey) ||
          (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
          b.id.localeCompare(a.id)
      );
      set({ profile: { ...latestProfile, weights: nextWeights }, lastDeletedWeight: null });
    }),

  logMeasurementEntry: async (entryInput) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return null;
      const nowMs = Date.now();
      const entry: MeasurementEntry = {
        ...entryInput,
        id: makeUid('ms', nowMs),
        createdAt: new Date(nowMs).toISOString(),
      };
      if (boundRepo) {
        await boundRepo.saveMeasurementEntry(profile.id, entry);
      }
      const latestProfile = get().profile ?? profile;
      const nextMeasurements = [entry, ...latestProfile.measurements].sort(
        (a, b) =>
          b.dateKey.localeCompare(a.dateKey) ||
          (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
          b.id.localeCompare(a.id)
      );
      set({
        profile: { ...latestProfile, measurements: nextMeasurements },
        lastDeletedMeasurement: null,
      });
      return entry;
    }),

  deleteMeasurementEntry: async (entryId) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      const target = profile.measurements.find((m) => m.id === entryId) ?? null;
      if (!target) return;
      if (boundRepo) {
        await boundRepo.deleteMeasurementEntry(entryId);
      }
      const latestProfile = get().profile ?? profile;
      const remainingMeasurements = latestProfile.measurements
        .filter((m) => m.id !== entryId)
        .sort(
          (a, b) =>
            b.dateKey.localeCompare(a.dateKey) ||
            (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
            b.id.localeCompare(a.id)
        );
      set({
        profile: {
          ...latestProfile,
          measurements: remainingMeasurements,
        },
        lastDeletedMeasurement: target,
      });
    }),

  undoDeleteMeasurement: async () =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      const target = get().lastDeletedMeasurement;
      if (!profile || !target) return;
      if (boundRepo) {
        await boundRepo.saveMeasurementEntry(profile.id, target);
      }
      const latestProfile = get().profile ?? profile;
      const nextMeasurements = [target, ...latestProfile.measurements].sort(
        (a, b) =>
          b.dateKey.localeCompare(a.dateKey) ||
          (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
          b.id.localeCompare(a.id)
      );
      set({
        profile: { ...latestProfile, measurements: nextMeasurements },
        lastDeletedMeasurement: null,
      });
    }),

  updateProfile: async (patch) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      const updated: UserProfile = { ...profile, ...patch };
      if (boundRepo) {
        await boundRepo.saveProfile(updated);
      }
      usePreferencesStore.getState().hydrateFromProfile({
        themePreference: usePreferencesStore.getState().themePreference,
        theme: usePreferencesStore.getState().theme,
        unit: updated.unit,
        weightIncrementKg: updated.weightIncrementKg,
        weightIncrementLb: updated.weightIncrementLb,
        defaultRestSeconds: updated.defaultRestSeconds,
        autoStartRest: updated.autoStartRest,
        hapticsEnabled: updated.hapticsEnabled,
        soundEnabled: updated.soundEnabled,
        barWeightKg: usePreferencesStore.getState().barWeightKg,
        availablePlatesKg: usePreferencesStore.getState().availablePlatesKg,
      });
      set({ profile: updated });
    }),

  setThemePreference: async (pref) => {
    usePreferencesStore.getState().setThemePreference(pref);
    const resolved = usePreferencesStore.getState().theme;
    if (boundRepo) {
      await Promise.all([
        boundRepo.setSetting<ThemePreference>('theme_preference', pref),
        boundRepo.setSetting<ThemeMode>('theme', resolved),
      ]);
    }
  },

  setThemeMode: async (mode) => {
    await get().setThemePreference(mode);
  },

  setSoundLevel: async (level) => {
    usePreferencesStore.getState().setSoundLevel(level);
    const derivedEnabled = level !== 'off';
    if (boundRepo) {
      await boundRepo.setSetting<SoundLevel>('sound_level', level);
    }
    await get().updateProfile({ soundEnabled: derivedEnabled });
  },

  setBarWeightKg: async (kg) => {
    usePreferencesStore.getState().setBarWeightKg(kg);
    if (boundRepo) {
      await boundRepo.setSetting<number>(
        'bar_weight_kg',
        usePreferencesStore.getState().barWeightKg
      );
    }
  },

  setAvailablePlatesKg: async (plates) => {
    usePreferencesStore.getState().setAvailablePlatesKg(plates);
    if (boundRepo) {
      await boundRepo.setSetting<readonly number[]>(
        'available_plates_kg',
        usePreferencesStore.getState().availablePlatesKg
      );
    }
  },

  setVolumeLandmarkPreset: async (preset) => {
    usePreferencesStore.getState().setVolumeLandmarkPreset(preset);
    if (boundRepo) {
      await boundRepo.setSetting<VolumeLandmarkPreset>(
        'volume_landmark_preset',
        usePreferencesStore.getState().volumeLandmarkPreset
      );
    }
  },

  setAutoAdvanceExercise: async (enabled) => {
    usePreferencesStore.getState().setAutoAdvanceExercise(enabled);
    if (boundRepo) {
      await boundRepo.setSetting<boolean>('auto_advance_exercise', enabled);
    }
  },

  setTrainingInsightsEnabled: async (enabled) => {
    usePreferencesStore.getState().setTrainingInsightsEnabled(enabled);
    if (boundRepo) {
      await boundRepo.setSetting<boolean>('training_insights_enabled', enabled);
    }
  },

  setProfileDisplayName: async (name) => {
    usePreferencesStore.getState().setProfileDisplayName(name);
    const sanitized = usePreferencesStore.getState().profileDisplayName;
    if (boundRepo) {
      await boundRepo.setSetting<string>('profile_display_name', sanitized);
    }
    const profile = get().profile;
    if (profile && profile.name !== sanitized) {
      await get().updateProfile({ name: sanitized });
    }
  },

  setProfileAvatarUri: async (uri) => {
    usePreferencesStore.getState().setProfileAvatarUri(uri);
    const sanitized = usePreferencesStore.getState().profileAvatarUri;
    if (boundRepo) {
      await boundRepo.setSetting<string | null>('profile_avatar_uri', sanitized);
    }
  },

  setProfileGoal: async (goal) => {
    usePreferencesStore.getState().setProfileGoal(goal);
    const sanitized = usePreferencesStore.getState().profileGoal;
    if (boundRepo) {
      await boundRepo.setSetting<ProfileGoal>('profile_goal', sanitized);
    }
  },

  setGymSetup: async (setup) => {
    usePreferencesStore.getState().setGymSetup(setup);
    const sanitized = usePreferencesStore.getState().gymSetup;
    if (boundRepo) {
      await boundRepo.setSetting<GymSetup>('gym_setup', sanitized);
    }
  },

  setOnboardingCompleted: async (completed) => {
    usePreferencesStore.getState().setOnboardingCompleted(completed);
    if (boundRepo) {
      await boundRepo.setSetting<boolean>('onboarding_completed', completed);
    }
    const profile = get().profile;
    if (profile && profile.hasCompletedSetup !== completed) {
      await get().updateProfile({ hasCompletedSetup: completed });
    }
  },

  saveExerciseStickyNote: async (exerciseId, note) => {
    const trimmed = note.trim();
    const current = get().exerciseStickyNotes;
    const next: Record<string, string> = { ...current };
    if (trimmed.length === 0) {
      delete next[exerciseId];
    } else {
      next[exerciseId] = trimmed;
    }
    set({ exerciseStickyNotes: next });
    if (boundRepo) {
      await boundRepo.setSetting<Record<string, string>>('exercise_sticky_notes', next);
    }
  },

  saveExerciseSetupPin: async (exerciseId, pinText) => {
    const trimmed = pinText.trim().slice(0, 120);
    const current = get().exerciseSetupPins;
    const next: Record<string, string> = { ...current };
    if (trimmed.length === 0) {
      delete next[exerciseId];
    } else {
      next[exerciseId] = trimmed;
    }
    set({ exerciseSetupPins: next });
    if (boundRepo) {
      await boundRepo.setSetting<Record<string, string>>('exercise_setup_pins', next);
    }
  },

  updateProgram: async (program) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      const updated: UserProfile = {
        ...profile,
        activeProgramId: program.id,
        program,
        muscleTargets: program.targets,
      };
      if (boundRepo) {
        await boundRepo.saveProfile(updated);
      }
      set({ profile: updated });
    }),

  setManualExerciseBaseline: async ({ exerciseId, weightKg, reps, nowIso }) =>
    enqueueProfileMutation(async () => {
      const cleanId = exerciseId.trim();
      if (!cleanId || !Number.isFinite(weightKg) || weightKg <= 0) return null;
      const roundedKg = Math.round(weightKg * 100) / 100;
      const prev = get().exerciseBaselines[cleanId];
      const safeReps = Math.max(
        1,
        Math.min(100, Math.round(reps && Number.isFinite(reps) && reps > 0 ? reps : (prev?.workingReps ?? 8)))
      );
      const timestamp = nowIso ?? new Date().toISOString();
      const nextBaseline: ExerciseBaseline = {
        exerciseId: cleanId,
        workingWeightKg: roundedKg,
        workingReps: safeReps,
        workingSets: prev?.workingSets ?? 3,
        loadMode: prev?.loadMode ?? null,
        estimated1RmKg: computeE1RM(roundedKg, safeReps),
        updatedAt: timestamp,
        source: 'manual',
        importBatchId: null,
        seedPR: false,
      };
      const nextBaselines: Record<string, ExerciseBaseline> = {
        ...get().exerciseBaselines,
        [cleanId]: nextBaseline,
      };
      if (boundRepo) {
        await boundRepo.setSetting<Record<string, ExerciseBaseline>>(
          'exercise_baselines',
          nextBaselines
        );
      }
      set({ exerciseBaselines: nextBaselines });
      return nextBaseline;
    }),

  clearExerciseBaseline: async (exerciseId) =>
    enqueueProfileMutation(async () => {
      const cleanId = exerciseId.trim();
      if (!cleanId || !(cleanId in get().exerciseBaselines)) return;
      const nextBaselines: Record<string, ExerciseBaseline> = { ...get().exerciseBaselines };
      delete nextBaselines[cleanId];
      if (boundRepo) {
        await boundRepo.setSetting<Record<string, ExerciseBaseline>>(
          'exercise_baselines',
          nextBaselines
        );
      }
      set({ exerciseBaselines: nextBaselines });
    }),

  addCustomExercise: async (def) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return;
      if (boundRepo) {
        await boundRepo.saveCustomExercise(profile.id, def);
      }
      const latestProfile = get().profile ?? profile;
      set({
        profile: {
          ...latestProfile,
          customExercises: [
            ...latestProfile.customExercises.filter((e) => e.id !== def.id),
            def,
          ],
        },
      });
    }),

  commitImportedWorkouts: async ({ workouts, newCustomExercises = [] }) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      if (!profile) return [];

      const customMap = new Map<string, ExerciseDefinition>();
      for (const c of profile.customExercises) customMap.set(c.id, c);
      for (const c of newCustomExercises) customMap.set(c.id, c);
      const mergedCustoms = [...customMap.values()];

      let nextWorkouts: WorkoutRecord[];
      if (boundRepo) {
        nextWorkouts = await boundRepo.commitImportedWorkoutsTransaction({
          profileId: profile.id,
          workouts,
          newCustomExercises,
          existingCustomExercises: profile.customExercises,
        });
      } else {
        const merged = new Map<string, WorkoutRecord>();
        for (const w of profile.workouts) merged.set(w.id, w);
        for (const w of workouts) merged.set(w.id, w);
        nextWorkouts = recomputePRsForWorkouts({
          workouts: [...merged.values()],
          customExercises: mergedCustoms,
        }).workouts;
      }

      const latestProfile = get().profile ?? profile;
      set({
        profile: {
          ...latestProfile,
          customExercises: mergedCustoms,
          workouts: nextWorkouts,
        },
      });
      return nextWorkouts;
    }),

  commitSmartImport: async ({
    mode,
    sessions,
    newCustomExercises = [],
    customIdByBlockId,
    seedPR = false,
    markTodayComplete = false,
    programId = null,
    programDayId = null,
    nowIso = new Date().toISOString(),
  }) =>
    enqueueProfileMutation(async () => {
      const profile = get().profile;
      const nowMs = Date.parse(nowIso) || Date.now();
      const batchId = makeUid('imp', nowMs);

      const customMap = new Map<string, ExerciseDefinition>();
      for (const c of profile?.customExercises ?? []) customMap.set(c.id, c);
      for (const c of newCustomExercises) customMap.set(c.id, c);
      const mergedCustoms = [...customMap.values()];

      // Extract new baselines from approved sessions
      const extractedBaselines = extractBaselinesFromParsedSessions({
        sessions,
        batchId,
        nowIso,
        source: mode === 'baseline' ? 'baseline_import' : 'history_import',
        seedPR,
        customIdByRawName: customIdByBlockId,
      });

      // Guardrail #1: Capture exact previous baseline (or null) for EVERY touched exerciseId
      const currentBaselines = get().exerciseBaselines;
      const previousBaselines: Record<string, ExerciseBaseline | null> = {};
      const nextBaselines: Record<string, ExerciseBaseline> = { ...currentBaselines };

      for (const [exId, nextB] of Object.entries(extractedBaselines)) {
        const prevB = currentBaselines[exId] ?? null;
        if (mode === 'baseline') {
          previousBaselines[exId] = prevB;
          nextBaselines[exId] = nextB;
        } else {
          // Only overwrite baseline in history/retro mode if absent or newer
          const prevTs = prevB ? Date.parse(prevB.updatedAt) || 0 : 0;
          const nextTs = Date.parse(nextB.updatedAt) || nowMs;
          if (!prevB || nextTs >= prevTs) {
            previousBaselines[exId] = prevB;
            nextBaselines[exId] = nextB;
          }
        }
      }

      let createdWorkouts: WorkoutRecord[] = [];
      let nextWorkouts = profile?.workouts ?? [];

      if (mode === 'baseline') {
        // Baseline mode NEVER writes workout records, streaks, or fatigue!
        if (boundRepo && profile && newCustomExercises.length > 0) {
          for (const custom of newCustomExercises) {
            await boundRepo.saveCustomExercise(profile.id, custom);
          }
        }
      } else {
        createdWorkouts = buildWorkoutRecordsFromParsedSessions({
          sessions,
          profileId: profile?.id ?? 'default',
          batchId,
          customExercises: mergedCustoms,
          customIdByBlockId,
          programId: markTodayComplete ? (programId ?? profile?.program?.id ?? null) : null,
          programDayId: markTodayComplete ? programDayId : null,
          nowMs,
        });

        if (createdWorkouts.length > 0 && profile) {
          if (boundRepo) {
            nextWorkouts = await boundRepo.commitImportedWorkoutsTransaction({
              profileId: profile.id,
              workouts: createdWorkouts,
              newCustomExercises,
              existingCustomExercises: profile.customExercises,
            });
          } else {
            const merged = new Map<string, WorkoutRecord>();
            for (const w of profile.workouts) merged.set(w.id, w);
            for (const w of createdWorkouts) merged.set(w.id, w);
            nextWorkouts = recomputePRsForWorkouts({
              workouts: [...merged.values()],
              customExercises: mergedCustoms,
            }).workouts;
          }
        }
      }

      const batchRecord: ImportBatchRecord = {
        batchId,
        mode,
        createdAt: nowIso,
        workoutIds: createdWorkouts.map((w) => w.id),
        previousBaselines,
        createdCustomExerciseIds: newCustomExercises.map((c) => c.id),
      };

      const nextBatches = [batchRecord, ...get().importBatches].slice(0, 25);

      if (boundRepo) {
        await Promise.all([
          boundRepo.setSetting<Record<string, ExerciseBaseline>>('exercise_baselines', nextBaselines),
          boundRepo.setSetting<ImportBatchRecord[]>('import_batches', nextBatches),
        ]);
      }

      const latestProfile = get().profile ?? profile;
      set({
        ...(latestProfile
          ? {
              profile: {
                ...latestProfile,
                customExercises: mergedCustoms,
                workouts: nextWorkouts,
              },
            }
          : {}),
        exerciseBaselines: nextBaselines,
        importBatches: nextBatches,
        lastImportBatchId: batchId,
      });

      return {
        batchId,
        workoutsAdded: createdWorkouts.length,
        baselinesUpdated: Object.keys(previousBaselines).length,
      };
    }),

  undoImportBatch: async (batchId) =>
    enqueueProfileMutation(async () => {
      const batches = get().importBatches;
      const target = batches.find((b) => b.batchId === batchId);
      if (!target) return false;

      // Guardrail #1: Lossless restore of overwritten baselines; delete only newly created keys
      const nextBaselines: Record<string, ExerciseBaseline> = { ...get().exerciseBaselines };
      for (const [exId, priorBaseline] of Object.entries(target.previousBaselines)) {
        if (priorBaseline === null) {
          delete nextBaselines[exId];
        } else {
          nextBaselines[exId] = priorBaseline;
        }
      }

      const profile = get().profile;
      let nextWorkouts = profile?.workouts ?? [];
      let prunedCustomExerciseIds: readonly string[] = [];
      const candidateCustomIds = target.createdCustomExerciseIds ?? [];

      if (target.workoutIds.length > 0 && profile) {
        const dropSet = new Set(target.workoutIds);
        if (boundRepo) {
          const deleteRes = await boundRepo.deleteWorkoutsByIdsAndRecomputePRs(
            profile.id,
            target.workoutIds,
            profile.customExercises,
            candidateCustomIds.length > 0
              ? { pruneCustomExerciseIds: candidateCustomIds }
              : undefined
          );
          nextWorkouts = deleteRes.workouts;
          prunedCustomExerciseIds = deleteRes.prunedCustomExerciseIds;
        } else {
          const remaining = profile.workouts.filter((w) => !dropSet.has(w.id));
          const stillReferenced = new Set(
            remaining.flatMap((w) => w.exercises.map((e) => e.exerciseId))
          );
          prunedCustomExerciseIds = candidateCustomIds.filter((id) => !stillReferenced.has(id));
          const prunedSet = new Set(prunedCustomExerciseIds);
          const remainingCustoms = profile.customExercises.filter((c) => !prunedSet.has(c.id));
          nextWorkouts = recomputePRsForWorkouts({
            workouts: remaining,
            customExercises: remainingCustoms,
          }).workouts;
        }
      } else if (candidateCustomIds.length > 0 && profile) {
        if (boundRepo) {
          prunedCustomExerciseIds = await boundRepo.pruneUnreferencedCustomExercises(
            profile.id,
            candidateCustomIds
          );
        } else {
          const stillReferenced = new Set(
            profile.workouts.flatMap((w) => w.exercises.map((e) => e.exerciseId))
          );
          prunedCustomExerciseIds = candidateCustomIds.filter((id) => !stillReferenced.has(id));
        }
      }

      const nextBatches = batches.filter((b) => b.batchId !== batchId);

      if (boundRepo) {
        await Promise.all([
          boundRepo.setSetting<Record<string, ExerciseBaseline>>('exercise_baselines', nextBaselines),
          boundRepo.setSetting<ImportBatchRecord[]>('import_batches', nextBatches),
        ]);
      }

      const prunedSet = new Set(prunedCustomExerciseIds);
      const latestProfile = get().profile ?? profile;
      set({
        ...(latestProfile
          ? {
              profile: {
                ...latestProfile,
                workouts: nextWorkouts,
                customExercises:
                  prunedSet.size > 0
                    ? latestProfile.customExercises.filter((c) => !prunedSet.has(c.id))
                    : latestProfile.customExercises,
              },
            }
          : {}),
        exerciseBaselines: nextBaselines,
        importBatches: nextBatches,
        lastImportBatchId: get().lastImportBatchId === batchId ? null : get().lastImportBatchId,
      });
      return true;
    }),

  clearLastImportBatchBanner: () => set({ lastImportBatchId: null }),

  resetAllData: async () =>
    enqueueProfileMutation(async () => {
      // Cancel any pending debounced session writes BEFORE wiping so stale sets can never resurrect
      clearPendingDebounceTimer();
      pendingCoalescedSession = null;
      await sessionWriteChain;
      resolveFlushWaiters();

      // Clear any open bottom sheets, registered Phase 5/6 overlays, and stop active rest timers
      useSheetStore.getState().closeAllSheets();
      for (const handler of overlayResetHandlers) {
        try {
          handler();
        } catch {
          // Never allow an overlay reset handler to abort a vault wipe
        }
      }
      await restTimerService.stop();

      // Remove any managed avatar file prior to resetting preferences
      usePreferencesStore.getState().setProfileAvatarUri(null);
      clearPersistedPreferences();

      if (boundRepo) {
        await boundRepo.wipeAllData();
      }

      set({
        activeSession: null,
        restTimer: createIdleRestTimerState(),
        lastDeletedSet: null,
        lastLoggedSetCursor: null,
        lastDeletedWorkout: null,
        lastDeletedWeight: null,
        lastDeletedMeasurement: null,
        lastCompletedSummary: null,
        exerciseStickyNotes: {},
        exerciseSetupPins: {},
        exerciseBaselines: {},
        importBatches: [],
        lastImportBatchId: null,
        lastEditedWorkoutSnapshot: null,
        focusedExerciseIndex: 0,
        focusedSetIndex: 0,
        profile: null,
      });

      if (boundRepo) {
        await get().hydrate({ forcePreferences: true });
      }
    }),
  };
});
