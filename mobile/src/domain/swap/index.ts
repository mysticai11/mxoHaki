/**
 * Biomechanical Smart Swap & Load Converter.
 *
 * Ranker: primary muscle, movement pattern, swap group, weighted-muscle similarity and equipment
 * availability. Load converter: your own history for the new lift when you have it, otherwise an
 * equipment x lift-index ratio with a conservative safety factor. Always an estimate; the UI must say so.
 */

import { computeEffortE1RM, estimateWeightForReps } from '../core/e1rm';
import { snapToStepKg } from '../core/load';
import { addDaysToDateKey } from '../core/dateKey';
import { RADAR_MUSCLE_ORDER, type EquipmentProfileId, type RadarMuscleId } from '../core/types';
import { EXERCISE_CATALOG, getExerciseById } from '../exercises/catalog';
import { deriveLoadMode, getMuscleContributions } from '../exercises/meta';
import { isWorkingSet } from '../analytics';
import { computeEffectiveLoad, getSetEffectiveLoad } from '../progression/loadModes';
import { getBodyweightFactor } from '../exercises/meta';
import { resolveEquipmentStepKg } from '../progression';
import type { EquipmentType, ExerciseDefinition, WorkoutRecord } from '../types';

export const EQUIPMENT_PROFILES: Readonly<Record<EquipmentProfileId, readonly EquipmentType[]>> = {
  full_gym: ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'],
  dumbbells_only: ['dumbbell', 'bodyweight'],
  hotel_bodyweight: ['bodyweight'],
};

export interface SwapCandidate {
  readonly exerciseId: string;
  readonly name: string;
  /** 0..1 */
  readonly score: number;
  readonly equipment: EquipmentType;
  readonly reasons: readonly string[];
  readonly samePrimary: boolean;
  readonly samePattern: boolean;
  readonly sameSwapGroup: boolean;
}

