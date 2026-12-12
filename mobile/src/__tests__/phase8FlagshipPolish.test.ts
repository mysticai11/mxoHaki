/**
 * HAKI Phase 8 — Flagship Polish, Navigation, Baselines, Date Picker & Warm-up Carry-Forward Suite
 *
 * Proves:
 * 1. Atomic 10-table Vault Wipe (`wipeAllData()`) clears every single user table
 *    (`workouts`, `workout_exercises`, `workout_sets`, `weight_entries`,
 *    `measurement_entries`, `custom_exercises`, `active_session`,
 *    `rest_timer_state`, `app_settings`, `profiles`) and re-hydrates cleanly.
 * 2. Manual Exercise Baselines (`setManualExerciseBaseline` & `clearExerciseBaseline`)
 *    persist across SQLite reload, auto-prefill newly started workouts, obey
 *    newer-wins precedence against older AND newer logged workouts, and clear cleanly.
 * 3. Live Active Workout Carry-Forward (`logSet`):
 *    - Adjusting Set 1 working weight propagates forward to unlogged Set 2 & Set 3.
 *    - Undoing Set 1 (`unlogLastCompletedSet`) restores original pre-carry weights.
 *    - Warm-up (`setType: 'warmup'`) NEVER overwrites heavier working weights on Set 2+.
 * 4. Smart Import Session Date Picker & Per-Session Date Override:
 *    - Custom `anchorDateKey` anchors dateless notes to the selected date.
 *    - `overrideSessionDateAndRecheck()` clamps future dates to `todayKey` and
 *      re-evaluates duplicates accurately against existing workouts.
 *    - `buildWorkoutRecordsFromParsedSessions()` saves exact `dateKey` & aligned timestamps.
 */

import { LATEST_SCHEMA_VERSION, runMigrations } from '../data/migrations';
import { VaultRepository } from '../data/vaultRepository';
import { createWebMemoryDatabase } from '../data/webMemoryDatabase';
import type { DatabasePort } from '../data/databasePort';
import {
  buildWorkoutRecordsFromParsedSessions,
  parseWorkoutTextOffline,
  resolveExercisePrefill,
} from '../domain/textImport';
import type { ExerciseDefinition, WorkoutRecord } from '../domain/types';
import {
  clampDateKey,
  formatImportDateLabel,
  overrideSessionDateAndRecheck,
  shiftDateKey,
} from '../screens/import/importDateHelpers';
import { useActiveSessionStore } from '../state/activeSessionStore';
import { clearPersistedPreferences } from '../state/preferencesStore';

type TestCase = { readonly name: string; readonly run: () => Promise<void> | void };
const tests: TestCase[] = [];

