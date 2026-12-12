/**
 * HAKI Wave 1-3 & Pillar 6 Regression Suite
 *
 * Verifies real production logic (zero mocks/stubs):
 * 1. Year-3 450-workout history rollup & stats engine accuracy + <50 ms budget.
 * 2. Split-day Ghost Target 3-tier precedence (newer baseline > split day > global) & prefill.
 * 3. Real Zustand + SQLite auto-advance to next uncompleted exercise + cross-exercise Undo jump-back.
 * 4. Strict Warm-Up Ramp eligibility (`>= 40 kg`, non-bodyweight, no existing warm-up) + W1 focus.
 * 5. Forgotten-Session Duration Guard (>20 min idle or >150 min elapsed + trimmed suggestion).
 * 6. Per-exercise prior-session comparison deltas (`+2.5 kg`, `+1 rep`, `Matched`, `down`, `first`).
 */

import { LATEST_SCHEMA_VERSION, runMigrations } from '../data/migrations';
import { VaultRepository } from '../data/vaultRepository';
import { createWebMemoryDatabase } from '../data/webMemoryDatabase';
import {
  compareExerciseToPriorSession,
  createActiveSessionFromProgramDay,
  evaluateForgottenSessionGuard,
  isWarmupRampEligible,
  resolveSplitDayGhostTarget,
} from '../domain/workout';
import {
  selectMonthlyHistoryBlocks,
  selectQuarterHistoryBlocks,
  selectStatsOverview,
  selectWeeklyHistoryBlocks,
} from '../domain/selectors/historyHierarchy';
import type { ActiveSession, ProgramDay, WorkoutRecord } from '../domain/types';
import type { ExerciseBaseline } from '../domain/textImport/types';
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

async function createHydratedEnv(): Promise<VaultRepository> {
  clearPersistedPreferences();
  const db = createWebMemoryDatabase();
  const version = await runMigrations(db);
  assertEqual(version, LATEST_SCHEMA_VERSION, 'schema migrated to latest version');
  const repo = new VaultRepository(db);
  useActiveSessionStore.getState().bindRepository(repo);
  await useActiveSessionStore.getState().hydrate({ forcePreferences: true });
  return repo;
}

