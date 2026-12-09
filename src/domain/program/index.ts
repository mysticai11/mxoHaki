/**
 * HAKIV2 Training Program & Split Engine — 100% Pure TypeScript
 *
 * Fixes Phase 0 Defects:
 * - Always reads `activeProgram?.targets` (never `muscleTargets`).
 * - Removes hardcoded `startDate: '2026-12-04'` — accepts injectable `startDate` and `anchorDateKey`.
 */

import { CANONICAL_MUSCLE_ORDER, getExerciseById } from '../exercises/catalog';
import { parseDateKeyParts } from '../formatters';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleTargetMap,
  ProgramDay,
  SplitDay,
  SplitSchedule,
  TrainingProgram,
} from '../types';

export const FULL_BODY_3DAY_PROGRAM_ID = 'fullbody-3day-v1';

export const WEEKDAY_LABELS = [
  { day: 1, short: 'Mon', label: 'Monday' },
  { day: 2, short: 'Tue', label: 'Tuesday' },
  { day: 3, short: 'Wed', label: 'Wednesday' },
  { day: 4, short: 'Thu', label: 'Thursday' },
  { day: 5, short: 'Fri', label: 'Friday' },
  { day: 6, short: 'Sat', label: 'Saturday' },
  { day: 0, short: 'Sun', label: 'Sunday' },
] as const;

export const DEFAULT_FULL_BODY_DAYS: readonly ProgramDay[] = [
  {
    id: 'A',
    title: 'Full Body A',
    lifts: [
      { exerciseId: 'incline_bench', sets: 2, repMin: 6, repMax: 10, restSec: 150, alternates: ['incline_db_press'] },
      { exerciseId: 'lat_pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 120, cue: 'Elbows down toward hips, full stretch at the top' },
      { exerciseId: 'lateral_raise_machine', sets: 3, repMin: 12, repMax: 15, restSec: 60, alternates: ['lateral_raise_db'], increment: 1.25 },
      { exerciseId: 'leg_press', sets: 2, repMin: 8, repMax: 12, restSec: 150 },
      { exerciseId: 'machine_row', sets: 2, repMin: 8, repMax: 12, restSec: 120 },
      { exerciseId: 'pec_deck', sets: 2, repMin: 10, repMax: 15, restSec: 75, cue: 'Slow lowering, hold the stretch', increment: 1.25 },
      { exerciseId: 'ez_bar_curl', sets: 2, repMin: 8, repMax: 12, restSec: 90 },
    ],
  },
  {
    id: 'B',
    title: 'Full Body B',
    lifts: [
      { exerciseId: 'bench', sets: 2, repMin: 6, repMax: 10, restSec: 150, alternates: ['machine_chest_press'] },
      { exerciseId: 'machine_row', sets: 2, repMin: 8, repMax: 12, restSec: 120 },
      { exerciseId: 'rdl', sets: 2, repMin: 8, repMax: 12, restSec: 150 },
      { exerciseId: 'shoulder_press_machine', sets: 2, repMin: 6, repMax: 10, restSec: 120 },
      { exerciseId: 'leg_extension', sets: 2, repMin: 10, repMax: 15, restSec: 90, increment: 1.25 },
      { exerciseId: 'lateral_raise_db', sets: 3, repMin: 12, repMax: 15, restSec: 60, alternates: ['lateral_raise_machine'], increment: 1.25 },
      { exerciseId: 'overhead_triceps_ext', sets: 2, repMin: 10, repMax: 15, restSec: 90, cue: 'Deep stretch at the bottom' },
    ],
  },
  {
    id: 'C',
    title: 'Full Body C',
    lifts: [
      { exerciseId: 'incline_db_press', sets: 2, repMin: 8, repMax: 12, restSec: 120 },
      { exerciseId: 'neutral_lat_pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 90 },
      { exerciseId: 'leg_extension', sets: 2, repMin: 10, repMax: 15, restSec: 90, increment: 1.25 },
      { exerciseId: 'leg_curl', sets: 2, repMin: 10, repMax: 15, restSec: 90 },
      { exerciseId: 'lateral_raise_machine', sets: 3, repMin: 12, repMax: 15, restSec: 60, alternates: ['lateral_raise_db'], increment: 1.25 },
      { exerciseId: 'triceps_pushdown', sets: 2, repMin: 10, repMax: 15, restSec: 90 },
      { exerciseId: 'incline_db_curl', sets: 2, repMin: 8, repMax: 12, restSec: 75, cue: 'Stretch at the bottom' },
    ],
  },
];

export function deriveProgramTargets(
  program: Pick<TrainingProgram, 'weekSchedule' | 'days'> | null | undefined,
  customExercises: readonly ExerciseDefinition[] = []
): Record<CanonicalMuscleId, number> {
  const counts = {} as Record<CanonicalMuscleId, number>;
  for (const m of CANONICAL_MUSCLE_ORDER) {
    counts[m] = 0;
  }
  if (!program || !program.weekSchedule || !Array.isArray(program.days)) {
    return counts;
  }

  const dayMap = new Map(program.days.map((d) => [d.id, d]));
  for (const wd of WEEKDAY_LABELS) {
    const slot = program.weekSchedule[String(wd.day)];
    if (!slot || slot.rest || !slot.dayId) continue;
    const dayObj = dayMap.get(slot.dayId);
    if (!dayObj) continue;
    for (const lift of dayObj.lifts) {
      const cat = getExerciseById(lift.exerciseId, customExercises);
      const muscle = cat?.primaryMuscle;
      if (muscle && muscle !== 'other' && counts[muscle] !== undefined) {
        counts[muscle] += Math.max(1, Number(lift.sets) || 1);
      }
    }
  }
  return counts;
}

export function createFullBody3DayProgram(
  startDateKey: string | null = null,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const base = {
    id: FULL_BODY_3DAY_PROGRAM_ID,
    name: 'Full Body 3-Day',
    version: 1,
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'A' },
      '2': { rest: true },
      '3': { dayId: 'B' },
      '4': { rest: true },
      '5': { dayId: 'C' },
      '6': { rest: true },
    },
    days: DEFAULT_FULL_BODY_DAYS,
    block: {
      startDate: startDateKey,
      lengthWeeks: 8,
      deload: false,
    },
  };
  return {
    ...base,
    targets: deriveProgramTargets(base, customExercises),
  };
}

