/**
 * HAKI Science-Backed, Philosophy-Preserving Weekly & Daily Split Auto-Balancer
 * 100% Pure TypeScript (Zero DOM / React / Browser APIs — RN-Portable)
 *
 * - Classifies the lifter's training philosophy (HIT/Low-Volume, Strength/Powerbuilding,
 *   High-Volume Hypertrophy, Minimalist 2-3 Day, or Balanced Moderate) from split structure
 *   and recent effort (with a safe zero-history fallback and explicit 1-tap override).
 * - Counts weekly effective sets with synergist weighting (1.0 primary / 0.5 secondary).
 * - Balances the full weekly split (`balanceWeeklySplit`) or today's single session in
 *   whole-week context (`balanceSingleSessionInWeeklyContext`) while respecting gym setup,
 *   recovery spacing, anchor compounds, and session duration caps.
 * - Includes `trimSessionDraftToDuration` for the Pre-Workout Preview "Trim Time" compressor.
 */

import { hasCompletedWorkingSets, isWorkingSet } from './analytics';
import { addDaysToDateKey } from './core/dateKey';
import {
  CANONICAL_MUSCLE_ORDER,
  EXERCISE_CATALOG,
  getExerciseById,
} from './exercises/catalog';
import {
  computeAnatomy14Recovery,
  getVolumeLandmarksForPreset,
  type VolumeLandmarkPreset,
} from './fatigue';
import { parseDateKeyParts } from './formatters';
import type {
  CanonicalMuscleId,
  EquipmentType,
  ExerciseDefinition,
  GymSetup,
  MuscleId,
  ProgramDay,
  ProgramLift,
  TrainingProgram,
  WorkoutRecord,
} from './types';

export type TrainingPhilosophyId =
  | 'hit_low_volume'
  | 'strength_powerbuilding'
  | 'high_volume_hypertrophy'
  | 'minimalist'
  | 'balanced_moderate';

export interface TrainingPhilosophyProfile {
  readonly style: TrainingPhilosophyId;
  readonly label: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly isOverridden: boolean;
  readonly usedZeroHistoryFallback: boolean;
  readonly trainingDaysPerWeek: number;
  readonly avgSetsPerExercise: number;
  readonly avgWeeklySetsPerTrainedMuscle: number;
  readonly avgRepMidpoint: number;
  readonly avgLoggedRir: number | null;
  readonly defaultSetsPerLift: number;
  readonly maxExercisesPerDay: number;
  readonly maxSetsPerSession: number;
  readonly targetVolumeMultiplier: number;
  readonly recoverySpacingHours: number;
  readonly preserveAnchorCompounds: boolean;
  readonly preferSwapsOverAdditions: boolean;
}

export type SplitChangeKind = 'added' | 'swapped' | 'sets_adjusted' | 'removed';

export interface SplitLiftChange {
  readonly id: string;
  readonly kind: SplitChangeKind;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly replacedExerciseId?: string;
  readonly replacedExerciseName?: string;
  readonly previousSets?: number;
  readonly nextSets: number;
  readonly targetMuscle: CanonicalMuscleId;
  readonly reason: string;
}

export interface SplitDayDiff {
  readonly dayId: string;
  readonly dayTitle: string;
  readonly enabled: boolean;
  readonly originalLifts: readonly ProgramLift[];
  readonly proposedLifts: readonly ProgramLift[];
  readonly changes: readonly SplitLiftChange[];
  readonly beforeDurationMinutes: number;
  readonly afterDurationMinutes: number;
}

export interface SplitBalanceProposal {
  readonly philosophy: TrainingPhilosophyProfile;
  readonly beforeVolume: Readonly<Record<CanonicalMuscleId, number>>;
  readonly afterVolume: Readonly<Record<CanonicalMuscleId, number>>;
  readonly summaryHeadline: string;
  readonly boostedMuscles: readonly {
    readonly muscle: CanonicalMuscleId;
    readonly before: number;
    readonly after: number;
  }[];
  readonly trimmedMuscles: readonly {
    readonly muscle: CanonicalMuscleId;
    readonly before: number;
    readonly after: number;
  }[];
  readonly dayDiffs: readonly SplitDayDiff[];
  readonly proposedProgram: TrainingProgram;
  readonly hasChanges: boolean;
}

export interface SessionDraftLift {
  readonly draftId: string;
  readonly exerciseId: string;
  readonly sets: number;
  readonly repMin: number;
  readonly repMax: number;
  readonly restSec: number;
  readonly targetRir?: number | null;
  readonly cue?: string;
  readonly increment?: number;
  readonly prefillWeightKg?: number | null;
  readonly rationale?: string | null;
  readonly changeKind?: SplitChangeKind | null;
}

export interface DailySessionBalanceResult {
  readonly philosophy: TrainingPhilosophyProfile;
  readonly adjustedLifts: readonly SessionDraftLift[];
  readonly changes: readonly SplitLiftChange[];
  readonly summary: string;
  readonly estimatedDurationMinutes: number;
  readonly hasChanges: boolean;
}

export interface TrimTimeResult {
  readonly lifts: readonly SessionDraftLift[];
  readonly estimatedDurationMinutes: number;
  readonly removedCount: number;
  readonly trimmedSetCount: number;
  readonly summary: string;
}

export const TRAINING_PHILOSOPHY_OPTIONS: readonly {
  readonly id: TrainingPhilosophyId;
  readonly label: string;
  readonly shortLabel: string;
}[] = [
  { id: 'hit_low_volume', label: 'Low Volume · High Effort', shortLabel: 'Low Volume' },
  { id: 'strength_powerbuilding', label: 'Strength & Powerbuilding', shortLabel: 'Strength' },
  { id: 'balanced_moderate', label: 'Balanced Hypertrophy', shortLabel: 'Balanced' },
  { id: 'high_volume_hypertrophy', label: 'High-Volume Hypertrophy', shortLabel: 'High Volume' },
  { id: 'minimalist', label: 'Minimalist (2–3 Days)', shortLabel: 'Minimalist' },
] as const;

const ANCHOR_COMPOUND_IDS = new Set<string>([
  'back_squat',
  'front_squat',
  'bench',
  'incline_bench',
  'deadlift',
  'rdl',
  'ohp',
  'barbell_row',
  'pendlay_row',
  'pull_ups',
  'chin_ups',
  'dips',
]);

const MUSCLE_LABELS: Readonly<Record<CanonicalMuscleId, string>> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  biceps: 'Biceps',
  triceps: 'Triceps',
  calves: 'Calves',
  core: 'Core',
};

const EQUIPMENT_BY_GYM_SETUP: Readonly<Record<GymSetup, readonly EquipmentType[]>> = {
  full_gym: ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'],
  barbell_db: ['barbell', 'dumbbell', 'bodyweight'],
  home_db: ['dumbbell', 'bodyweight'],
};

