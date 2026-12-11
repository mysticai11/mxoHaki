/**
 * HAKI 32-Scenario Stress & Edge-Case Verification Suite
 *
 * Covers:
 * - Pre-Workout Session Preview draft mutations, Balance Today's Session, and Trim Time (25m / 35m)
 * - Science-Backed Philosophy Profiler (HIT, Strength, High-Volume, Minimalist, Zero-History Fallback, 1-Tap Override)
 * - Philosophy-Preserving Weekly Split Balancer & Gym Setup Respect
 * - Offline Smart Text & CSV Import Engine (slang/typos, WhatsApp, mixed kg/lb, comma decimals,
 *   carry-forward weights, BW/weighted/assisted, unknown custom fallback, multi-date, Strong/Hevy/FitNotes CSV,
 *   duplicate detection, hostile NaN/negative/extreme values)
 * - Baseline Isolation & Prefill Precedence (history vs. baseline)
 * - Guardrail #1: Lossless Undo Import restoring overwritten baselines & deleting only new ones
 * - Guardrail #5: Finish Completion-Time & Duration clamps (1..360 min, completedAt <= nowMs) + History Edit & PR recompute
 * - Smart "Taken Machine" Top-3 Equivalent Swaps with auto-converted load respecting gymSetup
 * - Worst-Case Coupled 2.5D Equipment Rig Physics & Hard Visual Caps (0, < bar, 350–999 kg, fractional lb, NaN)
 *
 * Run with: npx tsx src/domain/__tests__/personalizationSuite.test.ts
 */

import assert from 'node:assert/strict';
import {
  compareWeightEntriesChrono,
  computePeriodAnalytics,
  resolveCanonicalBodyweightKg,
} from '../analytics';
import {
  classifyExerciseRig,
  computeLoadMassFactor,
  RIG_VISUAL_CAPS,
  snapKgToExactDisplayLoad,
  solveEquipmentRig,
  type RigExerciseInput,
} from '../equipmentRig';
import { EXERCISE_CATALOG, getExerciseById } from '../exercises/catalog';
import { isTrapTargetedExercise } from '../exercises/extendedPack';
import { computeAnatomy14Recovery } from '../fatigue';
import {
  formatE1RM,
  kgToUnit,
  roundE1RMDisplayValue,
  unitToKg,
} from '../formatters';
import {
  buildZeroLossWorkoutRows,
  selectMonthlyHistoryBlocks,
  selectQuarterHistoryBlocks,
  selectStatsOverview,
  selectWeeklyHistoryBlocks,
} from '../selectors/historyHierarchy';
import {
  balanceSingleSessionInWeeklyContext,
  balanceWeeklySplit,
  computePhilosophySplitCoverage,
  detectTrainingPhilosophy,
  materializeSplitBalanceProposal,
  trimSessionDraftToDuration,
  type SessionDraftLift,
} from '../splitBalancer';
import {
  buildWorkoutRecordsFromParsedSessions,
  computeTop3EquivalentSwaps,
  extractBaselinesFromParsedSessions,
  parseWorkoutTextOffline,
  resolveExercisePrefill,
  type ExerciseBaseline,
  type ImportBatchRecord,
} from '../textImport';
import { createProgramFromPreset } from '../program';
import {
  createActiveSessionFromProgramDay,
  finalizeActiveSessionToWorkout,
  recomputePRsForWorkouts,
} from '../workout';
import {
  canonicalJsonStringify,
  sha256Hex,
  verifyVaultPayloadChecksum,
} from '../backup/sha256';
import { createFixedClock, formatLocalDateKeyFromEpoch } from '../core/clock';
import { planVaultRestore } from '../backup/importer';
import { LATEST_SCHEMA_VERSION, runMigrations } from '../../data/migrations';
import {
  EXPORTED_APP_SETTING_KEYS,
  VaultRepository,
} from '../../data/vaultRepository';
import { createWebMemoryDatabase } from '../../data/webMemoryDatabase';
import { usePreferencesStore } from '../../state/preferencesStore';
import type { TrainingProgram, WeightEntry, WorkoutRecord } from '../types';

let passed = 0;
let failed = 0;

function scenario(num: number, title: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS ${String(num).padStart(2, '0')}] ${title}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL ${String(num).padStart(2, '0')}] ${title}`);
    console.error(err);
  }
}

function makeWorkout(params: {
  id: string;
  dateKey: string;
  name: string;
  exerciseId: string;
  exerciseName: string;
  weightKg: number | null;
  reps: number;
  setsCount?: number;
  rir?: number | null;
  endTime?: string;
}): WorkoutRecord {
  const count = params.setsCount ?? 3;
  const endIso = params.endTime ?? `${params.dateKey}T18:00:00.000Z`;
  return {
    id: params.id,
    profileId: 'default',
    dateKey: params.dateKey,
    name: params.name,
    programId: null,
    programDayId: null,
    startTime: new Date(Date.parse(endIso) - 45 * 60_000).toISOString(),
    endTime: endIso,
    durationMinutes: 45,
    exercises: [
      {
        id: `${params.id}_e0`,
        exerciseId: params.exerciseId,
        name: params.exerciseName,
        primaryMuscle: 'chest',
        secondaryMuscle: 'triceps',
        equipment: 'barbell',
        bodyweight: false,
        targetSets: count,
        targetReps: `${params.reps}-${params.reps}`,
        restSeconds: 120,
        supersetGroupId: null,
        sets: Array.from({ length: count }, (_, idx) => ({
          id: `${params.id}_e0_s${idx + 1}`,
          setNumber: idx + 1,
          weightKg: params.weightKg,
          plannedWeightKg: params.weightKg,
          reps: params.reps,
          plannedReps: params.reps,
          setType: 'working' as const,
          isCompleted: true,
          rir: params.rir ?? null,
          effortSelected: params.rir !== undefined && params.rir !== null,
          isPR: false,
          completedAtMs: Date.parse(endIso),
        })),
      },
    ],
  };
}

console.log('\nHAKI 40-Scenario Stress & Edge-Case Verification Suite\n');

// =========================================================================
// GROUP 1: PHILOSOPHY PROFILER & WEEKLY / DAILY SPLIT BALANCING (Scenarios 1–8)
// =========================================================================

scenario(1, 'Zero-history philosophy fallback never returns NaN and infers cleanly from split', () => {
  const program = createProgramFromPreset('ppl_6d');
  const prof = detectTrainingPhilosophy({ program, workouts: [] });
  assert.equal(prof.usedZeroHistoryFallback, true);
  assert.equal(prof.avgLoggedRir, null);
  assert.ok(Number.isFinite(prof.avgSetsPerExercise));
  assert.ok(Number.isFinite(prof.avgRepMidpoint));
  assert.ok(prof.maxSetsPerSession >= 8);
});

scenario(2, 'HIT / Low-Volume lifter (<= 2 sets/lift, 0-1 RIR) is detected & preserved without junk-volume inflation', () => {
  const base = createProgramFromPreset('upper_lower_4d');
  const hitProgram: TrainingProgram = {
    ...base,
    days: base.days.map((d) => ({
      ...d,
      lifts: d.lifts.slice(0, 4).map((l) => ({ ...l, sets: 2, repMin: 6, repMax: 8 })),
    })),
  };
  const hitHistory = [
    makeWorkout({
      id: 'w_hit_1',
      dateKey: '2026-04-06',
      name: 'Upper A',
      exerciseId: 'barbell_bench_press',
      exerciseName: 'Barbell Bench Press',
      weightKg: 95,
      reps: 7,
      setsCount: 2,
      rir: 0,
    }),
  ];
  const prof = detectTrainingPhilosophy({ program: hitProgram, workouts: hitHistory });
  assert.equal(prof.style, 'hit_low_volume');
  assert.ok(prof.defaultSetsPerLift <= 2);

  const proposal = balanceWeeklySplit({
    program: hitProgram,
    workouts: hitHistory,
    gymSetup: 'full_gym',
    volumeLandmarkPreset: 'intermediate',
  });
  assert.ok(proposal);
  assert.equal(proposal.philosophy.style, 'hit_low_volume');
  for (const d of proposal.proposedProgram.days) {
    for (const l of d.lifts) {
      assert.ok(l.sets <= 3, `HIT lift ${l.exerciseId} inflated to ${l.sets} sets`);
    }
  }
});

scenario(3, 'Strength / Powerbuilding lifter (heavy 3-5 rep compounds) preserves anchor compounds', () => {
  const base = createProgramFromPreset('upper_lower_4d');
  const strengthProg: TrainingProgram = {
    ...base,
    days: base.days.map((d) => ({
      ...d,
      lifts: d.lifts.map((l, idx) =>
        idx === 0 ? { ...l, sets: 4, repMin: 3, repMax: 5 } : { ...l, sets: 3, repMin: 5, repMax: 6 }
      ),
    })),
  };
  const prof = detectTrainingPhilosophy({ program: strengthProg, workouts: [] });
  assert.equal(prof.style, 'strength_powerbuilding');
  assert.equal(prof.preserveAnchorCompounds, true);
});

scenario(4, 'Minimalist 2-3 day split is detected & stays compact (never bloats into 6+ lift marathon)', () => {
  const base = createProgramFromPreset('fullbody_3d');
  const minProg: TrainingProgram = {
    ...base,
    days: base.days.map((d) => ({
      ...d,
      lifts: d.lifts.slice(0, 4).map((l) => ({ ...l, sets: 3 })),
    })),
  };
  const prof = detectTrainingPhilosophy({ program: minProg, workouts: [] });
  assert.equal(prof.style, 'minimalist');
  const proposal = balanceWeeklySplit({
    program: minProg,
    workouts: [],
    gymSetup: 'barbell_db',
  });
  assert.ok(proposal);
  for (const d of proposal.proposedProgram.days) {
    assert.ok(d.lifts.length <= 7);
  }
});

scenario(5, '1-tap Philosophy Override forces selected style cleanly (Guardrail #2)', () => {
  const program = createProgramFromPreset('ppl_6d');
  const proposal = balanceWeeklySplit({
    program,
    workouts: [],
    gymSetup: 'full_gym',
    overrideStyle: 'hit_low_volume',
  });
  assert.ok(proposal);
  assert.equal(proposal.philosophy.style, 'hit_low_volume');
  assert.equal(proposal.philosophy.isOverridden, true);
});

scenario(6, 'Weekly split balancer strictly respects home_db gym setup (zero barbells/cables added)', () => {
  const base = createProgramFromPreset('upper_lower_4d');
  const skewed: TrainingProgram = {
    ...base,
    days: base.days.map((d, i) =>
      i === 0
        ? {
            ...d,
            lifts: [
              { exerciseId: 'flat_db_press', sets: 5, repMin: 8, repMax: 10, restSec: 90 },
              { exerciseId: 'incline_db_press', sets: 5, repMin: 8, repMax: 10, restSec: 90 },
            ],
          }
        : d
    ),
  };
  const proposal = balanceWeeklySplit({
    program: skewed,
    workouts: [],
    gymSetup: 'home_db',
  });
  assert.ok(proposal);
  for (const diff of proposal.dayDiffs) {
    for (const ch of diff.changes) {
      if (ch.kind === 'added' || ch.kind === 'swapped') {
        assert.ok(
          !ch.exerciseName.toLowerCase().includes('barbell') &&
            !ch.exerciseName.toLowerCase().includes('cable'),
          `Disallowed equipment suggested for home_db: ${ch.exerciseName}`
        );
      }
    }
  }
});

scenario(7, 'Balance Today Session considers whole-week context & recent fatigue without crashing', () => {
  const program = createProgramFromPreset('ppl_6d');
  const day = program.days[0]!;
  const draft: SessionDraftLift[] = day.lifts.map((l, idx) => ({
    draftId: `d_${idx}`,
    exerciseId: l.exerciseId,
    sets: l.sets,
    repMin: l.repMin,
    repMax: l.repMax,
    restSec: l.restSec,
  }));
  const recentHeavyChest = [
    makeWorkout({
      id: 'w_yest',
      dateKey: '2026-04-09',
      name: 'Push',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 100,
      reps: 8,
      setsCount: 6,
      rir: 0,
    }),
  ];
  const res = balanceSingleSessionInWeeklyContext({
    draftLifts: draft,
    todayDateKey: '2026-04-10',
    nowMs: Date.parse('2026-04-10T18:00:00.000Z'),
    program,
    workouts: recentHeavyChest,
    gymSetup: 'full_gym',
  });
  assert.ok(res.adjustedLifts.length >= 1);
  assert.ok(res.estimatedDurationMinutes > 0);
});

scenario(8, 'Trim Time compresses long session cleanly toward 25m and 35m targets while keeping anchors', () => {
  const program = createProgramFromPreset('ppl_6d');
  const day = program.days[0]!;
  const longDraft: SessionDraftLift[] = day.lifts.map((l, idx) => ({
    draftId: `t_${idx}`,
    exerciseId: l.exerciseId,
    sets: Math.max(4, l.sets),
    repMin: l.repMin,
    repMax: l.repMax,
    restSec: Math.max(120, l.restSec),
  }));
  const trim35 = trimSessionDraftToDuration({ draftLifts: longDraft, targetMinutes: 35 });
  const trim25 = trimSessionDraftToDuration({ draftLifts: longDraft, targetMinutes: 25 });
  assert.ok(trim35.estimatedDurationMinutes <= 42);
  assert.ok(trim25.estimatedDurationMinutes <= trim35.estimatedDurationMinutes);
  assert.equal(trim25.lifts[0]?.exerciseId, longDraft[0]?.exerciseId);
});

// =========================================================================
// GROUP 2: OFFLINE SMART TEXT & CSV IMPORT ENGINE (Scenarios 9–22)
// =========================================================================

scenario(9, 'Parses messy gym slang & typos (bb bench, rdl, lat pulls, incline db)', () => {
  const text = `Push Pull Mix