function assertEqual<T>(actual: T, expected: T, msg?: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(
      msg ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertOk(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function test(name: string, run: () => Promise<void> | void): void {
  tests.push({ name, run });
}

async function createHydratedEnv(): Promise<{
  readonly db: DatabasePort;
  readonly repo: VaultRepository;
}> {
  clearPersistedPreferences();
  const db = createWebMemoryDatabase();
  const version = await runMigrations(db);
  assertEqual(version, LATEST_SCHEMA_VERSION, 'schema migrated to latest version');
  const repo = new VaultRepository(db);
  useActiveSessionStore.getState().bindRepository(repo);
  await useActiveSessionStore.getState().hydrate({ forcePreferences: true });
  return { db, repo };
}

function makeCompletedWorkout(params: {
  id: string;
  dateKey: string;
  endTime: string;
  exerciseId: string;
  exerciseName: string;
  weightKg: number;
  reps: number;
  programDayId?: string | null;
}): WorkoutRecord {
  return {
    id: params.id,
    profileId: 'default',
    programId: 'prog_test',
    programDayId: params.programDayId === undefined ? null : params.programDayId,
    name: 'Logged Session',
    dateKey: params.dateKey,
    startTime: params.endTime,
    endTime: params.endTime,
    durationMinutes: 45,
    exercises: [
      {
        id: `ex_${params.id}`,
        exerciseId: params.exerciseId,
        name: params.exerciseName,
        primaryMuscle: 'chest',
        restSeconds: 120,
        sets: [
          {
            id: `set_${params.id}_1`,
            setNumber: 1,
            weightKg: params.weightKg,
            reps: params.reps,
            setType: 'working',
            isCompleted: true,
            rir: 2,
            effortSelected: true,
            isPR: false,
            completedAtMs: Date.parse(params.endTime),
          },
        ],
      },
    ],
  };
}

// ============================================================================
// 1. Atomic 10-table Vault Wipe
// ============================================================================

test('wipeAllData() atomically clears all 10 user vault tables with zero surviving rows', async () => {
  const { db, repo } = await createHydratedEnv();
  const store = useActiveSessionStore.getState();
  const profileId = store.profile!.id;

  // Populate all 10 tables
  await store.logWeightEntry({ weightKg: 78.5, dateKey: '2026-04-10', note: 'Morning' });
  await store.logMeasurementEntry({
    dateKey: '2026-04-10',
    waistCm: 81,
    chestCm: 102,
    armsCm: 38,
  });
  const customEx: ExerciseDefinition = {
    id: 'custom_viking_press',
    name: 'Viking Press',
    primaryMuscle: 'shoulders',
    secondaryMuscle: 'triceps',
    movementPattern: 'vertical_push',
    equipment: 'machine',
    swapGroup: 'overhead_press',
    sets: 3,
    reps: '8-12',
    rest: 90,
    cue: 'Drive smoothly overhead',
    isCustom: true,
  };
  await store.addCustomExercise(customEx);
  await repo.saveWorkout(
    profileId,
    makeCompletedWorkout({
      id: 'w_wipe_1',
      dateKey: '2026-04-09',
      endTime: '2026-04-09T18:00:00.000Z',
      exerciseId: 'bench',
      exerciseName: 'Barbell Bench Press',
      weightKg: 80,
      reps: 8,
    })
  );
  await store.startEmptySession('Temp Active', '2026-04-10', 1_744_300_000_000);
  await repo.saveRestTimerState({
    endsAtMs: 1_744_300_120_000,
    totalSeconds: 120,
    startedAtMs: 1_744_300_000_000,
    exerciseName: 'Barbell Bench Press',
    acknowledged: false,
  });
  await repo.setSetting('custom_flag', { enabled: true });

  // Verify populated before wipe
  const tables = [
    'workouts',
    'workout_exercises',
    'workout_sets',
    'weight_entries',
    'measurement_entries',
    'custom_exercises',
    'active_session',
    'rest_timer_state',
    'app_settings',
    'profiles',
  ] as const;

  for (const tbl of tables) {
    const row = await db.getFirst<{ count: number }>(`SELECT COUNT(*) AS count FROM ${tbl}`);
    assertOk((row?.count ?? 0) > 0, `expected table "${tbl}" to be populated prior to wipe`);
  }

  // Execute atomic wipe
  await repo.wipeAllData();

  for (const tbl of tables) {
    const row = await db.getFirst<{ count: number }>(`SELECT COUNT(*) AS count FROM ${tbl}`);
    assertEqual(row?.count ?? -1, 0, `expected table "${tbl}" to have 0 rows after wipeAllData()`);
  }

  // Re-hydrate fresh clean vault
  await useActiveSessionStore.getState().hydrate({ forcePreferences: true });
  const fresh = useActiveSessionStore.getState();
  assertOk(fresh.profile !== null, 'fresh profile created on hydrate after wipe');
  assertEqual(fresh.profile.workouts.length, 0, 'fresh vault has 0 workouts');
  assertEqual(fresh.profile.weights.length, 0, 'fresh vault has 0 weights');
  assertEqual(fresh.activeSession, null, 'fresh vault has null activeSession');
});

// ============================================================================
// 2. Manual Exercise Baselines & Newer-Wins Precedence
// ============================================================================

test('Manual Exercise Baselines persist across reload, respect newer-wins precedence, and clear cleanly', async () => {
  const { repo } = await createHydratedEnv();
  const profileId = useActiveSessionStore.getState().profile!.id;

  // Older logged workout on 2026-03-01 at 70 kg x 8
  const olderWorkout = makeCompletedWorkout({
    id: 'w_old_bench',
    dateKey: '2026-03-01',
    endTime: '2026-03-01T18:00:00.000Z',
    exerciseId: 'bench',
    exerciseName: 'Barbell Bench Press',
    weightKg: 70,
    reps: 8,
  });
  await repo.saveWorkout(profileId, olderWorkout);
  await useActiveSessionStore.getState().hydrate();

  // Set manual baseline at 85 kg x 6 (timestamp is "now" > 2026-03-01)
  await useActiveSessionStore.getState().setManualExerciseBaseline({
    exerciseId: 'bench',
    weightKg: 85,
    reps: 6,
  });

  // Re-hydrate from SQLite to prove durable persistence
  await useActiveSessionStore.getState().hydrate();
  const afterSave = useActiveSessionStore.getState();
  const storedBaseline = afterSave.exerciseBaselines['bench'];
  assertOk(storedBaseline !== undefined, 'manual baseline persisted in SQLite');
  assertEqual(storedBaseline.workingWeightKg, 85, 'persisted baseline workingWeightKg');
  assertEqual(storedBaseline.workingReps, 6, 'persisted baseline workingReps');
  assertEqual(storedBaseline.source, 'manual', 'persisted baseline source is manual');

  // Prefill should prefer the newer manual baseline (85 kg) over the older workout (70 kg)
  const prefillNewerManual = resolveExercisePrefill({
    exerciseId: 'bench',
    workouts: afterSave.profile!.workouts,
    baselines: afterSave.exerciseBaselines,
  });
  assertEqual(prefillNewerManual.source, 'baseline', 'newer manual baseline wins over older workout');
  assertEqual(prefillNewerManual.weightKg, 85, 'prefill uses manual baseline weight');
  assertEqual(prefillNewerManual.reps, 6, 'prefill uses manual baseline reps');

  // Now log a NEWER workout in the future relative to the baseline timestamp (90 kg x 8)
  const futureIso = new Date(Date.now() + 86_400_000 * 7).toISOString();
  const newerWorkout = makeCompletedWorkout({
    id: 'w_newer_bench',
    dateKey: futureIso.slice(0, 10),
    endTime: futureIso,
    exerciseId: 'bench',
    exerciseName: 'Barbell Bench Press',
    weightKg: 90,
    reps: 8,
  });
  await repo.saveWorkout(profileId, newerWorkout);
  await useActiveSessionStore.getState().hydrate();
  const afterNewerWorkout = useActiveSessionStore.getState();

  const prefillNewerWorkout = resolveExercisePrefill({
    exerciseId: 'bench',
    workouts: afterNewerWorkout.profile!.workouts,
    baselines: afterNewerWorkout.exerciseBaselines,
  });
  assertEqual(prefillNewerWorkout.source, 'history', 'newer logged workout wins over older manual baseline');
  assertEqual(prefillNewerWorkout.weightKg, 90, 'prefill uses newer workout weight');

  // Clear baseline and verify removal persists across reload
  await useActiveSessionStore.getState().clearExerciseBaseline('bench');
  await useActiveSessionStore.getState().hydrate();
  assertEqual(
    useActiveSessionStore.getState().exerciseBaselines['bench'],
    undefined,
    'cleared manual baseline removed from SQLite'
  );
});

// ============================================================================
// 3. Working-Set Carry-Forward + Warm-up (W) Carry-Forward Guard
// ============================================================================

test('logSet carries adjusted working-set weight forward, undo restores it, and Warm-up (W) NEVER overwrites working Set 2+', async () => {
  await createHydratedEnv();
  const store = useActiveSessionStore.getState();

  await store.startEmptySession('Push Carry Test', '2026-04-12', 1_744_450_000_000);
  await useActiveSessionStore.getState().addExerciseToSession('bench');

  // Ensure 3 sets exist: Set 0 (warmup 40 kg x 10), Set 1 (working 80 kg x 8), Set 2 (working 80 kg x 8)
  while (useActiveSessionStore.getState().activeSession!.exercises[0]!.sets.length < 3) {
    await useActiveSessionStore.getState().addSetToExercise(0);
  }

  await useActiveSessionStore.getState().updateSetType(0, 0, 'warmup');
  await useActiveSessionStore.getState().updateSetValues(0, 0, { weightKg: 40, reps: 10 });
  await useActiveSessionStore.getState().updateSetType(0, 1, 'working');
  await useActiveSessionStore.getState().updateSetValues(0, 1, { weightKg: 80, reps: 8 });
  await useActiveSessionStore.getState().updateSetType(0, 2, 'working');
  await useActiveSessionStore.getState().updateSetValues(0, 2, { weightKg: 80, reps: 8 });

  // 3A: Log Warm-up Set 1 (40 kg x 10) -> MUST NOT overwrite Set 2 or Set 3 (80 kg)!
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 0,
    setIndex: 0,
    weightKg: 40,
    reps: 10,
    setType: 'warmup',
    autoStartRest: false,
  });
  const afterWarmupSets = useActiveSessionStore.getState().activeSession!.exercises[0]!.sets;
  assertEqual(afterWarmupSets[0]!.isCompleted, true, 'warmup set logged');
  assertEqual(afterWarmupSets[0]!.weightKg, 40, 'warmup set weight stays 40');
  assertEqual(
    afterWarmupSets[1]!.weightKg,
    80,
    'Set 2 working weight MUST remain 80 kg after logging 40 kg warmup'
  );
  assertEqual(
    afterWarmupSets[2]!.weightKg,
    80,
    'Set 3 working weight MUST remain 80 kg after logging 40 kg warmup'
  );

  // 3B: Log Working Set 2 with an upward adjustment to 85 kg -> MUST carry 85 kg forward to unlogged Set 3!
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 0,
    setIndex: 1,
    weightKg: 85,
    reps: 8,
    setType: 'working',
    autoStartRest: false,
  });
  const afterWorkingSets = useActiveSessionStore.getState().activeSession!.exercises[0]!.sets;
  assertEqual(afterWorkingSets[1]!.isCompleted, true, 'Set 2 working logged');
  assertEqual(afterWorkingSets[1]!.weightKg, 85, 'Set 2 logged at 85 kg');
  assertEqual(
    afterWorkingSets[2]!.weightKg,
    85,
    'Set 3 unlogged working weight carried forward from 80 kg -> 85 kg'
  );

  // 3C: Undo Set 2 -> MUST restore Set 3 back to 80 kg (inverse law)
  await useActiveSessionStore.getState().unlogLastCompletedSet();
  const afterUndoSets = useActiveSessionStore.getState().activeSession!.exercises[0]!.sets;
  assertEqual(afterUndoSets[1]!.isCompleted, false, 'Set 2 reverted to uncompleted');
  assertEqual(afterUndoSets[1]!.weightKg, 80, 'Set 2 weight reverted to 80 kg');
  assertEqual(afterUndoSets[2]!.weightKg, 80, 'Set 3 carried weight reverted cleanly to 80 kg');
});

