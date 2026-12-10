/**
 * HAKI Phase 5 Core Gym Loop Verification Suite
 *
 * Verifies:
 * 1. Honest Readiness Badge tiers (zero fake "High Readiness" on depleted muscles).
 * 2. Swap bar-minimum weight clamping (20 kg barbell, 10 kg EZ-bar, 0 kg dumbbell/cable/bodyweight).
 * 3. Finish Workout duration (`1..360` min) & completion timestamp (`<= now`) clamping.
 * 4. Calm copy guarantees ("exercises" never "lifts", honest weekly progress never "0 weeks streak").
 * 5. Profile avatar monogram extraction & 12-hour clock formatting.
 * 6. Honest targeted muscle exercise filtering (e.g., Traps excludes Lat Pulldowns and surfaces
 *    Shrugs / Upright Row / Face Pull).
 * 7. Pure immutable exercise reorder helper (`reorderArray`).
 */

import { EXERCISE_CATALOG } from '../domain';
import {
  clampCompletionTimestampMs,
  clampFinishDurationMinutes,
  clampSwapWeightToBarMinimumKg,
  filterTargetedExercisesForRegion,
  formatClockTime,
  formatExerciseDurationSummary,
  formatExercisePreviewLine,
  formatWeeklyProgressCopy,
  getBarMinimumKg,
  getProfileMonogram,
  reorderArray,
  resolveReadinessBadge,
} from '../screens/workout/workoutHelpers';

interface AssertHelpers {
  equal<T>(actual: T, expected: T, message: string): void;
  ok(cond: unknown, message: string): asserts cond;
}

const assert: AssertHelpers = {
  equal<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected) {
      throw new Error(`${message} (expected ${String(expected)}, got ${String(actual)})`);
    }
  },
  ok(cond: unknown, message: string): asserts cond {
    if (!cond) {
      throw new Error(message);
    }
  },
};

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('\nHAKI Phase 5 — Core Gym Loop Verification');

test('Readiness badge maps systemic readiness honestly without fake optimism', () => {
  const rested = resolveReadinessBadge(88);
  assert.equal(rested.tier, 'rested', '88% is rested');
  assert.equal(rested.label, 'Rested', 'Rested badge label is Rested');
  assert.equal(rested.pct, 88, 'Preserves rounded percentage');

  const ready = resolveReadinessBadge(66);
  assert.equal(ready.tier, 'ready', '66% is ready');
  assert.equal(ready.label, 'Ready', '60–84% reads Ready');

  const recovering = resolveReadinessBadge(34);
  assert.equal(recovering.tier, 'recovering', '34% is recovering');
  assert.equal(recovering.label, 'Recovering', '< 60% reads Recovering');
});

test('Swap bar-minimum weight clamp enforces 20 kg barbell & 10 kg EZ-bar floors', () => {
  const bench = { id: 'bench_press', name: 'Barbell Bench Press', equipment: 'barbell' as const };
  const ezCurl = { id: 'ez_bar_curl', name: 'EZ-Bar Curl', equipment: 'barbell' as const };
  const dbPress = { id: 'incline_db_press', name: 'Incline Dumbbell Press', equipment: 'dumbbell' as const };
  const pulldown = { id: 'lat_pulldown', name: 'Lat Pulldown', equipment: 'cable' as const };

  assert.equal(getBarMinimumKg(bench), 20, 'Standard barbell floor is 20 kg');
  assert.equal(getBarMinimumKg(ezCurl), 10, 'EZ-bar floor is 10 kg');
  assert.equal(getBarMinimumKg(dbPress), 0, 'Dumbbell floor is 0 kg');
  assert.equal(getBarMinimumKg(pulldown), 0, 'Cable floor is 0 kg');

  assert.equal(
    clampSwapWeightToBarMinimumKg(bench, 12),
    20,
    '12 kg swaps into Barbell Bench Press at 20 kg bar minimum'
  );
  assert.equal(
    clampSwapWeightToBarMinimumKg(ezCurl, 6),
    10,
    '6 kg swaps into EZ-Bar Curl at 10 kg EZ-bar minimum'
  );
  assert.equal(
    clampSwapWeightToBarMinimumKg(bench, 80),
    80,
    'Loads above bar minimum remain untouched'
  );
  assert.equal(
    clampSwapWeightToBarMinimumKg(bench, null),
    null,
    'Null proposed load remains null cleanly'
  );
});