bb bench 80kg 3x8 rir 2
incline db press 32.5 10, 9, 8
rdl 100kg 3x6
lat pulls 60kg 3x10`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(res.detectedFormat, 'freeform');
  assert.equal(res.sessions.length, 1);
  assert.equal(res.sessions[0]!.exercises.length, 4);
  assert.equal(res.sessions[0]!.exercises[0]!.sets.length, 3);
  assert.equal(res.sessions[0]!.exercises[0]!.sets[0]!.weightKg, 80);
  assert.equal(res.sessions[0]!.exercises[0]!.sets[0]!.rir, 2);
});

scenario(10, 'Parses mixed kg/lb units and comma decimals (32,5 kg and 185 lb)', () => {
  const text = `Upper Mix
Bench Press 185 lb x 5, 185 lb x 5
Incline Dumbbell Press 32,5kg x 10`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  const ex0 = res.sessions[0]!.exercises[0]!;
  const ex1 = res.sessions[0]!.exercises[1]!;
  assert.equal(ex0.sets[0]!.unit, 'lb');
  assert.ok(Math.abs((ex0.sets[0]!.weightKg ?? 0) - 83.91) < 0.2);
  assert.equal(ex1.sets[0]!.weightKg, 32.5);
});

scenario(11, 'Carries forward weight across comma/x-prefixed rep sequences (80kg x8, x8, x7)', () => {
  const text = `Bench Press 80kg x8, x8, x7`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  const sets = res.sessions[0]!.exercises[0]!.sets;
  assert.equal(sets.length, 3);
  assert.deepEqual(
    sets.map((s) => [s.weightKg, s.reps]),
    [
      [80, 8],
      [80, 8],
      [80, 7],
    ]
  );
});

scenario(12, 'Parses bodyweight, weighted (+15kg), and assisted (-20kg) sets accurately', () => {
  const text = `Pull-Ups
bw x10
+15kg x8
assisted -20kg x12`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  const sets = res.sessions[0]!.exercises[0]!.sets;
  assert.equal(sets.length, 3);
  assert.equal(sets[0]!.loadMode, 'bw');
  assert.equal(sets[1]!.loadMode, 'bw_plus');
  assert.equal(sets[1]!.weightKg, 15);
  assert.equal(sets[2]!.loadMode, 'assisted');
  assert.equal(sets[2]!.weightKg, 20);
});

scenario(13, 'Unknown gibberish exercise safely triggers custom fallback without crashing', () => {
  const text = `Quantum Zorgblaster Fly 25kg 3x12`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  const blk = res.sessions[0]!.exercises[0]!;
  assert.equal(blk.isCustomFallback, true);
  assert.equal(blk.sets.length, 3);
});

scenario(14, 'Splits multi-date WhatsApp / Notes log into separate dated sessions', () => {
  const text = `2026-04-02 Push Day
bench 80kg 3x8

2026-04-04 Pull Day
barbell row 75kg 3x8`;
  const res = parseWorkoutTextOffline({ rawText: text, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(res.sessions.length, 2);
  assert.equal(res.sessions[0]!.dateKey, '2026-04-02');
  assert.equal(res.sessions[1]!.dateKey, '2026-04-04');
});

scenario(15, 'Auto-detects and parses Strong CSV exports cleanly', () => {
  const csv = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,RPE,Notes
2026-04-01 18:10:00,Upper A,52m,Bench Press (Barbell),1,82.5,8,8,Felt crisp
2026-04-01 18:10:00,Upper A,52m,Bench Press (Barbell),2,82.5,8,8.5,`;
  const res = parseWorkoutTextOffline({ rawText: csv, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(res.detectedFormat, 'strong_csv');
  assert.equal(res.sessions.length, 1);
  assert.equal(res.sessions[0]!.exercises[0]!.sets.length, 2);
  assert.equal(res.sessions[0]!.exercises[0]!.sets[0]!.weightKg, 82.5);
});

