/**
 * HAKI Phase 6 Verification Suite — Remaining Screens & Pure Helpers
 *
 * Verifies:
 * 1. Programs weekday chips (`Chest`, `Legs`, `Arms` — never `CB1`/`LS1`) & non-breaking subtitles (`\u00A0rest`).
 * 2. CalibrationPhase FSM (`idle -> calibrating -> reviewing_diff -> committing -> idle`, zero post-commit loader reflash).
 * 3. History Calendar Monday-first grid with inert blank cells before day 1.
 * 4. Week-1 active-span muscle balance averages via `selectStatsOverview`.
 * 5. Dual-unit rounded e1RM (`0.5 kg` / `1 lb`) & zero-loss poster rows / plain-English exercise labels.
 * 6. Authentic metric & imperial plate labels (zero `44.09 lb` artifacts).
 * 7. Real-world 8-exercise / 15-set phone note parsed via `textImport.parseWorkoutTextOffline` with 0 drops.
 */

import { formatE1RM, textImport } from '../domain';
import {
  buildZeroLossWorkoutRows,
  selectStatsOverview,
} from '../domain/selectors/historyHierarchy';
import { selectPRLedgerEntries } from '../domain/selectors/train';
import type { WorkoutRecord } from '../domain/types';
import {
  buildMonthCalendarCells,
  formatExerciseCountLabel,
  formatInlineTonnageNoBreak,
  formatProgramExerciseSubtitle,
  getAuthenticPlateDisplayLabels,
  REAL_WORLD_PHONE_NOTE_FIXTURE,
  shortDayCalendarLabel,
  transitionCalibrationPhase,
  type CalibrationPhase,
} from '../screens/shared/phase6Helpers';

interface AssertHelpers {
  assert(cond: unknown, msg: string): asserts cond;
  assertEqual<T>(actual: T, expected: T, msg: string): void;
}

const helpers: AssertHelpers = {
  assert(cond: unknown, msg: string): asserts cond {
    if (!cond) {
      throw new Error(`ASSERTION FAILED: ${msg}`);
    }
  },
  assertEqual<T>(actual: T, expected: T, msg: string): void {
    if (actual !== expected) {
      throw new Error(`ASSERTION FAILED: ${msg} — expected ${String(expected)}, got ${String(actual)}`);
    }
  },
};

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('Running HAKI Phase 6 Remaining Screens Verification Suite...');

test('1. Readable weekday chip labels & non-breaking rest subtitles', () => {
  helpers.assertEqual(
    shortDayCalendarLabel({ id: 'CB1', title: 'Chest & Back A' }),
    'Chest',
    'Chest & Back A chip must be Chest'
  );
  helpers.assertEqual(
    shortDayCalendarLabel({ id: 'LS1', title: 'Legs & Shoulders' }),
    'Legs',
    'Legs & Shoulders chip must be Legs'
  );
  helpers.assertEqual(
    shortDayCalendarLabel({ id: 'AR1', title: 'Arms & Forearms' }),
    'Arms',
    'Arms chip must be Arms'
  );

  const sub = formatProgramExerciseSubtitle({
    sets: 3,
    repMin: 6,
    repMax: 10,
    restSec: 150,
  });
  helpers.assert(sub.includes('2:30\u00A0rest'), `Expected non-breaking rest label, got "${sub}"`);
  helpers.assert(sub.startsWith('3 sets · 6–10 reps'), `Unexpected subtitle "${sub}"`);
});

test('2. CalibrationPhase FSM prevents post-commit loader reflash', () => {
  let state: CalibrationPhase = { kind: 'idle' };
  state = transitionCalibrationPhase(state, { type: 'OPEN_CALIBRATE' });
  helpers.assertEqual(state.kind, 'calibrating', 'OPEN_CALIBRATE enters calibrating');

  state = transitionCalibrationPhase(state, { type: 'ADVANCE_STEP', step: 2 });
  helpers.assert(
    state.kind === 'calibrating' && state.step === 2,
    'ADVANCE_STEP updates calibrating stage'
  );

  state = transitionCalibrationPhase(state, { type: 'READY_DIFF' });
  helpers.assertEqual(state.kind, 'reviewing_diff', 'READY_DIFF enters reviewing_diff');

  state = transitionCalibrationPhase(state, { type: 'BEGIN_COMMIT' });
  helpers.assertEqual(state.kind, 'committing', 'BEGIN_COMMIT enters committing');

  // Guard: OPEN_CALIBRATE or READY_DIFF during committing MUST NOT re-enter calibrating
  state = transitionCalibrationPhase(state, { type: 'OPEN_CALIBRATE' });
  helpers.assertEqual(state.kind, 'committing', 'OPEN_CALIBRATE ignored during committing');

  state = transitionCalibrationPhase(state, { type: 'CLOSE' });
  helpers.assertEqual(state.kind, 'idle', 'CLOSE resets cleanly to idle');
});