function formatUtcDateKey(epochDay: number): string {
  const d = new Date(epochDay * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeLoggedWorkout(params: {
  id: string;
  dateKey: string;
  endTime: string;
  programDayId?: string | null;
  exerciseId: string;
  exerciseName: string;
  sets: ReadonlyArray<{ weightKg: number | null; reps: number; setType?: 'working' | 'warmup' }>;
  bodyweight?: boolean;
}): WorkoutRecord {
  return {
    id: params.id,
    profileId: 'default',
    programId: 'prog_main',
    programDayId: params.programDayId ?? null,
    name: 'Logged Session',
    dateKey: params.dateKey,
    startTime: params.endTime,
    endTime: params.endTime,
    durationMinutes: 48,
    exercises: [
      {
        id: `ex_${params.id}`,
        exerciseId: params.exerciseId,
        name: params.exerciseName,
        primaryMuscle: 'chest',
        equipment: params.bodyweight ? 'bodyweight' : 'barbell',
        bodyweight: Boolean(params.bodyweight),
        restSeconds: 120,
        sets: params.sets.map((s, idx) => ({
          id: `s_${params.id}_${idx + 1}`,
          setNumber: idx + 1,
          weightKg: s.weightKg,
          reps: s.reps,
          setType: s.setType ?? 'working',
          isCompleted: true,
          rir: 2,
          effortSelected: true,
          isPR: false,
          completedAtMs: Date.parse(params.endTime),
        })),
      },
    ],
  };
}

test('1. Year-3 450-workout history rollup & stats stay accurate and under 50ms', () => {
  const startDay = Math.floor(Date.UTC(2024, 0, 2) / 86_400_000);
  const workouts: WorkoutRecord[] = [];

  for (let i = 0; i < 450; i += 1) {
    const dateKey = formatUtcDateKey(startDay + i * 2);
    workouts.push(
      makeLoggedWorkout({
        id: `w_${i}`,
        dateKey,
        endTime: `${dateKey}T18:00:00.000Z`,
        programDayId: i % 2 === 0 ? 'push_a' : 'pull_a',
        exerciseId: i % 2 === 0 ? 'barbell_bench_press' : 'barbell_row',
        exerciseName: i % 2 === 0 ? 'Barbell Bench Press' : 'Barbell Row',
        sets: [
          { weightKg: 80 + (i % 10) * 2.5, reps: 8 },
          { weightKg: 80 + (i % 10) * 2.5, reps: 8 },
          { weightKg: 80 + (i % 10) * 2.5, reps: 7 },
        ],
      })
    );
  }

  // Warm JIT lightly, then measure full rollup suite
  const t0 = performance.now();
  const weeks = selectWeeklyHistoryBlocks(workouts);
  const months = selectMonthlyHistoryBlocks(workouts);
  const quarters = selectQuarterHistoryBlocks(workouts);
  const stats90 = selectStatsOverview({ workouts, range: '90d', todayKey: '2026-06-20' });
  const statsAll = selectStatsOverview({ workouts, range: 'all', todayKey: '2026-06-20' });
  const elapsedMs = performance.now() - t0;

  const totalWeekSessions = weeks.reduce((acc, w) => acc + w.sessionCount, 0);
  const totalMonthSessions = months.reduce((acc, m) => acc + m.sessionCount, 0);
  const totalQuarterSessions = quarters.reduce((acc, q) => acc + q.sessionCount, 0);

  assertEqual(totalWeekSessions, 450, 'weekly blocks account for all 450 workouts');
  assertEqual(totalMonthSessions, 450, 'monthly blocks account for all 450 workouts');
  assertEqual(totalQuarterSessions, 450, 'quarter blocks account for all 450 workouts');
  assertEqual(statsAll.sessionCount, 450, 'all-time stats count equals 450');
  assertOk(stats90.sessionCount > 0 && stats90.sessionCount < 450, '90d window filters properly');

  // Verify leap-year Feb 2024 vs non-leap Feb 2025 day counts via civil integer math
  const feb2024 = months.find((m) => m.monthPrefix === '2024-02');
  const feb2025 = months.find((m) => m.monthPrefix === '2025-02');
  assertOk(feb2024 && feb2025, 'both Feb 2024 and Feb 2025 exist in dataset');
  assertEqual(feb2024.daysInMonth, 29, 'Feb 2024 leap year has 29 days');
  assertEqual(feb2025.daysInMonth, 28, 'Feb 2025 non-leap year has 28 days');

  assertOk(
    elapsedMs < 50,
    `Expected Year-3 450-workout rollup + stats under 50ms, took ${elapsedMs.toFixed(2)}ms`
  );
});

test('2. Split-day Ghost Target enforces 3-tier precedence (newer baseline > split day > global)', () => {
  const pushAWorkout = makeLoggedWorkout({
    id: 'w_push_a',
    dateKey: '2026-10-01',
    endTime: '2026-10-01T18:00:00.000Z',
    programDayId: 'push_a',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 85, reps: 8 }],
  });
  const upperBWorkout = makeLoggedWorkout({
    id: 'w_upper_b',
    dateKey: '2026-10-05',
    endTime: '2026-10-05T18:00:00.000Z',
    programDayId: 'upper_b',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 75, reps: 10 }],
  });
  const workouts = [upperBWorkout, pushAWorkout];

  // Tier 2: Matching split day beats global latest from another day
  const splitTarget = resolveSplitDayGhostTarget({
    workouts,
    exerciseId: 'barbell_bench_press',
    programDayId: 'push_a',
  });
  assertEqual(splitTarget.source, 'split_day');
  assertEqual(splitTarget.weightKg, 85);
  assertEqual(splitTarget.reps, 8);

  // Tier 3: Unmatched split day falls back to global latest
  const globalTarget = resolveSplitDayGhostTarget({
    workouts,
    exerciseId: 'barbell_bench_press',
    programDayId: 'full_body_c',
  });
  assertEqual(globalTarget.source, 'global');
  assertEqual(globalTarget.weightKg, 75);
  assertEqual(globalTarget.reps, 10);

  // Older manual baseline loses to logged workout history
  const olderBaselines: Record<string, ExerciseBaseline> = {
    barbell_bench_press: {
      exerciseId: 'barbell_bench_press',
      workingWeightKg: 60,
      workingReps: 12,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 84,
      updatedAt: '2026-09-01T10:00:00.000Z',
      source: 'manual',
      importBatchId: null,
    },
  };
  const olderBaseRes = resolveSplitDayGhostTarget({
    workouts,
    exerciseId: 'barbell_bench_press',
    programDayId: 'push_a',
    baselines: olderBaselines,
  });
  assertEqual(olderBaseRes.source, 'split_day');
  assertEqual(olderBaseRes.weightKg, 85);

  // Tier 1: Newer manual baseline wins over both split-day and global history
  const newerBaselines: Record<string, ExerciseBaseline> = {
    barbell_bench_press: {
      exerciseId: 'barbell_bench_press',
      workingWeightKg: 90,
      workingReps: 6,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 108,
      updatedAt: '2026-10-10T10:00:00.000Z',
      source: 'manual',
      importBatchId: null,
    },
  };
  const newerBaseRes = resolveSplitDayGhostTarget({
    workouts,
    exerciseId: 'barbell_bench_press',
    programDayId: 'push_a',
    baselines: newerBaselines,
  });
  assertEqual(newerBaseRes.source, 'baseline');
  assertEqual(newerBaseRes.weightKg, 90);
  assertEqual(newerBaseRes.reps, 6);

  // Session creation for push_a prefills from push_a history (85 kg), not upper_b (75 kg)
  const pushADay: ProgramDay = {
    id: 'push_a',
    title: 'Push A',
    lifts: [{ exerciseId: 'barbell_bench_press', sets: 3, repMin: 8, repMax: 10, restSec: 120 }],
  };
  const session = createActiveSessionFromProgramDay({
    sessionId: 'sess_split',
    profileId: 'default',
    dateKey: '2026-10-12',
    nowMs: Date.parse('2026-10-12T12:00:00.000Z'),
    program: null,
    day: pushADay,
    workouts,
    baselines: olderBaselines,
  });
  assertEqual(session.exercises[0]?.sets[0]?.weightKg, 85, 'session prefill respects split-day precedence');
});

