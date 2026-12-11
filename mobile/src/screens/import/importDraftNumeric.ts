/**
 * HAKI Native Numeric Draft Parsing & Sanitization Helpers (`R2.8`)
 *
 * Pure, Node-safe helpers that allow fluid intermediate decimal typing (`"82."` -> `"82.5"`)
 * and empty-field clearing (`""`) without snapping back to stale numbers mid-keystroke.
 */

import { unitToKg } from '../../domain';
import type { WeightUnit } from '../../domain/types';

/**
 * Normalizes comma decimal separators to dots, strips invalid characters,
 * and allows at most one decimal point while preserving trailing `"."` and `""`.
 */
export function sanitizeDecimalInput(raw: string): string {
  const normalized = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const firstDot = normalized.indexOf('.');
  if (firstDot === -1) return normalized;
  const intPart = normalized.slice(0, firstDot);
  const fracPart = normalized.slice(firstDot + 1).replace(/\./g, '');
  return `${intPart}.${fracPart}`;
}

/**
 * Strips non-digit characters while preserving `""` for empty typing.
 */
export function sanitizeIntegerInput(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

export interface ParsedWeightDraft {
  readonly valid: boolean;
  readonly displayWeight: number | null;
  readonly weightKg: number | null;
}

/**
 * Parses a raw weight string into display weight and canonical kilograms.
 * Empty string represents bodyweight / unset (`null`) cleanly.
 */
export function parseWeightDraft(raw: string, unit: WeightUnit): ParsedWeightDraft {
  const cleaned = sanitizeDecimalInput(raw).trim();
  if (cleaned === '') {
    return { valid: true, displayWeight: null, weightKg: null };
  }
  if (cleaned === '.') {
    return { valid: false, displayWeight: null, weightKg: null };
  }
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2000) {
    return { valid: false, displayWeight: null, weightKg: null };
  }
  return {
    valid: true,
    displayWeight: parsed,
    weightKg: unitToKg(parsed, unit),
  };
}

/**
 * Parses a raw reps string and clamps to `[1..200]`. Returns `fallback` when empty/invalid.
 */
export function parseRepsDraft(raw: string, fallback: number | null = null): number | null {
  const cleaned = sanitizeIntegerInput(raw).trim();
  if (cleaned === '') return fallback;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(200, Math.max(1, parsed));
}

/**
 * Parses a raw duration-in-minutes string and clamps to `[1..360]`.
 */
export function parseDurationDraft(raw: string, fallback = 45): number {
  const cleaned = sanitizeIntegerInput(raw).trim();
  if (cleaned === '') return Math.min(360, Math.max(1, Math.round(fallback)));
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return Math.min(360, Math.max(1, Math.round(fallback)));
  }
  return Math.min(360, Math.max(1, parsed));
}