function cosine(a: Readonly<Partial<Record<RadarMuscleId, number>>>, b: Readonly<Partial<Record<RadarMuscleId, number>>>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const m of RADAR_MUSCLE_ORDER) {
    const x = a[m] ?? 0;
    const y = b[m] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export interface RankParams {
  readonly exerciseId: string;
  readonly availableEquipment?: readonly EquipmentType[];
  readonly excludeIds?: readonly string[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly limit?: number;
}

export function rankSwapCandidates(params: RankParams): SwapCandidate[] {
  const { exerciseId, availableEquipment, excludeIds = [], customExercises = [], limit = 8 } = params;
  const from = getExerciseById(exerciseId, customExercises);
  if (!from) return [];
  const fromContrib = getMuscleContributions(from);
  const out: SwapCandidate[] = [];
  for (const cand of [...EXERCISE_CATALOG, ...customExercises]) {
    if (cand.id === from.id || excludeIds.includes(cand.id)) continue;
    if (availableEquipment && !availableEquipment.includes(cand.equipment)) continue;
    const samePrimary = cand.primaryMuscle === from.primaryMuscle;
    const samePattern = cand.movementPattern === from.movementPattern;
    const sameGroup = cand.swapGroup === from.swapGroup;
    const sim = cosine(fromContrib, getMuscleContributions(cand));
    if (!samePrimary && sim < 0.6) continue;
    const score = 0.3 * (samePrimary ? 1 : 0) + 0.22 * (samePattern ? 1 : 0) + 0.15 * (sameGroup ? 1 : 0) + 0.23 * sim + 0.1;
    const reasons: string[] = [];
    if (samePrimary) reasons.push('Same primary muscle');
    if (samePattern) reasons.push('Same movement pattern');
    if (sameGroup) reasons.push('Direct substitute');
    if (cand.equipment !== from.equipment) reasons.push('Different equipment');
    out.push({
      exerciseId: cand.id, name: cand.name, score: Math.round(score * 1000) / 1000, equipment: cand.equipment,
      reasons, samePrimary, samePattern, sameSwapGroup: sameGroup,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}

// ---------------------------------------------------------------------------------------------
// Load converter
// ---------------------------------------------------------------------------------------------

/** Load for the same effort relative to a barbell lift (dumbbell values are PER HAND). */
const EQUIPMENT_FACTOR: Readonly<Record<EquipmentType, number>> = {
  barbell: 1,
  dumbbell: 0.37,
  machine: 0.85,
  cable: 0.55,
  bodyweight: 0,
};

/** Rough strength index inside a family (1 = the family's main barbell lift). Unlisted ids use 1 with lower confidence. */
const STRENGTH_INDEX: Readonly<Record<string, number>> = {
  bench: 1, incline_bench: 0.82, close_grip_bench: 0.88, flat_db_press: 1, incline_db_press: 0.82, machine_chest_press: 1.05,
  pec_deck: 0.38, high_to_low_cable_fly: 0.3,
  ohp: 1, seated_db_press: 1, shoulder_press_machine: 1.1, lateral_raise_db: 0.18, cable_lateral: 0.14, face_pull: 0.3, rear_delt_fly: 0.25, db_rear_delt: 0.15,
  back_squat: 1, front_squat: 0.82, hack_squat: 0.95, leg_press: 1.7, leg_extension: 0.38, bulgarian_split_squat: 0.5, walking_lunges: 0.45, db_goblet_squat: 0.4,
  rdl: 1, deadlift: 1.25, leg_curl: 0.38, db_rdl: 0.9, hip_thrust: 1.2, db_hip_thrust: 1,
  lat_pulldown: 1, close_grip_lat_pulldown: 0.95, barbell_row: 1, pendlay_row: 0.9, cable_row: 0.95, machine_row: 1, db_row: 0.5, tbar_row: 1,
  barbell_curl: 1, ez_bar_curl: 1, hammer_curl: 1, incline_db_curl: 0.85, preacher_curl: 0.85, cable_curl: 0.9,
  triceps_pushdown: 1, rope_pushdown: 0.9, overhead_triceps_ext: 0.8, overhead_db_ext: 0.8, skull_crushers: 1.1,
  calf_raise: 1, seated_calf_raise: 0.6, db_calf_raise: 0.4,
};

export type LoadEstimateSource = 'history' | 'ratio' | 'bodyweight' | 'none';
export type LoadEstimateConfidence = 'high' | 'medium' | 'low';

export interface SwapLoadEstimate {
  readonly startKg: number | null;
  /** True when startKg is per hand / per limb. */
  readonly perSide: boolean;
  readonly source: LoadEstimateSource;
  readonly confidence: LoadEstimateConfidence;
  readonly ratio: number | null;
  readonly note: string;
}

/** Safety factor applied to ratio-based estimates so the first set is a sighter, not a max. */
export const SWAP_SAFETY_FACTOR = 0.9;

export function getRecentE1rmKg(
  workouts: readonly WorkoutRecord[],
  exerciseId: string,
  nowDateKey: string,
  customExercises: readonly ExerciseDefinition[] = [],
  lookbackDays = 120,
  bodyweightKg: number | null = null
): number | null {
  const cutoff = addDaysToDateKey(nowDateKey, -lookbackDays);
  let best: number | null = null;
  for (const w of workouts) {
    if (w.dateKey < cutoff || w.dateKey > nowDateKey) continue;
    for (const ex of w.exercises) {
      const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
      if ((cat?.id ?? ex.exerciseId) !== exerciseId) continue;
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        const load = getSetEffectiveLoad(s, ex, { customExercises, fallbackBodyweightKg: bodyweightKg });
        const e = computeEffortE1RM(load.comparableKg, s.reps, s.rir);
        if (e !== null && (best === null || e > best)) best = e;
      }
    }
  }
  return best;
}

export interface SwapLoadParams {
  readonly fromExerciseId: string;
  readonly toExerciseId: string;
  readonly fromWorkingKg: number;
  readonly fromReps: number;
  readonly nowDateKey: string;
  readonly workouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly availablePlatesKg?: readonly number[];
  readonly bodyweightKg?: number | null;
}

function getMinimumBarWeightKg(def: ExerciseDefinition): number {
  if (def.equipment !== 'barbell') return 0;
  const lower = `${def.id} ${def.name}`.toLowerCase();
  if (/\bez\b|ez[-_\s]?bar|skull|preacher/.test(lower)) return 10;
  return 20;
}

export function estimateSwapLoad(params: SwapLoadParams): SwapLoadEstimate {
  const { fromExerciseId, toExerciseId, fromWorkingKg, fromReps, nowDateKey, workouts = [], customExercises = [] } = params;
  const to = getExerciseById(toExerciseId, customExercises);
  const from = getExerciseById(fromExerciseId, customExercises);
  if (!to || !from) return { startKg: null, perSide: false, source: 'none', confidence: 'low', ratio: null, note: 'Unknown exercise.' };

  const toMode = deriveLoadMode(to);
  const perSide = toMode === 'per_side';
  if (toMode === 'bw') {
    return { startKg: null, perSide: false, source: 'bodyweight', confidence: 'high', ratio: null, note: 'Bodyweight movement' };
  }
  const step = (kg: number) =>
    resolveEquipmentStepKg({ equipment: to.equipment, currentWeightKg: kg, availablePlatesKg: params.availablePlatesKg });
  const minBarKg = getMinimumBarWeightKg(to);

  // 1) Your own history on the target lift beats any ratio.
  const ownE1rm = getRecentE1rmKg(workouts, to.id, nowDateKey, customExercises, 180, params.bodyweightKg ?? null);
  if (ownE1rm !== null) {
    const raw = estimateWeightForReps(ownE1rm, Math.max(1, fromReps)) * 0.97;
    const snapped = snapToStepKg(raw, step(raw), 'down');
    const kg = snapped > 0 && minBarKg > 0 ? Math.max(minBarKg, snapped) : snapped;
    return { startKg: kg > 0 ? kg : null, perSide, source: 'history', confidence: 'high', ratio: null, note: 'From your recent history' };
  }

  // 2) Convert from the source lift's e1RM so rep targets stay consistent.
  const fromMode = deriveLoadMode(from);
  const fromEffective = computeEffectiveLoad({
    mode: fromMode,
    enteredKg: fromWorkingKg,
    bodyweightKg: params.bodyweightKg ?? null,
    bodyweightFactor: getBodyweightFactor(from),
  }).comparableKg;
  if (fromEffective <= 0) {
    return {
      startKg: minBarKg > 0 ? minBarKg : null,
      perSide,
      source: 'none',
      confidence: 'low',
      ratio: null,
      note: minBarKg > 0 ? `Empty bar (${minBarKg}\u00A0kg)` : 'Start with a light sighter load',
    };
  }
  const fromE1rm = computeEffortE1RM(fromEffective, fromReps) ?? fromEffective;
  const fromEqFactor = EQUIPMENT_FACTOR[from.equipment] || (from.bodyweight ? 0.9 : 1);
  const eqRatio = EQUIPMENT_FACTOR[to.equipment] / Math.max(0.01, fromEqFactor);
  const idxFrom = STRENGTH_INDEX[from.id];
  const idxTo = STRENGTH_INDEX[to.id];
  const idxRatio = (idxTo ?? 1) / (idxFrom ?? 1);
  const ratio = Math.round(eqRatio * idxRatio * 1000) / 1000;
  const targetE1rm = fromE1rm * ratio;
  const raw = estimateWeightForReps(targetE1rm, Math.max(1, fromReps)) * SWAP_SAFETY_FACTOR;
  const snapped = snapToStepKg(raw, step(raw), 'down');
  const clampedToEmptyBar = minBarKg > 0 && snapped > 0 && snapped < minBarKg;
  const kg = clampedToEmptyBar ? minBarKg : snapped;
  const confidence: LoadEstimateConfidence = idxFrom !== undefined && idxTo !== undefined ? 'medium' : 'low';
  return {
    startKg: kg > 0 ? kg : minBarKg > 0 ? minBarKg : null,
    perSide,
    source: 'ratio',
    confidence,
    ratio,
    note: clampedToEmptyBar
      ? `Empty bar (${minBarKg}\u00A0kg)`
      : `Estimated · ~${String(Math.round(ratio * 100))}% conversion`,
  };
}

