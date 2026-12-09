import type { WeightEntry } from '../types';

/**
 * Bodyweight on (or nearest to) a date: the latest weigh-in on/before `dateKey`, otherwise the
 * earliest weigh-in after it. Returns null when there are no usable weigh-ins.
 */
export function resolveBodyweightKgAt(
  weights: readonly WeightEntry[] | null | undefined,
  dateKey: string
): number | null {
  if (!weights || weights.length === 0) return null;
  let before: WeightEntry | null = null;
  let after: WeightEntry | null = null;
  for (const w of weights) {
    if (!Number.isFinite(w.weightKg) || w.weightKg <= 0 || !w.dateKey) continue;
    if (w.dateKey <= dateKey) {
      if (!before || w.dateKey >= before.dateKey) before = w;
    } else if (!after || w.dateKey < after.dateKey) {
      after = w;
    }
  }
  return (before ?? after)?.weightKg ?? null;
}

/**
 * Pre-indexed O(log W) resolver for hot multi-thousand-workout loops (`buildLiftDossier`, `computePassport`).
 */
export function createBodyweightResolver(
  weights: readonly WeightEntry[] | null | undefined
): (dateKey: string) => number | null {
  if (!weights || weights.length === 0) return () => null;
  const valid = weights
    .filter((w) => Number.isFinite(w.weightKg) && w.weightKg > 0 && Boolean(w.dateKey))
    .slice()
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  if (valid.length === 0) return () => null;
  if (valid.length === 1) {
    const only = valid[0]!.weightKg;
    return () => only;
  }

  return (dateKey: string) => {
    let lo = 0;
    let hi = valid.length - 1;
    let bestBefore = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (valid[mid]!.dateKey <= dateKey) {
        bestBefore = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return bestBefore >= 0 ? valid[bestBefore]!.weightKg : valid[0]!.weightKg;
  };
}