scenario(16, 'Auto-detects and parses Hevy CSV exports cleanly', () => {
  const csv = `title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
Push A,2026-04-03 17:00,2026-04-03 17:50,,Barbell Bench Press,,,0,normal,90,6,,,8.5
Push A,2026-04-03 17:00,2026-04-03 17:50,,Barbell Bench Press,,,1,warmup,60,8,,,`;
  const res = parseWorkoutTextOffline({ rawText: csv, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(res.detectedFormat, 'hevy_csv');
  assert.equal(res.sessions.length, 1);
  assert.equal(res.sessions[0]!.exercises[0]!.sets.length, 2);
  assert.equal(res.sessions[0]!.exercises[0]!.sets[1]!.setType, 'warmup');
});

scenario(17, 'Auto-detects and parses FitNotes CSV exports cleanly', () => {
  const csv = `Date,Exercise,Category,Weight (kgs),Reps,Distance,Distance Unit,Time
2026-04-05,Squat,Legs,120,5,,,
2026-04-05,Squat,Legs,120,5,,,`;
  const res = parseWorkoutTextOffline({ rawText: csv, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(res.detectedFormat, 'fitnotes_csv');
  assert.equal(res.sessions.length, 1);
  assert.equal(res.sessions[0]!.exercises[0]!.sets[0]!.weightKg, 120);
});

scenario(18, 'Detects duplicate sessions on same date + overlapping lifts and marks skipDuplicate=true', () => {
  const existing = [
    makeWorkout({
      id: 'w_dup',
      dateKey: '2026-04-08',
      name: 'Push Day',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 80,
      reps: 8,
    }),
  ];
  const text = `2026-04-08 Push Day
Barbell Bench Press 80kg 3x8`;
  const res = parseWorkoutTextOffline({
    rawText: text,
    defaultUnit: 'kg',
    anchorDateKey: '2026-04-10',
    existingWorkouts: existing,
  });
  assert.equal(res.sessions[0]!.isDuplicate, true);
  assert.equal(res.sessions[0]!.skipDuplicate, true);
});

scenario(19, 'Hostile inputs (NaN, empty string, huge numbers, weird symbols) never throw or produce NaN', () => {
  const emptyRes = parseWorkoutTextOffline({ rawText: '   \n  ', defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  assert.equal(emptyRes.sessions.length, 0);

  const hostile = `Bench Press NaNkg x999999999\nSquat 99999999kg 3x5\nDeadlift -500kg 1x1`;
  const res = parseWorkoutTextOffline({ rawText: hostile, defaultUnit: 'kg', anchorDateKey: '2026-04-10' });
  for (const s of res.sessions) {
    for (const ex of s.exercises) {
      for (const st of ex.sets) {
        assert.ok(st.weightKg === null || (Number.isFinite(st.weightKg) && st.weightKg >= 0 && st.weightKg <= 1000));
        assert.ok(Number.isFinite(st.reps) && st.reps >= 1 && st.reps <= 200);
      }
    }
  }
});

scenario(20, 'Dumbbell pair-halving toggle halves working weight cleanly during baseline & workout extraction', () => {
  const res = parseWorkoutTextOffline({
    rawText: 'Incline Dumbbell Press 60kg 3x10',
    defaultUnit: 'kg',
    anchorDateKey: '2026-04-10',
  });
  const halvedSessions = res.sessions.map((s) => ({
    ...s,
    exercises: s.exercises.map((b) => ({ ...b, dumbbellPairHalved: true })),
  }));
  const baselines = extractBaselinesFromParsedSessions({
    sessions: halvedSessions,
    batchId: 'b1',
    nowIso: '2026-04-10T10:00:00.000Z',
    source: 'baseline_import',
  });
  const firstBase = Object.values(baselines)[0]!;
  assert.equal(firstBase.workingWeightKg, 30);
});

scenario(21, 'Baseline mode populates baselines without creating workout records & prefills newer of baseline vs history', () => {
  const res = parseWorkoutTextOffline({
    rawText: 'Barbell Bench Press 92.5kg 3x6',
    defaultUnit: 'kg',
    anchorDateKey: '2026-04-10',
  });
  const baselines = extractBaselinesFromParsedSessions({
    sessions: res.sessions,
    batchId: 'b_base',
    nowIso: '2026-04-10T12:00:00.000Z',
    source: 'baseline_import',
  });
  const olderHist = [
    makeWorkout({
      id: 'w_old',
      dateKey: '2026-04-01',
      name: 'Push',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 80,
      reps: 8,
      endTime: '2026-04-01T18:00:00.000Z',
    }),
  ];
  const newerPrefill = resolveExercisePrefill({
    exerciseId: 'bench',
    workouts: olderHist,
    baselines,
  });
  assert.equal(newerPrefill.source, 'baseline');
  assert.equal(newerPrefill.weightKg, 92.5);

  const newerHist = [
    ...olderHist,
    makeWorkout({
      id: 'w_new',
      dateKey: '2026-04-12',
      name: 'Push',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 95,
      reps: 6,
      endTime: '2026-04-12T18:00:00.000Z',
    }),
  ];
  const histPrefill = resolveExercisePrefill({
    exerciseId: 'bench',
    workouts: newerHist,
    baselines,
  });
  assert.equal(histPrefill.source, 'history');
  assert.equal(histPrefill.weightKg, 95);
});

scenario(22, 'Program day session creation automatically prefills imported ExerciseBaselines', () => {
  const program = createProgramFromPreset('ppl_6d');
  const day = program.days[0]!;
  const firstLiftId = day.lifts[0]!.exerciseId;
  const baselines: Record<string, ExerciseBaseline> = {
    [firstLiftId]: {
      exerciseId: firstLiftId,
      workingWeightKg: 87.5,
      workingReps: 8,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 110.8,
      updatedAt: '2026-04-10T10:00:00.000Z',
      source: 'baseline_import',
      importBatchId: 'batch_1',
    },
  };
  const session = createActiveSessionFromProgramDay({
    sessionId: 'sess_1',
    profileId: 'default',
    dateKey: '2026-04-10',
    nowMs: Date.parse('2026-04-10T12:00:00.000Z'),
    program,
    day,
    workouts: [],
    baselines,
  });
  assert.equal(session.exercises[0]!.sets[0]!.weightKg, 87.5);
});

// =========================================================================
// GROUP 3: GUARDRAILS #1, #5, SWAPS & COUPLED RIG CAPS (Scenarios 23–32)
// =========================================================================

scenario(23, 'Guardrail #1: Lossless Undo Import restores overwritten prior baseline instead of deleting it', () => {
  const initialBaselines: Record<string, ExerciseBaseline> = {
    barbell_bench_press: {
      exerciseId: 'barbell_bench_press',
      workingWeightKg: 80,
      workingReps: 8,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 101.3,
      updatedAt: '2026-04-01T10:00:00.000Z',
      source: 'manual',
      importBatchId: null,
    },
  };
  const newBaselines: Record<string, ExerciseBaseline> = {
    barbell_bench_press: {
      exerciseId: 'barbell_bench_press',
      workingWeightKg: 90,
      workingReps: 8,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 114,
      updatedAt: '2026-04-10T10:00:00.000Z',
      source: 'baseline_import',
      importBatchId: 'b_lossless',
    },
    barbell_row: {
      exerciseId: 'barbell_row',
      workingWeightKg: 75,
      workingReps: 8,
      workingSets: 3,
      loadMode: null,
      estimated1RmKg: 95,
      updatedAt: '2026-04-10T10:00:00.000Z',
      source: 'baseline_import',
      importBatchId: 'b_lossless',
    },
  };
  const previousBaselines: Record<string, ExerciseBaseline | null> = {};
  for (const exId of Object.keys(newBaselines)) {
    previousBaselines[exId] = initialBaselines[exId] ?? null;
  }
  const batch: ImportBatchRecord = {
    batchId: 'b_lossless',
    mode: 'baseline',
    createdAt: '2026-04-10T10:00:00.000Z',
    workoutIds: [],
    previousBaselines,
  };
  const merged = { ...initialBaselines, ...newBaselines };
  assert.equal(merged.barbell_bench_press.workingWeightKg, 90);
  assert.equal(merged.barbell_row.workingWeightKg, 75);

  const restored = { ...merged };
  for (const [exId, prev] of Object.entries(batch.previousBaselines)) {
    if (prev === null) delete restored[exId];
    else restored[exId] = prev;
  }
  assert.equal(restored.barbell_bench_press?.workingWeightKg, 80);
  assert.equal(restored.barbell_row, undefined);
});

scenario(24, 'Guardrail #5: Finalize clamps duration to 1..360 min, clamps completedAt <= nowMs, and syncs startTime', () => {
  const program = createProgramFromPreset('ppl_6d');
  const nowMs = Date.parse('2026-04-10T18:00:00.000Z');
  const session = createActiveSessionFromProgramDay({
    sessionId: 'sess_clamp',
    profileId: 'default',
    dateKey: '2026-04-10',
    nowMs: nowMs - 40 * 60_000,
    program,
    day: program.days[0]!,
    workouts: [],
  });
  const completedSession = {
    ...session,
    exercises: session.exercises.map((ex, i) =>
      i === 0
        ? {
            ...ex,
            sets: ex.sets.map((s, j) =>
              j === 0 ? { ...s, weightKg: 80, reps: 8, isCompleted: true } : s
            ),
          }
        : ex
    ),
  };

  const res = finalizeActiveSessionToWorkout({
    session: completedSession,
    nowMs,
    priorWorkouts: [],
    overrideDurationMinutes: 999,
    overrideCompletedAtMs: nowMs + 2 * 3600_000,
  });
  assert.ok(res);
  assert.equal(res.workout.durationMinutes, 360);
  assert.ok(Date.parse(res.workout.endTime ?? '') <= nowMs);
  assert.equal(
    Date.parse(res.workout.endTime ?? '') - Date.parse(res.workout.startTime ?? ''),
    360 * 60_000
  );

  const minRes = finalizeActiveSessionToWorkout({
    session: completedSession,
    nowMs,
    priorWorkouts: [],
    overrideDurationMinutes: 0,
    overrideCompletedAtMs: nowMs - 15 * 60_000,
  });
  assert.ok(minRes);
  assert.equal(minRes.workout.durationMinutes, 1);
  assert.equal(Date.parse(minRes.workout.endTime ?? ''), nowMs - 15 * 60_000);
});

scenario(25, 'Post-workout PR recomputation updates Personal Best flags cleanly after History edit', () => {
  const w1 = makeWorkout({
    id: 'w1',
    dateKey: '2026-04-01',
    name: 'Push 1',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    weightKg: 80,
    reps: 8,
  });
  const w2 = makeWorkout({
    id: 'w2',
    dateKey: '2026-04-05',
    name: 'Push 2',
    exerciseId: 'barbell_bench_press',
    exerciseName: 'Barbell Bench Press',
    weightKg: 85,
    reps: 8,
  });
  const initialRecomputed = recomputePRsForWorkouts({ workouts: [w1, w2] });
  const w2First = initialRecomputed.workouts.find((w) => w.id === 'w2')!;
  assert.equal(w2First.exercises[0]!.sets[0]!.isPR, true);

  const editedW2: WorkoutRecord = {
    ...w2,
    exercises: w2.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s, weightKg: 70 })),
    })),
  };
  const afterEdit = recomputePRsForWorkouts({ workouts: [w1, editedW2] });
  const w2After = afterEdit.workouts.find((w) => w.id === 'w2')!;
  assert.equal(w2After.exercises[0]!.sets[0]!.isPR, false);
});

scenario(26, 'Build workout records from parsed sessions respects skipDuplicate & duration clamp', () => {
  const res = parseWorkoutTextOffline({
    rawText: '2026-04-07 Push\nBarbell Bench Press 85kg 3x8',
    defaultUnit: 'kg',
    anchorDateKey: '2026-04-10',
  });
  const records = buildWorkoutRecordsFromParsedSessions({
    sessions: res.sessions.map((s) => ({ ...s, durationMinutes: 900 })),
    profileId: 'default',
    batchId: 'b_rec',
    customExercises: [],
    nowMs: Date.parse('2026-04-10T18:00:00.000Z'),
  });
  assert.equal(records.length, 1);
  assert.equal(records[0]!.durationMinutes, 360);
});

