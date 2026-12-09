/**
 * Bodyweight-relative strength standards (v1).
 *
 * These ratios are HAKI's own approximate benchmarks (e1RM / bodyweight), written for this app and
 * versioned so they can be tuned without code changes elsewhere. They are coaching guides, not
 * rankings: always label them "approximate" in the UI.
 */

export const STRENGTH_STANDARDS_VERSION = 1;

export type StrengthLevel = 'beginner' | 'novice' | 'intermediate' | 'advanced' | 'elite';
export const STRENGTH_LEVELS: readonly StrengthLevel[] = ['beginner', 'novice', 'intermediate', 'advanced', 'elite'];
export type StandardsSex = 'male' | 'female' | 'unspecified';

/** [novice, intermediate, advanced, elite] multiples of bodyweight. */
type Ladder = readonly [number, number, number, number];

const TABLE: Readonly<Record<string, { readonly male: Ladder; readonly female: Ladder }>> = {
  bench: { male: [0.75, 1.15, 1.55, 1.95], female: [0.45, 0.7, 1.0, 1.3] },
  incline_bench: { male: [0.6, 0.95, 1.3, 1.65], female: [0.35, 0.58, 0.85, 1.1] },
  back_squat: { male: [1.0, 1.5, 2.0, 2.5], female: [0.7, 1.1, 1.5, 1.95] },
  front_squat: { male: [0.8, 1.2, 1.6, 2.0], female: [0.55, 0.9, 1.2, 1.55] },
  deadlift: { male: [1.25, 1.75, 2.3, 2.8], female: [0.9, 1.35, 1.8, 2.3] },
  rdl: { male: [1.0, 1.5, 2.0, 2.5], female: [0.7, 1.1, 1.5, 1.95] },
  ohp: { male: [0.5, 0.75, 1.0, 1.3], female: [0.3, 0.45, 0.65, 0.85] },
  barbell_row: { male: [0.6, 0.9, 1.2, 1.55], female: [0.4, 0.6, 0.85, 1.1] },
  hip_thrust: { male: [1.0, 1.6, 2.3, 3.0], female: [0.8, 1.4, 2.0, 2.7] },
  pull_ups: { male: [1.0, 1.25, 1.5, 1.85], female: [0.8, 1.0, 1.25, 1.55] },
  chin_ups: { male: [1.0, 1.3, 1.6, 1.95], female: [0.8, 1.05, 1.3, 1.6] },
  dips: { male: [1.0, 1.3, 1.7, 2.1], female: [0.8, 1.05, 1.4, 1.75] },
};

export function hasStrengthStandard(exerciseId: string): boolean {
  return exerciseId in TABLE;
}

export interface StrengthStandardResult {
  readonly version: number;
  readonly exerciseId: string;
  readonly level: StrengthLevel;
  readonly nextLevel: StrengthLevel | null;
  readonly bodyweightRatio: number;
  /** Thresholds in kg for novice, intermediate, advanced, elite at the supplied bodyweight. */
  readonly thresholdsKg: Readonly<Record<'novice' | 'intermediate' | 'advanced' | 'elite', number>>;
  readonly nextTargetKg: number | null;
  /** 0..1 progress between the current level threshold and the next one. */
  readonly progressToNext: number;
}

function ladderFor(exerciseId: string, sex: StandardsSex): Ladder | null {
  const row = TABLE[exerciseId];
  if (!row) return null;
  if (sex === 'male') return row.male;
  if (sex === 'female') return row.female;
  return row.male.map((m, i) => (m + row.female[i]!) / 2) as unknown as Ladder;
}

export function evaluateStrengthStandard(params: {
  readonly exerciseId: string;
  readonly e1rmKg: number | null | undefined;
  readonly bodyweightKg: number | null | undefined;
  readonly sex?: StandardsSex;
}): StrengthStandardResult | null {
  const { exerciseId, e1rmKg, bodyweightKg, sex = 'unspecified' } = params;
  if (!e1rmKg || e1rmKg <= 0 || !bodyweightKg || bodyweightKg <= 0) return null;
  const ladder = ladderFor(exerciseId, sex);
  if (!ladder) return null;
  const ratio = e1rmKg / bodyweightKg;
  const thresholds = ladder.map((r) => Math.round(r * bodyweightKg * 4) / 4);
  let idx = -1;
  for (let i = 0; i < ladder.length; i++) if (ratio >= ladder[i]!) idx = i;
  const level = STRENGTH_LEVELS[idx + 1]!;
  const nextLevel = idx + 2 < STRENGTH_LEVELS.length ? STRENGTH_LEVELS[idx + 2]! : null;
  const lowerRatio = idx >= 0 ? ladder[idx]! : 0;
  const upperRatio = idx + 1 < ladder.length ? ladder[idx + 1]! : null;
  const progress = upperRatio === null ? 1 : Math.min(1, Math.max(0, (ratio - lowerRatio) / (upperRatio - lowerRatio)));
  return {
    version: STRENGTH_STANDARDS_VERSION,
    exerciseId,
    level,
    nextLevel,
    bodyweightRatio: Math.round(ratio * 100) / 100,
    thresholdsKg: { novice: thresholds[0]!, intermediate: thresholds[1]!, advanced: thresholds[2]!, elite: thresholds[3]! },
    nextTargetKg: upperRatio === null ? null : Math.round(upperRatio * bodyweightKg * 4) / 4,
    progressToNext: Math.round(progress * 100) / 100,
  };
}
