/**
 * Iron Passport: lifetime strength career. Stamps carry first-achieved dates.
 *
 *  - Plate stamps use real logged loads (heaviest completed working set), per main lift.
 *  - Bodyweight-multiple stamps compare that load to bodyweight on the day it was lifted.
 *  - Clubs use the SBD total of best e1RMs (squat + bench + deadlift) as it grew over time.
 *    "1,000 lb" (453.6 kg) and "500 kg" are separate stamps; the basis is always `e1rm`.
 */

import { isWorkingSet } from '../analytics';
import { createBodyweightResolver } from '../core/bodyweight';
import { computeEffortE1RM } from '../core/e1rm';
import { round2 } from '../core/stats';
import { getExerciseById } from '../exercises/catalog';
import { getSetEffectiveLoad, getWorkoutTonnageWithModes } from '../progression/loadModes';
import type { TrainingChapter } from '../programs';
import type { ExerciseDefinition, WeightEntry, WorkoutRecord } from '../types';

export const PASSPORT_LIFTS = ['bench', 'back_squat', 'deadlift', 'ohp'] as const;
export type PassportLiftId = (typeof PASSPORT_LIFTS)[number];
const SBD: readonly PassportLiftId[] = ['back_squat', 'bench', 'deadlift'];

export const PLATE_THRESHOLDS_KG = [60, 100, 140, 180] as const; // bar + n plates (20 kg) per side
export const BW_MULTIPLES = [1, 1.5, 2] as const;
export const CLUB_1000_LB_KG = 453.592;
export const CLUB_500_KG = 500;

export type StampKind = 'plate' | 'bw_multiple' | 'club';

export interface PassportStamp {
  readonly id: string;
  readonly kind: StampKind;
  readonly exerciseId: PassportLiftId | null;
  readonly label: string;
  readonly thresholdKg: number | null;
  readonly multiple: number | null;
  readonly achievedDateKey: string | null;
  /** Best value so far toward the threshold (kg). */
  readonly bestKg: number;
  /** 0..1 progress (1 when achieved). */
  readonly progress: number;
}

export interface PassportLifetime {
  readonly workouts: number;
  readonly activeDays: number;
  readonly sets: number;
  readonly reps: number;
  readonly tonnageKg: number;
  readonly hours: number;
  readonly firstWorkoutDateKey: string | null;
  readonly lastWorkoutDateKey: string | null;
}

export interface IronPassport {
  readonly lifetime: PassportLifetime;
  readonly stamps: readonly PassportStamp[];
  readonly achievedStamps: readonly PassportStamp[];
  readonly chapters: readonly TrainingChapter[];
  readonly clubTotalKg: number;
  readonly clubBasis: 'e1rm';
}

const LIFT_LABEL: Readonly<Record<PassportLiftId, string>> = { bench: 'Bench', back_squat: 'Squat', deadlift: 'Deadlift', ohp: 'Overhead Press' };

