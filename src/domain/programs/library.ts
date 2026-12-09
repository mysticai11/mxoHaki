/**
 * Program Studio library: proven strength programs as ready-to-run templates.
 *
 * The programs below are community methods. Rules are written in HAKI's own words; credit lines name
 * the originators and the UI should show them ("Based on …").
 */

import { createProgramFromPreset, deriveProgramTargets, type SplitPresetId } from '../program';
import type { StrategyId } from '../progression/strategies';
import type { EquipmentType, ExerciseDefinition, ProgramDay, TrainingProgram } from '../types';

export type ProgramLevel = 'beginner' | 'intermediate' | 'advanced';

export interface ProgramTemplate {
  readonly id: string;
  readonly name: string;
  readonly credit: string;
  readonly summary: string;
  readonly level: ProgramLevel;
  readonly daysPerWeek: number;
  readonly focus: readonly string[];
  readonly equipment: readonly EquipmentType[];
  /** Weekday map (0 = Sun). Used for the weekly program model. */
  readonly weekSchedule: Readonly<Record<string, { readonly rest?: boolean; readonly dayId?: string }>>;
  /** Optional multi-week alternation (e.g. A/B/A then B/A/B) for the rolling scheduler. Starts on Monday. */
  readonly rolling?: readonly string[];
  readonly days: readonly ProgramDay[];
  readonly progression: {
    readonly strategy: StrategyId;
    /** Plain-English progression rule shown on the template screen. */
    readonly rule: string;
    readonly deloadRule: string;
  };
  readonly presetId?: SplitPresetId;
}

const rest = { rest: true } as const;
const wk = (m: string, t: string, w: string, th: string, f: string, sa: string, su: string) => ({
  '0': su === 'rest' ? rest : { dayId: su },
  '1': m === 'rest' ? rest : { dayId: m },
  '2': t === 'rest' ? rest : { dayId: t },
  '3': w === 'rest' ? rest : { dayId: w },
  '4': th === 'rest' ? rest : { dayId: th },
  '5': f === 'rest' ? rest : { dayId: f },
  '6': sa === 'rest' ? rest : { dayId: sa },
});

const GSLP_DAYS: readonly ProgramDay[] = [
  { id: 'GA', title: 'Greyskull A', lifts: [
    { exerciseId: 'bench', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 0 },
    { exerciseId: 'barbell_row', sets: 3, repMin: 8, repMax: 10, restSec: 120, targetRir: 2 },
    { exerciseId: 'back_squat', sets: 3, repMin: 5, repMax: 8, restSec: 210, targetRir: 0 },
    { exerciseId: 'skull_crushers', sets: 3, repMin: 10, repMax: 12, restSec: 90, targetRir: 1 },
  ] },
  { id: 'GB', title: 'Greyskull B', lifts: [
    { exerciseId: 'ohp', sets: 3, repMin: 5, repMax: 8, restSec: 180, targetRir: 0 },
    { exerciseId: 'chin_ups', sets: 3, repMin: 6, repMax: 10, restSec: 120, targetRir: 1 },
    { exerciseId: 'deadlift', sets: 1, repMin: 5, repMax: 8, restSec: 240, targetRir: 0 },
    { exerciseId: 'barbell_curl', sets: 3, repMin: 10, repMax: 12, restSec: 90, targetRir: 1 },
  ] },
];

