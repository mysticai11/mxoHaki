/**
 * Derived exercise metadata (aliases, weighted muscle contributions, load mode, unilateral flag).
 * Computed from the existing catalog fields, so the 80+ v2 entries need no manual edits.
 */

import type { CanonicalMuscleId, EquipmentType, ExerciseDefinition, MuscleId } from '../types';
import type { LoadMode, RadarMuscleId } from '../core/types';

export const RADAR_TO_CANONICAL: Readonly<Record<RadarMuscleId, CanonicalMuscleId>> = {
  chest: 'chest',
  lats: 'back',
  upper_back: 'back',
  shoulders: 'shoulders',
  rear_delts: 'shoulders',
  biceps: 'biceps',
  triceps: 'triceps',
  quads: 'quads',
  hamstrings: 'hamstrings',
  glutes: 'glutes',
  calves: 'calves',
  core: 'core',
};

/** 14 anatomy regions -> 12 radar axes (forearms fold into biceps, lower back into upper back). */
export const REGION_TO_RADAR: Readonly<Record<string, RadarMuscleId>> = {
  chest: 'chest',
  front_delts: 'shoulders',
  biceps: 'biceps',
  forearms: 'biceps',
  abs: 'core',
  quads: 'quads',
  traps: 'upper_back',
  rear_delts: 'rear_delts',
  lats: 'lats',
  triceps: 'triceps',
  lower_back: 'upper_back',
  glutes: 'glutes',
  hamstrings: 'hamstrings',
  calves: 'calves',
};

export type MuscleContributions = Readonly<Partial<Record<RadarMuscleId, number>>>;

export interface ExerciseMeta {
  readonly id: string;
  readonly aliases: readonly string[];
  /** Radar-axis weight per working set (primary 1.0, secondary 0.5, back/shoulder split by pattern). */
  readonly contributions: MuscleContributions;
  /** Canonical 10-muscle weight per working set (matches `computeWeightedWeeklyVolume`). */
  readonly canonicalContributions: Readonly<Partial<Record<CanonicalMuscleId, number>>>;
  readonly loadMode: LoadMode;
  readonly unilateral: boolean;
  readonly bodyweightFactor: number;
  readonly equipment: EquipmentType;
}

