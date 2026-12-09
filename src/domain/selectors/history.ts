import {
  addDaysToDateKey,
  computeWorkoutVolumeKg,
  getWorkingSetsCount,
  hasCompletedWorkingSets,
} from '../analytics';
import { formatSetCount } from '../formatters';
import type { WorkoutRecord } from '../types';

export interface SessionVolumePoint {
  readonly id: string;
  readonly dateKey: string;
  readonly value: number;
  readonly label: string;
}

export function selectSessionVolumeTrend(
  workouts: readonly WorkoutRecord[],
  windowDays: 7 | 30 | 90,
  anchorDateKey: string
): SessionVolumePoint[] {
  const firstDate = addDaysToDateKey(anchorDateKey, -windowDays + 1);
  return workouts
    .filter(
      (workout) =>
        hasCompletedWorkingSets(workout) &&
        workout.dateKey >= firstDate &&
        workout.dateKey <= anchorDateKey
    )
    .slice()
    .sort((a, b) => {
      const byDate = a.dateKey.localeCompare(b.dateKey);
      return byDate || (a.startTime ?? '').localeCompare(b.startTime ?? '');
    })
    .map((workout) => ({
      id: workout.id,
      dateKey: workout.dateKey,
      value: computeWorkoutVolumeKg(workout),
      label: formatSetCount(getWorkingSetsCount(workout)),
    }));
}
