/**
 * HAKI 4-Stage Offline Exercise Fuzzy Matcher — 100% Pure TypeScript (Zero DOM)
 *
 * Stage 1: Normalize line (strip bullets, numbering, emojis, WhatsApp prefixes, punctuation).
 * Stage 2: Expand lexicon synonyms and extract explicit equipment hint.
 * Stage 3: Score every catalog + custom lift via order-independent token overlap,
 *          equipment-locked bonus/penalty (so "incline db press" NEVER matches Barbell),
 *          and typo-tolerant Damerau-Levenshtein similarity.
 * Stage 4: Return best match, confidence band ('high'|'medium'|'low'), and top-3 candidates.
 */

import { getAllExercises } from '../exercises/catalog';
import type { ExerciseDefinition } from '../types';
import { extractEquipmentHint, normalizeExerciseLine } from './lexicon';
import type { ExerciseMatchCandidate, ExerciseMatchResult } from './types';

const STOP_WORDS = new Set(['the', 'of', 'with', 'on', 'a', 'an', 'to', 'for', 'and', 'at']);

function tokenize(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
}

/**
 * Optimal string alignment (restricted Damerau-Levenshtein) distance for typo tolerance.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= n; j += 1) dp[0]![j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2]![j - 2]! + cost);
      }
      dp[i]![j] = val;
    }
  }
  return dp[m]![n]!;
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length >= 3 && b.startsWith(a)) return 0.9;
  if (b.length >= 3 && a.startsWith(b)) return 0.9;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  const dist = damerauLevenshtein(a, b);
  if (dist === 1 && maxLen >= 4) return 0.88;
  if (dist === 2 && maxLen >= 6) return 0.76;
  return Math.max(0, 1 - dist / maxLen);
}

function buildSearchStrings(def: ExerciseDefinition): string[] {
  const names = [def.name, ...(def.legacyNames ?? []), ...(def.aliases ?? [])];
  return names.map((n) => normalizeExerciseLine(n)).filter(Boolean);
}

export function matchExerciseNameOffline(
  rawName: string,
  customExercises: readonly ExerciseDefinition[] = [],
): ExerciseMatchResult {
  const cleanedRaw = rawName.trim();
  const normalized = normalizeExerciseLine(cleanedRaw);
  const hint = extractEquipmentHint(cleanedRaw);

  if (!normalized) {
    return {
      exerciseId: null,
      exerciseName: cleanedRaw || 'Custom Exercise',
      equipment: hint.equipment,
      confidence: 'low',
      score: 0,
      candidates: [],
      detectedEquipmentHint: hint.equipment,
    };
  }

  const queryTokens = tokenize(normalized);
  const all = getAllExercises(customExercises);
  const scored: ExerciseMatchCandidate[] = [];

  for (const def of all) {
    const variants = buildSearchStrings(def);
    let bestVariantScore = 0;

    for (const variant of variants) {
      if (variant === normalized) {
        bestVariantScore = Math.max(bestVariantScore, 1.0);
        continue;
      }

      const candTokens = tokenize(variant);
      if (candTokens.length === 0 || queryTokens.length === 0) continue;

      // Order-independent fuzzy token-set recall & precision
      let qHitSum = 0;
      for (const qt of queryTokens) {
        let bestTok = 0;
        for (const ct of candTokens) {
          const sim = tokenSimilarity(qt, ct);
          if (sim > bestTok) bestTok = sim;
        }
        qHitSum += bestTok;
      }
      const queryRecall = qHitSum / queryTokens.length;

      let cHitSum = 0;
      for (const ct of candTokens) {
        let bestTok = 0;
        for (const qt of queryTokens) {
          const sim = tokenSimilarity(ct, qt);
          if (sim > bestTok) bestTok = sim;
        }
        cHitSum += bestTok;
      }
      const candPrecision = cHitSum / candTokens.length;

      const wholeSim = 1 - damerauLevenshtein(normalized, variant) / Math.max(normalized.length, variant.length, 1);
      const tokenF1 =
        queryRecall + candPrecision > 0
          ? (2 * queryRecall * candPrecision) / (queryRecall + candPrecision)
          : 0;

      const combined = queryRecall * 0.52 + tokenF1 * 0.34 + Math.max(0, wholeSim) * 0.14;
      if (combined > bestVariantScore) bestVariantScore = combined;
    }

    // Equipment-locked scoring: explicit equipment keywords strongly lock alignment
    let eqAdjust = 0;
    if (hint.equipment !== null) {
      if (def.equipment === hint.equipment) {
        eqAdjust += 0.14;
      } else {
        // Strong penalty so "incline db press" / "press incline dumbbell" NEVER matches Barbell
        eqAdjust -= 0.42;
      }
    }
    if (hint.isSmith) {
      eqAdjust += def.name.toLowerCase().includes('smith') ? 0.18 : -0.35;
    }
    if (hint.isEz) {
      eqAdjust += def.name.toLowerCase().includes('ez') ? 0.14 : -0.18;
    }

    // Incline/decline/flat/seated modifier alignment
    const qIncline = /\bincline\b/.test(normalized);
    const cIncline = /\bincline\b/.test(def.name.toLowerCase());
    if (qIncline && cIncline) eqAdjust += 0.08;
    if (qIncline && !cIncline) eqAdjust -= 0.14;

    const finalScore = Math.max(0, Math.min(1, Math.round((bestVariantScore + eqAdjust) * 1000) / 1000));
    if (finalScore >= 0.32) {
      scored.push({
        exerciseId: def.id,
        name: def.name,
        equipment: def.equipment,
        score: finalScore,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const top3 = scored.slice(0, 3);
  const top = top3[0];

  if (!top || top.score < 0.56) {
    return {
      exerciseId: null,
      exerciseName: cleanedRaw,
      equipment: hint.equipment,
      confidence: 'low',
      score: top?.score ?? 0,
      candidates: top3,
      detectedEquipmentHint: hint.equipment,
    };
  }

  const confidence: ExerciseMatchResult['confidence'] =
    top.score >= 0.82 ? 'high' : top.score >= 0.66 ? 'medium' : 'low';

  return {
    exerciseId: top.exerciseId,
    exerciseName: top.name,
    equipment: top.equipment,
    confidence,
    score: top.score,
    candidates: top3,
    detectedEquipmentHint: hint.equipment,
  };
}