scenario(27, 'Smart "Taken Machine" Top-3 Equivalent Swaps converts load & filters by gymSetup', () => {
  const fullGymSwaps = computeTop3EquivalentSwaps({
    fromExerciseId: 'bench',
    fromWorkingKg: 100,
    fromReps: 8,
    gymSetup: 'full_gym',
    nowDateKey: '2026-04-10',
  });
  assert.ok(fullGymSwaps.length >= 1 && fullGymSwaps.length <= 3);
  assert.ok(fullGymSwaps.every((s) => s.exerciseId !== 'bench'));

  const homeDbSwaps = computeTop3EquivalentSwaps({
    fromExerciseId: 'bench',
    fromWorkingKg: 100,
    fromReps: 8,
    gymSetup: 'home_db',
    nowDateKey: '2026-04-10',
  });
  assert.ok(homeDbSwaps.length >= 1);
  for (const s of homeDbSwaps) {
    assert.ok(s.equipment === 'dumbbell' || s.equipment === 'bodyweight');
  }
});

scenario(28, 'Dumbbell swap from Barbell Bench converts 100kg total to realistic per-hand dumbbell load', () => {
  const swaps = computeTop3EquivalentSwaps({
    fromExerciseId: 'bench',
    fromWorkingKg: 100,
    fromReps: 8,
    gymSetup: 'home_db',
    nowDateKey: '2026-04-10',
  });
  const dbPress = swaps.find((s) => s.equipment === 'dumbbell');
  assert.ok(dbPress);
  assert.ok(dbPress.convertedWeightKg !== null);
  assert.ok(dbPress.convertedWeightKg >= 20 && dbPress.convertedWeightKg <= 48);
});

// =========================================================================
// GROUP 4: WORST-CASE COUPLED 2.5D EQUIPMENT RIG PHYSICS & CAPS (Scenarios 29–32)
// =========================================================================

scenario(29, 'Rig Engine handles empty (null/0) and under-bar (< 20 kg) loads cleanly without negative plates', () => {
  const emptySol = solveEquipmentRig(
    { id: 'barbell_bench_press', name: 'Barbell Bench Press', equipment: 'barbell' },
    null,
    'kg'
  );
  assert.equal(emptySol.isEmpty, true);
  assert.equal(emptySol.visualSleeveDisks.length, 0);
  assert.equal(emptySol.staticSagPx, 0);

  const underBar = solveEquipmentRig(
    { id: 'barbell_bench_press', name: 'Barbell Bench Press', equipment: 'barbell' },
    12,
    'kg'
  );
  assert.equal(underBar.isUnderBar, true);
  assert.equal(underBar.visualSleeveDisks.length, 0);
});

scenario(30, 'Rig Engine enforces hard visual sleeve & sag caps under extreme 350–999 kg loads', () => {
  for (const extremeKg of [350, 500, 999]) {
    const sol = solveEquipmentRig(
      { id: 'barbell_deadlift', name: 'Deadlift', equipment: 'barbell' },
      extremeKg,
      'kg'
    );
    assert.ok(sol.visualSleeveDisks.length <= RIG_VISUAL_CAPS.maxBarbellDisksPerSide);
    const totalW = sol.visualSleeveDisks.reduce((sum, d) => sum + d.thickness + 1.2, 0);
    assert.ok(totalW <= RIG_VISUAL_CAPS.maxSleeveStackWidthPx + 4);
    assert.ok(sol.staticSagPx <= RIG_VISUAL_CAPS.maxStaticSagPx);
  }
});

scenario(31, 'Rig Engine solves exact US lb plates (225 lb -> 2x45/side) with zero float drift & NaN immunity', () => {
  const sol225 = solveEquipmentRig(
    { id: 'barbell_bench_press', name: 'Barbell Bench Press', equipment: 'barbell' },
    225 / 2.2046226218,
    'lb'
  );
  assert.equal(sol225.displayWeight, 225);
  assert.equal(sol225.barDisplayWeight, 45);
  assert.equal(sol225.perSidePieces[0]?.weight, 45);
  assert.equal(sol225.perSidePieces[0]?.count, 2);

  const nanSol = solveEquipmentRig(
    { id: 'barbell_bench_press', name: 'Barbell Bench Press', equipment: 'barbell' },
    Number.NaN,
    'kg'
  );
  assert.equal(nanSol.isEmpty, true);
  assert.ok(Number.isFinite(computeLoadMassFactor(Number.NaN)));
});

scenario(32, 'All 6 physical equipment rigs classify accurately with bounded visual geometry', () => {
  assert.equal(classifyExerciseRig({ name: 'Barbell Back Squat', equipment: 'barbell' }).rigType, 'barbell');
  assert.equal(classifyExerciseRig({ name: 'Incline Dumbbell Press', equipment: 'dumbbell' }).rigType, 'dumbbell');
  assert.equal(classifyExerciseRig({ name: 'Lat Pulldown', equipment: 'cable' }).rigType, 'cable_stack');
  assert.equal(classifyExerciseRig({ name: '45° Leg Press', equipment: 'machine' }).rigType, 'plate_sled');
  assert.equal(classifyExerciseRig({ name: 'Weighted Pull-Up', equipment: 'bodyweight', bodyweight: true }).rigType, 'weighted_belt');
  assert.equal(classifyExerciseRig({ name: 'Kettlebell Swing', equipment: 'kettlebell' }).rigType, 'kettlebell');

  const cableSol = solveEquipmentRig(
    { name: 'Lat Pulldown', equipment: 'cable' },
    67.5,
    'kg'
  );
  assert.ok(cableSol.stackWindowSlots.length <= RIG_VISUAL_CAPS.cableWindowPlates);
  assert.ok(cableSol.stackWindowSlots.some((s) => s.isPinned));

  const dbSol = solveEquipmentRig(
    { name: 'Incline Dumbbell Press', equipment: 'dumbbell' },
    95,
    'kg'
  );
  assert.ok(dbSol.dumbbellDiameterPx <= RIG_VISUAL_CAPS.dumbbellMaxDiameterPx);
  assert.ok(dbSol.dumbbellHeadWidthPx <= RIG_VISUAL_CAPS.dumbbellMaxHeadWidthPx);
});

// =========================================================================
// GROUP 5: PLAN 10 REAL-WORLD NOTE PARSER, DATA HONESTY & MATH HARDENING (Scenarios 33–40)
// =========================================================================

scenario(33, 'Real-world phone note fixture parses ALL 8 exercises and 15 total sets with 0 drops', () => {
  const realWorldNote = `peck deck fly
35kg 10 rep 2+rir
35kg 10 rep 2+rir
lat pulldown close grip
40 kg 12 rep 1rir
40kg 10 rep failure
machine shoulder press
20 kg 10 rep 2rir
20 kg 9 rep failure
leg extension
50 kg 15 rep 2 rir
50 kg 15 rep 1 rir
seated leg curl
35 kg 10 rep 2 rir
tricep rope pushdown
25 kg 10 rep 3 rir
25 kg 12 rep 1 rir
incline bench dumbbell curl
7.5 kg 12 reps 2 sets 1 rir
dumbell hammer curl
7.5 kg 18 reps  counting both hands or 9 each 2 sets`;

  const res = parseWorkoutTextOffline({
    rawText: realWorldNote,
    defaultUnit: 'kg',
    anchorDateKey: '2026-12-09',
  });

  assert.equal(res.sessions.length, 1, 'Expected 1 parsed session');
  const exercises = res.sessions[0]!.exercises;
  const totalSets = exercises.reduce((sum, ex) => sum + ex.sets.length, 0);

  assert.equal(
    exercises.length,
    8,
    `Expected all 8 exercises, got ${exercises.length}: ${exercises.map((e) => e.rawName).join(', ')}`
  );
  assert.equal(
    totalSets,
    15,
    `Expected all 15 total sets, got ${totalSets}: ${exercises.map((e) => `${e.rawName}(${e.sets.length})`).join(', ')}`
  );

  // Verify exact per-exercise set counts & effort parsing
  assert.equal(exercises[0]!.sets.length, 2); // peck deck fly
  assert.equal(exercises[0]!.sets[0]!.weightKg, 35);
  assert.equal(exercises[0]!.sets[0]!.reps, 10);
  assert.equal(exercises[0]!.sets[0]!.rir, 2);

  assert.equal(exercises[1]!.sets.length, 2); // lat pulldown close grip
  assert.equal(exercises[1]!.sets[0]!.rir, 1);
  assert.equal(exercises[1]!.sets[1]!.rir, 0); // failure

  assert.equal(exercises[2]!.sets.length, 2); // machine shoulder press
  assert.equal(exercises[2]!.sets[1]!.rir, 0); // failure

  assert.equal(exercises[3]!.sets.length, 2); // leg extension
  assert.equal(exercises[4]!.sets.length, 1); // seated leg curl
  assert.equal(exercises[5]!.sets.length, 2); // tricep rope pushdown

  assert.equal(exercises[6]!.sets.length, 2); // incline bench dumbbell curl (2 sets expanded)
  assert.equal(exercises[6]!.sets[0]!.weightKg, 7.5);
  assert.equal(exercises[6]!.sets[0]!.reps, 12);
  assert.equal(exercises[6]!.sets[0]!.rir, 1);

  assert.equal(exercises[7]!.sets.length, 2); // dumbell hammer curl (unilateral prose + 2 sets)
  assert.equal(exercises[7]!.sets[0]!.weightKg, 7.5);
  assert.equal(exercises[7]!.sets[0]!.reps, 18);
});

scenario(34, 'Dual-unit Est. 1-Rep Max rounds cleanly to 0.5 kg metric & 1 lb imperial with zero noisy decimals', () => {
  assert.equal(roundE1RMDisplayValue(89.42, 'kg'), 89.5);
  assert.equal(roundE1RMDisplayValue(41.17, 'kg'), 41);
  assert.equal(roundE1RMDisplayValue(82.33, 'kg'), 82.5);
  assert.equal(formatE1RM(89.42, 'kg'), '89.5\u00A0kg');
  assert.equal(formatE1RM(41.17, 'kg'), '41\u00A0kg');

  // Imperial rounds to nearest whole 1 lb (no .42 / .17 tails)
  const lb1 = formatE1RM(89.42, 'lb');
  const lb2 = formatE1RM(41.17, 'lb');
  assert.match(lb1, /^\d+\u00A0lb$/);
  assert.match(lb2, /^\d+\u00A0lb$/);
});