const PREFERRED_ADDITIONS_BY_MUSCLE: Readonly<Record<CanonicalMuscleId, readonly string[]>> = {
  chest: ['incline_db_press', 'pec_deck', 'high_to_low_cable_fly', 'flat_db_press', 'pushups'],
  back: ['cable_row', 'lat_pulldown', 'machine_row', 'db_row', 'pull_ups'],
  shoulders: ['face_pull', 'rear_delt_fly', 'cable_lateral', 'lateral_raise_db', 'db_rear_delt'],
  quads: ['leg_extension', 'hack_squat', 'leg_press', 'bulgarian_split_squat', 'walking_lunges'],
  hamstrings: ['leg_curl', 'rdl', 'db_rdl'],
  glutes: ['hip_thrust', 'bulgarian_split_squat', 'rdl', 'walking_lunges'],
  biceps: ['incline_db_curl', 'bayesian_cable_curl', 'hammer_curl', 'ez_bar_curl'],
  triceps: ['overhead_triceps_ext', 'rope_pushdown', 'overhead_db_ext', 'skull_crushers'],
  calves: ['calf_raise', 'seated_calf_raise', 'db_calf_raise'],
  core: ['cable_crunch', 'hanging_leg_raise', 'ab_wheel', 'plank'],
};

function isCanonicalMuscle(m: MuscleId | null | undefined): m is CanonicalMuscleId {
  return Boolean(m && m !== 'other');
}

function emptyVolumeMap(): Record<CanonicalMuscleId, number> {
  return {
    chest: 0,
    back: 0,
    shoulders: 0,
    quads: 0,
    hamstrings: 0,
    glutes: 0,
    biceps: 0,
    triceps: 0,
    calves: 0,
    core: 0,
  };
}

export function getAllowedEquipmentForGymSetup(gymSetup: GymSetup): readonly EquipmentType[] {
  return EQUIPMENT_BY_GYM_SETUP[gymSetup] ?? EQUIPMENT_BY_GYM_SETUP.full_gym;
}

/**
 * Estimates realistic session duration in minutes from lift sets, rest intervals, and transitions.
 */
export function estimateProgramDayDurationMinutes(
  lifts: readonly Pick<ProgramLift, 'sets' | 'restSec'>[],
): number {
  if (lifts.length === 0) return 0;
  let totalSec = 240; // 4 min warmup/setup baseline
  for (const lift of lifts) {
    const sets = Math.max(1, Math.round(lift.sets || 3));
    const rest = Math.max(30, Math.min(300, Math.round(lift.restSec || 90)));
    // ~42s active time per set + rest between sets + 90s station setup
    totalSec += sets * 42 + Math.max(0, sets - 1) * rest + 90;
  }
  return Math.max(10, Math.round(totalSec / 60));
}

/**
 * Computes synergist-weighted weekly sets (1.0 primary / 0.5 secondary) across a TrainingProgram.
 */
export function computeProgramWeightedWeeklySets(
  program: TrainingProgram | null,
  customExercises: readonly ExerciseDefinition[] = [],
): Record<CanonicalMuscleId, number> {
  const totals = emptyVolumeMap();
  if (!program || program.days.length === 0) return totals;

  const dayById = new Map<string, ProgramDay>();
  for (const d of program.days) dayById.set(d.id, d);

  const scheduledDays: ProgramDay[] = [];
  for (const slot of Object.values(program.weekSchedule ?? {})) {
    if (slot && !slot.rest && slot.dayId) {
      const found = dayById.get(slot.dayId);
      if (found) scheduledDays.push(found);
    }
  }
  const activeDays = scheduledDays.length > 0 ? scheduledDays : [...program.days];

  for (const day of activeDays) {
    for (const lift of day.lifts) {
      const sets = Math.max(0, Number.isFinite(lift.sets) ? lift.sets : 0);
      if (sets <= 0) continue;
      const def = getExerciseById(lift.exerciseId, customExercises);
      if (!def) continue;
      if (isCanonicalMuscle(def.primaryMuscle)) {
        totals[def.primaryMuscle] += sets;
      }
      if (isCanonicalMuscle(def.secondaryMuscle) && def.secondaryMuscle !== def.primaryMuscle) {
        totals[def.secondaryMuscle] += sets * 0.5;
      }
    }
  }

  for (const m of CANONICAL_MUSCLE_ORDER) {
    totals[m] = Math.round(totals[m] * 10) / 10;
  }
  return totals;
}

function buildPhilosophySpec(
  style: TrainingPhilosophyId,
  metrics: {
    readonly isOverridden: boolean;
    readonly usedZeroHistoryFallback: boolean;
    readonly trainingDaysPerWeek: number;
    readonly avgSetsPerExercise: number;
    readonly avgWeeklySetsPerTrainedMuscle: number;
    readonly avgRepMidpoint: number;
    readonly avgLoggedRir: number | null;
  },
): TrainingPhilosophyProfile {
  switch (style) {
    case 'hit_low_volume':
      return {
        style,
        label: 'Low Volume · High Effort',
        shortLabel: 'Low Volume',
        summary: 'Keeps 2 hard sets per lift, 72-hour recovery spacing, and focused swaps without adding extra volume.',
        ...metrics,
        defaultSetsPerLift: 2,
        maxExercisesPerDay: 6,
        maxSetsPerSession: 14,
        targetVolumeMultiplier: 0.62,
        recoverySpacingHours: 72,
        preserveAnchorCompounds: true,
        preferSwapsOverAdditions: true,
      };
    case 'strength_powerbuilding':
      return {
        style,
        label: 'Strength & Powerbuilding',
        shortLabel: 'Strength',
        summary: 'Keeps your main barbell lifts untouched and balances supporting accessories around them.',
        ...metrics,
        defaultSetsPerLift: 3,
        maxExercisesPerDay: 6,
        maxSetsPerSession: 20,
        targetVolumeMultiplier: 0.88,
        recoverySpacingHours: 48,
        preserveAnchorCompounds: true,
        preferSwapsOverAdditions: true,
      };
    case 'high_volume_hypertrophy':
      return {
        style,
        label: 'High-Volume Hypertrophy',
        shortLabel: 'High Volume',
        summary: 'Targets balanced muscle growth (10–14+ weekly sets) while trimming redundant overlap.',
        ...metrics,
        defaultSetsPerLift: 3,
        maxExercisesPerDay: 7,
        maxSetsPerSession: 24,
        targetVolumeMultiplier: 1.12,
        recoverySpacingHours: 48,
        preserveAnchorCompounds: false,
        preferSwapsOverAdditions: false,
      };
    case 'minimalist':
      return {
        style,
        label: 'Minimalist (2–3 Days)',
        shortLabel: 'Minimalist',
        summary: 'Favors high-ROI compound swaps and keeps sessions lean within a compact weekly schedule.',
        ...metrics,
        defaultSetsPerLift: 3,
        maxExercisesPerDay: 5,
        maxSetsPerSession: 16,
        targetVolumeMultiplier: 0.78,
        recoverySpacingHours: 48,
        preserveAnchorCompounds: true,
        preferSwapsOverAdditions: true,
      };
    default:
      return {
        style: 'balanced_moderate',
        label: 'Balanced Hypertrophy',
        shortLabel: 'Balanced',
        summary: 'Targets evidence-based MEV–MAV weekly landmarks with 48h recovery spacing and capped duration.',
        ...metrics,
        defaultSetsPerLift: 3,
        maxExercisesPerDay: 6,
        maxSetsPerSession: 20,
        targetVolumeMultiplier: 1.0,
        recoverySpacingHours: 48,
        preserveAnchorCompounds: false,
        preferSwapsOverAdditions: true,
      };
  }
}

