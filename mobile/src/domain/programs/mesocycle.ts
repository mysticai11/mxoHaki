/**
 * Mesocycle planner: Week 1 -> Week N (+ optional deload) with a progressive RIR ramp and optional
 * volume ramp. Pure date math over date keys.
 */

import { addDaysToDateKey, diffDateKeys } from '../core/dateKey';
import { clamp } from '../core/stats';
import type { ProgramDay, WorkoutRecord } from '../types';

export type MesocycleWeekKind = 'accumulation' | 'deload';

export interface MesocycleWeek {
  /** 1-based position inside the block. */
  readonly index: number;
  readonly kind: MesocycleWeekKind;
  readonly label: string;
  readonly startDateKey: string;
  readonly endDateKey: string;
  readonly targetRir: number;
  /** Extra sets added to each lift with at least 2 sets (0 on week 1). */
  readonly setsDelta: number;
  /** Multiplier on sets (deload < 1). */
  readonly setsMultiplier: number;
  /** Multiplier on prescribed load (deload < 1). */
  readonly loadMultiplier: number;
}

export interface Mesocycle {
  readonly id: string;
  readonly name: string;
  readonly startDateKey: string;
  readonly endDateKey: string;
  readonly weeks: readonly MesocycleWeek[];
  readonly programId: string | null;
}

export interface PlanMesocycleParams {
  readonly id: string;
  readonly name?: string;
  readonly startDateKey: string;
  /** Accumulation weeks (4–8). Default 6. */
  readonly accumulationWeeks?: number;
  readonly includeDeload?: boolean;
  readonly startRir?: number;
  readonly endRir?: number;
  /** Total extra sets by the final accumulation week. Default 2. */
  readonly volumeRampSets?: number;
  readonly deloadRir?: number;
  readonly programId?: string | null;
}

export function planMesocycle(params: PlanMesocycleParams): Mesocycle {
  const accumulation = clamp(Math.round(params.accumulationWeeks ?? 6), 3, 10);
  const startRir = clamp(params.startRir ?? 3, 0, 5);
  const endRir = clamp(params.endRir ?? 1, 0, startRir);
  const ramp = Math.max(0, Math.round(params.volumeRampSets ?? 2));
  const includeDeload = params.includeDeload ?? true;
  const weeks: MesocycleWeek[] = [];

  for (let i = 0; i < accumulation; i++) {
    const t = accumulation === 1 ? 1 : i / (accumulation - 1);
    const start = addDaysToDateKey(params.startDateKey, i * 7);
    weeks.push({
      index: i + 1,
      kind: 'accumulation',
      label: 'Week ' + String(i + 1),
      startDateKey: start,
      endDateKey: addDaysToDateKey(start, 6),
      targetRir: Math.round(startRir + (endRir - startRir) * t),
      setsDelta: Math.round(ramp * t),
      setsMultiplier: 1,
      loadMultiplier: 1,
    });
  }
  if (includeDeload) {
    const start = addDaysToDateKey(params.startDateKey, accumulation * 7);
    weeks.push({
      index: accumulation + 1,
      kind: 'deload',
      label: 'Deload',
      startDateKey: start,
      endDateKey: addDaysToDateKey(start, 6),
      targetRir: clamp(params.deloadRir ?? 4, 0, 6),
      setsDelta: 0,
      setsMultiplier: 0.5,
      loadMultiplier: 0.9,
    });
  }
  return {
    id: params.id,
    name: params.name ?? 'Training Block',
    startDateKey: params.startDateKey,
    endDateKey: weeks[weeks.length - 1]!.endDateKey,
    weeks,
    programId: params.programId ?? null,
  };
}

export function getMesocycleWeekForDate(meso: Mesocycle, dateKey: string): MesocycleWeek | null {
  return meso.weeks.find((w) => dateKey >= w.startDateKey && dateKey <= w.endDateKey) ?? null;
}

export interface MesocycleProgress {
  readonly status: 'upcoming' | 'active' | 'complete';
  readonly week: MesocycleWeek | null;
  readonly percent: number;
  readonly daysRemaining: number;
}

export function getMesocycleProgress(meso: Mesocycle, todayKey: string): MesocycleProgress {
  const total = diffDateKeys(meso.startDateKey, meso.endDateKey) + 1;
  if (todayKey < meso.startDateKey) return { status: 'upcoming', week: null, percent: 0, daysRemaining: diffDateKeys(todayKey, meso.startDateKey) };
  if (todayKey > meso.endDateKey) return { status: 'complete', week: null, percent: 100, daysRemaining: 0 };
  const elapsed = diffDateKeys(meso.startDateKey, todayKey) + 1;
  return {
    status: 'active',
    week: getMesocycleWeekForDate(meso, todayKey),
    percent: Math.round((elapsed / total) * 100),
    daysRemaining: diffDateKeys(todayKey, meso.endDateKey),
  };
}

/** Applies the week's set and RIR targets to a program day (does not touch weights; the engine does that). */
export function applyMesocycleWeekToDay(day: ProgramDay, week: MesocycleWeek): ProgramDay {
  return {
    ...day,
    lifts: day.lifts.map((l) => {
      const base = l.sets >= 2 ? l.sets + week.setsDelta : l.sets;
      const sets = Math.max(1, Math.round(base * week.setsMultiplier));
      return { ...l, sets, targetRir: week.targetRir };
    }),
  };
}

// ----------------------------- Training chapters (archive) ------------------------------------

export interface TrainingChapter {
  readonly id: string;
  readonly name: string;
  readonly mesocycleId: string;
  readonly startDateKey: string;
  readonly endDateKey: string;
  readonly workoutCount: number;
  readonly totalSets: number;
  readonly totalReps: number;
  readonly durationMinutes: number;
  readonly activeDays: number;
}

export function buildChapter(meso: Mesocycle, workouts: readonly WorkoutRecord[]): TrainingChapter {
  const inRange = workouts.filter((w) => w.dateKey >= meso.startDateKey && w.dateKey <= meso.endDateKey);
  let sets = 0;
  let reps = 0;
  for (const w of inRange) {
    for (const e of w.exercises) {
      for (const s of e.sets) {
        if (s.isCompleted !== false && s.setType !== 'warmup') {
          sets += 1;
          reps += s.reps ?? 0;
        }
      }
    }
  }
  return {
    id: 'chapter_' + meso.id,
    name: meso.name,
    mesocycleId: meso.id,
    startDateKey: meso.startDateKey,
    endDateKey: meso.endDateKey,
    workoutCount: inRange.length,
    totalSets: sets,
    totalReps: reps,
    durationMinutes: inRange.reduce((t, w) => t + (w.durationMinutes || 0), 0),
    activeDays: new Set(inRange.map((w) => w.dateKey)).size,
  };
}

/** Archives every finished mesocycle that isn't archived yet. Idempotent. */
export function archiveFinishedMesocycles(
  mesocycles: readonly Mesocycle[],
  workouts: readonly WorkoutRecord[],
  todayKey: string,
  existing: readonly TrainingChapter[] = []
): TrainingChapter[] {
  const have = new Set(existing.map((c) => c.mesocycleId));
  const added = mesocycles.filter((m) => m.endDateKey < todayKey && !have.has(m.id)).map((m) => buildChapter(m, workouts));
  return [...existing, ...added];
}