export function computePassport(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly weights?: readonly WeightEntry[];
  readonly chapters?: readonly TrainingChapter[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly fallbackBodyweightKg?: number | null;
}): IronPassport {
  const { workouts, weights = [], chapters = [], customExercises = [], fallbackBodyweightKg = null } = params;
  const sorted = [...workouts].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  let sets = 0;
  let reps = 0;
  let tonnage = 0;
  let minutes = 0;
  const days = new Set<string>();

  const heaviest = new Map<PassportLiftId, number>();
  const plateDates = new Map<string, string>();
  const bwDates = new Map<string, string>();
  const bestE1rm = new Map<PassportLiftId, number>();
  const bestRatio = new Map<PassportLiftId, number>();
  let clubTotal = 0;
  let club1000: string | null = null;
  let club500: string | null = null;

  const catalogCache = new Map<string, ExerciseDefinition | null>();
  const resolveExDef = (ex: (typeof workouts)[number]['exercises'][number]) => {
    const key = ex.exerciseId || ex.name;
    let def = catalogCache.get(key);
    if (def === undefined) {
      def = getExerciseById(key, customExercises) ?? null;
      catalogCache.set(key, def);
    }
    return def;
  };

  const resolveBw = createBodyweightResolver(weights);
  const passportSet = new Set<string>(PASSPORT_LIFTS);

  for (const w of sorted) {
    days.add(w.dateKey);
    minutes += w.durationMinutes || 0;
    const bw = resolveBw(w.dateKey) ?? fallbackBodyweightKg;
    const workoutCtx = {
      customExercises,
      weights,
      fallbackBodyweightKg,
      dateKey: w.dateKey,
      resolvedBodyweightKg: bw,
      resolvedDefsCache: catalogCache,
    };
    tonnage += getWorkoutTonnageWithModes(w, workoutCtx);
    for (const ex of w.exercises) {
      const def = resolveExDef(ex);
      const id = def?.id ?? ex.exerciseId;
      const exCtx = { ...workoutCtx, resolvedExerciseDef: def };
      const isTrackedLift = passportSet.has(id);
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        sets += 1;
        reps += s.reps ?? 0;
        if (!isTrackedLift) continue;
        const lift = id as PassportLiftId;
        const load = getSetEffectiveLoad(s, ex, exCtx).comparableKg;
        if (load <= 0 || !s.reps || s.reps < 1) continue;

        if (load > (heaviest.get(lift) ?? 0)) heaviest.set(lift, load);
        PLATE_THRESHOLDS_KG.forEach((t, i) => {
          const key = lift + ':plate:' + String(i + 1);
          if (load >= t && !plateDates.has(key)) plateDates.set(key, w.dateKey);
        });
        if (bw && bw > 0) {
          const ratio = load / bw;
          if (ratio > (bestRatio.get(lift) ?? 0)) bestRatio.set(lift, ratio);
          BW_MULTIPLES.forEach((m) => {
            const key = lift + ':bw:' + String(m);
            if (ratio >= m && !bwDates.has(key)) bwDates.set(key, w.dateKey);
          });
        }
        const e = computeEffortE1RM(load, s.reps, null);
        if (e !== null && e > (bestE1rm.get(lift) ?? 0)) bestE1rm.set(lift, e);
      }
    }
    if (SBD.every((l) => (bestE1rm.get(l) ?? 0) > 0)) {
      clubTotal = SBD.reduce((t, l) => t + (bestE1rm.get(l) ?? 0), 0);
      if (clubTotal >= CLUB_1000_LB_KG && !club1000) club1000 = w.dateKey;
      if (clubTotal >= CLUB_500_KG && !club500) club500 = w.dateKey;
    }
  }

  const stamps: PassportStamp[] = [];
  for (const lift of PASSPORT_LIFTS) {
    const best = heaviest.get(lift) ?? 0;
    PLATE_THRESHOLDS_KG.forEach((t, i) => {
      const date = plateDates.get(lift + ':plate:' + String(i + 1)) ?? null;
      stamps.push({
        id: lift + '_plate_' + String(i + 1), kind: 'plate', exerciseId: lift, label: LIFT_LABEL[lift] + ' ' + String(i + 1) + '-Plate',
        thresholdKg: t, multiple: null, achievedDateKey: date, bestKg: round2(best), progress: date ? 1 : Math.min(1, round2(best / t)),
      });
    });
  }
  for (const lift of SBD) {
    const ratio = bestRatio.get(lift) ?? 0;
    BW_MULTIPLES.forEach((m) => {
      const date = bwDates.get(lift + ':bw:' + String(m)) ?? null;
      stamps.push({
        id: lift + '_bw_' + String(m), kind: 'bw_multiple', exerciseId: lift, label: LIFT_LABEL[lift] + ' ' + String(m) + '\u00d7 BW',
        thresholdKg: null, multiple: m, achievedDateKey: date, bestKg: round2(heaviest.get(lift) ?? 0), progress: date ? 1 : Math.min(1, round2(ratio / m)),
      });
    });
  }
  stamps.push(
    { id: 'club_1000lb', kind: 'club', exerciseId: null, label: '1,000 lb Club', thresholdKg: CLUB_1000_LB_KG, multiple: null, achievedDateKey: club1000, bestKg: round2(clubTotal), progress: club1000 ? 1 : Math.min(1, round2(clubTotal / CLUB_1000_LB_KG)) },
    { id: 'club_500kg', kind: 'club', exerciseId: null, label: '500 kg Club', thresholdKg: CLUB_500_KG, multiple: null, achievedDateKey: club500, bestKg: round2(clubTotal), progress: club500 ? 1 : Math.min(1, round2(clubTotal / CLUB_500_KG)) }
  );

  return {
    lifetime: {
      workouts: sorted.length, activeDays: days.size, sets, reps, tonnageKg: round2(tonnage), hours: round2(minutes / 60),
      firstWorkoutDateKey: sorted[0]?.dateKey ?? null, lastWorkoutDateKey: sorted[sorted.length - 1]?.dateKey ?? null,
    },
    stamps,
    achievedStamps: stamps.filter((s) => s.achievedDateKey).sort((a, b) => (a.achievedDateKey as string).localeCompare(b.achievedDateKey as string)),
    chapters: [...chapters].sort((a, b) => b.startDateKey.localeCompare(a.startDateKey)),
    clubTotalKg: round2(clubTotal),
    clubBasis: 'e1rm',
  };
}