/**
 * Classifies the user's training philosophy from their active split structure + recent logged effort.
 * Guardrail #2: Zero-history safe (0 logged workouts -> zero NaN, infers cleanly from active split template)
 * and supports explicit 1-tap `overrideStyle`.
 */
export function detectTrainingPhilosophy(params: {
  readonly program: TrainingProgram | null;
  readonly workouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly overrideStyle?: TrainingPhilosophyId | null;
}): TrainingPhilosophyProfile {
  const { program, workouts = [], customExercises = [], overrideStyle = null } = params;

  const scheduledSlots = Object.values(program?.weekSchedule ?? {}).filter(
    (slot) => slot && !slot.rest && slot.dayId,
  );
  const trainingDaysPerWeek =
    scheduledSlots.length > 0 ? scheduledSlots.length : (program?.days.length ?? 0);

  const allLifts: ProgramLift[] = [];
  for (const day of program?.days ?? []) {
    for (const lift of day.lifts) allLifts.push(lift);
  }

  const avgSetsPerExercise =
    allLifts.length > 0
      ? Math.round((allLifts.reduce((s, l) => s + Math.max(1, l.sets || 3), 0) / allLifts.length) * 10) / 10
      : 3;

  const avgRepMidpoint =
    allLifts.length > 0
      ? Math.round(
          (allLifts.reduce((s, l) => s + ((l.repMin || 8) + (l.repMax || 12)) / 2, 0) / allLifts.length) *
            10,
        ) / 10
      : 10;

  const avgRestSec =
    allLifts.length > 0
      ? allLifts.reduce((s, l) => s + Math.max(45, l.restSec || 90), 0) / allLifts.length
      : 90;

  const weeklyVol = computeProgramWeightedWeeklySets(program, customExercises);
  const trainedVols = CANONICAL_MUSCLE_ORDER.map((m) => weeklyVol[m]).filter((v) => v > 0);
  const avgWeeklySetsPerTrainedMuscle =
    trainedVols.length > 0
      ? Math.round((trainedVols.reduce((a, b) => a + b, 0) / trainedVols.length) * 10) / 10
      : 0;

  // Inspect recent logged working sets (last 12 sessions) when available
  const completedWorkouts = workouts.filter(hasCompletedWorkingSets).slice(0, 12);
  const usedZeroHistoryFallback = completedWorkouts.length === 0;
  let rirSum = 0;
  let rirCount = 0;
  let loggedRepSum = 0;
  let loggedRepCount = 0;

  for (const wk of completedWorkouts) {
    for (const ex of wk.exercises) {
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        if (typeof s.rir === 'number' && Number.isFinite(s.rir)) {
          rirSum += s.rir;
          rirCount += 1;
        }
        if (Number.isFinite(s.reps) && s.reps > 0) {
          loggedRepSum += s.reps;
          loggedRepCount += 1;
        }
      }
    }
  }

  const avgLoggedRir = rirCount > 0 ? Math.round((rirSum / rirCount) * 10) / 10 : null;
  const effectiveRepAvg =
    loggedRepCount >= 6 ? Math.round((loggedRepSum / loggedRepCount) * 10) / 10 : avgRepMidpoint;

  const metrics = {
    isOverridden: Boolean(overrideStyle),
    usedZeroHistoryFallback,
    trainingDaysPerWeek,
    avgSetsPerExercise,
    avgWeeklySetsPerTrainedMuscle,
    avgRepMidpoint: effectiveRepAvg,
    avgLoggedRir,
  };

  if (overrideStyle) {
    return buildPhilosophySpec(overrideStyle, metrics);
  }

  // Empty program guard
  if (!program || allLifts.length === 0) {
    return buildPhilosophySpec('balanced_moderate', metrics);
  }

  // 1. High-Intensity / Low-Volume (HIT / Heavy Duty / Top-Set + Back-Off)
  const isHitPattern =
    avgSetsPerExercise <= 2.3 ||
    (avgLoggedRir !== null && avgLoggedRir <= 0.8 && avgSetsPerExercise <= 2.6) ||
    (trainingDaysPerWeek >= 4 &&
      avgWeeklySetsPerTrainedMuscle > 0 &&
      avgWeeklySetsPerTrainedMuscle <= 7.0 &&
      (avgLoggedRir === null || avgLoggedRir <= 1.2));

  if (isHitPattern) {
    return buildPhilosophySpec('hit_low_volume', metrics);
  }

  // 2. Strength / Powerbuilding (heavy low-rep primary compounds + longer rests)
  const anchorLowRepCount = allLifts.filter(
    (l) => ANCHOR_COMPOUND_IDS.has(l.exerciseId) && l.repMax <= 7,
  ).length;
  if (anchorLowRepCount >= 2 || (effectiveRepAvg <= 6.8 && avgRestSec >= 135)) {
    return buildPhilosophySpec('strength_powerbuilding', metrics);
  }

  // 3. High-Volume Hypertrophy / Bodybuilding
  if (
    avgWeeklySetsPerTrainedMuscle >= 13.0 ||
    (avgSetsPerExercise >= 3.6 && effectiveRepAvg >= 8.5)
  ) {
    return buildPhilosophySpec('high_volume_hypertrophy', metrics);
  }

  // 4. Minimalist / Time-Capped (2-3 training days/week or compact 3-4 lift sessions)
  const avgLiftsPerDay = program.days.length > 0 ? allLifts.length / program.days.length : 0;
  if (trainingDaysPerWeek > 0 && trainingDaysPerWeek <= 3 && avgLiftsPerDay <= 4.5) {
    return buildPhilosophySpec('minimalist', metrics);
  }

  return buildPhilosophySpec('balanced_moderate', metrics);
}

function pickCandidateExercise(params: {
  readonly muscle: CanonicalMuscleId;
  readonly allowedEquipment: readonly EquipmentType[];
  readonly excludeIds: ReadonlySet<string>;
  readonly customExercises: readonly ExerciseDefinition[];
}): ExerciseDefinition | null {
  const { muscle, allowedEquipment, excludeIds, customExercises } = params;
  const preferred = PREFERRED_ADDITIONS_BY_MUSCLE[muscle] ?? [];
  for (const id of preferred) {
    if (excludeIds.has(id)) continue;
    const def = getExerciseById(id, customExercises);
    if (def && allowedEquipment.includes(def.equipment)) {
      return def;
    }
  }
  for (const def of [...EXERCISE_CATALOG, ...customExercises]) {
    if (excludeIds.has(def.id)) continue;
    if (def.primaryMuscle !== muscle) continue;
    if (!allowedEquipment.includes(def.equipment)) continue;
    return def;
  }
  return null;
}