const GZCLP_DAYS: readonly ProgramDay[] = [
  { id: 'Z1', title: 'GZ Day 1', lifts: [
    { exerciseId: 'back_squat', sets: 5, repMin: 3, repMax: 3, restSec: 210, targetRir: 1 },
    { exerciseId: 'bench', sets: 3, repMin: 10, repMax: 10, restSec: 120, targetRir: 2 },
    { exerciseId: 'lat_pulldown', sets: 3, repMin: 15, repMax: 15, restSec: 75, targetRir: 1 },
  ] },
  { id: 'Z2', title: 'GZ Day 2', lifts: [
    { exerciseId: 'ohp', sets: 5, repMin: 3, repMax: 3, restSec: 180, targetRir: 1 },
    { exerciseId: 'deadlift', sets: 3, repMin: 10, repMax: 10, restSec: 150, targetRir: 2 },
    { exerciseId: 'db_row', sets: 3, repMin: 15, repMax: 15, restSec: 75, targetRir: 1 },
  ] },
  { id: 'Z3', title: 'GZ Day 3', lifts: [
    { exerciseId: 'bench', sets: 5, repMin: 3, repMax: 3, restSec: 180, targetRir: 1 },
    { exerciseId: 'back_squat', sets: 3, repMin: 10, repMax: 10, restSec: 150, targetRir: 2 },
    { exerciseId: 'lat_pulldown', sets: 3, repMin: 15, repMax: 15, restSec: 75, targetRir: 1 },
  ] },
  { id: 'Z4', title: 'GZ Day 4', lifts: [
    { exerciseId: 'deadlift', sets: 5, repMin: 3, repMax: 3, restSec: 240, targetRir: 1 },
    { exerciseId: 'ohp', sets: 3, repMin: 10, repMax: 10, restSec: 120, targetRir: 2 },
    { exerciseId: 'db_row', sets: 3, repMin: 15, repMax: 15, restSec: 75, targetRir: 1 },
  ] },
];

const ROLL_AB = ['A', 'rest', 'B', 'rest', 'A', 'rest', 'rest', 'B', 'rest', 'A', 'rest', 'B', 'rest', 'rest'] as const;

function fromPreset(
  presetId: SplitPresetId,
  meta: Pick<ProgramTemplate, 'id' | 'name' | 'credit' | 'summary' | 'level' | 'focus' | 'progression'> & { rolling?: readonly string[] }
): ProgramTemplate {
  const p = createProgramFromPreset(presetId, null);
  const active = Object.values(p.weekSchedule).filter((s) => !s.rest && s.dayId).length;
  const equipment = new Set<EquipmentType>();
  return {
    ...meta,
    daysPerWeek: active,
    equipment: [...equipment].length ? [...equipment] : ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'],
    weekSchedule: p.weekSchedule,
    days: p.days,
    presetId,
  };
}

