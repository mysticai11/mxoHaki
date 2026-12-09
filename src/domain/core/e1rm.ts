/**
 * Effort-aware e1RM + rep-max estimation (Epley family).
 *
 * The legacy `computeE1RM` (analytics) is intentionally strict (<= 10 reps). This module adds the
 * "reps + RIR" variant used by the Dossier and an inverse (weight for N reps) used by the
 * Rep-Max Matrix, Swap load converter and Fresh Generator. Everything beyond 10 effective reps is
 * an ESTIMATE and callers must label it as such.
 */

import { round2 } from './stats';

export const MAX_EFFECTIVE_REPS = 12;
export const REP_MAX_MATRIX_REPS = [1, 3, 5, 8, 10, 12] as const;
export type RepMaxReps = (typeof REP_MAX_MATRIX_REPS)[number];

/** `reps + RIR` (RIR clamped 0..4). Returns null when the set can't produce a trustworthy e1RM. */
export function effectiveReps(reps: number, rir: number | null | undefined): number | null {
  if (!Number.isFinite(reps) || reps < 1) return null;
  const r = typeof rir === 'number' && Number.isFinite(rir) ? Math.min(4, Math.max(0, rir)) : 0;
  const eff = reps + r;
  return eff > MAX_EFFECTIVE_REPS ? null : eff;
}

/** Epley e1RM using effective reps (reps + RIR). `1` effective rep returns the weight itself. */
export function computeEffortE1RM(
  weightKg: number | null | undefined,
  reps: number | null | undefined,
  rir?: number | null
): number | null {
  if (weightKg === null || weightKg === undefined || reps === null || reps === undefined) return null;
  if (!Number.isFinite(weightKg) || weightKg <= 0) return null;
  const eff = effectiveReps(reps, rir);
  if (eff === null) return null;
  return eff === 1 ? round2(weightKg) : round2(weightKg * (1 + eff / 30));
}

/** Weight that should be liftable for exactly `reps` reps given an e1RM. */
export function estimateWeightForReps(e1rmKg: number, reps: number): number {
  if (!Number.isFinite(e1rmKg) || e1rmKg <= 0 || !Number.isFinite(reps) || reps < 1) return 0;
  if (reps === 1) return round2(e1rmKg);
  return round2(e1rmKg / (1 + reps / 30));
}

export interface RepMaxEstimate {
  readonly reps: RepMaxReps;
  readonly weightKg: number;
  /** True when this value is extrapolated (> 10 reps or pure formula, never a measured set). */
  readonly isEstimate: true;
}

export function buildRepMaxEstimates(e1rmKg: number | null | undefined): RepMaxEstimate[] {
  if (e1rmKg === null || e1rmKg === undefined || !Number.isFinite(e1rmKg) || e1rmKg <= 0) return [];
  return REP_MAX_MATRIX_REPS.map((reps) => ({
    reps,
    weightKg: estimateWeightForReps(e1rmKg, reps),
    isEstimate: true as const,
  }));
}
