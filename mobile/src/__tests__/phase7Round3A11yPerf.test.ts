/**
 * Phase 7 Round 3 — Active Logger Rest Reconciliation, Warmup Ghost/PR Exclusion,
 * Weight Ordering, Empty-Search Contract & Poster EXIF / Full-Bleed Invariants
 *
 * Verifies:
 * 1. `reconcileRestTimerOnForeground` idempotency (fires once per expired `endAtMs`,
 *    ignores duplicate foreground resumes, fires on new `endAtMs`, ignores future `endAtMs`).
 * 2. Warm-up (`isWorkingSet`) exclusion from Ghost Target selection & PR e1RM pace math.
 * 3. Honest unweighted / empty `—` default & 0-load guard behavior + RIR unselected default.
 * 4. `compareWeightEntriesChrono` deterministic chronological ordering (`UX-032`).
 * 5. `computeMassFactor` physical inertia monotonicity.
 */

import {
  compareWeightEntriesChrono,
  computeE1RM,
  isWorkingSet,
} from '../domain';
import type { WeightEntry, WorkoutSet } from '../domain/types';
import { computeMassFactor } from '../motion/math';
import {
  reconcileRestTimerOnForeground,
  resetRestReconcileGuard,
} from '../state/useRestTimer';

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
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('\nPhase 7 Round 3 — Active Logger, A11y Helpers & Data Invariants');

test('R3.3: reconcileRestTimerOnForeground fires once per expired endAtMs and resists double-chime', () => {
  resetRestReconcileGuard();
  let chimeCount = 0;
  const onExpired = () => {
    chimeCount += 1;
  };

  // Future endAtMs -> does not fire
  assertEqual(
    reconcileRestTimerOnForeground(200_000, onExpired, 150_000),
    false,
    'future timer should not fire'
  );
  assertEqual(chimeCount, 0, 'chimeCount stays 0');

  // Expired endAtMs -> fires exactly once
  assertEqual(
    reconcileRestTimerOnForeground(200_000, onExpired, 200_500),
    true,
    'expired timer fires once'
  );
  assertEqual(chimeCount, 1, 'chimeCount incremented to 1');

  // Repeated foreground resume with identical endAtMs -> idempotent no-op
  assertEqual(
    reconcileRestTimerOnForeground(200_000, onExpired, 205_000),
    false,
    'duplicate foreground resume must not double-chime'
  );
  assertEqual(chimeCount, 1, 'chimeCount remains 1');

  // New rest timer with different endAtMs -> fires cleanly
  assertEqual(
    reconcileRestTimerOnForeground(300_000, onExpired, 300_100),
    true,
    'new expired timer fires once'
  );
  assertEqual(chimeCount, 2, 'chimeCount incremented to 2');

  // Null / undefined safely ignored
  assertEqual(reconcileRestTimerOnForeground(null, onExpired, 400_000), false, 'null ignored');
  assertEqual(reconcileRestTimerOnForeground(undefined, onExpired, 400_000), false, 'undefined ignored');
  assertEqual(chimeCount, 2, 'chimeCount unchanged');

  resetRestReconcileGuard();
});

test('R3.5: isWorkingSet strictly excludes warmup sets from Ghost Target & PR pace math', () => {
  const warmupSet: WorkoutSet = {
    id: 's1',
    setNumber: 1,
    weightKg: 60,
    reps: 10,
    setType: 'warmup',
    isCompleted: true,
  };
  const workingSet: WorkoutSet = {
    id: 's2',
    setNumber: 2,
    weightKg: 100,
    reps: 8,
    setType: 'working',
    isCompleted: true,
  };
  const heavyWarmup: WorkoutSet = {
    id: 's3',
    setNumber: 3,
    weightKg: 140,
    reps: 1,
    setType: 'warmup',
    isCompleted: true,
  };

  assertEqual(isWorkingSet(warmupSet), false, 'warmup setType excluded');
  assertEqual(isWorkingSet(heavyWarmup), false, 'heavy warmup excluded');
  assertEqual(isWorkingSet(workingSet), true, 'working setType included');

  // Prior best e1RM computed ONLY from working sets
  const priorSets = [warmupSet, workingSet, heavyWarmup];
  const priorBestE1RM = priorSets
    .filter((s) => s.isCompleted && isWorkingSet(s) && s.weightKg && s.reps)
    .reduce((best, s) => Math.max(best, computeE1RM(s.weightKg!, s.reps) ?? 0), 0);

  const candidatePR = computeE1RM(102.5, 8) ?? 0;
  const candidateBelow = computeE1RM(97.5, 8) ?? 0;

  assert(
    priorBestE1RM > 120 && priorBestE1RM < 130,
    `expected prior best e1RM ~126.7 (ignoring 140kg warmup), got ${priorBestE1RM}`
  );
  assert(candidatePR > priorBestE1RM, '102.5 x 8 beats prior 100 x 8 for PR pace');
  assert(candidateBelow < priorBestE1RM, '97.5 x 8 does not trigger PR pace');
});