export function getActiveProgramTargets(
  program: TrainingProgram | null | undefined,
  fallbackTargets: MuscleTargetMap = {},
  customExercises: readonly ExerciseDefinition[] = []
): MuscleTargetMap {
  if (program?.targets && Object.keys(program.targets).length > 0) {
    return program.targets;
  }
  if (program) {
    return deriveProgramTargets(program, customExercises);
  }
  return fallbackTargets;
}

export function getProgramTrainingDaysCount(
  program: TrainingProgram | null | undefined,
  split: SplitSchedule | null | undefined = null
): number {
  if (program?.weekSchedule) {
    const count = WEEKDAY_LABELS.filter((wd) => {
      const slot = program.weekSchedule[String(wd.day)];
      return Boolean(slot && !slot.rest && slot.dayId);
    }).length;
    if (count > 0) return count;
  }
  if (split?.days) {
    const count = WEEKDAY_LABELS.filter((wd) => {
      const day = split.days[String(wd.day)];
      return Boolean(day && !day.isRest);
    }).length;
    if (count > 0) return count;
  }
  return 3;
}

export interface BlockWeekInfo {
  readonly weekNumber: number;
  readonly lengthWeeks: number;
  readonly isDeload: boolean;
  readonly startDate: string;
}

/**
 * Pure block week computation with NO hardcoded dates.
 */
export function getBlockWeekInfo(
  program: TrainingProgram | null | undefined,
  anchorDateKey: string
): BlockWeekInfo | null {
  if (!program?.block?.startDate) return null;
  const startParts = parseDateKeyParts(program.block.startDate);
  const anchorParts = parseDateKeyParts(anchorDateKey);
  if (!startParts || !anchorParts) return null;

  const startUtc = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const anchorUtc = Date.UTC(anchorParts.year, anchorParts.month - 1, anchorParts.day);
  const diffDays = Math.max(0, Math.floor((anchorUtc - startUtc) / 86400000));
  const lengthWeeks = Math.max(1, program.block.lengthWeeks || 8);
  const weekNumber = (Math.floor(diffDays / 7) % lengthWeeks) + 1;

  return {
    weekNumber,
    lengthWeeks,
    isDeload: Boolean(program.block.deload),
    startDate: program.block.startDate,
  };
}

