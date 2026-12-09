/**
 * HAKI Offline Duplicate Session Detector — 100% Pure TypeScript (Zero DOM)
 *
 * Fingerprints `(dateKey + sorted canonical exerciseIds + totalSetCount)` against existing
 * workouts so re-importing the same CSV or chat snippet flags duplicates cleanly without
 * duplicating user history.
 */

import { getExerciseById } from '../exercises/catalog';
import type { ExerciseDefinition, WorkoutRecord } from '../types';
import type { ParsedSession } from './types';

function canonicalKey(exerciseId: string | null, fallbackName: string, custom: readonly ExerciseDefinition[]): string {
  if (exerciseId) {
    const cat = getExerciseById(exerciseId, custom);
    return cat ? cat.id : exerciseId;
  }
  return fallbackName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

function buildWorkoutFingerprint(
  dateKey: string,
  exerciseKeys: readonly string[],
  totalSets: number,
): string {
  const sorted = [...exerciseKeys].sort();
  return `${dateKey}|${sorted.join(',')}|${totalSets}`;
}

export function flagDuplicateSessions(
  sessions: readonly ParsedSession[],
  existingWorkouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = [],
): ParsedSession[] {
  const existingExact = new Map<string, WorkoutRecord>();
  const existingByDate = new Map<string, WorkoutRecord[]>();

  for (const w of existingWorkouts) {
    const keys = w.exercises.map((ex) => canonicalKey(ex.exerciseId || null, ex.name, customExercises));
    const totalSets = w.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
    existingExact.set(buildWorkoutFingerprint(w.dateKey, keys, totalSets), w);
    const bucket = existingByDate.get(w.dateKey) ?? [];
    bucket.push(w);
    existingByDate.set(w.dateKey, bucket);
  }

  return sessions.map((session) => {
    const keys = session.exercises.map((ex) =>
      canonicalKey(ex.isCustomFallback ? null : ex.match.exerciseId, ex.customName || ex.rawName, customExercises),
    );
    const totalSets = session.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
    const fp = buildWorkoutFingerprint(session.dateKey, keys, totalSets);

    const exact = existingExact.get(fp);
    if (exact) {
      return {
        ...session,
        isDuplicate: true,
        duplicateReason: `Matches existing "${exact.name}" on ${exact.dateKey} (${totalSets} sets)`,
        skipDuplicate: true,
      };
    }

    // Secondary soft-duplicate check: same dateKey + >=75% exercise overlap + within 1 set
    const sameDay = existingByDate.get(session.dateKey) ?? [];
    const sessSet = new Set(keys);
    for (const candidate of sameDay) {
      const candKeys = candidate.exercises.map((ex) =>
        canonicalKey(ex.exerciseId || null, ex.name, customExercises),
      );
      const candSet = new Set(candKeys);
      let overlap = 0;
      for (const k of sessSet) {
        if (candSet.has(k)) overlap += 1;
      }
      const denom = Math.max(1, Math.max(sessSet.size, candSet.size));
      const candTotalSets = candidate.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
      if (overlap / denom >= 0.75 && Math.abs(candTotalSets - totalSets) <= 1 && totalSets > 0) {
        return {
          ...session,
          isDuplicate: true,
          duplicateReason: `Similar to "${candidate.name}" on ${candidate.dateKey}`,
          skipDuplicate: true,
        };
      }
    }

    return {
      ...session,
      isDuplicate: false,
      duplicateReason: null,
      skipDuplicate: false,
    };
  });
}