function dayMuscleAffinityScore(
  day: ProgramDay,
  targetMuscle: CanonicalMuscleId,
  customExercises: readonly ExerciseDefinition[],
): number {
  const title = day.title.toLowerCase();
  const isLowerTarget =
    targetMuscle === 'quads' ||
    targetMuscle === 'hamstrings' ||
    targetMuscle === 'glutes' ||
    targetMuscle === 'calves';
  const isPushTarget =
    targetMuscle === 'chest' || targetMuscle === 'triceps' || targetMuscle === 'shoulders';
  const isPullTarget = targetMuscle === 'back' || targetMuscle === 'biceps';

  let score = 0;
  if (title.includes('full')) score += 4;
  if (isLowerTarget && (title.includes('leg') || title.includes('lower'))) score += 8;
  if (!isLowerTarget && (title.includes('upper') || title.includes('push') || title.includes('pull'))) score += 4;
  if (isPushTarget && title.includes('push')) score += 7;
  if (isPullTarget && title.includes('pull')) score += 7;
  if (targetMuscle === 'shoulders' && (title.includes('pull') || title.includes('upper'))) score += 3;
  if (targetMuscle === 'core') score += 3;

  // Check existing exercises on this day
  let lowerCount = 0;
  let upperCount = 0;
  for (const l of day.lifts) {
    const def = getExerciseById(l.exerciseId, customExercises);
    if (!def) continue;
    if (def.primaryMuscle === targetMuscle) score += 2;
    if (['quads', 'hamstrings', 'glutes', 'calves'].includes(def.primaryMuscle)) lowerCount += 1;
    else upperCount += 1;
  }

  // Avoid putting lower-body lifts on a pure upper day (unless full body)
  if (isLowerTarget && upperCount >= 3 && lowerCount === 0 && !title.includes('full')) score -= 6;
  if (!isLowerTarget && targetMuscle !== 'core' && lowerCount >= 3 && upperCount === 0 && !title.includes('full')) {
    score -= 6;
  }

  // Prefer days with fewer current lifts to prevent session bloat
  score -= day.lifts.length * 0.7;
  return score;
}

function getRepRangeForExercise(
  def: ExerciseDefinition,
  philosophy: TrainingPhilosophyProfile,
): { repMin: number; repMax: number; restSec: number } {
  const match = /^(\d+)\s*[-–]\s*(\d+)/.exec(def.reps);
  const baseMin = match ? Number(match[1]) : 8;
  const baseMax = match ? Number(match[2]) : 12;
  if (philosophy.style === 'hit_low_volume') {
    return {
      repMin: Math.max(6, Math.min(10, baseMin)),
      repMax: Math.max(8, Math.min(12, baseMax)),
      restSec: Math.max(90, def.rest || 90),
    };
  }
  if (philosophy.style === 'high_volume_hypertrophy') {
    return {
      repMin: Math.max(8, baseMin),
      repMax: Math.max(12, baseMax),
      restSec: Math.min(120, def.rest || 90),
    };
  }
  return { repMin: baseMin, repMax: baseMax, restSec: def.rest || 90 };
}

/**
 * Rebuilds a full TrainingProgram and afterVolume map from edited/toggled DayDiffs in the UI.
 */
export function materializeSplitBalanceProposal(
  originalProgram: TrainingProgram,
  dayDiffs: readonly SplitDayDiff[],
  customExercises: readonly ExerciseDefinition[] = [],
): {
  readonly proposedProgram: TrainingProgram;
  readonly afterVolume: Readonly<Record<CanonicalMuscleId, number>>;
} {
  const diffByDayId = new Map<string, SplitDayDiff>();
  for (const d of dayDiffs) diffByDayId.set(d.dayId, d);

  const nextDays: ProgramDay[] = originalProgram.days.map((day) => {
    const diff = diffByDayId.get(day.id);
    if (!diff || !diff.enabled) return day;
    return {
      ...day,
      lifts: diff.proposedLifts,
    };
  });

  const proposedProgram: TrainingProgram = {
    ...originalProgram,
    days: nextDays,
  };
  const afterVolume = computeProgramWeightedWeeklySets(proposedProgram, customExercises);
  return { proposedProgram, afterVolume };
}

export interface PhilosophyMuscleBand {
  readonly muscle: CanonicalMuscleId;
  readonly sets: number;
  readonly minTarget: number;
  readonly maxTarget: number;
  readonly status: 'low' | 'optimal' | 'high';
}

export interface PhilosophySplitCoverage {
  readonly philosophy: TrainingPhilosophyProfile;
  readonly score: number;
  readonly totalGroups: number;
  readonly muscles: readonly PhilosophyMuscleBand[];
  readonly lowMuscles: readonly CanonicalMuscleId[];
  readonly highMuscles: readonly CanonicalMuscleId[];
  readonly coachingTip: string;
}

/**
 * Shared single-source-of-truth weekly set target band calibrated to the user's detected
 * (or overridden) training philosophy. Used identically by Split Balance and Balance My Split.
 */
export function getPhilosophyTargetBandForMuscle(
  muscle: CanonicalMuscleId,
  philosophy: TrainingPhilosophyProfile,
  volumeLandmarkPreset: VolumeLandmarkPreset = 'intermediate',
): { readonly minTarget: number; readonly maxTarget: number } {
  const landmarks = getVolumeLandmarksForPreset(volumeLandmarkPreset);
  const base = landmarks[muscle];
  const mult = philosophy.targetVolumeMultiplier;
  const minFloor = philosophy.style === 'hit_low_volume' ? 2 : philosophy.style === 'minimalist' ? 4 : 6;
  const minTarget = Math.max(minFloor, Math.round(base.mev * mult));
  const maxTarget = Math.max(minTarget + 4, Math.round(base.mrv * Math.min(1.05, mult + 0.08)));
  return { minTarget, maxTarget };
}

/**
 * Computes the Split Balance coverage score (0..10), per-muscle status, and philosophy-aligned
 * coaching tip using the exact same target bands as `balanceWeeklySplit`.
 */