export function programToSplitShape(
  program: TrainingProgram,
  customExercises: readonly ExerciseDefinition[] = []
): SplitSchedule {
  const dayMap = new Map(program.days.map((d) => [d.id, d]));
  const days: Record<string, SplitDay> = {};

  for (const wd of WEEKDAY_LABELS) {
    const key = String(wd.day);
    const slot = program.weekSchedule[key];
    const dayObj = slot && !slot.rest && slot.dayId ? dayMap.get(slot.dayId) : null;
    if (!dayObj) {
      days[key] = { name: 'Rest', isRest: true, exercises: [] };
      continue;
    }
    days[key] = {
      name: dayObj.title,
      isRest: false,
      exercises: dayObj.lifts.map((lift) => {
        const cat = getExerciseById(lift.exerciseId, customExercises);
        return {
          exerciseId: lift.exerciseId,
          name: cat?.name ?? lift.exerciseId,
          primaryMuscle: cat?.primaryMuscle ?? 'other',
          sets: lift.sets,
          reps: `${lift.repMin}-${lift.repMax}`,
          rest: lift.restSec,
          increment: lift.increment,
          cue: lift.cue ?? cat?.cue,
        };
      }),
    };
  }

  return {
    id: program.id,
    name: program.name,
    days,
  };
}

export function getLocalDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getScheduledProgramDay(
  program: TrainingProgram | null | undefined,
  dateKey: string
): ProgramDay | null {
  if (!program || !program.weekSchedule || !Array.isArray(program.days)) return null;
  const parts = parseDateKeyParts(dateKey);
  if (!parts) return null;
  const dow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0)).getUTCDay();
  const slot = program.weekSchedule[String(dow)];
  if (!slot || slot.rest || !slot.dayId) return null;
  return program.days.find((d) => d.id === slot.dayId) ?? null;
}

// ============================================================================
// MULTI-SPLIT PRESET CATALOG & PURE CRUD HELPERS
// ============================================================================

export type SplitPresetId =
  | 'fullbody_3d'
  | 'upper_lower_4d'
  | 'prime_hypertrophy_5d'
  | 'ppl_6d'
  | 'phul_4d'
  | 'linear_5x5_3d'
  | 'custom';

export interface SplitPresetSpec {
  readonly id: SplitPresetId;
  readonly programId: string;
  readonly name: string;
  readonly shortLabel: string;
  readonly frequencyLabel: string;
  readonly tagline: string;
  readonly equipmentTags: readonly string[];
  /** Monday..Sunday active booleans (index 0 = Mon .. 6 = Sun) */
  readonly cadenceMask: readonly [boolean, boolean, boolean, boolean, boolean, boolean, boolean];
  readonly weekSchedule: Readonly<Record<string, { readonly rest?: boolean; readonly dayId?: string }>>;
  readonly days: readonly ProgramDay[];
}