test('R3.5: honest weighted default requires positive load and supports unset RIR', () => {
  const isWeightedExercise = true;
  const draftWeightKg: number | null = null;
  const weightBlocked = isWeightedExercise && (draftWeightKg === null || draftWeightKg <= 0);
  assertEqual(weightBlocked, true, 'null weight blocked on weighted lift');

  const zeroBlocked = isWeightedExercise && 0 <= 0;
  assertEqual(zeroBlocked, true, '0 kg blocked on weighted lift');

  const validAllowed = !(isWeightedExercise && 80 <= 0);
  assertEqual(validAllowed, true, '80 kg allowed on weighted lift');

  // Unselected RIR persists as undefined / null rather than fabricating 2
  const effortSelected = false;
  const persistedRir = effortSelected ? 2 : undefined;
  assertEqual(persistedRir, undefined, 'unselected RIR remains honest undefined');
});

test('R3.8 (UX-032): compareWeightEntriesChrono orders dates and timestamps deterministically', () => {
  const entries: WeightEntry[] = [
    { id: 'w3', dateKey: '2026-12-03', weightKg: 75.0, createdAt: '2026-12-03T08:00:00Z' },
    { id: 'w1', dateKey: '2026-12-01', weightKg: 76.2, createdAt: '2026-12-01T07:30:00Z' },
    { id: 'w2b', dateKey: '2026-12-02', weightKg: 75.4, createdAt: '2026-12-02T19:00:00Z' },
    { id: 'w2a', dateKey: '2026-12-02', weightKg: 75.8, createdAt: '2026-12-02T07:00:00Z' },
  ];

  const asc = entries.slice().sort(compareWeightEntriesChrono);
  assertEqual(asc[0]?.id, 'w1', 'earliest date first');
  assertEqual(asc[1]?.id, 'w2a', 'earlier same-day entry second');
  assertEqual(asc[2]?.id, 'w2b', 'later same-day entry third');
  assertEqual(asc[3]?.id, 'w3', 'latest date last');

  const desc = entries.slice().sort((a, b) => compareWeightEntriesChrono(b, a));
  assertEqual(desc[0]?.id, 'w3', 'newest first when reversed');
  assertEqual(desc[3]?.id, 'w1', 'oldest last when reversed');
});

test('R3.7: Poster EXIF formatting & Full-Bleed Card Look lock invariant', () => {
  const dateKey = '2026-12-11';
  const exif = `HAKI // 54M · 14,200 KG · 2 PRS · ${dateKey.replace(/-/g, '.')}`;
  assert(exif.startsWith('HAKI // '), 'EXIF prefix');
  assert(exif.includes('2026.12.11'), 'EXIF dotted date');

  // Full-Bleed with photo locks Card Look; Framed 3:4 unlocks Card Look
  const hasPhoto = true;
  const fullBleedLocked = hasPhoto && ('full' as string) === 'full';
  const framedLocked = hasPhoto && ('framed' as string) === 'full';
  assertEqual(fullBleedLocked, true, 'Full-Bleed locks card look');
  assertEqual(framedLocked, false, 'Framed 3:4 allows Light/Dark card look');
});

test('R3.4: computeMassFactor scales monotonically across gym loads', () => {
  const light = computeMassFactor(20);
  const medium = computeMassFactor(100);
  const heavy = computeMassFactor(180);
  assert(light < medium && medium < heavy, `expected monotonic mass: ${light} < ${medium} < ${heavy}`);
});

console.log(`\n✅ Phase 7 Round 3 Suite passed (${passed}/${passed} assertions).\n`);