test('Finish Workout duration (1..360 min) and completion time (<= now) clamp strictly', () => {
  assert.equal(clampFinishDurationMinutes(0), 1, 'Duration never drops below 1 min');
  assert.equal(clampFinishDurationMinutes(-45), 1, 'Negative duration clamps to 1 min');
  assert.equal(clampFinishDurationMinutes(999), 360, 'Duration never exceeds 360 min');
  assert.equal(clampFinishDurationMinutes(52.4), 52, 'Valid duration rounds to integer minutes');

  const now = 1_750_000_000_000;
  assert.equal(
    clampCompletionTimestampMs(now + 600_000, now),
    now,
    'Completion time cannot exceed current wall-clock time'
  );
  assert.equal(
    clampCompletionTimestampMs(now - 900_000, now),
    now - 900_000,
    'Past completion time within window is preserved'
  );
});

test('Calm workout copy uses "exercises" (never "lifts") and honest weekly copy', () => {
  const summary1 = formatExerciseDurationSummary(1, 18);
  assert.equal(summary1, '1 exercise · ~18 min', 'Singular exercise copy is grammatically clean');
  assert.ok(!summary1.toLowerCase().includes('lift'), 'Never uses the word lifts');

  const summary5 = formatExerciseDurationSummary(5, 48);
  assert.equal(summary5, '5 exercises · ~48 min', 'Plural exercise copy is clean');

  const preview = formatExercisePreviewLine([
    'Bench Press',
    'Incline DB Press',
    'Cable Fly',
    'Lateral Raise',
    'Triceps Pushdown',
  ]);
  assert.ok(preview.includes('+2 more'), 'Preview truncates calmly after 3 exercises');

  const zeroWeek = formatWeeklyProgressCopy({
    completedThisWeek: 0,
    targetDaysPerWeek: 4,
    consecutiveWeeksStreak: 0,
    totalWorkoutsAllTime: 0,
  });
  assert.equal(zeroWeek.headline, '0 of 4 sessions this week', 'Zero completed shows 0 of 4 sessions this week');
  assert.ok(
    !zeroWeek.detail.toLowerCase().includes('0 week'),
    'Never renders awkward "0 weeks streak"'
  );

  const streakWeek = formatWeeklyProgressCopy({
    completedThisWeek: 3,
    targetDaysPerWeek: 4,
    consecutiveWeeksStreak: 3,
    totalWorkoutsAllTime: 18,
  });
  assert.ok(streakWeek.detail.includes('3-week active streak'), 'Real multi-week streak is displayed cleanly');
});

test('Monogram extraction and 12-hour clock formatting handle edge cases', () => {
  assert.equal(getProfileMonogram('Alex Rivera'), 'AR', 'Two-word name produces 2-letter monogram');
  assert.equal(getProfileMonogram('Haki'), 'HA', 'Single-word name produces 2-letter uppercase monogram');
  assert.equal(getProfileMonogram('   '), 'AT', 'Blank name falls back to AT');

  const noon = new Date(2026, 4, 15, 12, 5, 0).getTime();
  assert.equal(formatClockTime(noon), '12:05 PM', 'Noon formats as 12:05 PM');
  const midnight = new Date(2026, 4, 15, 0, 9, 0).getTime();
  assert.equal(formatClockTime(midnight), '12:09 AM', 'Midnight formats as 12:09 AM');
});

test('Targeted muscle exercise filter keeps Traps honest (no Lat Pulldown leakage)', () => {
  const trapsExercises = filterTargetedExercisesForRegion(
    'traps',
    EXERCISE_CATALOG,
    'full_gym',
    6
  );
  assert.ok(trapsExercises.length > 0, 'Traps returns real targeted exercises');
  assert.ok(
    !trapsExercises.some((ex) => ex.name.toLowerCase().includes('lat pulldown')),
    'Traps muscle detail must never list Lat Pulldown'
  );
  assert.ok(
    trapsExercises.some((ex) =>
      /shrug|upright|face pull|row/i.test(ex.name)
    ),
    'Traps muscle detail surfaces genuine trap-dominant movements'
  );
});

test('reorderArray moves exercises immutably and safely handles out-of-bounds indices', () => {
  const list = ['a', 'b', 'c', 'd'];
  const moved = reorderArray(list, 0, 2);
  assert.equal(moved.join(','), 'b,c,a,d', 'Moves index 0 down to index 2');
  assert.equal(list.join(','), 'a,b,c,d', 'Original array remains unmutated');
  assert.equal(reorderArray(list, 2, 2).join(','), 'a,b,c,d', 'Same index is no-op');
  assert.equal(reorderArray(list, -1, 2).join(','), 'a,b,c,d', 'Out-of-bounds index is safe no-op');
});

console.log(`\nPhase 5 Core Gym Loop Suite: ${passed}/${passed} passed.\n`);