export function computePhilosophySplitCoverage(params: {
  readonly program: TrainingProgram | null;
  readonly workouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly volumeLandmarkPreset?: VolumeLandmarkPreset;
  readonly overrideStyle?: TrainingPhilosophyId | null;
}): PhilosophySplitCoverage {
  const {
    program,
    workouts = [],
    customExercises = [],
    volumeLandmarkPreset = 'intermediate',
    overrideStyle = null,
  } = params;
  const philosophy = detectTrainingPhilosophy({
    program,
    workouts,
    customExercises,
    overrideStyle,
  });
  const weekly = computeProgramWeightedWeeklySets(program, customExercises);
  const muscles: PhilosophyMuscleBand[] = [];
  const lowMuscles: CanonicalMuscleId[] = [];
  const highMuscles: CanonicalMuscleId[] = [];
  let inRange = 0;

  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const sets = weekly[muscle] ?? 0;
    const { minTarget, maxTarget } = getPhilosophyTargetBandForMuscle(
      muscle,
      philosophy,
      volumeLandmarkPreset,
    );
    const status: 'low' | 'optimal' | 'high' =
      sets < minTarget ? 'low' : sets > maxTarget ? 'high' : 'optimal';
    if (status === 'optimal') inRange += 1;
    else if (status === 'low') lowMuscles.push(muscle);
    else highMuscles.push(muscle);
    muscles.push({ muscle, sets, minTarget, maxTarget, status });
  }

  let coachingTip = `All 10 muscle groups sit inside your ${philosophy.shortLabel} weekly targets.`;
  if (lowMuscles.length > 0) {
    const m = lowMuscles[0]!;
    const band = muscles.find((b) => b.muscle === m)!;
    coachingTip = `${MUSCLE_LABELS[m]} is at ${band.sets}\u00A0sets/wk (target ${band.minTarget}–${band.maxTarget} for ${philosophy.shortLabel}).`;
  } else if (highMuscles.length > 0) {
    const m = highMuscles[0]!;
    const band = muscles.find((b) => b.muscle === m)!;
    coachingTip = `${MUSCLE_LABELS[m]} is high at ${band.sets}\u00A0sets/wk (ceiling ${band.maxTarget} for ${philosophy.shortLabel}).`;
  }

  return {
    philosophy,
    score: inRange,
    totalGroups: CANONICAL_MUSCLE_ORDER.length,
    muscles,
    lowMuscles,
    highMuscles,
    coachingTip,
  };
}

/**
 * 1-Tap Philosophy-Preserving Full Weekly Split Auto-Balancer (`Programs -> Split Balance`).
 */
