/**
 * Additive exercises that make the "Dumbbells Only" and "Hotel / Bodyweight" equipment profiles
 * usable (the v2 catalog has no bodyweight legs/posterior chain and no dumbbell hamstring work).
 * Appended to `EXERCISE_CATALOG` in catalog.ts — existing ids are untouched.
 */

import type { ExerciseDefinition } from '../types';

export const EXTENDED_EXERCISE_PACK: readonly ExerciseDefinition[] = [
  { id: 'bodyweight_squat', legacyIds: [], name: 'Bodyweight Squat', primaryMuscle: 'quads', secondaryMuscle: 'glutes', movementPattern: 'squat', equipment: 'bodyweight', swapGroup: 'squat', sets: 3, reps: '15-25', rest: 60, cue: 'Sit between the hips, full depth, drive up', bodyweight: true, bodyweightFactor: 0.7, aliases: ['air squat', 'bw squat'] },
  { id: 'bodyweight_reverse_lunge', legacyIds: [], name: 'Bodyweight Reverse Lunge', primaryMuscle: 'quads', secondaryMuscle: 'glutes', movementPattern: 'squat', equipment: 'bodyweight', swapGroup: 'squat', sets: 3, reps: '10-15', rest: 60, cue: 'Long step back, torso tall, front heel down', bodyweight: true, bodyweightFactor: 0.8, unilateral: true, aliases: ['bw lunge', 'reverse lunge'] },
  { id: 'glute_bridge', legacyIds: [], name: 'Glute Bridge', primaryMuscle: 'glutes', secondaryMuscle: 'hamstrings', movementPattern: 'hinge', equipment: 'bodyweight', swapGroup: 'glute_drive', sets: 3, reps: '12-20', rest: 60, cue: 'Ribs down, squeeze glutes at the top', bodyweight: true, bodyweightFactor: 0.5, aliases: ['bw glute bridge'] },
  { id: 'single_leg_rdl_bw', legacyIds: [], name: 'Single-Leg Romanian Deadlift (Bodyweight)', primaryMuscle: 'hamstrings', secondaryMuscle: 'glutes', movementPattern: 'hinge', equipment: 'bodyweight', swapGroup: 'hinge', sets: 3, reps: '8-12', rest: 60, cue: 'Hips back, long spine, soft knee', bodyweight: true, bodyweightFactor: 0.4, unilateral: true, aliases: ['sl rdl', 'single leg rdl'] },
  { id: 'bodyweight_calf_raise', legacyIds: [], name: 'Single-Leg Calf Raise (Bodyweight)', primaryMuscle: 'calves', movementPattern: 'isolation', equipment: 'bodyweight', swapGroup: 'calf_raise', sets: 3, reps: '12-20', rest: 45, cue: 'Full stretch at the bottom, pause at the top', bodyweight: true, bodyweightFactor: 0.9, unilateral: true, aliases: ['bw calf raise', 'single leg calf raise'] },
  { id: 'inverted_row', legacyIds: [], name: 'Inverted Row', primaryMuscle: 'back', secondaryMuscle: 'biceps', movementPattern: 'pull_horizontal', equipment: 'bodyweight', swapGroup: 'horizontal_pull', sets: 3, reps: '8-15', rest: 75, cue: 'Body straight, pull chest to the bar or table edge', bodyweight: true, bodyweightFactor: 0.6, aliases: ['australian pull up', 'bodyweight row'] },
  { id: 'pike_pushup', legacyIds: [], name: 'Pike Push-Up', primaryMuscle: 'shoulders', secondaryMuscle: 'triceps', movementPattern: 'push_vertical', equipment: 'bodyweight', swapGroup: 'overhead_press', sets: 3, reps: '8-15', rest: 75, cue: 'Hips high, lower head between the hands', bodyweight: true, bodyweightFactor: 0.6, aliases: ['pike press'] },
  { id: 'dead_bug', legacyIds: [], name: 'Dead Bug', primaryMuscle: 'core', movementPattern: 'carry', equipment: 'bodyweight', swapGroup: 'core_anti_extension', sets: 3, reps: '8-12', rest: 45, cue: 'Low back pinned, opposite arm and leg', bodyweight: true, bodyweightFactor: 0 },
  { id: 'db_goblet_squat', legacyIds: [], name: 'Dumbbell Goblet Squat', primaryMuscle: 'quads', secondaryMuscle: 'glutes', movementPattern: 'squat', equipment: 'dumbbell', swapGroup: 'squat', sets: 3, reps: '8-15', rest: 90, cue: 'Hold the dumbbell at the chest, elbows inside the knees', aliases: ['goblet squat'] },
  { id: 'db_rdl', legacyIds: [], name: 'Dumbbell Romanian Deadlift', primaryMuscle: 'hamstrings', secondaryMuscle: 'glutes', movementPattern: 'hinge', equipment: 'dumbbell', bilateralDumbbell: true, swapGroup: 'hinge', sets: 3, reps: '8-12', rest: 90, cue: 'Dumbbells slide down the thighs, hips travel back', aliases: ['db rdl', 'dumbbell rdl'] },
  { id: 'db_hip_thrust', legacyIds: [], name: 'Dumbbell Hip Thrust', primaryMuscle: 'glutes', secondaryMuscle: 'hamstrings', movementPattern: 'hinge', equipment: 'dumbbell', swapGroup: 'glute_drive', sets: 3, reps: '10-15', rest: 90, cue: 'Dumbbell across the hips, pause at lockout', aliases: ['db hip thrust'] },
  { id: 'db_calf_raise', legacyIds: [], name: 'Dumbbell Calf Raise', primaryMuscle: 'calves', movementPattern: 'isolation', equipment: 'dumbbell', bilateralDumbbell: true, swapGroup: 'calf_raise', sets: 3, reps: '12-20', rest: 45, cue: 'Hold dumbbells at your sides, deep stretch', aliases: ['db calf raise'] },
  { id: 'barbell_shrug', legacyIds: [], name: 'Barbell Shrugs', primaryMuscle: 'back', secondaryMuscle: 'shoulders', movementPattern: 'pull_vertical', equipment: 'barbell', swapGroup: 'traps', sets: 3, reps: '10-15', rest: 75, cue: 'Elevate shoulders straight toward ears, pause 1 second at top', aliases: ['bb shrugs', 'shrugs', 'barbell shrugs', 'trap shrugs'] },
  { id: 'db_shrug', legacyIds: [], name: 'Dumbbell Shrugs', primaryMuscle: 'back', secondaryMuscle: 'shoulders', movementPattern: 'pull_vertical', equipment: 'dumbbell', bilateralDumbbell: true, swapGroup: 'traps', sets: 3, reps: '12-15', rest: 60, cue: 'Hold dumbbells cleanly at sides, shrug straight up without rolling', aliases: ['db shrugs', 'dumbbell shrugs'] },
  { id: 'upright_row', legacyIds: [], name: 'Barbell Upright Row', primaryMuscle: 'shoulders', secondaryMuscle: 'back', movementPattern: 'pull_vertical', equipment: 'barbell', swapGroup: 'traps', sets: 3, reps: '10-12', rest: 75, cue: 'Shoulder-width grip, lead elbows up to chest height', aliases: ['upright rows', 'bb upright row', 'cable upright row'] },
  { id: 'barbell_high_pull', legacyIds: [], name: 'Barbell High Pull', primaryMuscle: 'back', secondaryMuscle: 'shoulders', movementPattern: 'pull_vertical', equipment: 'barbell', swapGroup: 'traps', sets: 3, reps: '6-10', rest: 120, cue: 'Explosive hip drive, pull bar high toward upper chest', aliases: ['high pulls', 'snatch grip high pull'] },
];

export function isTrapTargetedExercise(def: Pick<ExerciseDefinition, 'id' | 'name' | 'swapGroup'>): boolean {
  if (def.swapGroup === 'traps') return true;
  if (def.id === 'face_pull' || def.id === 'barbell_shrug' || def.id === 'db_shrug' || def.id === 'upright_row' || def.id === 'barbell_high_pull') {
    return true;
  }
  return /\b(?:shrugs?|upright\s+rows?|high\s+pulls?|face\s+pulls?|traps?)\b/i.test(def.name);
}