test('3. Monday-first calendar grid inserts inert blanks before day 1', () => {
  // July 2026 starts on Wednesday (2 leading blanks: Mon, Tue)
  const cells = buildMonthCalendarCells(2026, 6);
  helpers.assertEqual(cells.length % 7, 0, 'Calendar cells form complete 7-day weeks');
  helpers.assert(cells[0]!.isBlank && cells[0]!.dateKey === null, 'Monday blank is inert');
  helpers.assert(cells[1]!.isBlank && cells[1]!.dateKey === null, 'Tuesday blank is inert');
  helpers.assertEqual(cells[2]!.dateKey, '2026-07-01', 'Wednesday is July 1');
  helpers.assertEqual(cells[2]!.dayNumber, 1, 'Day number is 1');
});

test('4. Week-1 active-span muscle balance averages via selectStatsOverview', () => {
  const sampleWorkout: WorkoutRecord = {
    id: 'w-week1',
    profileId: 'p1',
    dateKey: '2026-04-06',
    name: 'Upper A',
    programId: null,
    programDayId: null,
    startTime: '2026-04-06T17:00:00.000Z',
    endTime: '2026-04-06T17:50:00.000Z',
    durationMinutes: 50,
    exercises: [
      {
        id: 'ex-1',
        exerciseId: 'bench_press_barbell',
        name: 'Barbell Bench Press',
        primaryMuscle: 'chest',
        secondaryMuscle: 'triceps',
        equipment: 'barbell',
        bodyweight: false,
        targetSets: 3,
        targetReps: '6-10',
        restSeconds: 150,
        supersetGroupId: null,
        sets: [
          {
            id: 's1',
            setNumber: 1,
            weightKg: 80,
            plannedWeightKg: 80,
            reps: 8,
            plannedReps: 8,
            setType: 'working',
            isCompleted: true,
            rir: 1,
            effortSelected: true,
            isPR: true,
            completedAtMs: 1775494800000,
          },
          {
            id: 's2',
            setNumber: 2,
            weightKg: 82.5,
            plannedWeightKg: 80,
            reps: 6,
            plannedReps: 8,
            setType: 'working',
            isCompleted: true,
            rir: 0,
            effortSelected: true,
            isPR: false,
            completedAtMs: 1775495000000,
          },
        ],
      },
    ],
  };

  const stats = selectStatsOverview({
    workouts: [sampleWorkout],
    range: '30d',
    todayKey: '2026-04-07',
  });
  const chestRow = stats.muscles.find((r) => r.id === 'chest');
  helpers.assert(chestRow !== undefined, 'Chest muscle row must exist in stats');
  helpers.assert(
    chestRow.weeklyAvgSets >= 2,
    `Week-1 active span must not divide by 4.3 weeks; expected >= 2 sets/wk, got ${chestRow.weeklyAvgSets}`
  );
});