export function balanceWeeklySplit(params: {
  readonly program: TrainingProgram | null;
  readonly workouts?: readonly WorkoutRecord[];
  readonly gymSetup?: GymSetup;
  readonly volumeLandmarkPreset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly overrideStyle?: TrainingPhilosophyId | null;
}): SplitBalanceProposal | null {
  const {
    program,
    workouts = [],
    gymSetup = 'full_gym',
    volumeLandmarkPreset = 'intermediate',
    customExercises = [],
    overrideStyle = null,
  } = params;

  if (!program || program.days.length === 0) return null;

  const philosophy = detectTrainingPhilosophy({
    program,
    workouts,
    customExercises,
    overrideStyle,
  });

  const allowedEquipment = getAllowedEquipmentForGymSetup(gymSetup);
  const landmarks = getVolumeLandmarksForPreset(volumeLandmarkPreset);
  const beforeVolume = computeProgramWeightedWeeklySets(program, customExercises);

  // Clone mutable working copy of days + changes
  const workingDays: {
    dayId: string;
    dayTitle: string;
    originalLifts: readonly ProgramLift[];
    lifts: ProgramLift[];
    changes: SplitLiftChange[];
  }[] = program.days.map((d) => ({
    dayId: d.id,
    dayTitle: d.title,
    originalLifts: d.lifts,
    lifts: d.lifts.map((l) => ({ ...l })),
    changes: [],
  }));

  const countOccurrences = (dayId: string): number => {
    const slots = Object.values(program.weekSchedule ?? {}).filter(
      (s) => s && !s.rest && s.dayId === dayId,
    ).length;
    return Math.max(1, slots);
  };

  const currentVolume = (): Record<CanonicalMuscleId, number> =>
    computeProgramWeightedWeeklySets(
      {
        ...program,
        days: workingDays.map((d) => ({ id: d.dayId, title: d.dayTitle, lifts: d.lifts })),
      },
      customExercises,
    );

  // Compute philosophy-calibrated target bands per muscle (shared with Split Balance view)
  const getTargetBand = (muscle: CanonicalMuscleId) =>
    getPhilosophyTargetBandForMuscle(muscle, philosophy, volumeLandmarkPreset);

  let changeSeq = 1;

  // Step A: Trim redundant over-MRV muscles first (preserving anchor compounds when philosophy requires)
  let vol = currentVolume();
  for (const muscle of CANONICAL_MUSCLE_ORDER) {
    const { maxTarget } = getTargetBand(muscle);
    if (vol[muscle] <= maxTarget) continue;

    for (const day of workingDays) {
      if (vol[muscle] <= maxTarget) break;
      for (let idx = day.lifts.length - 1; idx >= 0; idx -= 1) {
        if (vol[muscle] <= maxTarget) break;
        const lift = day.lifts[idx]!;
        const def = getExerciseById(lift.exerciseId, customExercises);
        if (!def || def.primaryMuscle !== muscle) continue;
        if (philosophy.preserveAnchorCompounds && ANCHOR_COMPOUND_IDS.has(lift.exerciseId)) continue;
        if (lift.sets <= 2) continue;

        const prevSets = lift.sets;
        const nextSets = Math.max(2, lift.sets - 1);
        day.lifts[idx] = { ...lift, sets: nextSets };
        day.changes.push({
          id: `chg_${changeSeq++}`,
          kind: 'sets_adjusted',
          exerciseId: lift.exerciseId,
          exerciseName: def.name,
          previousSets: prevSets,
          nextSets,
          targetMuscle: muscle,
          reason: `Trimmed ${MUSCLE_LABELS[muscle]} overlap (${vol[muscle]} sets/wk exceeded your ${philosophy.shortLabel} ceiling)`,
        });
        vol = currentVolume();
      }
    }
  }

  // Step B: Boost lagging muscles (sorted by largest deficit below philosophy-calibrated MEV)
  const deficits = CANONICAL_MUSCLE_ORDER.map((muscle) => {
    const { minTarget } = getTargetBand(muscle);
    return { muscle, minTarget, deficit: minTarget - vol[muscle] };
  })
    .filter((d) => d.deficit >= 1.5)
    .sort((a, b) => b.deficit - a.deficit);

  for (const item of deficits.slice(0, 4)) {
    vol = currentVolume();
    if (vol[item.muscle] >= item.minTarget) continue;

    // Pick best-matching day for this muscle
    const rankedDays = [...workingDays].sort(
      (a, b) =>
        dayMuscleAffinityScore({ id: b.dayId, title: b.dayTitle, lifts: b.lifts }, item.muscle, customExercises) -
        dayMuscleAffinityScore({ id: a.dayId, title: a.dayTitle, lifts: a.lifts }, item.muscle, customExercises),
    );
    const targetDay = rankedDays[0];
    if (!targetDay) continue;

    // Check if an existing lift on this day already targets this muscle -> bump sets if within philosophy cap
    const existingIdx = targetDay.lifts.findIndex((l) => {
      const def = getExerciseById(l.exerciseId, customExercises);
      return def?.primaryMuscle === item.muscle;
    });

    const daySetTotal = targetDay.lifts.reduce((sum, l) => sum + l.sets, 0);
    const occ = countOccurrences(targetDay.dayId);
    const neededPerOcc = Math.max(1, Math.ceil((item.minTarget - vol[item.muscle]) / occ));

    if (
      existingIdx >= 0 &&
      philosophy.style !== 'hit_low_volume' &&
      targetDay.lifts[existingIdx]!.sets < 4 &&
      daySetTotal + 1 <= philosophy.maxSetsPerSession
    ) {
      const lift = targetDay.lifts[existingIdx]!;
      const def = getExerciseById(lift.exerciseId, customExercises);
      const prevSets = lift.sets;
      const nextSets = Math.min(4, prevSets + Math.min(2, neededPerOcc));
      targetDay.lifts[existingIdx] = { ...lift, sets: nextSets };
      targetDay.changes.push({
        id: `chg_${changeSeq++}`,
        kind: 'sets_adjusted',
        exerciseId: lift.exerciseId,
        exerciseName: def?.name ?? lift.exerciseId,
        previousSets: prevSets,
        nextSets,
        targetMuscle: item.muscle,
        reason: `Added ${nextSets - prevSets} set${nextSets - prevSets === 1 ? '' : 's'} to bring ${MUSCLE_LABELS[item.muscle]} to weekly target`,
      });
      continue;
    }

    // Otherwise find a fresh equipment-compatible candidate lift
    const existingIds = new Set(targetDay.lifts.map((l) => l.exerciseId));
    const candidate = pickCandidateExercise({
      muscle: item.muscle,
      allowedEquipment,
      excludeIds: existingIds,
      customExercises,
    });
    if (!candidate) continue;

    const addSets =
      philosophy.style === 'hit_low_volume'
        ? 2
        : Math.max(2, Math.min(philosophy.defaultSetsPerLift, neededPerOcc));
    const repSpec = getRepRangeForExercise(candidate, philosophy);

    // Prefer a smart swap when the day is already full or has a redundant non-anchor muscle movement
    const redundantIdx = targetDay.lifts.findIndex((l) => {
      if (philosophy.preserveAnchorCompounds && ANCHOR_COMPOUND_IDS.has(l.exerciseId)) return false;
      const def = getExerciseById(l.exerciseId, customExercises);
      if (!def || !isCanonicalMuscle(def.primaryMuscle)) return false;
      const sameMuscleCount = targetDay.lifts.filter((other) => {
        const od = getExerciseById(other.exerciseId, customExercises);
        return od?.primaryMuscle === def.primaryMuscle;
      }).length;
      return sameMuscleCount >= 2 && vol[def.primaryMuscle] >= getTargetBand(def.primaryMuscle).minTarget + 2;
    });

    if (
      redundantIdx >= 0 &&
      (philosophy.preferSwapsOverAdditions ||
        targetDay.lifts.length >= philosophy.maxExercisesPerDay ||
        daySetTotal + addSets > philosophy.maxSetsPerSession)
    ) {
      const replaced = targetDay.lifts[redundantIdx]!;
      const replacedDef = getExerciseById(replaced.exerciseId, customExercises);
      targetDay.lifts[redundantIdx] = {
        exerciseId: candidate.id,
        sets: addSets,
        repMin: repSpec.repMin,
        repMax: repSpec.repMax,
        restSec: repSpec.restSec,
        cue: candidate.cue,
      };
      targetDay.changes.push({
        id: `chg_${changeSeq++}`,
        kind: 'swapped',
        exerciseId: candidate.id,
        exerciseName: candidate.name,
        replacedExerciseId: replaced.exerciseId,
        replacedExerciseName: replacedDef?.name ?? replaced.exerciseId,
        nextSets: addSets,
        targetMuscle: item.muscle,
        reason: `Swapped redundant ${replacedDef?.name ?? 'lift'} for ${candidate.name} to bring ${MUSCLE_LABELS[item.muscle]} to target without adding session time`,
      });
    } else if (
      targetDay.lifts.length < philosophy.maxExercisesPerDay &&
      daySetTotal + addSets <= philosophy.maxSetsPerSession
    ) {
      targetDay.lifts.push({
        exerciseId: candidate.id,
        sets: addSets,
        repMin: repSpec.repMin,
        repMax: repSpec.repMax,
        restSec: repSpec.restSec,
        cue: candidate.cue,
      });
      targetDay.changes.push({
        id: `chg_${changeSeq++}`,
        kind: 'added',
        exerciseId: candidate.id,
        exerciseName: candidate.name,
        nextSets: addSets,
        targetMuscle: item.muscle,
        reason: `Added ${addSets} sets to bring ${MUSCLE_LABELS[item.muscle]} to your ${philosophy.shortLabel} target`,
      });
    }
  }

  const dayDiffs: SplitDayDiff[] = workingDays.map((d) => ({
    dayId: d.dayId,
    dayTitle: d.dayTitle,
    enabled: true,
    originalLifts: d.originalLifts,
    proposedLifts: d.lifts,
    changes: d.changes,
    beforeDurationMinutes: estimateProgramDayDurationMinutes(d.originalLifts),
    afterDurationMinutes: estimateProgramDayDurationMinutes(d.lifts),
  }));

  const { proposedProgram, afterVolume } = materializeSplitBalanceProposal(
    program,
    dayDiffs,
    customExercises,
  );

  const boostedMuscles: { muscle: CanonicalMuscleId; before: number; after: number }[] = [];
  const trimmedMuscles: { muscle: CanonicalMuscleId; before: number; after: number }[] = [];

  for (const m of CANONICAL_MUSCLE_ORDER) {
    if (afterVolume[m] > beforeVolume[m] + 0.4) {
      boostedMuscles.push({ muscle: m, before: beforeVolume[m], after: afterVolume[m] });
    } else if (afterVolume[m] < beforeVolume[m] - 0.4) {
      trimmedMuscles.push({ muscle: m, before: beforeVolume[m], after: afterVolume[m] });
    }
  }

  const hasChanges = dayDiffs.some((d) => d.changes.length > 0);
  const parts: string[] = [];
  if (boostedMuscles.length > 0) {
    parts.push(
      `Boosted ${boostedMuscles
        .slice(0, 3)
        .map((b) => `${MUSCLE_LABELS[b.muscle]} ${b.before}→${b.after} sets`)
        .join(', ')}`,
    );
  }
  if (trimmedMuscles.length > 0) {
    parts.push(
      `Trimmed ${trimmedMuscles
        .slice(0, 2)
        .map((t) => `${MUSCLE_LABELS[t.muscle]} ${t.before}→${t.after} sets`)
        .join(', ')}`,
    );
  }
  const summaryHeadline =
    parts.length > 0
      ? parts.join(' · ')
      : `Your weekly split is already well balanced for your ${philosophy.label} style.`;

  return {
    philosophy,
    beforeVolume,
    afterVolume,
    summaryHeadline,
    boostedMuscles,
    trimmedMuscles,
    dayDiffs,
    proposedProgram,
    hasChanges,
  };
}

/**
 * Whole-Week-Aware Daily Session Balancer (`Pre-Workout Session Preview -> Balance Today's Session`).
 * Audits:
 *  (a) Workouts already completed earlier this week (Mon -> today),
 *  (b) Today's current editable draft exercises,
 *  (c) Remaining planned sessions later this week (tomorrow -> Sun), and
 *  (d) Live 14-region muscular recovery (<= 72h) so upcoming heavy days (e.g. Leg Day) are never sabotaged.
 */
