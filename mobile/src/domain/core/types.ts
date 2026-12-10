/**
 * HAKI v3 shared domain primitives — 100% pure TypeScript.
 * Additive: nothing in here changes the meaning of existing `src/domain/types.ts` shapes.
 */

/** How a set's entered number maps to real load. */
export type LoadMode =
  | 'external' // entered weight is the total external load (barbell, machine, cable)
  | 'per_side' // entered weight is per hand / per limb (dumbbells, unilateral work)
  | 'bw' // pure bodyweight (entered weight ignored)
  | 'bw_plus' // bodyweight + added external load (weighted pull-ups, dips)
  | 'assisted'; // bodyweight minus assistance (assisted pull-up machine)

export const LOAD_MODES: readonly LoadMode[] = ['external', 'per_side', 'bw', 'bw_plus', 'assisted'];

/** Optional per-set context tags used by Tape Review. */
export type SetContextTag = 'belt' | 'straps' | 'paused' | 'grinder';
export const SET_CONTEXT_TAGS: readonly SetContextTag[] = ['belt', 'straps', 'paused', 'grinder'];

/** 12-axis radar taxonomy (derived from the 14 anatomy regions; see `exercises/meta.ts`). */
export type RadarMuscleId =
  | 'chest'
  | 'lats'
  | 'upper_back'
  | 'shoulders'
  | 'rear_delts'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'core';

export const RADAR_MUSCLE_ORDER: readonly RadarMuscleId[] = [
  'chest',
  'lats',
  'upper_back',
  'shoulders',
  'rear_delts',
  'biceps',
  'triceps',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'core',
];

export type EquipmentProfileId = 'full_gym' | 'dumbbells_only' | 'hotel_bodyweight';

/** A deterministic injected clock. Domain code never calls `Date.now()` directly in new modules. */
export interface Clock {
  readonly nowMs: number;
}

/** Deterministic id factory; the app injects a uuid/ulid generator, tests inject a counter. */
export type IdFactory = (prefix: string) => string;

export function createCounterIdFactory(seed = 0): IdFactory {
  let n = seed;
  return (prefix: string) => {
    n += 1;
    return `${prefix}_${n}`;
  };
}

/** A single non-fatal problem found while parsing/importing/validating. */
export interface DomainIssue {
  readonly code: string;
  readonly message: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly line?: number;
}