/** Hand-curated aliases for the exercises people actually type into notes and other apps. */
const ALIAS_TABLE: Readonly<Record<string, readonly string[]>> = {
  bench: ['bench', 'bench press', 'bb bench', 'barbell bench', 'barbell bench press', 'flat bench', 'flat bench press', 'bench press (barbell)'],
  incline_bench: ['incline bench', 'incline bench press', 'incline barbell press', 'incline press barbell', 'incline bench press (barbell)'],
  flat_db_press: ['db bench', 'dumbbell bench', 'dumbbell bench press', 'db bench press', 'flat db press', 'bench press (dumbbell)'],
  incline_db_press: ['incline db press', 'incline dumbbell press', 'incline dumbbell bench', 'incline db bench', 'incline bench press (dumbbell)'],
  machine_chest_press: ['chest press', 'chest press machine', 'machine chest press', 'machine press'],
  pec_deck: ['pec deck', 'machine fly', 'chest fly machine', 'butterfly'],
  high_to_low_cable_fly: ['cable fly', 'cable flye', 'cable crossover', 'high to low fly'],
  dips: ['dips', 'chest dips', 'weighted dips', 'tricep dips', 'parallel bar dips'],
  pushups: ['push ups', 'pushups', 'push up', 'press ups'],
  ohp: ['ohp', 'overhead press', 'military press', 'shoulder press barbell', 'barbell shoulder press', 'standing press', 'overhead press (barbell)'],
  seated_db_press: ['db shoulder press', 'dumbbell shoulder press', 'seated dumbbell press', 'db ohp', 'shoulder press dumbbell', 'shoulder press (dumbbell)'],
  shoulder_press_machine: ['shoulder press machine', 'machine shoulder press'],
  lateral_raise_db: ['lateral raise', 'lateral raises', 'side raise', 'side lateral raise', 'db lateral raise', 'lat raise', 'lateral raise (dumbbell)'],
  cable_lateral: ['cable lateral raise', 'cable side raise'],
  face_pull: ['face pull', 'face pulls', 'rope face pull'],
  rear_delt_fly: ['rear delt fly', 'reverse pec deck', 'reverse fly machine', 'rear delt machine'],
  db_rear_delt: ['rear delt raise', 'db rear delt fly', 'reverse fly', 'bent over lateral raise'],
  back_squat: ['squat', 'back squat', 'barbell squat', 'bb squat', 'high bar squat', 'low bar squat', 'squat (barbell)'],
  front_squat: ['front squat', 'barbell front squat'],
  hack_squat: ['hack squat', 'hack squat machine'],
  leg_press: ['leg press', '45 leg press', 'leg press machine', 'sled leg press'],
  leg_extension: ['leg extension', 'leg extensions', 'quad extension', 'leg extension machine'],
  rdl: ['rdl', 'romanian deadlift', 'barbell rdl', 'stiff leg deadlift', 'sldl', 'romanian deadlift (barbell)'],
  leg_curl: ['leg curl', 'hamstring curl', 'lying leg curl', 'seated leg curl', 'leg curl machine', 'seated leg curl (machine)'],
  deadlift: ['deadlift', 'conventional deadlift', 'barbell deadlift', 'dl', 'sumo deadlift', 'deadlift (barbell)'],
  hip_thrust: ['hip thrust', 'barbell hip thrust', 'glute bridge barbell', 'hip thrust (barbell)'],
  bulgarian_split_squat: ['bulgarian split squat', 'split squat', 'rear foot elevated split squat', 'rfess', 'bss', 'bulgarian split squat (dumbbell)'],
  walking_lunges: ['walking lunge', 'walking lunges', 'lunge', 'lunges', 'dumbbell lunge'],
  calf_raise: ['calf raise', 'standing calf raise', 'calf raises', 'calf raise machine', 'standing calf raise (machine)'],
  seated_calf_raise: ['seated calf raise', 'seated calf', 'seated calf raise (machine)'],
  lat_pulldown: ['lat pulldown', 'lat pull down', 'pulldown', 'wide grip pulldown', 'lat pulldown (cable)', 'lat pulldown (machine)'],
  close_grip_lat_pulldown: ['close grip pulldown', 'close grip lat pulldown', 'v bar pulldown'],
  pull_ups: ['pull up', 'pull ups', 'pullup', 'pullups', 'weighted pull up', 'weighted pull ups', 'pull up (weighted)'],
  chin_ups: ['chin up', 'chin ups', 'chinup', 'chinups', 'chin up (weighted)'],
  assisted_pullup: ['assisted pull up', 'assisted pullup', 'assisted pull ups', 'pull up (assisted)', 'assisted chin up'],
  barbell_row: ['barbell row', 'bent over row', 'bent over barbell row', 'bb row', 'row barbell', 'bent over row (barbell)'],
  pendlay_row: ['pendlay row'],
  tbar_row: ['t bar row', 'tbar row', 't-bar row', 'chest supported t bar row'],
  cable_row: ['cable row', 'seated cable row', 'seated row', 'low row', 'seated row (cable)'],
  machine_row: ['machine row', 'chest supported row', 'row machine', 'seated row (machine)'],
  db_row: ['db row', 'dumbbell row', 'one arm dumbbell row', 'single arm row', 'one arm row', 'one-arm dumbbell row'],
  barbell_curl: ['barbell curl', 'bb curl', 'bicep curl', 'biceps curl', 'curl', 'curls', 'bicep curl (barbell)'],
  ez_bar_curl: ['ez bar curl', 'ez curl', 'ez bar bicep curl', 'ez-bar curl'],
  hammer_curl: ['hammer curl', 'hammer curls', 'db hammer curl', 'hammer curl (dumbbell)'],
  incline_db_curl: ['incline curl', 'incline dumbbell curl', 'incline db curl'],
  preacher_curl: ['preacher curl', 'preacher curls', 'ez bar preacher curl'],
  cable_curl: ['cable curl', 'standing cable curl'],
  triceps_pushdown: ['tricep pushdown', 'triceps pushdown', 'pushdown', 'tricep pushdowns', 'cable pushdown', 'triceps pushdown (cable)'],
  rope_pushdown: ['rope pushdown', 'tricep rope pushdown', 'rope tricep extension', 'triceps rope pushdown'],
  overhead_triceps_ext: ['overhead tricep extension', 'cable overhead extension', 'overhead cable extension', 'triceps extension cable'],
  overhead_db_ext: ['db overhead extension', 'overhead dumbbell extension', 'french press dumbbell'],
  skull_crushers: ['skull crusher', 'skull crushers', 'skullcrusher', 'lying tricep extension', 'ez bar skull crusher'],
  close_grip_bench: ['close grip bench', 'cgbp', 'close grip bench press', 'close-grip bench press'],
  cable_crunch: ['cable crunch', 'kneeling cable crunch'],
  hanging_leg_raise: ['hanging leg raise', 'hanging leg raises', 'leg raise hanging', 'hanging knee raise'],
  ab_wheel: ['ab wheel', 'ab rollout', 'ab wheel rollout', 'wheel rollout'],
  plank: ['plank', 'planks'],
  bodyweight_squat: ['air squat', 'bw squat', 'bodyweight squat'],
};

const TABLE_BY_ID = ALIAS_TABLE;