export function balanceSingleSessionInWeeklyContext(params: {
  readonly draftLifts: readonly SessionDraftLift[];
  readonly todayDateKey: string;
  readonly nowMs: number;
  readonly program: TrainingProgram | null;
  readonly workouts: readonly WorkoutRecord[];
  readonly gymSetup?: GymSetup;
  readonly volumeLandmarkPreset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly overrideStyle?: TrainingPhilosophyId | null;
}): DailySessionBalanceResult {
  const {
    draftLifts,
    todayDateKey,
    nowMs,
    program,
    workouts,
    gymSetup = 'full_gym',
    volumeLandmarkPreset = 'intermediate',
    customExercises = [],
    overrideStyle = null,
  } = params;

  const philosophy = detectTrainingPhilosophy({
    program,
    workouts,
    customExercises,
    overrideStyle,
  });

  if (draftLifts.length === 0) {
    return {
      philosophy,
      adjustedLifts: [],
      changes: [],
      summary: 'Add at least one exercise to balance today’s session.',
      estimatedDurationMinutes: 0,
      hasChanges: false,
    };
  }

  const allowedEquipment = getAllowedEquipmentForGymSetup(gymSetup);
  const landmarks = getVolumeLandmarksForPreset(volumeLandmarkPreset);
  const recovery = computeAnatomy14Recovery({ workouts, nowMs, customExercises });

  // Determine Monday..Sunday boundaries around todayDateKey
  const parts = parseDateKeyParts(todayDateKey);
  const todayDate = parts
    ? new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0, 0)
    : new Date(nowMs);
  const jsWeekday = todayDate.getDay(); // 0=Sun, 1=Mon..6=Sat
  const daysSinceMonday = jsWeekday === 0 ? 6 : jsWeekday - 1;
  const mondayKey = addDaysToDateKey(todayDateKey, -daysSinceMonday);

  // 1. Tally completed sets earlier this week (Mon -> yesterday/today)
  const projectedWeekly = emptyVolumeMap();
  const addDefSets = (def: ExerciseDefinition | null, sets: number) => {
    if (!def || sets <= 0) return;
    if (isCanonicalMuscle(def.primaryMuscle)) projectedWeekly[def.primaryMuscle] += sets;
    if (isCanonicalMuscle(def.secondaryMuscle) && def.secondaryMuscle !== def.primaryMuscle) {
      projectedWeekly[def.secondaryMuscle] += sets * 0.5;
    }
  };

  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w)) continue;
    if (w.dateKey < mondayKey || w.dateKey > todayDateKey) continue;
    for (const ex of w.exercises) {
      const workingCount = ex.sets.filter(isWorkingSet).length;
      if (workingCount <= 0) continue;
      addDefSets(getExerciseById(ex.exerciseId || ex.name, customExercises), workingCount);
    }
  }

  // 2. Tally today's current draft
  for (const lift of draftLifts) {
    addDefSets(getExerciseById(lift.exerciseId, customExercises), lift.sets);
  }

  // 3. Tally remaining planned days later this week (tomorrow -> Sun) AND mark upcoming heavy muscles
  const upcomingHeavyMuscles = new Set<CanonicalMuscleId>();
  if (program) {
    const dayById = new Map<string, ProgramDay>();
    for (const d of program.days) dayById.set(d.id, d);

    const remainingDaysCount = 6 - daysSinceMonday;
    for (let offset = 1; offset <= remainingDaysCount; offset += 1) {
      const futureWeekday = (jsWeekday + offset) % 7;
      const slot = program.weekSchedule?.[String(futureWeekday)];
      if (!slot || slot.rest || !slot.dayId) continue;
      const futureDay = dayById.get(slot.dayId);
      if (!futureDay) continue;
      for (const lift of futureDay.lifts) {
        const def = getExerciseById(lift.exerciseId, customExercises);
        addDefSets(def, lift.sets);
        // Protect muscles scheduled in the next 48 hours (offset <= 2)
        if (offset <= 2 && def && isCanonicalMuscle(def.primaryMuscle)) {
          upcomingHeavyMuscles.add(def.primaryMuscle);
        }
      }
    }
  }

  // Check fatigued muscles from live 14-region recovery (< 65% fresh)
  const fatiguedMuscles = new Set<CanonicalMuscleId>();
  for (const region of Object.values(recovery)) {
    if (region.freshnessPct < 65) {
      fatiguedMuscles.add(region.canonicalMuscle);
    }
  }

  // Rank true weekly deficits that are BOTH fresh today AND not scheduled heavily tomorrow/next day
  const candidateDeficits = CANONICAL_MUSCLE_ORDER.map((muscle) => {
    const minTarget = Math.max(
      philosophy.style === 'hit_low_volume' ? 4 : 6,
      Math.round(landmarks[muscle].mev * philosophy.targetVolumeMultiplier),
    );
    return {
      muscle,
      minTarget,
      projected: Math.round(projectedWeekly[muscle] * 10) / 10,
      deficit: minTarget - projectedWeekly[muscle],
    };
  })
    .filter(
      (d) =>
        d.deficit >= 1.5 &&
        !upcomingHeavyMuscles.has(d.muscle) &&
        !fatiguedMuscles.has(d.muscle),
    )
    .sort((a, b) => b.deficit - a.deficit);

  const nextLifts: SessionDraftLift[] = draftLifts.map((l) => ({
    ...l,
    rationale: null,
    changeKind: null,
  }));
  const changes: SplitLiftChange[] = [];

  if (candidateDeficits.length === 0) {
    return {
      philosophy,
      adjustedLifts: nextLifts,
      changes: [],
      summary: `Today’s session already fits cleanly inside your ${philosophy.label} week with recovery protected.`,
      estimatedDurationMinutes: estimateProgramDayDurationMinutes(nextLifts),
      hasChanges: false,
    };
  }

  // Apply up to 2 surgical, time-capped tweaks
  let seq = 1;
  for (const deficit of candidateDeficits.slice(0, 2)) {
    const existingIds = new Set(nextLifts.map((l) => l.exerciseId));
    const candidate = pickCandidateExercise({
      muscle: deficit.muscle,
      allowedEquipment,
      excludeIds: existingIds,
      customExercises,
    });
    if (!candidate) continue;

    const addSets = philosophy.style === 'hit_low_volume' ? 2 : 3;
    const repSpec = getRepRangeForExercise(candidate, philosophy);

    // Look for a redundant non-anchor exercise in today's draft whose muscle is already well covered this week
    const redundantIdx = nextLifts.findIndex((l) => {
      if (l.changeKind) return false;
      if (philosophy.preserveAnchorCompounds && ANCHOR_COMPOUND_IDS.has(l.exerciseId)) return false;
      const def = getExerciseById(l.exerciseId, customExercises);
      if (!def || !isCanonicalMuscle(def.primaryMuscle)) return false;
      const sameInDraft = nextLifts.filter((o) => {
        const od = getExerciseById(o.exerciseId, customExercises);
        return od?.primaryMuscle === def.primaryMuscle;
      }).length;
      const muscleMin = Math.round(landmarks[def.primaryMuscle].mev * philosophy.targetVolumeMultiplier);
      return sameInDraft >= 2 && projectedWeekly[def.primaryMuscle] >= muscleMin + 2;
    });

    const currentSets = nextLifts.reduce((s, l) => s + l.sets, 0);

    if (
      redundantIdx >= 0 &&
      (philosophy.preferSwapsOverAdditions ||
        nextLifts.length >= philosophy.maxExercisesPerDay ||
        currentSets + addSets > philosophy.maxSetsPerSession)
    ) {
      const prev = nextLifts[redundantIdx]!;
      const prevDef = getExerciseById(prev.exerciseId, customExercises);
      const rationale = `Swapped redundant ${prevDef?.name ?? 'lift'} to bring ${MUSCLE_LABELS[deficit.muscle]} to weekly target`;
      nextLifts[redundantIdx] = {
        ...prev,
        exerciseId: candidate.id,
        sets: addSets,
        repMin: repSpec.repMin,
        repMax: repSpec.repMax,
        restSec: repSpec.restSec,
        cue: candidate.cue,
        rationale,
        changeKind: 'swapped',
      };
      changes.push({
        id: `day_chg_${seq++}`,
        kind: 'swapped',
        exerciseId: candidate.id,
        exerciseName: candidate.name,
        replacedExerciseId: prev.exerciseId,
        replacedExerciseName: prevDef?.name ?? prev.exerciseId,
        nextSets: addSets,
        targetMuscle: deficit.muscle,
        reason: rationale,
      });
    } else if (
      nextLifts.length < philosophy.maxExercisesPerDay + 1 &&
      currentSets + addSets <= philosophy.maxSetsPerSession + 3
    ) {
      const rationale = `Added ${addSets} sets to cover your weekly ${MUSCLE_LABELS[deficit.muscle]} target`;
      nextLifts.push({
        draftId: `bal_${candidate.id}_${seq}`,
        exerciseId: candidate.id,
        sets: addSets,
        repMin: repSpec.repMin,
        repMax: repSpec.repMax,
        restSec: repSpec.restSec,
        cue: candidate.cue,
        rationale,
        changeKind: 'added',
      });
      changes.push({
        id: `day_chg_${seq++}`,
        kind: 'added',
        exerciseId: candidate.id,
        exerciseName: candidate.name,
        nextSets: addSets,
        targetMuscle: deficit.muscle,
        reason: rationale,
      });
    }
  }

  const summary =
    changes.length > 0
      ? `Adjusted ${changes.length} lift${changes.length === 1 ? '' : 's'} for your ${philosophy.shortLabel} week while keeping upcoming days fresh.`
      : `Today’s session already fits cleanly inside your ${philosophy.label} week.`;

  return {
    philosophy,
    adjustedLifts: nextLifts,
    changes,
    summary,
    estimatedDurationMinutes: estimateProgramDayDurationMinutes(nextLifts),
    hasChanges: changes.length > 0,
  };
}

