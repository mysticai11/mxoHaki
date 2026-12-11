/**
 * HAKI Phase 7 — Round 4 Verification Suite (Task R4.3)
 *
 * Proves:
 * 1. Strict Warm-up (`W`) Exclusion across working-set counts, tonnage/volume,
 *    PR recomputation (`recomputePRsForWorkouts`), and next-session Inline Ghost
 *    Targets (`getPreviousExerciseSets(...).filter(isWorkingSet)`).
 * 2. Peak-End Session Complete receipt math (`computePeakEndReceiptStats`)
 *    including first-session omission, positive/negative kg & lb deltas,
 *    exact-0 (`Even vs prior`) formatting without `+-0` or `NaN`, and warm-up
 *    exclusion on both current & prior sessions.
 * 3. Pre-destructive rolling safety snapshot helpers (`vaultBackupService.ts`)
 *    remain 100% pure-Node safe and format relative timestamps deterministically.
 */

import {
  computeWorkoutVolumeKg,
  getPreviousExerciseSets,
  getWorkingSetsCount,
  isWorkingSet,
  recomputePRsForWorkouts,
  type WorkoutRecord,
  type WorkoutSet,
} from '../domain';
import {
  formatSnapshotRelativeTime,
  readPreDestructiveRollbackSnapshot,
  writePreDestructiveRollbackSnapshot,
} from '../native/vaultBackupService';
import { computePeakEndReceiptStats } from '../screens/workout/workoutHelpers';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(
      `ASSERTION FAILED: ${msg} — expected ${String(expected)}, got ${String(actual)}`
    );
  }
}

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function makeSet(overrides: Partial<WorkoutSet> & { id: string; setNumber: number }): WorkoutSet {
  return {
    weightKg: 80,
    reps: 8,
    setType: 'working',
    isCompleted: true,
    rir: 2,
    effortSelected: true,
    isPR: false,
    completedAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

function makeWorkout(params: {
  id: string;
  dateKey: string;
  endTime: string;
  programDayId?: string | null;
  sets: readonly WorkoutSet[];
}): WorkoutRecord {
  return {
    id: params.id,
    profileId: 'p1',
    programId: 'prog_ppl',
    programDayId: params.programDayId === undefined ? 'day_push' : params.programDayId,
    name: 'Push Day',
    dateKey: params.dateKey,
    startTime: params.endTime,
    endTime: params.endTime,
    durationMinutes: 48,
    exercises: [
      {
        id: `ex_${params.id}`,
        exerciseId: 'bench_press',
        name: 'Barbell Bench Press',
        primaryMuscle: 'chest',
        sets: [...params.sets],
        restSeconds: 120,
      },
    ],
  };
}

async function run(): Promise<void> {
  console.log('\n[Phase 7 — Round 4 Warmup Exclusion & Polish Suite]');

  await test('Warmup (W) sets are strictly excluded from working set counts and workout tonnage', () => {
    const workout = makeWorkout({
      id: 'w1',
      dateKey: '2026-04-01',
      endTime: '2026-04-01T18:00:00.000Z',
      sets: [
        makeSet({ id: 'w1_s1', setNumber: 1, setType: 'warmup', weightKg: 40, reps: 10 }),
        makeSet({ id: 'w1_s2', setNumber: 2, setType: 'working', weightKg: 80, reps: 8 }),
        makeSet({ id: 'w1_s3', setNumber: 3, setType: 'working', weightKg: 80, reps: 8, isCompleted: false }),
      ],
    });

    assertEqual(isWorkingSet(workout.exercises[0]!.sets[0]), false, 'warmup set isWorkingSet');
    assertEqual(isWorkingSet(workout.exercises[0]!.sets[1]), true, 'working set isWorkingSet');
    assertEqual(isWorkingSet(workout.exercises[0]!.sets[2]), false, 'incomplete set isWorkingSet');
    assertEqual(getWorkingSetsCount(workout), 1, 'working sets count');
    assertEqual(computeWorkoutVolumeKg(workout), 640, 'working volume excludes warmup 40x10');
  });

  await test('Next-session Inline Ghost Target skips Warmup (W) sets and targets Working 80kg x 8', () => {
    const workout1 = makeWorkout({
      id: 'w1',
      dateKey: '2026-04-01',
      endTime: '2026-04-01T18:00:00.000Z',
      sets: [
        makeSet({ id: 'w1_wu', setNumber: 1, setType: 'warmup', weightKg: 40, reps: 10 }),
        makeSet({ id: 'w1_work', setNumber: 2, setType: 'working', weightKg: 80, reps: 8 }),
      ],
    });

    const previousSets = getPreviousExerciseSets([workout1], 'bench_press');
    const ghostWorkingSets = previousSets.filter(isWorkingSet);
    assertEqual(ghostWorkingSets.length, 1, 'exactly 1 ghost working set');
    assertEqual(ghostWorkingSets[0]!.weightKg, 80, 'ghost target weight is 80kg');
    assertEqual(ghostWorkingSets[0]!.reps, 8, 'ghost target reps is 8');
    assertEqual(ghostWorkingSets[0]!.setType, 'working', 'ghost setType is working');
  });

  await test('Warmup (W) sets NEVER trigger PR flags even if heavier than prior working baseline', () => {
    const workout1 = makeWorkout({
      id: 'w1',
      dateKey: '2026-04-01',
      endTime: '2026-04-01T18:00:00.000Z',
      sets: [
        makeSet({ id: 'w1_wu', setNumber: 1, setType: 'warmup', weightKg: 40, reps: 10 }),
        makeSet({ id: 'w1_work', setNumber: 2, setType: 'working', weightKg: 80, reps: 8 }),
      ],
    });

    const workout2 = makeWorkout({
      id: 'w2',
      dateKey: '2026-04-08',
      endTime: '2026-04-08T18:00:00.000Z',
      sets: [
        makeSet({ id: 'w2_wu_heavy', setNumber: 1, setType: 'warmup', weightKg: 140, reps: 5, isPR: true }),
        makeSet({ id: 'w2_work_pr', setNumber: 2, setType: 'working', weightKg: 85, reps: 8 }),
      ],
    });

    const { workouts } = recomputePRsForWorkouts({ workouts: [workout1, workout2] });
    const recomputedW2 = workouts.find((w) => w.id === 'w2')!;
    const setsW2 = recomputedW2.exercises[0]!.sets;

    assertEqual(setsW2[0]!.id, 'w2_wu_heavy', 'first set is heavy warmup');
    assertEqual(setsW2[0]!.isPR, false, 'Warm-up set must never be marked as a PR');
    assertEqual(setsW2[1]!.id, 'w2_work_pr', 'second set is working PR');
    assertEqual(setsW2[1]!.isPR, true, 'Working set beating prior working e1RM must be marked PR');
  });

  await test('Peak-End Receipt omits delta cleanly on first session of a split day or ad-hoc session', () => {
    const firstPush = makeWorkout({
      id: 'w_push_1',
      dateKey: '2026-04-01',
      endTime: '2026-04-01T18:00:00.000Z',
      programDayId: 'day_push',
      sets: [
        makeSet({ id: 's1', setNumber: 1, setType: 'warmup', weightKg: 40, reps: 10 }),
        makeSet({ id: 's2', setNumber: 2, setType: 'working', weightKg: 80, reps: 8 }),
      ],
    });
    const otherPull = makeWorkout({
      id: 'w_pull_1',
      dateKey: '2026-03-30',
      endTime: '2026-03-30T18:00:00.000Z',
      programDayId: 'day_pull',
      sets: [makeSet({ id: 'p1', setNumber: 1, setType: 'working', weightKg: 100, reps: 10 })],
    });

    const stats = computePeakEndReceiptStats(firstPush, [firstPush, otherPull], 'kg');
    assertEqual(stats.totalVolumeKg, 640, 'first session working volume');
    assertEqual(stats.workingSetsCount, 1, 'first session working sets');
    assertEqual(stats.priorVolumeKg, null, 'no prior volume on first split day');
    assertEqual(stats.volumeDeltaKg, null, 'no delta on first split day');
    assertEqual(stats.deltaTone, 'none', 'deltaTone is none');
    assertEqual(stats.deltaLabel, null, 'deltaLabel is null');

    const adHoc = makeWorkout({
      id: 'w_adhoc',
      dateKey: '2026-04-02',
      endTime: '2026-04-02T18:00:00.000Z',
      programDayId: null,
      sets: [makeSet({ id: 'a1', setNumber: 1, setType: 'working', weightKg: 60, reps: 10 })],
    });
    const adHocStats = computePeakEndReceiptStats(adHoc, [firstPush, adHoc], 'kg');
    assertEqual(adHocStats.deltaTone, 'none', 'adHoc deltaTone');
    assertEqual(adHocStats.deltaLabel, null, 'adHoc deltaLabel');
  });

  await test('Peak-End Receipt computes positive, negative, and exact-0 deltas strictly over working sets', () => {
    const priorPush = makeWorkout({
      id: 'w_push_1',
      dateKey: '2026-04-01',
      endTime: '2026-04-01T18:00:00.000Z',
      programDayId: 'day_push',
      sets: [
        makeSet({ id: 'p_wu', setNumber: 1, setType: 'warmup', weightKg: 60, reps: 10 }), // excluded
        makeSet({ id: 'p_w1', setNumber: 2, setType: 'working', weightKg: 100, reps: 8 }), // 800
      ],
    });

    const heavierPush = makeWorkout({
      id: 'w_push_2',
      dateKey: '2026-04-08',
      endTime: '2026-04-08T18:00:00.000Z',
      programDayId: 'day_push',
      sets: [
        makeSet({ id: 'h_wu', setNumber: 1, setType: 'warmup', weightKg: 40, reps: 10 }), // excluded
        makeSet({ id: 'h_w1', setNumber: 2, setType: 'working', weightKg: 140, reps: 8 }), // 1120 (+320)
      ],
    });

    const posKg = computePeakEndReceiptStats(heavierPush, [heavierPush, priorPush], 'kg');
    assertEqual(posKg.totalVolumeKg, 1120, 'heavier working volume');
    assertEqual(posKg.priorVolumeKg, 800, 'prior working volume');
    assertEqual(posKg.volumeDeltaKg, 320, 'positive delta kg');
    assertEqual(posKg.deltaTone, 'positive', 'positive tone');
    assertEqual(posKg.deltaLabel, '+320 kg', 'positive kg label');

    const posLb = computePeakEndReceiptStats(heavierPush, [heavierPush, priorPush], 'lb');
    assertEqual(posLb.deltaTone, 'positive', 'positive lb tone');
    assertEqual(posLb.deltaLabel, '+705 lb', 'positive lb label');

    const lighterPush = makeWorkout({
      id: 'w_push_3',
      dateKey: '2026-04-15',
      endTime: '2026-04-15T18:00:00.000Z',
      programDayId: 'day_push',
      sets: [
        makeSet({ id: 'l_wu', setNumber: 1, setType: 'warmup', weightKg: 100, reps: 10 }), // excluded!
        makeSet({ id: 'l_w1', setNumber: 2, setType: 'working', weightKg: 90, reps: 8 }), // 720 (-400 vs heavierPush)
      ],
    });

    const negKg = computePeakEndReceiptStats(
      lighterPush,
      [lighterPush, heavierPush, priorPush],
      'kg'
    );
    assertEqual(negKg.priorVolumeKg, 1120, 'matches most recent prior push session');
    assertEqual(negKg.volumeDeltaKg, -400, 'negative delta kg');
    assertEqual(negKg.deltaTone, 'negative', 'negative tone');
    assertEqual(negKg.deltaLabel, '−400 kg', 'negative label');

    const evenPush = makeWorkout({
      id: 'w_push_4',
      dateKey: '2026-04-22',
      endTime: '2026-04-22T18:00:00.000Z',
      programDayId: 'day_push',
      sets: [makeSet({ id: 'e_w1', setNumber: 1, setType: 'working', weightKg: 90, reps: 8 })],
    });

    const evenStats = computePeakEndReceiptStats(
      evenPush,
      [evenPush, lighterPush],
      'kg'
    );
    assertEqual(evenStats.volumeDeltaKg, 0, 'exact 0 delta');
    assertEqual(evenStats.deltaTone, 'even', 'even tone');
    assertEqual(evenStats.deltaLabel, 'Even vs prior', 'clean even label');
    assert(!evenStats.deltaLabel!.includes('+-0'), 'never +-0');
    assert(!evenStats.deltaLabel!.includes('NaN'), 'never NaN');
  });

  await test('Pre-destructive safety snapshot helpers remain pure-Node safe and format relative timestamps', async () => {
    const wrote = await writePreDestructiveRollbackSnapshot('{"test":true}');
    const readBack = await readPreDestructiveRollbackSnapshot();
    assertEqual(wrote, false, 'Node write returns false safely');
    assertEqual(readBack, null, 'Node read returns null safely');

    const now = 1_700_000_000_000;
    assertEqual(formatSnapshotRelativeTime(null, now), 'Saved recently', 'null timestamp');
    assertEqual(formatSnapshotRelativeTime(now - 20_000, now), 'Saved just now', '20s ago');
    assertEqual(formatSnapshotRelativeTime(now - 5 * 60_000, now), 'Saved 5m ago', '5m ago');
    assertEqual(formatSnapshotRelativeTime(now - 3 * 3_600_000, now), 'Saved 3h ago', '3h ago');
    assertEqual(formatSnapshotRelativeTime(now - 2 * 86_400_000, now), 'Saved 2d ago', '2d ago');
  });

  console.log(`\n✓ Phase 7 Round 4 verification suite passed (${passed} checks)\n`);
}

run().catch((err) => {
  console.error('\n✗ Phase 7 Round 4 verification suite FAILED:', err);
  process.exit(1);
});