/** Muscle -> radar axis for non-split muscles. */
const DIRECT_RADAR: Readonly<Partial<Record<MuscleId, RadarMuscleId>>> = {
  chest: 'chest',
  biceps: 'biceps',
  triceps: 'triceps',
  quads: 'quads',
  hamstrings: 'hamstrings',
  glutes: 'glutes',
  calves: 'calves',
  core: 'core',
};

function addTo(
  acc: Partial<Record<RadarMuscleId, number>>,
  axis: RadarMuscleId,
  weight: number
): void {
  acc[axis] = Math.round(((acc[axis] ?? 0) + weight) * 100) / 100;
}

function spreadPrimaryBack(acc: Partial<Record<RadarMuscleId, number>>, pattern: string, swapGroup: string): void {
  if (pattern === 'pull_vertical' && swapGroup !== 'vertical_pull_isolation') {
    addTo(acc, 'lats', 1);
    addTo(acc, 'upper_back', 0.25);
  } else if (pattern === 'pull_horizontal') {
    addTo(acc, 'upper_back', 1);
    addTo(acc, 'lats', 0.5);
  } else if (pattern === 'hinge') {
    addTo(acc, 'upper_back', 1);
    addTo(acc, 'lats', 0.25);
  } else {
    addTo(acc, 'lats', 1);
  }
}

export function getMuscleContributions(ex: ExerciseDefinition): MuscleContributions {
  const acc: Partial<Record<RadarMuscleId, number>> = {};
  const primary = ex.primaryMuscle;
  if (primary === 'back') {
    spreadPrimaryBack(acc, ex.movementPattern, ex.swapGroup);
  } else if (primary === 'shoulders') {
    addTo(acc, ex.swapGroup === 'rear_delt' ? 'rear_delts' : 'shoulders', 1);
  } else {
    const axis = DIRECT_RADAR[primary];
    if (axis) addTo(acc, axis, 1);
  }

  const secondary = ex.secondaryMuscle ?? null;
  if (secondary && secondary !== primary) {
    if (secondary === 'back') addTo(acc, 'upper_back', 0.5);
    else if (secondary === 'shoulders') addTo(acc, ex.swapGroup === 'rear_delt' ? 'rear_delts' : 'shoulders', 0.5);
    else {
      const axis = DIRECT_RADAR[secondary];
      if (axis) addTo(acc, axis, 0.5);
    }
  }
  return acc;
}

export function getCanonicalContributions(
  ex: ExerciseDefinition
): Readonly<Partial<Record<CanonicalMuscleId, number>>> {
  const out: Partial<Record<CanonicalMuscleId, number>> = {};
  if (ex.primaryMuscle !== 'other') out[ex.primaryMuscle] = 1;
  const sec = ex.secondaryMuscle ?? null;
  if (sec && sec !== 'other' && sec !== ex.primaryMuscle) out[sec] = 0.5;
  return out;
}

export function deriveLoadMode(ex: ExerciseDefinition): LoadMode {
  if (ex.loadMode) return ex.loadMode;
  if (ex.id === 'assisted_pullup') return 'assisted';
  if (ex.bodyweight || ex.equipment === 'bodyweight') return 'bw';
  if (ex.bilateralDumbbell || ex.unilateral || ex.id === 'db_row' || ex.id === 'single_arm_lat_pulldown') {
    return 'per_side';
  }
  return 'external';
}

const BODYWEIGHT_FACTOR_DEFAULTS: Readonly<Record<string, number>> = {
  pushups: 0.65,
  dips: 0.95,
  pull_ups: 1,
  chin_ups: 1,
  hanging_leg_raise: 0.35,
  ab_wheel: 0.4,
  plank: 0,
};

export function getBodyweightFactor(ex: ExerciseDefinition): number {
  if (typeof ex.bodyweightFactor === 'number' && Number.isFinite(ex.bodyweightFactor)) {
    return Math.max(0, ex.bodyweightFactor);
  }
  return BODYWEIGHT_FACTOR_DEFAULTS[ex.id] ?? 1;
}

export function isUnilateral(ex: ExerciseDefinition): boolean {
  return Boolean(
    ex.unilateral || ex.id === 'db_row' || ex.id === 'single_arm_lat_pulldown' || ex.id === 'bulgarian_split_squat'
  );
}

export function getExerciseAliases(ex: ExerciseDefinition): readonly string[] {
  const curated = TABLE_BY_ID[ex.id] ?? [];
  return [...new Set([...(ex.aliases ?? []), ...curated])];
}

export function getExerciseMeta(ex: ExerciseDefinition): ExerciseMeta {
  return {
    id: ex.id,
    aliases: getExerciseAliases(ex),
    contributions: getMuscleContributions(ex),
    canonicalContributions: getCanonicalContributions(ex),
    loadMode: deriveLoadMode(ex),
    unilateral: isUnilateral(ex),
    bodyweightFactor: getBodyweightFactor(ex),
    equipment: ex.equipment,
  };
}