test('3. Auto-advance moves to next incomplete exercise on final set & Undo jumps focus back', async () => {
  await createHydratedEnv();
  const day: ProgramDay = {
    id: 'push_auto',
    title: 'Push Auto',
    lifts: [
      { exerciseId: 'barbell_bench_press', sets: 2, repMin: 8, repMax: 10, restSec: 90 },
      { exerciseId: 'incline_dumbbell_press', sets: 2, repMin: 10, repMax: 12, restSec: 90 },
    ],
  };

  await useActiveSessionStore.getState().startProgramDaySession(day, '2026-10-15', 1_760_500_000_000);
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 0);
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 0);

  // Log Ex 0, Set 0 -> stays on Ex 0, advances to Set 1
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 0,
    setIndex: 0,
    weightKg: 80,
    reps: 8,
    nowMs: 1_760_500_060_000,
    autoStartRest: false,
  });
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 0);
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 1);
  assertEqual(useActiveSessionStore.getState().lastLoggedSetCursor?.autoAdvancedToExerciseIndex, null);

  // Log Ex 0, Set 1 (final set of Ex 0) -> auto-advances to Ex 1, Set 0!
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 0,
    setIndex: 1,
    weightKg: 80,
    reps: 8,
    nowMs: 1_760_500_180_000,
    autoStartRest: false,
  });
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 1, 'auto-advanced to Ex 1');
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 0, 'focused Set 0 of Ex 1');
  assertEqual(
    useActiveSessionStore.getState().lastLoggedSetCursor?.autoAdvancedToExerciseIndex,
    1,
    'cursor records auto-advance target so Undo whisper pill stays visible'
  );

  // Undo jumps focus right back to Ex 0, Set 1 and restores uncompleted state
  await useActiveSessionStore.getState().unlogLastCompletedSet();
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 0, 'Undo jumped back to Ex 0');
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 1, 'Undo restored focus to Set 1');
  assertEqual(
    useActiveSessionStore.getState().activeSession?.exercises[0]?.sets[1]?.isCompleted,
    false,
    'Set 1 unlogged cleanly'
  );

  // Finish Ex 0 and both sets of Ex 1 -> final set of workout stays on Ex 1 (ready to save)
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 0,
    setIndex: 1,
    weightKg: 80,
    reps: 8,
    nowMs: 1_760_500_240_000,
    autoStartRest: false,
  });
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 1);
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 1,
    setIndex: 0,
    weightKg: 30,
    reps: 10,
    nowMs: 1_760_500_360_000,
    autoStartRest: false,
  });
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 1);
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 1);
  await useActiveSessionStore.getState().logSet({
    exerciseIndex: 1,
    setIndex: 1,
    weightKg: 30,
    reps: 10,
    nowMs: 1_760_500_480_000,
    autoStartRest: false,
  });
  assertEqual(useActiveSessionStore.getState().focusedExerciseIndex, 1, 'stays on final exercise when workout complete');
  assertEqual(useActiveSessionStore.getState().lastLoggedSetCursor?.autoAdvancedToExerciseIndex, null);
});