test('5. Dual-unit PR ledger & zero-loss poster rows use plain English', () => {
  const workout: WorkoutRecord = {
    id: 'w-poster',
    profileId: 'p1',
    dateKey: '2026-04-06',
    name: 'Chest & Back',
    programId: null,
    programDayId: null,
    startTime: '2026-04-06T17:00:00.000Z',
    endTime: '2026-04-06T17:45:00.000Z',
    durationMinutes: 45,
    exercises: [
      {
        id: 'ex-incline',
        exerciseId: 'incline_db_press',
        name: 'Incline Dumbbell Press',
        primaryMuscle: 'chest',
        secondaryMuscle: 'shoulders',
        equipment: 'dumbbell',
        bodyweight: false,
        targetSets: 2,
        targetReps: '8-10',
        restSeconds: 120,
        supersetGroupId: null,
        sets: [
          {
            id: 's1',
            setNumber: 1,
            weightKg: 27.5,
            plannedWeightKg: 27.5,
            reps: 10,
            plannedReps: 10,
            setType: 'working',
            isCompleted: true,
            rir: 1,
            effortSelected: true,
            isPR: false,
            completedAtMs: 1775494800000,
          },
          {
            id: 's2',
            setNumber: 2,
            weightKg: 30,
            plannedWeightKg: 30,
            reps: 8,
            plannedReps: 8,
            setType: 'working',
            isCompleted: true,
            rir: 0,
            effortSelected: true,
            isPR: true,
            completedAtMs: 1775495000000,
          },
        ],
      },
    ],
  };

  const rows = buildZeroLossWorkoutRows(workout, 'kg');
  helpers.assertEqual(rows.length, 1, 'Should build 1 zero-loss exercise row');
  helpers.assert(
    rows[0]!.setsRepsSummary.includes('2 sets') && rows[0]!.setsRepsSummary.includes('30\u00A0kg'),
    `Ramped sets must report truthful Top summary, got "${rows[0]!.setsRepsSummary}"`
  );

  const tonnage = formatInlineTonnageNoBreak(515, 'kg');
  helpers.assert(tonnage.includes('\u00A0kg'), `Inline tonnage must use non-breaking space: "${tonnage}"`);
  helpers.assertEqual(formatExerciseCountLabel(1), '1 exercise', 'Singular plain English');
  helpers.assertEqual(formatExerciseCountLabel(8), '8 exercises', 'Plural plain English (never lifts)');

  const prLedger = selectPRLedgerEntries([workout], []);
  helpers.assertEqual(prLedger.length, 1, '1 PR ledger entry');
  const e1rmKg = prLedger[0]!.e1rmKg;
  helpers.assert(e1rmKg !== null && e1rmKg > 0, 'Computed positive e1RM');
  const kgDisp = formatE1RM(e1rmKg, 'kg');
  const lbDisp = formatE1RM(e1rmKg, 'lb');
  helpers.assert(/\s+kg$/.test(kgDisp) && kgDisp.includes('\u00A0kg'), `kg PR display: ${kgDisp}`);
  helpers.assert(/\s+lb$/.test(lbDisp) && lbDisp.includes('\u00A0lb'), `lb PR display: ${lbDisp}`);
});

test('6. Authentic metric & imperial plate display (zero 44.09 lb artifacts)', () => {
  const metric = getAuthenticPlateDisplayLabels('kg');
  const imperial = getAuthenticPlateDisplayLabels('lb');
  helpers.assert(metric.includes('20 kg') && metric.includes('1.25 kg'), 'Metric plates accurate');
  helpers.assert(
    imperial.includes('45 lb') && imperial.includes('35 lb') && imperial.includes('25 lb'),
    'Imperial plates authentic'
  );
  helpers.assert(
    !imperial.some((label) => label.includes('44.09')),
    'Never emit converted 44.09 lb artifacts'
  );
});

test('7. Real-world 8-exercise / 15-set phone note parses with zero drops', () => {
  const parsed = textImport.parseWorkoutTextOffline({
    rawText: REAL_WORLD_PHONE_NOTE_FIXTURE,
    defaultUnit: 'kg',
    anchorDateKey: '2026-04-06',
    customExercises: [],
    existingWorkouts: [],
  });

  helpers.assertEqual(parsed.detectedFormat, 'freeform', 'Detected freeform phone note');
  helpers.assertEqual(parsed.sessions.length, 1, 'Exactly 1 session parsed');
  const sess = parsed.sessions[0]!;
  helpers.assertEqual(sess.exercises.length, 8, 'All 8 exercises parsed with zero drops');
  const totalSets = sess.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  helpers.assertEqual(totalSets, 15, 'All 15 sets parsed with zero drops');
});

console.log(`ALL ${passed}/${passed} PHASE 6 TESTS PASSED!`);