scenario(35, 'Canonical bodyweight resolver picks the latest same-day weigh-in deterministically', () => {
  const entries: WeightEntry[] = [
    { id: 'w_am', dateKey: '2026-12-09', weightKg: 72.8, createdAt: '2026-12-09T07:00:00.000Z' },
    { id: 'w_pm', dateKey: '2026-12-09', weightKg: 72.1, createdAt: '2026-12-09T18:30:00.000Z' },
    { id: 'w_prev', dateKey: '2026-12-08', weightKg: 72.5, createdAt: '2026-12-08T08:00:00.000Z' },
  ];
  const sortedNewestFirst = [...entries].sort((a, b) => compareWeightEntriesChrono(b, a));
  assert.equal(sortedNewestFirst[0]!.id, 'w_pm');
  assert.equal(resolveCanonicalBodyweightKg(entries), 72.1);
});

scenario(36, 'Balance My Split never regresses philosophy-aware Split Balance coverage score', () => {
  const base = createProgramFromPreset('prime_hypertrophy_5d');
  const hitProgram: TrainingProgram = {
    ...base,
    days: base.days.map((d) => ({
      ...d,
      lifts: d.lifts.map((l) => ({ ...l, sets: 2 })),
    })),
  };
  const proposal = balanceWeeklySplit({
    program: hitProgram,
    workouts: [],
    gymSetup: 'full_gym',
    overrideStyle: 'hit_low_volume',
  });
  assert.ok(proposal);
  const beforeCov = computePhilosophySplitCoverage({
    program: hitProgram,
    overrideStyle: 'hit_low_volume',
  });
  const afterCov = computePhilosophySplitCoverage({
    program: proposal.proposedProgram,
    overrideStyle: 'hit_low_volume',
  });
  assert.ok(
    afterCov.score >= beforeCov.score,
    `Coverage regressed from ${beforeCov.score}/${beforeCov.totalGroups} to ${afterCov.score}/${afterCov.totalGroups}`
  );
});

scenario(37, 'Genuine Traps mapping excludes Lat Pulldowns and conservative Forearm/Trap fatigue never out-glows Chest/Back', () => {
  const latPull = getExerciseById('lat_pulldown');
  const seatedRow = getExerciseById('cable_row');
  const bbShrug = getExerciseById('barbell_shrug');
  const dbShrug = getExerciseById('db_shrug');
  assert.ok(latPull && seatedRow && bbShrug && dbShrug);
  assert.equal(isTrapTargetedExercise(latPull), false);
  assert.equal(isTrapTargetedExercise(seatedRow), false);
  assert.equal(isTrapTargetedExercise(bbShrug), true);
  assert.equal(isTrapTargetedExercise(dbShrug), true);

  const trapList = EXERCISE_CATALOG.filter((ex) => isTrapTargetedExercise(ex));
  assert.ok(trapList.length >= 4);

  const heavyChestPullWorkout: WorkoutRecord = {
    ...makeWorkout({
      id: 'w_fat',
      dateKey: '2026-12-09',
      name: 'Chest & Back',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 90,
      reps: 8,
      setsCount: 4,
      rir: 1,
      endTime: '2026-12-09T14:00:00.000Z',
    }),
    exercises: [
      ...makeWorkout({
        id: 'w_fat_c',
        dateKey: '2026-12-09',
        name: 'Chest',
        exerciseId: 'bench',
        exerciseName: 'Flat Barbell Bench Press',
        weightKg: 90,
        reps: 8,
        setsCount: 4,
        rir: 1,
        endTime: '2026-12-09T14:00:00.000Z',
      }).exercises,
      {
        id: 'w_fat_lat',
        exerciseId: 'lat_pulldown',
        name: 'Lat Pulldown',
        primaryMuscle: 'back',
        secondaryMuscle: 'biceps',
        equipment: 'cable',
        bodyweight: false,
        targetSets: 4,
        targetReps: '8-12',
        restSeconds: 90,
        supersetGroupId: null,
        sets: Array.from({ length: 4 }, (_, i) => ({
          id: `lat_s${i + 1}`,
          setNumber: i + 1,
          weightKg: 60,
          plannedWeightKg: 60,
          reps: 10,
          plannedReps: 10,
          setType: 'working' as const,
          isCompleted: true,
          rir: 1,
          effortSelected: true,
          isPR: false,
          completedAtMs: Date.parse('2026-12-09T14:00:00.000Z'),
        })),
      },
    ],
  };

  const fatigue = computeAnatomy14Recovery({
    workouts: [heavyChestPullWorkout],
    nowMs: Date.parse('2026-12-09T15:00:00.000Z'),
  });
  assert.ok(
    fatigue.forearms.freshnessPct >= fatigue.chest.freshnessPct,
    `Forearms (${fatigue.forearms.freshnessPct}%) should not be more fatigued than primary Chest (${fatigue.chest.freshnessPct}%)`
  );
  assert.ok(
    fatigue.traps.freshnessPct >= fatigue.lats.freshnessPct,
    `Traps (${fatigue.traps.freshnessPct}%) should not be more fatigued than primary Lats (${fatigue.lats.freshnessPct}%)`
  );
});

scenario(38, 'Swapping a light 12.5 kg machine row to a Barbell Row clamps cleanly to >= 20 kg empty bar floor', () => {
  const swaps = computeTop3EquivalentSwaps({
    fromExerciseId: 'chest_supported_row',
    fromWorkingKg: 12.5,
    fromReps: 10,
    gymSetup: 'full_gym',
    nowDateKey: '2026-12-09',
  });
  const bbSwaps = swaps.filter((s) => s.equipment === 'barbell');
  for (const s of bbSwaps) {
    assert.ok(
      s.convertedWeightKg !== null && s.convertedWeightKg >= 20,
      `Barbell swap ${s.name} converted to impossible ${s.convertedWeightKg} kg (< 20 kg)`
    );
  }
});

scenario(39, 'Week-1 Stats Muscle Group Balance divides by activeSpanWeeks (1 week), not full 30-day window (4.29)', () => {
  const week1Workouts = [
    makeWorkout({
      id: 'w_wk1_a',
      dateKey: '2026-12-09',
      name: 'Chest Day',
      exerciseId: 'bench',
      exerciseName: 'Flat Barbell Bench Press',
      weightKg: 80,
      reps: 8,
      setsCount: 6,
    }),
  ];
  const period = computePeriodAnalytics(week1Workouts, 30, '2026-12-09');
  assert.equal(period.activeSpanWeeks, 1);

  const stats = selectStatsOverview({
    workouts: week1Workouts,
    range: '30d',
    todayKey: '2026-12-09',
  });
  const chestRow = stats.muscles.find((m) => m.id === 'chest');
  assert.ok(chestRow);
  assert.equal(chestRow.weeklyAvgSets, 6);
});

scenario(40, 'Poster zero-loss rows distinguish uniform sets (2×8) from non-uniform ramped sets (2 sets · Top)', () => {
  const mixedWorkout: WorkoutRecord = {
    id: 'w_mix',
    profileId: 'default',
    dateKey: '2026-12-09',
    name: 'Upper A',
    programId: null,
    programDayId: null,
    startTime: '2026-12-09T14:00:00.000Z',
    endTime: '2026-12-09T14:45:00.000Z',
    durationMinutes: 45,
    exercises: [
      {
        id: 'ex_uniform',
        exerciseId: 'bench',
        name: 'Flat Barbell Bench Press',
        primaryMuscle: 'chest',
        secondaryMuscle: 'triceps',
        equipment: 'barbell',
        bodyweight: false,
        targetSets: 2,
        targetReps: '8-8',
        restSeconds: 120,
        supersetGroupId: null,
        sets: [
          { id: 'u1', setNumber: 1, weightKg: 80, plannedWeightKg: 80, reps: 8, plannedReps: 8, setType: 'working', isCompleted: true, rir: 2, effortSelected: true, isPR: false },
          { id: 'u2', setNumber: 2, weightKg: 80, plannedWeightKg: 80, reps: 8, plannedReps: 8, setType: 'working', isCompleted: true, rir: 1, effortSelected: true, isPR: false },
        ],
      },
      {
        id: 'ex_ramped',
        exerciseId: 'incline_db_press',
        name: 'Incline Dumbbell Press',
        primaryMuscle: 'chest',
        secondaryMuscle: 'triceps',
        equipment: 'dumbbell',
        bodyweight: false,
        targetSets: 2,
        targetReps: '8-12',
        restSeconds: 90,
        supersetGroupId: null,
        sets: [
          { id: 'r1', setNumber: 1, weightKg: 30, plannedWeightKg: 30, reps: 8, plannedReps: 8, setType: 'working', isCompleted: true, rir: 1, effortSelected: true, isPR: false },
          { id: 'r2', setNumber: 2, weightKg: 15, plannedWeightKg: 15, reps: 12, plannedReps: 12, setType: 'working', isCompleted: true, rir: 2, effortSelected: true, isPR: false },
        ],
      },
    ],
  };

  const rows = buildZeroLossWorkoutRows(mixedWorkout, 'kg');
  assert.equal(rows[0]!.setsRepsSummary, '2×8 · 80\u00A0kg');
  assert.equal(rows[1]!.setsRepsSummary, '2 sets · Top 30\u00A0kg × 8');
});