test('4. Warm-Up Ramp eligibility strictly gates >=40kg weighted lifts & focuses W1 on insert', async () => {
  await createHydratedEnv();
  const baseSet = {
    id: 's1',
    setNumber: 1,
    weightKg: 80,
    reps: 8,
    setType: 'working' as const,
    isCompleted: false,
    rir: null,
    effortSelected: false,
    isPR: false,
    completedAtMs: null,
  };

  assertEqual(isWarmupRampEligible({ bodyweight: true, sets: [baseSet] }, 80), false);
  assertEqual(isWarmupRampEligible({ bodyweight: false, sets: [baseSet] }, null), false);
  assertEqual(isWarmupRampEligible({ bodyweight: false, sets: [baseSet] }, 37.5), false);
  assertEqual(isWarmupRampEligible({ bodyweight: false, sets: [baseSet] }, 40), true);
  assertEqual(
    isWarmupRampEligible({ bodyweight: false, sets: [{ ...baseSet, setType: 'warmup' }] }, 80),
    false
  );

  // Inserting warm-up ramp focuses W1 (index 0) and flips eligibility to false
  const day: ProgramDay = {
    id: 'squat_day',
    title: 'Legs',
    lifts: [{ exerciseId: 'barbell_back_squat', sets: 3, repMin: 5, repMax: 5, restSec: 180 }],
  };
  await useActiveSessionStore.getState().startProgramDaySession(day, '2026-10-16', 1_760_600_000_000);
  useActiveSessionStore.getState().setActiveFocusCursor(0, 2);
  await useActiveSessionStore.getState().insertWarmupRamp(0, 100);
  const ex = useActiveSessionStore.getState().activeSession?.exercises[0];
  assertOk(ex, 'exercise exists');
  assertEqual(useActiveSessionStore.getState().focusedSetIndex, 0, 'focus moves to W1 on ramp insert');
  assertEqual(ex.sets[0]?.setType, 'warmup');
  assertEqual(isWarmupRampEligible(ex, 100), false, 'no longer eligible once warmups exist');
});

test('5. Forgotten-Session Duration Guard detects idle >20 min & marathon >150 min sessions', () => {
  const startMs = Date.parse('2026-10-18T10:00:00.000Z');
  const lastSetMs = startMs + 50 * 60_000;
  const session: ActiveSession = {
    id: 'sess_guard',
    profileId: 'default',
    name: 'Push A',
    dateKey: '2026-10-18',
    programId: null,
    programDayId: null,
    isExtra: false,
    startedAtMs: startMs,
    isPaused: false,
    pausedAtMs: null,
    accumulatedPausedMs: 0,
    exercises: [
      {
        id: 'ex_1',
        exerciseId: 'barbell_bench_press',
        name: 'Barbell Bench Press',
        primaryMuscle: 'chest',
        restSeconds: 120,
        sets: [
          {
            id: 's1',
            setNumber: 1,
            weightKg: 80,
            reps: 8,
            setType: 'working',
            isCompleted: true,
            rir: 2,
            effortSelected: true,
            isPR: false,
            completedAtMs: lastSetMs,
          },
        ],
      },
    ],
  };

  // Normal: finished 3 min after last set
  const normal = evaluateForgottenSessionGuard(session, lastSetMs + 3 * 60_000);
  assertEqual(normal.isSuspicious, false);
  assertEqual(normal.idleMinutes, 3);

  // Forgotten: left open 45 min after last set
  const idle = evaluateForgottenSessionGuard(session, lastSetMs + 45 * 60_000);
  assertEqual(idle.isSuspicious, true);
  assertEqual(idle.idleMinutes, 45);
  assertEqual(idle.suggestedDurationMinutes, 50);
  assertEqual(idle.suggestedCompletedAtMs, lastSetMs);

  // Marathon: 165 min elapsed even if last set was 5 min ago
  const marathonSession: ActiveSession = {
    ...session,
    exercises: [
      {
        ...session.exercises[0]!,
        sets: [{ ...session.exercises[0]!.sets[0]!, completedAtMs: startMs + 160 * 60_000 }],
      },
    ],
  };
  const marathon = evaluateForgottenSessionGuard(marathonSession, startMs + 165 * 60_000);
  assertEqual(marathon.isSuspicious, true);
  assertEqual(marathon.elapsedMinutes, 165);
});