/**
 * "Short on Time" Trim Time Compressor (`Pre-Workout Session Preview -> Trim Time 25m / 35m`).
 * Keeps primary compound lifts intact while condensing accessory volume and isolation sets.
 */
export function trimSessionDraftToDuration(params: {
  readonly draftLifts: readonly SessionDraftLift[];
  readonly targetMinutes: number;
  readonly customExercises?: readonly ExerciseDefinition[];
}): TrimTimeResult {
  const { draftLifts, targetMinutes, customExercises = [] } = params;
  const safeTarget = Math.max(15, Math.min(90, Math.round(targetMinutes)));
  const working = draftLifts.map((l) => ({ ...l }));

  if (working.length === 0) {
    return {
      lifts: [],
      estimatedDurationMinutes: 0,
      removedCount: 0,
      trimmedSetCount: 0,
      summary: 'No exercises to trim.',
    };
  }

  const isCompound = (lift: SessionDraftLift): boolean => {
    if (ANCHOR_COMPOUND_IDS.has(lift.exerciseId)) return true;
    const def = getExerciseById(lift.exerciseId, customExercises);
    return def ? def.movementPattern !== 'isolation' && def.movementPattern !== 'carry' : false;
  };

  let trimmedSetCount = 0;
  let removedCount = 0;

  // Pass 1: Trim isolation/accessory sets down to 2 sets (keeping rest compact at <= 75s)
  for (let i = working.length - 1; i >= 0; i -= 1) {
    if (estimateProgramDayDurationMinutes(working) <= safeTarget) break;
    const lift = working[i]!;
    if (!isCompound(lift) && lift.sets > 2) {
      const delta = lift.sets - 2;
      trimmedSetCount += delta;
      working[i] = {
        ...lift,
        sets: 2,
        restSec: Math.min(lift.restSec, 65),
        rationale: `Trimmed to 2 sets for ${safeTarget} min pace`,
        changeKind: 'sets_adjusted',
      };
    }
  }

  // Pass 2: Trim secondary compound sets down to 2 (protecting lift #0 primary anchor)
  for (let i = working.length - 1; i >= 1; i -= 1) {
    if (estimateProgramDayDurationMinutes(working) <= safeTarget) break;
    const lift = working[i]!;
    if (lift.sets > 2) {
      const delta = lift.sets - 2;
      trimmedSetCount += delta;
      working[i] = {
        ...lift,
        sets: 2,
        restSec: Math.min(lift.restSec, 90),
        rationale: `Trimmed to 2 sets for ${safeTarget} min pace`,
        changeKind: 'sets_adjusted',
      };
    }
  }

  // Pass 3: Drop trailing isolation accessories if still over target duration (keep at least 3 lifts)
  for (let i = working.length - 1; i >= 2; i -= 1) {
    if (estimateProgramDayDurationMinutes(working) <= safeTarget) break;
    if (working.length <= 3) break;
    if (!isCompound(working[i]!)) {
      working.splice(i, 1);
      removedCount += 1;
    }
  }

  // Pass 4: If still over target (e.g. 25 min on a 6-compound day), trim trailing compounds while keeping >= 3
  while (estimateProgramDayDurationMinutes(working) > safeTarget && working.length > 3) {
    working.pop();
    removedCount += 1;
  }

  const est = estimateProgramDayDurationMinutes(working);
  const summaryParts: string[] = [];
  if (trimmedSetCount > 0) summaryParts.push(`trimmed ${trimmedSetCount} sets`);
  if (removedCount > 0) summaryParts.push(`condensed ${removedCount} accessory lift${removedCount === 1 ? '' : 's'}`);
  const summary =
    summaryParts.length > 0
      ? `Condensed to ~${est} min (${summaryParts.join(', ')}) while keeping primary compounds.`
      : `Session already fits within ${safeTarget} min (~${est} min).`;

  return {
    lifts: working,
    estimatedDurationMinutes: est,
    removedCount,
    trimmedSetCount,
    summary,
  };
}