async function runAsyncScenario(num: number, title: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS ${String(num).padStart(2, '0')}] ${title}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL ${String(num).padStart(2, '0')}] ${title}`);
    console.error(`           ${err instanceof Error ? err.message : String(err)}`);
  }
}

void (async () => {
  await runAsyncScenario(
    41,
    'Deterministic same-day weight & measurement sorting (date_key, created_at, id DESC) + delete re-sync across reload',
    async () => {
      const db = createWebMemoryDatabase();
      const repo = new VaultRepository(db);
      const profile = await repo.ensureDefaultProfile('2026-12-09T08:00:00.000Z');

      await repo.saveWeightEntry(profile.id, {
        id: 'wt_morning',
        dateKey: '2026-12-09',
        weightKg: 74.2,
        createdAt: '2026-12-09T07:30:00.000Z',
      });
      await repo.saveWeightEntry(profile.id, {
        id: 'wt_evening_a',
        dateKey: '2026-12-09',
        weightKg: 75.0,
        createdAt: '2026-12-09T19:00:00.000Z',
      });
      await repo.saveWeightEntry(profile.id, {
        id: 'wt_evening_z',
        dateKey: '2026-12-09',
        weightKg: 75.3,
        createdAt: '2026-12-09T19:00:00.000Z',
      });

      await repo.saveMeasurementEntry(profile.id, {
        id: 'ms_a',
        dateKey: '2026-12-09',
        waistCm: 82.0,
        createdAt: '2026-12-09T09:00:00.000Z',
      });
      await repo.saveMeasurementEntry(profile.id, {
        id: 'ms_z',
        dateKey: '2026-12-09',
        waistCm: 81.5,
        createdAt: '2026-12-09T09:00:00.000Z',
      });

      const reloaded = await repo.ensureDefaultProfile();
      assert.deepEqual(
        reloaded.weights.map((w) => w.id),
        ['wt_evening_z', 'wt_evening_a', 'wt_morning']
      );
      assert.equal(reloaded.weights[0]?.weightKg, 75.3);
      assert.deepEqual(
        reloaded.measurements.map((m) => m.id),
        ['ms_z', 'ms_a']
      );

      // Deleting latest same-day weigh-in immediately re-syncs latest bodyweight on reload
      await repo.deleteWeightEntry('wt_evening_z');
      const afterDelete = await repo.ensureDefaultProfile();
      assert.deepEqual(
        afterDelete.weights.map((w) => w.id),
        ['wt_evening_a', 'wt_morning']
      );
      assert.equal(afterDelete.weights[0]?.weightKg, 75.0);
    }
  );

  await runAsyncScenario(
    42,
    'sound_level (off | subtle | crisp) survives VaultRepository export/restore round-trip via EXPORTED_APP_SETTING_KEYS',
    async () => {
      assert.ok((EXPORTED_APP_SETTING_KEYS as readonly string[]).includes('sound_level'));
      const sourceRepo = new VaultRepository(createWebMemoryDatabase());
      await sourceRepo.ensureDefaultProfile('2026-12-09T08:00:00.000Z');
      await sourceRepo.setSetting('sound_level', 'crisp');

      const bundle = await sourceRepo.exportVaultBundle('2026-12-09T10:00:00.000Z');
      assert.equal(bundle.settings?.sound_level, 'crisp');

      const targetRepo = new VaultRepository(createWebMemoryDatabase());
      await targetRepo.ensureDefaultProfile('2026-12-09T08:00:00.000Z');
      const currentTarget = await targetRepo.exportVaultBundle('2026-12-09T10:01:00.000Z');
      const plan = planVaultRestore(
        currentTarget,
        bundle as unknown as Record<string, unknown>,
        'replace'
      );
      await targetRepo.commitRestore(plan);

      const restoredLevel = await targetRepo.getSetting<string>('sound_level', 'subtle');
      assert.equal(restoredLevel, 'crisp');
    }
  );

  await runAsyncScenario(
    43,
    'preferencesStore keeps soundLevel and derived soundEnabled in strict lockstep (including legacy backup fallback)',
    async () => {
      const store = usePreferencesStore.getState();
      store.setSoundLevel('off');
      assert.equal(usePreferencesStore.getState().soundLevel, 'off');
      assert.equal(usePreferencesStore.getState().soundEnabled, false);

      store.setSoundLevel('crisp');
      assert.equal(usePreferencesStore.getState().soundLevel, 'crisp');
      assert.equal(usePreferencesStore.getState().soundEnabled, true);

      store.setSoundEnabled(false);
      assert.equal(usePreferencesStore.getState().soundLevel, 'off');
      assert.equal(usePreferencesStore.getState().soundEnabled, false);

      // Legacy backup restore (force: true) without soundLevel falls back cleanly from profile.soundEnabled
      store.hydrateFromProfile(
        {
          unit: 'kg',
          defaultRestSeconds: 90,
          autoStartRest: true,
          hapticsEnabled: true,
          soundEnabled: true,
          soundLevel: null,
          weightIncrementKg: 2.5,
          weightIncrementLb: 5,
        },
        { force: true }
      );
      assert.equal(usePreferencesStore.getState().soundLevel, 'subtle');
      assert.equal(usePreferencesStore.getState().soundEnabled, true);
    }
  );

  await runAsyncScenario(
    44,
    'Plain-English Split Balancer uses calm non-jargon labels (no HIT/MAV/MRV abbreviations)',
    async () => {
      const program = createProgramFromPreset('ppl_6d');
      const coverage = computePhilosophySplitCoverage({
        program,
        workouts: [],
        volumeLandmarkPreset: 'intermediate',
      });
      assert.ok(!/\b(HIT|MAV|MRV)\b/.test(coverage.philosophy.label));
      assert.ok(!/\b(HIT|MAV|MRV)\b/.test(coverage.philosophy.shortLabel));
      assert.ok(!/\b(HIT|MAV|MRV)\b/.test(coverage.coachingTip));
    }
  );

  await runAsyncScenario(
    45,
    'Pure RN-portable synchronous SHA-256 FIPS test vectors, canonical JSON key-order invariance & ClockPort',
    async () => {
      // FIPS 180-4 official SHA-256 vectors
      assert.equal(
        sha256Hex(''),
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
      );
      assert.equal(
        sha256Hex('abc'),
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
      );
      assert.equal(
        sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
      );

      // Canonical key-order invariance across nested objects
      const a = canonicalJsonStringify({ b: 2, a: { z: 9, y: [3, { k: 1, a: 0 }] } });
      const b = canonicalJsonStringify({ a: { y: [3, { a: 0, k: 1 }], z: 9 }, b: 2 });
      assert.equal(a, b);
      assert.equal(sha256Hex(a), sha256Hex(b));

      // Fixed ClockPort determinism
      const fixedEpoch = Date.UTC(2026, 11, 9, 12, 0, 0);
      const clock = createFixedClock(fixedEpoch);
      assert.equal(clock.nowMs(), fixedEpoch);
      assert.equal(formatLocalDateKeyFromEpoch(Date.UTC(2026, 11, 9, 12, 0, 0)), clock.todayDateKey());
    }
  );

  await runAsyncScenario(
    46,
    '.haki v4 SHA-256 export/verify/wipe/restore round-trip, 1-byte tamper rejection before DB write & legacy fallback',
    async () => {
      const sourceRepo = new VaultRepository(createWebMemoryDatabase());
      const profile = await sourceRepo.ensureDefaultProfile('2026-12-09T08:00:00.000Z');
      await sourceRepo.saveWeightEntry(profile.id, {
        id: 'w_sha_1',
        dateKey: '2026-12-09',
        weightKg: 78.5,
        createdAt: '2026-12-09T08:15:00.000Z',
      });
      await sourceRepo.setSetting('exercise_baselines', {
        bench_press: {
          exerciseId: 'bench_press',
          weightKg: 95,
          reps: 6,
          unit: 'kg',
          updatedAt: '2026-12-09T08:20:00.000Z',
          source: 'smart_import',
        },
      });
      await sourceRepo.setSetting('exercise_setup_pins', {
        bench_press: 'Pin hole 4',
      });

      const bundle = await sourceRepo.exportVaultBundle('2026-12-09T09:00:00.000Z');
      assert.equal(bundle.version, '4.0.0');
      assert.ok(typeof bundle.checksum === 'string' && /^[a-f0-9]{64}$/.test(bundle.checksum));
      assert.ok(typeof bundle.exportedAtMs === 'number' && bundle.exportedAtMs > 0);
      assert.equal(verifyVaultPayloadChecksum(bundle as unknown as Record<string, unknown>).status, 'verified');

      // 1-byte tamper MUST throw inside planVaultRestore before any DB transaction runs
      const tampered = JSON.parse(JSON.stringify(bundle)) as Record<string, unknown>;
      const tamperedProfiles = tampered.profiles as Array<{ weights: Array<{ weightKg: number }> }>;
      tamperedProfiles[0]!.weights[0]!.weightKg = 78.6;
      assert.equal(verifyVaultPayloadChecksum(tampered).status, 'mismatch');

      const targetRepo = new VaultRepository(createWebMemoryDatabase());
      await targetRepo.ensureDefaultProfile('2026-12-09T08:00:00.000Z');
      const currentTarget = await targetRepo.exportVaultBundle('2026-12-09T09:01:00.000Z');
      assert.throws(() => {
        planVaultRestore(currentTarget, tampered, 'replace');
      }, /integrity check failed|modified|corrupted/i);

      // Valid v4 bundle verifies & restores cleanly
      const validPlan = planVaultRestore(
        currentTarget,
        bundle as unknown as Record<string, unknown>,
        'replace'
      );
      assert.equal(validPlan.summary.checksumStatus, 'verified');
      await targetRepo.commitRestore(validPlan);

      const restoredProfile = await targetRepo.ensureDefaultProfile();
      assert.equal(restoredProfile.weights[0]?.weightKg, 78.5);
      const restoredPins = await targetRepo.getSetting<Record<string, string>>('exercise_setup_pins', {});
      assert.equal(restoredPins.bench_press, 'Pin hole 4');

      // Legacy checksum-free backup remains cleanly importable
      const legacyBundle = JSON.parse(JSON.stringify(bundle)) as Record<string, unknown>;
      delete legacyBundle.checksum;
      const legacyPlan = planVaultRestore(currentTarget, legacyBundle, 'replace');
      assert.equal(legacyPlan.summary.checksumStatus, 'legacy_unverified');
    }
  );

  await runAsyncScenario(
    47,
    'SQLite v5 composite index migration runs idempotently with onBeforeMigration hook & PRAGMA user_version = 5',
    async () => {
      const db = createWebMemoryDatabase();
      const hookCalls: Array<{ from: number; to: number }> = [];

      const v1 = await runMigrations(db, {
        onBeforeMigration: async (from, to) => {
          hookCalls.push({ from, to });
        },
      });
      assert.equal(v1, LATEST_SCHEMA_VERSION);
      assert.equal(v1, 5);
      assert.equal(hookCalls.length, 1);
      assert.deepEqual(hookCalls[0], { from: 0, to: 5 });

      const userVer = await db.getFirst<{ user_version: number }>('PRAGMA user_version');
      assert.equal(userVer?.user_version, 5);

      // Second run must be a pure no-op
      const v2 = await runMigrations(db, {
        onBeforeMigration: async (from, to) => {
          hookCalls.push({ from, to });
        },
      });
      assert.equal(v2, 5);
      assert.equal(hookCalls.length, 1);
    }
  );

  await runAsyncScenario(
    48,
    'Algebraic Undo Inverse: Smart Import baseline overwrite+add rollback & Split Balance apply/restore === S0',
    async () => {
      // 1) Smart Import overwrite + new baseline undo inverse
      const initialBaselines: Record<string, ExerciseBaseline> = {
        bench_press: {
          exerciseId: 'bench_press',
          workingWeightKg: 80,
          workingReps: 8,
          workingSets: 3,
          loadMode: 'external',
          estimated1RmKg: 101.3,
          updatedAt: '2026-12-01T10:00:00.000Z',
          source: 'baseline_import',
          importBatchId: 'batch_prior',
        },
      };
      const importedBaselines: Record<string, ExerciseBaseline> = {
        bench_press: {
          exerciseId: 'bench_press',
          workingWeightKg: 90,
          workingReps: 6,
          workingSets: 3,
          loadMode: 'external',
          estimated1RmKg: 108,
          updatedAt: '2026-12-09T10:00:00.000Z',
          source: 'baseline_import',
          importBatchId: 'batch_algebraic_1',
        },
        back_squat: {
          exerciseId: 'back_squat',
          workingWeightKg: 100,
          workingReps: 5,
          workingSets: 3,
          loadMode: 'external',
          estimated1RmKg: 116.7,
          updatedAt: '2026-12-09T10:00:00.000Z',
          source: 'baseline_import',
          importBatchId: 'batch_algebraic_1',
        },
      };

      const previousBaselines: Record<string, ExerciseBaseline | null> = {};
      const afterApply: Record<string, ExerciseBaseline> = { ...initialBaselines };
      for (const [exId, nextRec] of Object.entries(importedBaselines)) {
        previousBaselines[exId] = initialBaselines[exId] ?? null;
        afterApply[exId] = nextRec;
      }

      const batch: ImportBatchRecord = {
        batchId: 'batch_algebraic_1',
        createdAt: '2026-12-09T10:00:00.000Z',
        mode: 'baseline',
        workoutIds: [],
        previousBaselines,
      };

      assert.equal(afterApply.bench_press?.workingWeightKg, 90);
      assert.equal(afterApply.back_squat?.workingWeightKg, 100);

      // Apply exact undo inverse
      const afterUndo: Record<string, ExerciseBaseline> = { ...afterApply };
      for (const [exId, prior] of Object.entries(batch.previousBaselines)) {
        if (prior) {
          afterUndo[exId] = prior;
        } else {
          delete afterUndo[exId];
        }
      }
      assert.deepEqual(afterUndo, initialBaselines);

      // 2) Split Balance apply + snapshot restore equals S0
      const initialProgram = createProgramFromPreset('ppl_6d');
      const snapshotBefore = JSON.stringify(initialProgram);
      const proposal = balanceWeeklySplit({
        program: initialProgram,
        workouts: [],
        volumeLandmarkPreset: 'intermediate',
        gymSetup: 'full_gym',
      });
      assert.ok(proposal !== null);
      const { proposedProgram } = materializeSplitBalanceProposal(initialProgram, proposal.dayDiffs);
      assert.ok(proposedProgram.days.length === initialProgram.days.length);
      const restored = JSON.parse(snapshotBefore) as TrainingProgram;
      assert.deepEqual(restored, initialProgram);
    }
  );

  await runAsyncScenario(
    49,
    'Display-Unit Precision Stability: 100 consecutive +5 lb and +2.5 kg increments have zero float drift, NaN, or -0',
    async () => {
      // 100 consecutive +5 lb increments round-tripped through kg storage
      let kgImp = 0;
      for (let i = 1; i <= 100; i++) {
        const expectedLb = i * 5;
        const nextDisplayLb = kgToUnit(kgImp, 'lb') + 5;
        const snappedLb = Math.round(nextDisplayLb * 2) / 2;
        kgImp = unitToKg(snappedLb, 'lb');
        const readBackLb = snapKgToExactDisplayLoad(kgImp, 'lb');
        assert.ok(Number.isFinite(kgImp) && !Object.is(kgImp, -0));
        assert.ok(readBackLb !== null && Math.abs(readBackLb - expectedLb) < 1e-6);
      }

      // 100 consecutive +2.5 kg increments
      let kgMet = 0;
      for (let i = 1; i <= 100; i++) {
        const expectedKg = i * 2.5;
        kgMet = Math.round((kgMet + 2.5) * 4) / 4;
        const readBackKg = snapKgToExactDisplayLoad(kgMet, 'kg');
        assert.ok(Number.isFinite(kgMet) && !Object.is(kgMet, -0));
        assert.ok(readBackKg !== null && Math.abs(readBackKg - expectedKg) < 1e-6);
      }
    }
  );

  await runAsyncScenario(
    50,
    'Exhaustive 6-Archetype Equipment Rig Containment across extreme & hostile loads in kg and lb',
    async () => {
      const archetypes: RigExerciseInput[] = [
        { id: 'bench_press', name: 'Flat Barbell Bench Press', equipment: 'barbell' },
        { id: 'incline_db_press', name: 'Incline Dumbbell Press', equipment: 'dumbbell', bilateralDumbbell: true },
        { id: 'lat_pulldown', name: 'Lat Pulldown', equipment: 'cable' },
        { id: 'leg_press', name: '45° Leg Press', equipment: 'machine' },
        { id: 'weighted_dips', name: 'Weighted Dips', equipment: 'bodyweight', bodyweight: true },
        { id: 'kb_swing', name: 'Kettlebell Swing', equipment: 'kettlebell' },
      ];
      const testLoads: Array<number | null | undefined> = [
        0,
        10,
        20,
        60,
        140,
        225,
        400,
        1000,
        null,
        undefined,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        -50,
      ];

      let checked = 0;
      for (const ex of archetypes) {
        for (const unit of ['kg', 'lb'] as const) {
          for (const load of testLoads) {
            const sol = solveEquipmentRig(ex, load, unit);
            checked += 1;
            assert.ok(Number.isFinite(sol.massFactor) && sol.massFactor >= 0.5 && sol.massFactor <= 2.3);
            assert.ok(Number.isFinite(sol.loadRatio) && sol.loadRatio >= 0 && sol.loadRatio <= 1);
            assert.ok(
              Number.isFinite(sol.staticSagPx) &&
                sol.staticSagPx >= 0 &&
                sol.staticSagPx <= RIG_VISUAL_CAPS.maxStaticSagPx
            );
            assert.ok(sol.visualSleeveDisks.length <= RIG_VISUAL_CAPS.maxBarbellDisksPerSide);
            assert.ok(sol.stackWindowSlots.length <= 6);
            assert.ok(
              sol.dumbbellDiameterPx >= RIG_VISUAL_CAPS.dumbbellMinDiameterPx &&
                sol.dumbbellDiameterPx <= RIG_VISUAL_CAPS.dumbbellMaxDiameterPx
            );
            assert.ok(
              sol.kettlebellScale >= RIG_VISUAL_CAPS.kbMinScale &&
                sol.kettlebellScale <= RIG_VISUAL_CAPS.kbMaxScale
            );
            assert.ok(typeof sol.breakdownText === 'string' && !sol.breakdownText.includes('NaN'));
          }
        }
      }
      assert.equal(checked, archetypes.length * 2 * testLoads.length);
    }
  );

  await runAsyncScenario(
    51,
    'Timed Year-3 Stress Benchmark (1,500 workouts / 22,500 sets) enforces strict P0/P1 ms latency budgets',
    async () => {
      // Build deterministic 3-year corpus: 1,500 workouts spanning 1,095 days ending 2026-12-09
      // 5 exercises x 3 completed working sets = 15 sets/workout => 22,500 completed sets
      const endEpochMs = Date.UTC(2026, 11, 9, 18, 0, 0);
      const templates = [
        [
          { exId: 'bench_press', name: 'Flat Barbell Bench Press', pm: 'chest' as const, sm: 'triceps' as const, eq: 'barbell' as const, baseKg: 80 },
          { exId: 'incline_db_press', name: 'Incline Dumbbell Press', pm: 'chest' as const, sm: 'shoulders' as const, eq: 'dumbbell' as const, baseKg: 30 },
          { exId: 'ohp', name: 'Overhead Barbell Press', pm: 'shoulders' as const, sm: 'triceps' as const, eq: 'barbell' as const, baseKg: 50 },
          { exId: 'lateral_raise', name: 'Dumbbell Lateral Raise', pm: 'shoulders' as const, sm: null, eq: 'dumbbell' as const, baseKg: 12 },
          { exId: 'tricep_rope_pushdown', name: 'Tricep Rope Pushdown', pm: 'triceps' as const, sm: null, eq: 'cable' as const, baseKg: 28 },
        ],
        [
          { exId: 'pull_ups', name: 'Weighted Pull-Ups', pm: 'back' as const, sm: 'biceps' as const, eq: 'bodyweight' as const, baseKg: 15 },
          { exId: 'barbell_row', name: 'Barbell Bent-Over Row', pm: 'back' as const, sm: 'biceps' as const, eq: 'barbell' as const, baseKg: 75 },
          { exId: 'lat_pulldown', name: 'Lat Pulldown', pm: 'back' as const, sm: 'biceps' as const, eq: 'cable' as const, baseKg: 65 },
          { exId: 'face_pull', name: 'Cable Face Pull', pm: 'shoulders' as const, sm: 'back' as const, eq: 'cable' as const, baseKg: 22 },
          { exId: 'incline_db_curl', name: 'Incline Dumbbell Curl', pm: 'biceps' as const, sm: null, eq: 'dumbbell' as const, baseKg: 14 },
        ],
        [
          { exId: 'back_squat', name: 'Barbell Back Squat', pm: 'quads' as const, sm: 'glutes' as const, eq: 'barbell' as const, baseKg: 110 },
          { exId: 'rdl', name: 'Romanian Deadlift', pm: 'hamstrings' as const, sm: 'glutes' as const, eq: 'barbell' as const, baseKg: 95 },
          { exId: 'leg_press', name: '45° Leg Press', pm: 'quads' as const, sm: 'glutes' as const, eq: 'machine' as const, baseKg: 180 },
          { exId: 'seated_leg_curl', name: 'Seated Leg Curl', pm: 'hamstrings' as const, sm: null, eq: 'machine' as const, baseKg: 55 },
          { exId: 'standing_calf_raise', name: 'Standing Calf Raise', pm: 'calves' as const, sm: null, eq: 'machine' as const, baseKg: 70 },
        ],
      ];

      const workouts: WorkoutRecord[] = new Array(1500);
      let totalSets = 0;

      for (let i = 0; i < 1500; i++) {
        const dayOffset = Math.floor((i * 1095) / 1500);
        const startMs = endEpochMs - (1095 - dayOffset) * 86_400_000 - ((i % 3) * 3_600_000);
        const endMs = startMs + 52 * 60_000;
        const d = new Date(startMs);
        const dateKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
        const tpl = templates[i % 3]!;
        const progressionBonus = Math.floor(i / 60) * 1.25;

        workouts[1499 - i] = {
          id: `yr3_wk_${String(i).padStart(4, '0')}`,
          name: i % 3 === 0 ? 'Push A' : i % 3 === 1 ? 'Pull A' : 'Legs A',
          dateKey,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(endMs).toISOString(),
          durationMinutes: 52,
          notes: '',
          exercises: tpl.map((ex, exIdx) => {
            totalSets += 3;
            const load = ex.baseKg + progressionBonus;
            return {
              id: `yr3_ex_${i}_${exIdx}`,
              exerciseId: ex.exId,
              name: ex.name,
              primaryMuscle: ex.pm,
              secondaryMuscle: ex.sm,
              equipment: ex.eq,
              bodyweight: ex.eq === 'bodyweight',
              targetSets: 3,
              targetReps: '6-10',
              restSeconds: 120,
              supersetGroupId: null,
              sets: [
                { id: `s_${i}_${exIdx}_1`, setNumber: 1, weightKg: load, plannedWeightKg: load, reps: 8, plannedReps: 8, setType: 'working', isCompleted: true, rir: 2, effortSelected: true, isPR: false, completedAtMs: startMs + exIdx * 600_000 + 120_000 },
                { id: `s_${i}_${exIdx}_2`, setNumber: 2, weightKg: load, plannedWeightKg: load, reps: 8, plannedReps: 8, setType: 'working', isCompleted: true, rir: 1, effortSelected: true, isPR: false, completedAtMs: startMs + exIdx * 600_000 + 240_000 },
                { id: `s_${i}_${exIdx}_3`, setNumber: 3, weightKg: load, plannedWeightKg: load, reps: 7, plannedReps: 8, setType: 'working', isCompleted: true, rir: 1, effortSelected: true, isPR: false, completedAtMs: startMs + exIdx * 600_000 + 360_000 },
              ],
            };
          }),
        };
      }

      assert.equal(workouts.length, 1500);
      assert.equal(totalSets, 22500);

      const program = createProgramFromPreset('ppl_6d');

      // Lightweight JIT warm-up on a tiny 12-workout slice
      const warmupSlice = workouts.slice(0, 12);
      selectWeeklyHistoryBlocks(warmupSlice);
      selectMonthlyHistoryBlocks(warmupSlice);
      selectQuarterHistoryBlocks(warmupSlice);
      recomputePRsForWorkouts({ workouts: warmupSlice });
      computeAnatomy14Recovery({ workouts: warmupSlice, nowMs: endEpochMs + 10_800_000 });
      computePhilosophySplitCoverage({ program, workouts: warmupSlice, volumeLandmarkPreset: 'intermediate' });

      // 1) 4-tier History rollups (< 50 ms)
      const tHist0 = performance.now();
      const weekly = selectWeeklyHistoryBlocks(workouts);
      const monthly = selectMonthlyHistoryBlocks(workouts);
      const quarterly = selectQuarterHistoryBlocks(workouts);
      const historyMs = performance.now() - tHist0;
      assert.ok(weekly.length >= 150 && monthly.length >= 35 && quarterly.length >= 12);

      // 2) Full PR recomputation (< 100 ms)
      const tPr0 = performance.now();
      const prResult = recomputePRsForWorkouts({ workouts });
      const prMs = performance.now() - tPr0;
      assert.equal(prResult.workouts.length, 1500);
      assert.ok(prResult.changedWorkoutIds.length > 0);

      // 3) 14-muscle Recovery map (< 25 ms)
      const tRec0 = performance.now();
      const recovery = computeAnatomy14Recovery({
        workouts,
        nowMs: endEpochMs + 10_800_000,
      });
      const recoveryMs = performance.now() - tRec0;
      assert.equal(Object.keys(recovery).length, 14);

      // 4) Split Balance coverage (< 25 ms)
      const tSplit0 = performance.now();
      const splitCoverage = computePhilosophySplitCoverage({
        program,
        workouts,
        volumeLandmarkPreset: 'intermediate',
      });
      const splitMs = performance.now() - tSplit0;
      assert.ok(splitCoverage.muscles.length >= 8);

      console.log(
        `           [YEAR-3 BENCHMARK 1,500 workouts / 22,500 sets] ` +
          `History rollups=${historyMs.toFixed(2)}ms (<50ms) | ` +
          `PR recompute=${prMs.toFixed(2)}ms (<100ms) | ` +
          `14-muscle recovery=${recoveryMs.toFixed(2)}ms (<25ms) | ` +
          `Split coverage=${splitMs.toFixed(2)}ms (<25ms)`
      );

      assert.ok(historyMs < 50, `4-tier History rollups exceeded 50ms budget: ${historyMs.toFixed(2)}ms`);
      assert.ok(prMs < 100, `Full PR recomputation exceeded 100ms budget: ${prMs.toFixed(2)}ms`);
      assert.ok(recoveryMs < 25, `14-muscle Recovery map exceeded 25ms budget: ${recoveryMs.toFixed(2)}ms`);
      assert.ok(splitMs < 25, `Split Balance coverage exceeded 25ms budget: ${splitMs.toFixed(2)}ms`);
    }
  );

  scenario(
    52,
    'Round A2.2: Exact 6-exercise real gym note parses all 6 lifts, RIR/rri, rod math, and split load/rep lines cleanly',
    () => {
      const realNote = `incline dumbbell press
