/**
 * Readiness load deltas: wires the −5 % (RECOVER) and +2.5 % (PUSH) prescriptions into the
 * progression output.
 *
 * Precedence (documented so the two systems never compound by accident):
 *   1. The progression engine / strategy decides the BASE prescription first.
 *   2. Readiness then adjusts that base exactly once — never the already-adjusted number.
 *   3. Never applied to: baseline (no target), bodyweight-only lifts, or a deload week.
 *   4. PUSH never fires on a plateaued lift, and never when the base is already a load jump.
 *   5. RECOVER also raises target RIR by one (stay further from failure).
 */

import { snapToStepKg } from '../core/load';
import { formatLoadDelta, formatPrescriptionSummary } from '../formatters';
import type { WeightUnit } from '../types';
import type { ReadinessBand } from '../fatigue';
import type { LiftPrescription } from './index';
import type { StrategyPrescription } from './strategies';

export const READINESS_LOAD_DELTAS: Readonly<Record<ReadinessBand, number>> = {
  RECOVER: -0.05,
  STEADY: 0,
  PUSH: 0.025,
};

/** Adapter for `useReadinessStore().mode` ('recover' | 'steady' | 'push'). */
export function readinessModeToBand(mode: 'recover' | 'steady' | 'push'): ReadinessBand {
  return mode === 'recover' ? 'RECOVER' : mode === 'push' ? 'PUSH' : 'STEADY';
}

export interface ReadinessAdjustedPrescription extends LiftPrescription {
  readonly readinessBand: ReadinessBand;
  readonly readinessDeltaPct: number;
  readonly baseTargetKg: number | null;
  readonly readinessApplied: boolean;
  readonly readinessNote: string | null;
}

function unchanged(base: LiftPrescription, band: ReadinessBand, note: string | null): ReadinessAdjustedPrescription {
  return {
    ...base,
    readinessBand: band,
    readinessDeltaPct: 0,
    baseTargetKg: base.targetKg,
    readinessApplied: false,
    readinessNote: note,
  };
}

export function applyReadinessLoadDelta(params: {
  readonly prescription: LiftPrescription;
  readonly band: ReadinessBand;
  readonly stepKg: number;
  readonly unit?: WeightUnit;
  readonly isBodyweight?: boolean;
}): ReadinessAdjustedPrescription {
  const { prescription: base, band, stepKg, unit = 'kg', isBodyweight = false } = params;

  if (band === 'STEADY') return unchanged(base, band, null);
  if (base.status === 'baseline' || base.status === 'deload') return unchanged(base, band, null);
  if (base.targetKg === null || base.targetKg <= 0) return unchanged(base, band, null);
  if (isBodyweight && base.targetKg <= 0) return unchanged(base, band, null);

  const baseKg = base.targetKg;
  let nextKg = baseKg;
  let nextRir = base.targetRir;
  let note: string | null = null;

  if (band === 'RECOVER') {
    const reduced = snapToStepKg(baseKg * (1 + READINESS_LOAD_DELTAS.RECOVER), stepKg, 'nearest', unit);
    // Guarantee a real reduction when the rounded value didn't move and there is room to drop a step.
    nextKg = reduced >= baseKg && baseKg > stepKg ? snapToStepKg(baseKg - stepKg, stepKg, 'nearest', unit) : reduced;
    nextRir = Math.min(5, base.targetRir + 1);
    note = 'Readiness is low: load trimmed about 5% and one more rep kept in reserve.';
  } else {
    if (base.isPlateau) return unchanged(base, band, 'Push skipped: this lift is plateaued.');
    if (base.status === 'progress_load') return unchanged(base, band, 'Push skipped: load already increases today.');
    const raised = snapToStepKg(baseKg * (1 + READINESS_LOAD_DELTAS.PUSH), stepKg, 'nearest', unit);
    nextKg = raised > baseKg ? raised : baseKg;
    note = nextKg > baseKg ? 'Readiness is high: load nudged up about 2.5%.' : null;
  }

  if (nextKg === baseKg && nextRir === base.targetRir) return unchanged(base, band, note);

  const diff = Math.round((nextKg - baseKg) * 100) / 100;
  const deltaLabel = diff === 0 ? base.deltaLabel : formatLoadDelta(diff, unit);
  const summaryText = formatPrescriptionSummary({
    status: base.status,
    targetKg: nextKg,
    targetReps: base.targetReps,
    targetRir: nextRir,
    isBodyweight,
    deltaLabel,
    isPlateau: base.isPlateau,
    unit,
  });

  return {
    ...base,
    targetKg: nextKg,
    targetRir: nextRir,
    deltaLabel,
    summaryText,
    reason: note ? `${base.reason} ${note}` : base.reason,
    readinessBand: band,
    readinessDeltaPct: band === 'RECOVER' ? -5 : 2.5,
    baseTargetKg: baseKg,
    readinessApplied: true,
    readinessNote: note,
  };
}

/**
 * Bridges an optional `StrategyPrescription` (from `strategies.ts`) into `applyReadinessLoadDelta`
 * so the caller executes `progression -> optional strategy -> readiness` cleanly without compounding.
 */
export function applyReadinessToStrategyPrescription(params: {
  readonly basePrescription: LiftPrescription;
  readonly strategyPrescription?: StrategyPrescription | null;
  readonly band: ReadinessBand;
  readonly stepKg: number;
  readonly unit?: WeightUnit;
  readonly isBodyweight?: boolean;
}): ReadinessAdjustedPrescription {
  const { basePrescription, strategyPrescription, band, stepKg, unit, isBodyweight } = params;
  if (!strategyPrescription || strategyPrescription.sets.length === 0) {
    return applyReadinessLoadDelta({
      prescription: basePrescription,
      band,
      stepKg,
      unit,
      isBodyweight,
    });
  }
  const leadSet = strategyPrescription.sets[0]!;
  const strategyAsBase: LiftPrescription = {
    ...basePrescription,
    status: strategyPrescription.status,
    targetKg: leadSet.weightKg,
    targetReps: leadSet.reps,
    summaryText: strategyPrescription.summary,
    reason: strategyPrescription.reason,
  };
  return applyReadinessLoadDelta({
    prescription: strategyAsBase,
    band,
    stepKg,
    unit,
    isBodyweight,
  });
}