const UPPER_LOWER_4D_DAYS: readonly ProgramDay[] = [
  {
    id: 'U1',
    title: 'Upper A',
    lifts: [
      { exerciseId: 'bench', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 2 },
      { exerciseId: 'barbell_row', sets: 3, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'incline_db_press', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'lat_pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'lateral_raise_db', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'triceps_pushdown', sets: 2, repMin: 10, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'L1',
    title: 'Lower A',
    lifts: [
      { exerciseId: 'back_squat', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 2 },
      { exerciseId: 'rdl', sets: 3, repMin: 8, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'leg_press', sets: 3, repMin: 10, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_curl', sets: 3, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'calf_raise', sets: 4, repMin: 12, repMax: 16, restSec: 60, targetRir: 1 },
      { exerciseId: 'cable_crunch', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'U2',
    title: 'Upper B',
    lifts: [
      { exerciseId: 'ohp', sets: 3, repMin: 6, repMax: 8, restSec: 150, targetRir: 2 },
      { exerciseId: 'pull_ups', sets: 3, repMin: 6, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'flat_db_press', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'cable_row', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'face_pull', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'ez_bar_curl', sets: 3, repMin: 8, repMax: 12, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'L2',
    title: 'Lower B',
    lifts: [
      { exerciseId: 'deadlift', sets: 2, repMin: 4, repMax: 6, restSec: 240, targetRir: 2 },
      { exerciseId: 'hack_squat', sets: 3, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'bulgarian_split_squat', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_extension', sets: 3, repMin: 12, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'seated_calf_raise', sets: 3, repMin: 12, repMax: 18, restSec: 60, targetRir: 1 },
      { exerciseId: 'hanging_leg_raise', sets: 3, repMin: 10, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
];

const PPL_6D_DAYS: readonly ProgramDay[] = [
  {
    id: 'PUSH1',
    title: 'Push A',
    lifts: [
      { exerciseId: 'bench', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 2 },
      { exerciseId: 'incline_db_press', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'seated_db_press', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'lateral_raise_db', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'triceps_pushdown', sets: 3, repMin: 10, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'PULL1',
    title: 'Pull A',
    lifts: [
      { exerciseId: 'barbell_row', sets: 3, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'lat_pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 2 },
      { exerciseId: 'cable_row', sets: 3, repMin: 10, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'face_pull', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'ez_bar_curl', sets: 3, repMin: 8, repMax: 12, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'LEGS1',
    title: 'Legs A',
    lifts: [
      { exerciseId: 'back_squat', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 2 },
      { exerciseId: 'rdl', sets: 3, repMin: 8, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'leg_press', sets: 3, repMin: 10, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_curl', sets: 3, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'calf_raise', sets: 4, repMin: 12, repMax: 18, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'PUSH2',
    title: 'Push B',
    lifts: [
      { exerciseId: 'ohp', sets: 3, repMin: 6, repMax: 8, restSec: 150, targetRir: 2 },
      { exerciseId: 'incline_bench', sets: 3, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'pec_deck', sets: 3, repMin: 10, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'cable_lateral', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'overhead_triceps_ext', sets: 3, repMin: 10, repMax: 15, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'PULL2',
    title: 'Pull B',
    lifts: [
      { exerciseId: 'pull_ups', sets: 3, repMin: 6, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'machine_row', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 2 },
      { exerciseId: 'rear_delt_fly', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'incline_db_curl', sets: 3, repMin: 8, repMax: 12, restSec: 75, targetRir: 1 },
      { exerciseId: 'hammer_curl', sets: 3, repMin: 10, repMax: 12, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'LEGS2',
    title: 'Legs B',
    lifts: [
      { exerciseId: 'hack_squat', sets: 3, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'hip_thrust', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_extension', sets: 3, repMin: 12, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'leg_curl', sets: 3, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'seated_calf_raise', sets: 4, repMin: 12, repMax: 18, restSec: 60, targetRir: 1 },
    ],
  },
];

const PHUL_4D_DAYS: readonly ProgramDay[] = [
  {
    id: 'UP',
    title: 'Upper Power',
    lifts: [
      { exerciseId: 'bench', sets: 4, repMin: 3, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'incline_db_press', sets: 3, repMin: 6, repMax: 10, restSec: 120, targetRir: 2 },
      { exerciseId: 'barbell_row', sets: 4, repMin: 3, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'lat_pulldown', sets: 3, repMin: 6, repMax: 10, restSec: 120, targetRir: 2 },
      { exerciseId: 'ohp', sets: 3, repMin: 5, repMax: 8, restSec: 150, targetRir: 2 },
      { exerciseId: 'barbell_curl', sets: 2, repMin: 6, repMax: 10, restSec: 90, targetRir: 1 },
      { exerciseId: 'skull_crushers', sets: 2, repMin: 6, repMax: 10, restSec: 90, targetRir: 1 },
    ],
  },
  {
    id: 'LP',
    title: 'Lower Power',
    lifts: [
      { exerciseId: 'back_squat', sets: 4, repMin: 3, repMax: 5, restSec: 240, targetRir: 2 },
      { exerciseId: 'deadlift', sets: 3, repMin: 3, repMax: 5, restSec: 240, targetRir: 2 },
      { exerciseId: 'leg_press', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_curl', sets: 3, repMin: 6, repMax: 10, restSec: 90, targetRir: 1 },
      { exerciseId: 'calf_raise', sets: 4, repMin: 8, repMax: 12, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'UH',
    title: 'Upper Hypertrophy',
    lifts: [
      { exerciseId: 'incline_bench', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'pec_deck', sets: 3, repMin: 10, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'cable_row', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 2 },
      { exerciseId: 'machine_row', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'lateral_raise_db', sets: 4, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
      { exerciseId: 'incline_db_curl', sets: 3, repMin: 8, repMax: 12, restSec: 75, targetRir: 1 },
      { exerciseId: 'rope_pushdown', sets: 3, repMin: 10, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'LH',
    title: 'Lower Hypertrophy',
    lifts: [
      { exerciseId: 'front_squat', sets: 3, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'rdl', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'bulgarian_split_squat', sets: 3, repMin: 10, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'leg_extension', sets: 3, repMin: 12, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'leg_curl', sets: 3, repMin: 12, repMax: 15, restSec: 75, targetRir: 1 },
      { exerciseId: 'seated_calf_raise', sets: 4, repMin: 12, repMax: 18, restSec: 60, targetRir: 1 },
    ],
  },
];

const LINEAR_5X5_DAYS: readonly ProgramDay[] = [
  {
    id: 'A5',
    title: 'Strength A',
    lifts: [
      { exerciseId: 'back_squat', sets: 5, repMin: 5, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'bench', sets: 5, repMin: 5, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'barbell_row', sets: 5, repMin: 5, repMax: 5, restSec: 150, targetRir: 2 },
    ],
  },
  {
    id: 'B5',
    title: 'Strength B',
    lifts: [
      { exerciseId: 'back_squat', sets: 5, repMin: 5, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'ohp', sets: 5, repMin: 5, repMax: 5, restSec: 180, targetRir: 2 },
      { exerciseId: 'deadlift', sets: 1, repMin: 5, repMax: 5, restSec: 240, targetRir: 2 },
    ],
  },
];

const PRIME_HYPERTROPHY_5D_DAYS: readonly ProgramDay[] = [
  {
    id: 'CB1',
    title: 'Chest & Back A',
    lifts: [
      { exerciseId: 'incline_bench', sets: 2, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'machine_row', sets: 2, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'machine_chest_press', sets: 2, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'lat_pulldown', sets: 2, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'pec_deck', sets: 2, repMin: 10, repMax: 15, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'LS1',
    title: 'Legs & Shoulders A',
    lifts: [
      { exerciseId: 'leg_press', sets: 2, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'rdl', sets: 2, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'leg_extension', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'leg_curl', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'shoulder_press_machine', sets: 2, repMin: 6, repMax: 10, restSec: 120, targetRir: 2 },
      { exerciseId: 'lateral_raise_machine', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
  {
    id: 'CB2',
    title: 'Chest & Back B',
    lifts: [
      { exerciseId: 'bench', sets: 2, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'cable_row', sets: 2, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'incline_db_press', sets: 2, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 },
      { exerciseId: 'close_grip_lat_pulldown', sets: 2, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'pec_deck', sets: 2, repMin: 10, repMax: 15, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'ARMS',
    title: 'Arms',
    lifts: [
      { exerciseId: 'ez_bar_curl', sets: 2, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'overhead_triceps_ext', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'hammer_curl', sets: 2, repMin: 8, repMax: 12, restSec: 90, targetRir: 1 },
      { exerciseId: 'triceps_pushdown', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'incline_db_curl', sets: 2, repMin: 8, repMax: 12, restSec: 75, targetRir: 1 },
    ],
  },
  {
    id: 'LS2',
    title: 'Legs & Shoulders B',
    lifts: [
      { exerciseId: 'leg_curl', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'leg_extension', sets: 2, repMin: 10, repMax: 15, restSec: 90, targetRir: 1 },
      { exerciseId: 'hack_squat', sets: 2, repMin: 8, repMax: 12, restSec: 150, targetRir: 2 },
      { exerciseId: 'shoulder_press_machine', sets: 2, repMin: 6, repMax: 10, restSec: 120, targetRir: 2 },
      { exerciseId: 'lateral_raise_db', sets: 3, repMin: 12, repMax: 15, restSec: 60, targetRir: 1 },
    ],
  },
];

const CUSTOM_STARTER_DAYS: readonly ProgramDay[] = [
  {
    id: 'DAY1',
    title: 'Day 1',
    lifts: [
      { exerciseId: 'bench', sets: 3, repMin: 6, repMax: 10, restSec: 150, targetRir: 2 },
      { exerciseId: 'lat_pulldown', sets: 3, repMin: 8, repMax: 12, restSec: 90, targetRir: 2 },
      { exerciseId: 'back_squat', sets: 3, repMin: 6, repMax: 10, restSec: 180, targetRir: 2 },
    ],
  },
];

export const SPLIT_PRESETS: readonly SplitPresetSpec[] = [
  {
    id: 'fullbody_3d',
    programId: FULL_BODY_3DAY_PROGRAM_ID,
    name: 'Full Body 3-Day',
    shortLabel: 'Full Body 3d',
    frequencyLabel: '3 days/week',
    tagline: 'Balanced full-body stimulus with maximum recovery between sessions.',
    equipmentTags: ['Barbell', 'Machines', 'Dumbbells'],
    cadenceMask: [true, false, true, false, true, false, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'A' },
      '2': { rest: true },
      '3': { dayId: 'B' },
      '4': { rest: true },
      '5': { dayId: 'C' },
      '6': { rest: true },
    },
    days: DEFAULT_FULL_BODY_DAYS,
  },
  {
    id: 'upper_lower_4d',
    programId: 'upper-lower-4day-v1',
    name: 'Upper / Lower 4-Day',
    shortLabel: 'Upper/Lower 4d',
    frequencyLabel: '4 days/week',
    tagline: 'Classic 2× weekly frequency pairing heavy compounds with targeted volume.',
    equipmentTags: ['Barbell', 'Cables', 'Dumbbells'],
    cadenceMask: [true, true, false, true, true, false, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'U1' },
      '2': { dayId: 'L1' },
      '3': { rest: true },
      '4': { dayId: 'U2' },
      '5': { dayId: 'L2' },
      '6': { rest: true },
    },
    days: UPPER_LOWER_4D_DAYS,
  },
  {
    id: 'prime_hypertrophy_5d',
    programId: 'prime-hypertrophy-5day-v1',
    name: '5-Day Prime Hypertrophy',
    shortLabel: 'Prime 5d',
    frequencyLabel: '5 days/week',
    tagline: 'Chest & Back, Legs & Delts, and dedicated Arms with Wednesday & Sunday rest.',
    equipmentTags: ['Machines', 'Barbell', 'Dumbbells'],
    cadenceMask: [true, true, false, true, true, true, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'CB1' },
      '2': { dayId: 'LS1' },
      '3': { rest: true },
      '4': { dayId: 'CB2' },
      '5': { dayId: 'ARMS' },
      '6': { dayId: 'LS2' },
    },
    days: PRIME_HYPERTROPHY_5D_DAYS,
  },
  {
    id: 'ppl_6d',
    programId: 'ppl-6day-v1',
    name: 'Push, Pull & Legs (6-Day)',
    shortLabel: 'PPL 6d',
    frequencyLabel: '6 days/week',
    tagline: 'High-volume hypertrophy rotation hitting every movement pattern twice weekly.',
    equipmentTags: ['Full Gym', 'Barbell', 'Cables'],
    cadenceMask: [true, true, true, true, true, true, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'PUSH1' },
      '2': { dayId: 'PULL1' },
      '3': { dayId: 'LEGS1' },
      '4': { dayId: 'PUSH2' },
      '5': { dayId: 'PULL2' },
      '6': { dayId: 'LEGS2' },
    },
    days: PPL_6D_DAYS,
  },
  {
    id: 'phul_4d',
    programId: 'phul-4day-v1',
    name: 'Power & Hypertrophy (4-Day)',
    shortLabel: 'PHUL 4d',
    frequencyLabel: '4 days/week',
    tagline: 'Power Hypertrophy Upper Lower — heavy strength early week, volume late week.',
    equipmentTags: ['Barbell', 'Dumbbells', 'Machines'],
    cadenceMask: [true, true, false, true, true, false, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'UP' },
      '2': { dayId: 'LP' },
      '3': { rest: true },
      '4': { dayId: 'UH' },
      '5': { dayId: 'LH' },
      '6': { rest: true },
    },
    days: PHUL_4D_DAYS,
  },
  {
    id: 'linear_5x5_3d',
    programId: 'linear-5x5-3day-v1',
    name: '5×5 Linear Strength',
    shortLabel: '5×5 3d',
    frequencyLabel: '3 days/week',
    tagline: 'Minimalist barbell strength foundation focused on progressive 5×5 overload.',
    equipmentTags: ['Barbell', 'Rack'],
    cadenceMask: [true, false, true, false, true, false, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'A5' },
      '2': { rest: true },
      '3': { dayId: 'B5' },
      '4': { rest: true },
      '5': { dayId: 'A5' },
      '6': { rest: true },
    },
    days: LINEAR_5X5_DAYS,
  },
  {
    id: 'custom',
    programId: 'custom-split-v1',
    name: 'Custom Split',
    shortLabel: 'Custom',
    frequencyLabel: 'Flexible',
    tagline: 'Start from a clean canvas and craft your exact weekly schedule and lifts.',
    equipmentTags: ['Custom'],
    cadenceMask: [true, false, false, false, false, false, false],
    weekSchedule: {
      '0': { rest: true },
      '1': { dayId: 'DAY1' },
      '2': { rest: true },
      '3': { rest: true },
      '4': { rest: true },
      '5': { rest: true },
      '6': { rest: true },
    },
    days: CUSTOM_STARTER_DAYS,
  },
] as const;

export function getSplitPresetSpec(presetId: SplitPresetId): SplitPresetSpec {
  return SPLIT_PRESETS.find((p) => p.id === presetId) ?? SPLIT_PRESETS[0]!;
}

export function detectSplitPresetId(program: TrainingProgram | null | undefined): SplitPresetId {
  if (!program) return 'fullbody_3d';
  const match = SPLIT_PRESETS.find((p) => p.programId === program.id);
  return match ? match.id : 'custom';
}

export function createProgramFromPreset(
  presetId: SplitPresetId,
  startDateKey: string | null = null,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const spec = getSplitPresetSpec(presetId);
  const daysCopy: ProgramDay[] = spec.days.map((d) => ({
    ...d,
    lifts: d.lifts.map((l) => ({ ...l })),
  }));
  const scheduleCopy: Record<string, { readonly rest?: boolean; readonly dayId?: string }> = {};
  for (const wd of WEEKDAY_LABELS) {
    const key = String(wd.day);
    scheduleCopy[key] = spec.weekSchedule[key] ? { ...spec.weekSchedule[key] } : { rest: true };
  }
  const base = {
    id: spec.programId,
    name: spec.name,
    version: 1,
    weekSchedule: scheduleCopy,
    days: daysCopy,
    block: {
      startDate: startDateKey,
      lengthWeeks: 8,
      deload: false,
    },
  };
  return {
    ...base,
    targets: deriveProgramTargets(base, customExercises),
  };
}

function finalizeProgramUpdate(
  program: TrainingProgram,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  return {
    ...program,
    targets: deriveProgramTargets(program, customExercises),
  };
}

export function addProgramDay(
  program: TrainingProgram,
  title?: string,
  customExercises: readonly ExerciseDefinition[] = []
): { readonly program: TrainingProgram; readonly newDayId: string } {
  const existingIds = new Set(program.days.map((d) => d.id));
  let counter = program.days.length + 1;
  let newDayId = `DAY${counter}`;
  while (existingIds.has(newDayId)) {
    counter += 1;
    newDayId = `DAY${counter}`;
  }
  const newDay: ProgramDay = {
    id: newDayId,
    title: title?.trim() || `Training Day ${program.days.length + 1}`,
    lifts: [],
  };
  return {
    newDayId,
    program: finalizeProgramUpdate(
      { ...program, days: [...program.days, newDay] },
      customExercises
    ),
  };
}

export function renameProgramDay(
  program: TrainingProgram,
  dayId: string,
  title: string
): TrainingProgram {
  const clean = title.trim();
  if (!clean) return program;
  return {
    ...program,
    days: program.days.map((d) => (d.id === dayId ? { ...d, title: clean } : d)),
  };
}

export function duplicateProgramDay(
  program: TrainingProgram,
  dayId: string,
  customExercises: readonly ExerciseDefinition[] = []
): { readonly program: TrainingProgram; readonly newDayId: string } | null {
  const sourceIdx = program.days.findIndex((d) => d.id === dayId);
  if (sourceIdx < 0) return null;
  const source = program.days[sourceIdx]!;
  const existingIds = new Set(program.days.map((d) => d.id));
  let counter = program.days.length + 1;
  let newDayId = `DAY${counter}`;
  while (existingIds.has(newDayId)) {
    counter += 1;
    newDayId = `DAY${counter}`;
  }
  const copy: ProgramDay = {
    id: newDayId,
    title: `${source.title} (Copy)`,
    lifts: source.lifts.map((l) => ({ ...l })),
  };
  const nextDays = [
    ...program.days.slice(0, sourceIdx + 1),
    copy,
    ...program.days.slice(sourceIdx + 1),
  ];
  return {
    newDayId,
    program: finalizeProgramUpdate({ ...program, days: nextDays }, customExercises),
  };
}

export function deleteProgramDay(
  program: TrainingProgram,
  dayId: string,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  if (program.days.length <= 1) return program;
  const nextDays = program.days.filter((d) => d.id !== dayId);
  if (nextDays.length === program.days.length) return program;
  const nextSchedule: Record<string, { readonly rest?: boolean; readonly dayId?: string }> = {};
  for (const wd of WEEKDAY_LABELS) {
    const key = String(wd.day);
    const slot = program.weekSchedule[key];
    if (slot && slot.dayId === dayId) {
      nextSchedule[key] = { rest: true };
    } else {
      nextSchedule[key] = slot ?? { rest: true };
    }
  }
  return finalizeProgramUpdate(
    { ...program, days: nextDays, weekSchedule: nextSchedule },
    customExercises
  );
}

export function reorderProgramDay(
  program: TrainingProgram,
  dayId: string,
  direction: -1 | 1
): TrainingProgram {
  const idx = program.days.findIndex((d) => d.id === dayId);
  if (idx < 0) return program;
  const target = idx + direction;
  if (target < 0 || target >= program.days.length) return program;
  const nextDays = [...program.days];
  const [moved] = nextDays.splice(idx, 1);
  nextDays.splice(target, 0, moved!);
  return { ...program, days: nextDays };
}

export function toggleDayWeekday(
  program: TrainingProgram,
  dayId: string,
  weekdayKey: string,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const currentSlot = program.weekSchedule[weekdayKey];
  const isAssignedToThisDay = Boolean(currentSlot && !currentSlot.rest && currentSlot.dayId === dayId);
  const nextSchedule = {
    ...program.weekSchedule,
    [weekdayKey]: isAssignedToThisDay ? { rest: true } : { dayId },
  };
  return finalizeProgramUpdate({ ...program, weekSchedule: nextSchedule }, customExercises);
}

export function addLiftToProgramDay(
  program: TrainingProgram,
  dayId: string,
  exerciseId: string,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const cat = getExerciseById(exerciseId, customExercises);
  const [repMinRaw, repMaxRaw] = (cat?.reps ?? '8-12').split('-').map((s) => Number.parseInt(s, 10));
  const repMin: number =
    typeof repMinRaw === 'number' && Number.isFinite(repMinRaw) && repMinRaw > 0 ? repMinRaw : 8;
  const repMax: number =
    typeof repMaxRaw === 'number' && Number.isFinite(repMaxRaw) && repMaxRaw >= repMin
      ? repMaxRaw
      : Math.max(repMin, 12);
  const newLift = {
    exerciseId: cat?.id ?? exerciseId,
    sets: Math.max(1, Math.min(10, cat?.sets ?? 3)),
    repMin,
    repMax,
    restSec: cat?.rest ?? 90,
    targetRir: 2,
    cue: cat?.cue,
  };
  const nextDays = program.days.map((d) =>
    d.id === dayId ? { ...d, lifts: [...d.lifts, newLift] } : d
  );
  return finalizeProgramUpdate({ ...program, days: nextDays }, customExercises);
}

export function removeLiftFromProgramDay(
  program: TrainingProgram,
  dayId: string,
  liftIndex: number,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const nextDays = program.days.map((d) =>
    d.id === dayId
      ? { ...d, lifts: d.lifts.filter((_, idx) => idx !== liftIndex) }
      : d
  );
  return finalizeProgramUpdate({ ...program, days: nextDays }, customExercises);
}

export function reorderLiftInProgramDay(
  program: TrainingProgram,
  dayId: string,
  liftIndex: number,
  direction: -1 | 1
): TrainingProgram {
  const nextDays = program.days.map((d) => {
    if (d.id !== dayId) return d;
    const target = liftIndex + direction;
    if (liftIndex < 0 || target < 0 || target >= d.lifts.length) return d;
    const nextLifts = [...d.lifts];
    const [moved] = nextLifts.splice(liftIndex, 1);
    nextLifts.splice(target, 0, moved!);
    return { ...d, lifts: nextLifts };
  });
  return { ...program, days: nextDays };
}

export function updateLiftInProgramDay(
  program: TrainingProgram,
  dayId: string,
  liftIndex: number,
  patch: {
    readonly sets?: number;
    readonly repMin?: number;
    readonly repMax?: number;
    readonly targetRir?: number | null;
    readonly restSec?: number;
  },
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram {
  const nextDays = program.days.map((d) => {
    if (d.id !== dayId) return d;
    return {
      ...d,
      lifts: d.lifts.map((l, idx) => {
        if (idx !== liftIndex) return l;
        const sets = patch.sets !== undefined ? Math.max(1, Math.min(10, Math.round(patch.sets))) : l.sets;
        const repMin = patch.repMin !== undefined ? Math.max(1, Math.min(30, Math.round(patch.repMin))) : l.repMin;
        const repMax =
          patch.repMax !== undefined
            ? Math.max(repMin, Math.min(30, Math.round(patch.repMax)))
            : Math.max(repMin, l.repMax);
        const restSec =
          patch.restSec !== undefined ? Math.max(30, Math.min(360, Math.round(patch.restSec))) : l.restSec;
        const targetRir =
          patch.targetRir !== undefined
            ? patch.targetRir === null
              ? null
              : Math.max(0, Math.min(4, Math.round(patch.targetRir)))
            : l.targetRir;
        return { ...l, sets, repMin, repMax, restSec, targetRir };
      }),
    };
  });
  return finalizeProgramUpdate({ ...program, days: nextDays }, customExercises);
}