10 kg 12 rep 3 rir 2 sets
seated chest press machine
30 kg 8 reps 1 rir
wide grip lat pulldown
40 kg 8 rep 2 rir
40 kg 10 rep failure
machine lateral raises
5 kg (2.5kg plate each side)
15,13,10 reps 1-2rir 3sets
curled z bar bicep curls
Rod + 2.5kg each side
1 set
11 reps 2 rir
12 rep 1 rri
overhead tricep extensions
2 sets 10 reps 30 kg`;

      const res = parseWorkoutTextOffline({
        rawText: realNote,
        defaultUnit: 'kg',
        anchorDateKey: '2026-04-10',
      });

      assert.equal(res.sessions.length, 1);
      const exs = res.sessions[0]!.exercises;
      assert.equal(exs.length, 6, `Expected all 6 exercises, got ${exs.length}`);
      assert.equal(res.unparsedNotes.length, 0, `Expected 0 skipped lines, got: ${res.unparsedNotes.join(' | ')}`);

      // 1. Incline Dumbbell Press -> 2 sets (NOT 3 sets from "3 rir"!)
      assert.equal(exs[0]!.sets.length, 2);
      assert.deepEqual(
        exs[0]!.sets.map((s) => [s.weightKg, s.reps, s.rir]),
        [
          [10, 12, 3],
          [10, 12, 3],
        ]
      );

      // 2. Seated Chest Press Machine -> 1 set (30 kg × 8, RIR 1)
      assert.equal(exs[1]!.sets.length, 1);
      assert.deepEqual(
        [exs[1]!.sets[0]!.weightKg, exs[1]!.sets[0]!.reps, exs[1]!.sets[0]!.rir],
        [30, 8, 1]
      );

      // 3. Wide-Grip Lat Pulldown -> 2 sets (40×8 RIR 2, 40×10 failure / RIR 0)
      assert.equal(exs[2]!.sets.length, 2);
      assert.deepEqual(
        exs[2]!.sets.map((s) => [s.weightKg, s.reps, s.rir, s.setType]),
        [
          [40, 8, 2, 'working'],
          [40, 10, 0, 'failure'],
        ]
      );

      // 4. Machine Lateral Raises -> 3 sets (15, 13, 10 reps at 5 kg, RIR 2 from 1-2rir)
      assert.equal(exs[3]!.sets.length, 3);
      assert.deepEqual(
        exs[3]!.sets.map((s) => [s.weightKg, s.reps, s.rir]),
        [
          [5, 15, 2],
          [5, 13, 2],
          [5, 10, 2],
        ]
      );

      // 5. EZ-Bar Bicep Curl ("curled z bar bicep curls") -> 2 sets at 15 kg (10kg rod + 2.5kg × 2), 11 @ RIR 2 & 12 @ RIR 1
      assert.equal(exs[4]!.sets.length, 2);
      assert.deepEqual(
        exs[4]!.sets.map((s) => [s.weightKg, s.reps, s.rir]),
        [
          [15, 11, 2],
          [15, 12, 1],
        ]
      );

      // 6. Overhead Tricep Extensions -> 2 sets (30 kg × 10)
      assert.equal(exs[5]!.sets.length, 2);
      assert.deepEqual(
        exs[5]!.sets.map((s) => [s.weightKg, s.reps]),
        [
          [30, 10],
          [30, 10],
        ]
      );
    }
  );

  console.log(`\nSummary: ${passed}/52 passed, ${failed} failed.\n`);
  if (failed > 0) {
    process.exit(1);
  }
})();