// ============================================================================
// 4. Smart Import Session Date Picker & Per-Session Date Override
// ============================================================================

test('Smart Import custom anchorDateKey, date override duplicate re-check, and persistence', async () => {
  const { repo } = await createHydratedEnv();
  const profileId = useActiveSessionStore.getState().profile!.id;

  const todayKey = '2026-04-12';
  const targetDateKey = '2026-04-08';
  const duplicateDateKey = '2026-04-06';

  // Existing workout on 2026-04-06 (bench press)
  const existing = makeCompletedWorkout({
    id: 'w_dup_bench',
    dateKey: duplicateDateKey,
    endTime: `${duplicateDateKey}T18:00:00.000Z`,
    exerciseId: 'bench',
    exerciseName: 'Barbell Bench Press',
    weightKg: 80,
    reps: 8,
  });
  await repo.saveWorkout(profileId, existing);
  await useActiveSessionStore.getState().hydrate();
  const existingWorkouts = useActiveSessionStore.getState().profile!.workouts;

  // Date helpers sanity checks
  assertEqual(clampDateKey('2026-04-20', todayKey), todayKey, 'clampDateKey caps future date at today');
  assertEqual(shiftDateKey('2026-04-12', -1), '2026-04-11', 'shiftDateKey steps back 1 day');
  assertEqual(formatImportDateLabel(todayKey, todayKey), 'Today', 'Today label');
  assertEqual(formatImportDateLabel('2026-04-11', todayKey), 'Yesterday', 'Yesterday label');

  // Parse dateless gym note anchored to 2026-04-08
  const parsed = parseWorkoutTextOffline({
    rawText: 'Flat Barbell Bench Press\n80kg x 8',
    defaultUnit: 'kg',
    existingWorkouts,
    anchorDateKey: targetDateKey,
  });

  assertEqual(parsed.sessions.length, 1, 'parsed 1 session');
  assertEqual(parsed.sessions[0]!.dateKey, targetDateKey, 'dateless note uses custom anchorDateKey');
  assertEqual(parsed.sessions[0]!.isDuplicate, false, 'not duplicate on 2026-04-08');

  // Override preview date onto 2026-04-06 -> duplicate re-check must flag duplicate
  const dupList = overrideSessionDateAndRecheck({
    sessions: parsed.sessions,
    sessionId: parsed.sessions[0]!.id,
    nextDateKey: duplicateDateKey,
    todayKey,
    existingWorkouts,
    customExercises: [],
  });
  const overriddenToDup = dupList[0]!;
  assertEqual(overriddenToDup.dateKey, duplicateDateKey, 'dateKey updated to duplicateDateKey');
  assertEqual(overriddenToDup.isDuplicate, true, 'duplicate detected after date override');
  assertEqual(overriddenToDup.skipDuplicate, true, 'skipDuplicate toggled true on collision');

  // Override onto a future date (2026-05-01) -> clamped to todayKey and duplicate cleared
  const futureList = overrideSessionDateAndRecheck({
    sessions: dupList,
    sessionId: overriddenToDup.id,
    nextDateKey: '2026-05-01',
    todayKey,
    existingWorkouts,
    customExercises: [],
  });
  const overriddenFuture = futureList[0]!;
  assertEqual(overriddenFuture.dateKey, todayKey, 'future override clamped to todayKey');
  assertEqual(overriddenFuture.isDuplicate, false, 'duplicate cleared on non-colliding date');
  assertEqual(overriddenFuture.skipDuplicate, false, 'skipDuplicate cleared');

  // Override back to 2026-04-08 and build + persist workout records
  const finalList = overrideSessionDateAndRecheck({
    sessions: futureList,
    sessionId: overriddenFuture.id,
    nextDateKey: targetDateKey,
    todayKey,
    existingWorkouts,
    customExercises: [],
  });
  const workouts = buildWorkoutRecordsFromParsedSessions({
    sessions: finalList,
    profileId,
    batchId: 'batch_test_date_picker',
    customExercises: [],
  });
  assertEqual(workouts.length, 1, 'built 1 workout record');
  assertEqual(workouts[0]!.dateKey, targetDateKey, 'built workout preserves chosen dateKey');
  assertOk(
    (workouts[0]!.startTime ?? '').startsWith(targetDateKey),
    `expected startTime "${workouts[0]!.startTime}" to align with "${targetDateKey}"`
  );

  await repo.saveWorkout(profileId, workouts[0]!);
  await useActiveSessionStore.getState().hydrate();
  const saved = useActiveSessionStore
    .getState()
    .profile!.workouts.find((w) => w.id === workouts[0]!.id);
  assertOk(saved !== undefined, 'imported workout persisted cleanly in SQLite');
  assertEqual(saved.dateKey, targetDateKey, 'persisted workout dateKey matches chosen Session Date');
});

async function run(): Promise<void> {
  console.log('\n[Phase 8 — Flagship Polish Verification Suite]');
  let passed = 0;
  for (const tc of tests) {
    await tc.run();
    passed += 1;
    console.log(`  ✓ ${tc.name}`);
  }
  console.log(`\n✓ Phase 8 flagship polish suite passed (${passed}/${tests.length} checks)\n`);
}

run().catch((err) => {
  console.error('\n✗ Phase 8 flagship polish suite FAILED:', err);
  process.exit(1);
});