export const PROGRAM_TEMPLATES: readonly ProgramTemplate[] = [
  fromPreset('linear_5x5_3d', {
    id: 'five_by_five', name: '5×5 Linear', level: 'beginner', focus: ['Strength', 'Barbell basics'],
    credit: 'Based on the classic 5×5 linear progression format.',
    summary: 'Three full-body days a week, alternating A and B. Five sets of five on the big lifts.',
    progression: {
      strategy: 'standard_double',
      rule: 'Hit all 5×5 and add the smallest plate next session. Miss reps and repeat the weight.',
      deloadRule: 'After three missed sessions on a lift, drop it by about 10% and build back up.',
    },
    rolling: ['A5', 'rest', 'B5', 'rest', 'A5', 'rest', 'rest', 'B5', 'rest', 'A5', 'rest', 'B5', 'rest', 'rest'],
  }),
  {
    id: 'greyskull_lp', name: 'Greyskull-style LP', level: 'beginner', daysPerWeek: 3, focus: ['Strength', 'AMRAP progression'],
    credit: 'Based on Greyskull LP by John Sheaffer (Phraks).',
    summary: 'Alternating A/B full-body days. The last set of each main lift is taken to failure (AMRAP).',
    equipment: ['barbell', 'bodyweight'],
    weekSchedule: wk('GA', 'rest', 'GB', 'rest', 'GA', 'rest', 'rest'),
    rolling: ROLL_AB.map((s) => (s === 'A' ? 'GA' : s === 'B' ? 'GB' : s)),
    days: GSLP_DAYS,
    progression: {
      strategy: 'top_set_backoff',
      rule: 'Add weight each session. Your last-set reps decide the jump: 5 reps, small jump; 10+ reps, big jump.',
      deloadRule: 'If the last set falls below 5 reps, drop that lift about 10% and rebuild.',
    },
  },
  {
    id: 'gzclp', name: 'GZCLP-style', level: 'beginner', daysPerWeek: 4, focus: ['Strength', 'Tiered volume'],
    credit: 'Based on GZCLP by Cody Lefever.',
    summary: 'Four days, three tiers: heavy sets of 3 (T1), moderate sets of 10 (T2) and high-rep accessories (T3).',
    equipment: ['barbell', 'dumbbell', 'cable'],
    weekSchedule: wk('Z1', 'Z2', 'rest', 'Z3', 'Z4', 'rest', 'rest'),
    days: GZCLP_DAYS,
    progression: {
      strategy: 'standard_double',
      rule: 'Add weight when you complete every set. When a tier fails, move to a higher-rep scheme at the same weight.',
      deloadRule: 'After failing the last T1 scheme, restart that lift at about 85% of the failed weight.',
    },
  },
  fromPreset('phul_4d', {
    id: 'phul', name: 'PHUL', level: 'intermediate', focus: ['Strength', 'Hypertrophy'],
    credit: 'Based on PHUL (Power Hypertrophy Upper Lower) by Brandon Campbell.',
    summary: 'Two power days and two hypertrophy days, split upper and lower.',
    progression: {
      strategy: 'standard_double',
      rule: 'Power days: add weight when you hit the top of the rep range. Volume days: add reps first.',
      deloadRule: 'Deload every 6–8 weeks or when two lifts stall in the same week.',
    },
  }),
  fromPreset('prime_hypertrophy_5d', {
    id: 'prime_hypertrophy_5', name: '5-Day Prime Hypertrophy', level: 'intermediate', focus: ['Hypertrophy', '2× frequency'],
    credit: 'Classic Chest & Back, Legs & Delts, Arms split with mid-week & Sunday recovery.',
    summary: 'High-stimulus low-fatigue 5-day bodybuilding split hitting upper, lower, and arms twice weekly.',
    progression: {
      strategy: 'standard_double',
      rule: 'Work hard sets close to failure; when every set reaches the top of the rep range, add a small load step.',
      deloadRule: 'Take a half-volume recovery week every 6–8 weeks when performance flattens.',
    },
  }),
  fromPreset('ppl_6d', {
    id: 'ppl_6', name: 'PPL 6-Day', level: 'intermediate', focus: ['Hypertrophy', 'High frequency'],
    credit: 'Push / Pull / Legs split.',
    summary: 'Push, pull and legs twice a week for high weekly volume.',
    progression: {
      strategy: 'dynamic_double',
      rule: 'Every set progresses on its own: top-of-range sets gain weight, the rest gain a rep.',
      deloadRule: 'Take a deload week after 5–6 hard weeks.',
    },
  }),
  fromPreset('upper_lower_4d', {
    id: 'upper_lower_4', name: 'Upper / Lower 4-Day', level: 'intermediate', focus: ['Balanced', 'Hypertrophy'],
    credit: 'Upper / Lower split.',
    summary: 'Two upper and two lower days, each muscle trained twice a week.',
    progression: {
      strategy: 'standard_double',
      rule: 'Add reps until every set tops the range, then add weight.',
      deloadRule: 'Take a deload week every 6 weeks.',
    },
  }),
  fromPreset('fullbody_3d', {
    id: 'full_body_3', name: 'Full Body 3-Day', level: 'beginner', focus: ['General strength', 'Time efficient'],
    credit: 'Full-body routine.',
    summary: 'Three non-consecutive full-body sessions per week.',
    progression: {
      strategy: 'standard_double',
      rule: 'Add reps until every set tops the range, then add weight.',
      deloadRule: 'Take a deload week every 8 weeks.',
    },
  }),
];

export function getProgramTemplate(id: string): ProgramTemplate | null {
  return PROGRAM_TEMPLATES.find((t) => t.id === id) ?? null;
}

export function createProgramFromTemplate(
  templateId: string,
  startDateKey: string | null = null,
  customExercises: readonly ExerciseDefinition[] = []
): TrainingProgram | null {
  const t = getProgramTemplate(templateId);
  if (!t) return null;
  if (t.presetId) {
    const p = createProgramFromPreset(t.presetId, startDateKey, customExercises);
    return { ...p, id: t.id + '-v1', name: t.name };
  }
  const base = {
    id: t.id + '-v1',
    name: t.name,
    version: 1,
    weekSchedule: Object.fromEntries(Object.entries(t.weekSchedule).map(([k, v]) => [k, { ...v }])),
    days: t.days.map((d) => ({ ...d, lifts: d.lifts.map((l) => ({ ...l })) })),
    block: { startDate: startDateKey, lengthWeeks: 8, deload: false },
  };
  return { ...base, targets: deriveProgramTargets(base, customExercises) };
}