test('6. Prior-session comparison computes weight, rep, matched, regression, and first deltas', () => {
  const w1 = makeLoggedWorkout({
    id: 'w1',
    dateKey: '2026-10-01',
    endTime: '2026-10-01T18:00:00.000Z',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 80, reps: 8 }],
  });
  const w2 = makeLoggedWorkout({
    id: 'w2',
    dateKey: '2026-10-04',
    endTime: '2026-10-04T18:00:00.000Z',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 82.5, reps: 8 }],
  });
  const w3 = makeLoggedWorkout({
    id: 'w3',
    dateKey: '2026-10-08',
    endTime: '2026-10-08T18:00:00.000Z',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 82.5, reps: 9 }],
  });
  const w4 = makeLoggedWorkout({
    id: 'w4',
    dateKey: '2026-10-11',
    endTime: '2026-10-11T18:00:00.000Z',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 82.5, reps: 9 }],
  });
  const w5 = makeLoggedWorkout({
    id: 'w5',
    dateKey: '2026-10-15',
    endTime: '2026-10-15T18:00:00.000Z',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    sets: [{ weightKg: 77.5, reps: 8 }],
  });
  const all = [w5, w4, w3, w2, w1];

  const d1 = compareExerciseToPriorSession({
    workouts: all,
    targetWorkoutId: 'w1',
    exerciseId: 'barbell_bench_press',
    unit: 'kg',
  });
  assertEqual(d1.status, 'first');
  assertEqual(d1.deltaLabel, '');

  const d2 = compareExerciseToPriorSession({
    workouts: all,
    targetWorkoutId: 'w2',
    exerciseId: 'barbell_bench_press',
    unit: 'kg',
  });
  assertEqual(d2.status, 'up');
  assertEqual(d2.deltaLabel, '+2.5 kg');

  const d3 = compareExerciseToPriorSession({
    workouts: all,
    targetWorkoutId: 'w3',
    exerciseId: 'barbell_bench_press',
    unit: 'kg',
  });
  assertEqual(d3.status, 'up');
  assertEqual(d3.deltaLabel, '+1 rep');

  const d4 = compareExerciseToPriorSession({
    workouts: all,
    targetWorkoutId: 'w4',
    exerciseId: 'barbell_bench_press',
    unit: 'kg',
  });
  assertEqual(d4.status, 'matched');
  assertEqual(d4.deltaLabel, 'Matched');

  const d5 = compareExerciseToPriorSession({
    workouts: all,
    targetWorkoutId: 'w5',
    exerciseId: 'barbell_bench_press',
    unit: 'kg',
  });
  assertEqual(d5.status, 'down');
  assertEqual(d5.deltaLabel, '−5 kg');
});

async function main(): Promise<void> {
  let passed = 0;
  for (const tc of tests) {
    try {
      await tc.run();
      console.log(`PASS: ${tc.name}`);
      passed += 1;
    } catch (err) {
      console.error(`FAIL: ${tc.name}`);
      console.error(err);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`\nWave Audit Regression Suite: ${passed}/${tests.length} passed.`);
}

void main();
