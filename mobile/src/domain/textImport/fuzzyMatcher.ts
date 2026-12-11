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

export const MAX_MATCHER_NAME_LENGTH = 80;
export const MAX_TOKEN_SIMILARITY_LENGTH = 48;
const MAX_QUERY_TOKENS = 12;

function tokenize(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
}

/**
 * Optimal string alignment (restricted Damerau-Levenshtein) distance for typo tolerance.
 * Uses 3 rolling Int32Array rows (`O(min(m, n))` memory, zero 2D array allocations).
 */
export function damerauLevenshtein(a: string, b: string): number {
  let s1 = a;
  let s2 = b;
  if (s1.length < s2.length) {
    s1 = b;
    s2 = a;
  }
  const m = s1.length;
  const n = s2.length;
  if (n === 0) return m;
  if (s1 === s2) return 0;

  let prev2 = new Int32Array(n + 1);
  let prev1 = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);

  for (let j = 0; j <= n; j += 1) {
    prev1[j] = j;
  }

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = s1.charCodeAt(i - 1);
    const caPrev = i > 1 ? s1.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= n; j += 1) {
      const cb = s2.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      const del = prev1[j]! + 1;
      const ins = curr[j - 1]! + 1;
      const sub = prev1[j - 1]! + cost;
      let val = del < ins ? del : ins;
      if (sub < val) val = sub;
      if (i > 1 && j > 1 && ca === s2.charCodeAt(j - 2) && caPrev === cb) {
        const trans = prev2[j - 2]! + cost;
        if (trans < val) val = trans;
      }
      curr[j] = val;
    }
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }
  return prev1[n]!;
}

export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0 || maxLen > MAX_TOKEN_SIMILARITY_LENGTH) return 0;
  if (Math.abs(a.length - b.length) > Math.max(4, Math.floor(maxLen * 0.6))) return 0;
  if (a.length >= 3 && b.startsWith(a)) return 0.9;
  if (b.length >= 3 && a.startsWith(b)) return 0.9;
  const dist = damerauLevenshtein(a, b);
  if (dist === 1 && maxLen >= 4) return 0.88;
  if (dist === 2 && maxLen >= 6) return 0.76;
  return Math.max(0, 1 - dist / maxLen);
}

interface PreparedVariant {
  readonly normalized: string;
  readonly tokens: readonly string[];
}

interface PreparedExercise {
  readonly def: ExerciseDefinition;
  readonly lowerName: string;
  readonly hasIncline: boolean;
  readonly variants: readonly PreparedVariant[];
}

function prepareExercise(def: ExerciseDefinition): PreparedExercise {
  const names = [def.name, ...(def.legacyNames ?? []), ...(def.aliases ?? [])];
  const variants: PreparedVariant[] = [];
  for (const n of names) {
    const norm = normalizeExerciseLine(n.slice(0, MAX_MATCHER_NAME_LENGTH)).slice(
      0,
      MAX_MATCHER_NAME_LENGTH
    );
    if (!norm) continue;
    variants.push({
      normalized: norm,
      tokens: tokenize(norm),
    });
  }
  const lowerName = def.name.toLowerCase();
  return {
    def,
    lowerName,
    hasIncline: /\bincline\b/.test(lowerName),
    variants,
  };
}

let cachedBuiltInPrepared: readonly PreparedExercise[] | null = null;

function getPreparedCatalog(customExercises: readonly ExerciseDefinition[]): readonly PreparedExercise[] {
  if (!cachedBuiltInPrepared) {
    cachedBuiltInPrepared = getAllExercises([]).map(prepareExercise);
  }
  if (customExercises.length === 0) {
    return cachedBuiltInPrepared;
  }
  return [...cachedBuiltInPrepared, ...customExercises.map(prepareExercise)];
}

export function matchExerciseNameOffline(
  rawName: string,
  customExercises: readonly ExerciseDefinition[] = [],
): ExerciseMatchResult {
  const cleanedRaw = rawName.trim().slice(0, MAX_MATCHER_NAME_LENGTH);
  const normalized = normalizeExerciseLine(cleanedRaw).slice(0, MAX_MATCHER_NAME_LENGTH);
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

  const queryTokens = tokenize(normalized).slice(0, MAX_QUERY_TOKENS);
  const preparedAll = getPreparedCatalog(customExercises);
  const scored: ExerciseMatchCandidate[] = [];
  const qIncline = /\bincline\b/.test(normalized);

  for (const item of preparedAll) {
    const { def, variants, lowerName, hasIncline } = item;
    let bestVariantScore = 0;

    for (const variant of variants) {
      if (variant.normalized === normalized) {
        bestVariantScore = 1.0;
        break;
      }

      const candTokens = variant.tokens;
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

      const maxWholeLen = Math.max(normalized.length, variant.normalized.length, 1);
      const wholeSim =
        Math.abs(normalized.length - variant.normalized.length) >
        Math.max(12, Math.floor(maxWholeLen * 0.7))
          ? 0
          : 1 - damerauLevenshtein(normalized, variant.normalized) / maxWholeLen;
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
      eqAdjust += lowerName.includes('smith') ? 0.18 : -0.35;
    }
    if (hint.isEz) {
      eqAdjust += lowerName.includes('ez') ? 0.14 : -0.18;
    }

    // Incline/decline/flat/seated modifier alignment
    if (qIncline && hasIncline) eqAdjust += 0.08;
    if (qIncline && !hasIncline) eqAdjust -= 0.14;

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
