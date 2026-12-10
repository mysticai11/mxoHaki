/**
 * Shared fuzzy exercise matcher — used by the Notes Parser and every CSV importer.
 *
 * Resolution ladder (first hit wins, highest confidence first):
 *   1. exact id / legacy id / catalog name            -> 1.00
 *   2. exact alias (curated table + custom aliases)   -> 0.97
 *   3. normalized-token fuzzy score (Dice + token overlap + Levenshtein + equipment/qualifier bonus)
 *
 * It never silently accepts a low-confidence match: callers get ranked candidates plus a `status`
 * and decide what to do (auto-accept, ask the user, or leave unmatched).
 */

import { getAllExercises, normalizeExerciseName } from '../exercises/catalog';
import { getExerciseAliases } from '../exercises/meta';
import type { ExerciseDefinition } from '../types';

export type MatchStatus = 'exact' | 'confident' | 'ambiguous' | 'low' | 'unmatched';

export interface MatchCandidate {
  readonly exerciseId: string;
  readonly name: string;
  /** 0..1 */
  readonly confidence: number;
  readonly reason: 'id' | 'name' | 'alias' | 'fuzzy';
}

export interface ExerciseMatchResult {
  readonly query: string;
  readonly normalizedQuery: string;
  readonly status: MatchStatus;
  readonly best: MatchCandidate | null;
  readonly candidates: readonly MatchCandidate[];
}

export interface MatchOptions {
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly maxCandidates?: number;
  /** >= this and clearly ahead of runner-up => `confident`. Default 0.82. */
  readonly confidentThreshold?: number;
  /** Below this => `unmatched`. Default 0.45. */
  readonly minThreshold?: number;
  /** Minimum lead over the runner-up for `confident`. Default 0.06. */
  readonly marginThreshold?: number;
}

const TOKEN_SYNONYMS: Readonly<Record<string, string>> = {
  bb: 'barbell',
  barbell: 'barbell',
  db: 'dumbbell',
  dbs: 'dumbbell',
  dumbbells: 'dumbbell',
  dumbell: 'dumbbell',
  dumbel: 'dumbbell',
  kb: 'kettlebell',
  smith: 'smith',
  ez: 'ez',
  ups: 'up',
  raises: 'raise',
  curls: 'curl',
  presses: 'press',
  rows: 'row',
  squats: 'squat',
  lunges: 'lunge',
  extensions: 'extension',
  flyes: 'fly',
  flys: 'fly',
  flye: 'fly',
  pulldowns: 'pulldown',
  pushdowns: 'pushdown',
  deadlifts: 'deadlift',
  dips: 'dip',
  crunches: 'crunch',
  thrusts: 'thrust',
  shrugs: 'shrug',
  bench: 'bench',
  incl: 'incline',
  decl: 'decline',
  rdls: 'rdl',
  tricep: 'triceps',
  bicep: 'biceps',
  lat: 'lat',
  lats: 'lat',
  delts: 'delt',
  wt: 'weighted',
};

const NOISE_TOKENS = new Set(['the', 'a', 'an', 'with', 'on', 'machine', 'exercise', 'of', 'and']);

function tokenize(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter(Boolean)
    .map((t) => TOKEN_SYNONYMS[t] ?? t)
    .filter((t) => !NOISE_TOKENS.has(t));
}

/** Normalizes names, also stripping parenthetical equipment hints like "Bench Press (Barbell)". */
export function normalizeForMatch(raw: string): string {
  const withoutParens = raw.replace(/\(([^)]*)\)/g, ' $1 ');
  return tokenize(normalizeExerciseName(withoutParens)).join(' ');
}

function bigrams(s: string): string[] {
  const t = s.replace(/\s+/g, ' ');
  if (t.length < 2) return [t];
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const counts = new Map<string, number>();
  for (const g of A) counts.set(g, (counts.get(g) ?? 0) + 1);
  let overlap = 0;
  for (const g of bigrams(b)) {
    const c = counts.get(g) ?? 0;
    if (c > 0) {
      overlap += 1;
      counts.set(g, c - 1);
    }
  }
  return (2 * overlap) / (A.length + bigrams(b).length);
}

function levenshteinRatio(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(cur[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return 1 - prev[n]! / Math.max(m, n);
}

function tokenScore(qTokens: readonly string[], cTokens: readonly string[]): number {
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const cSet = new Set(cTokens);
  const qSet = new Set(qTokens);
  let hit = 0;
  for (const t of qSet) if (cSet.has(t)) hit += 1;
  const precision = hit / qSet.size; // how much of the query is explained
  const recall = hit / cSet.size; // how much of the candidate is covered
  return precision * 0.65 + recall * 0.35;
}

const QUALIFIERS = ['barbell', 'dumbbell', 'cable', 'smith', 'ez', 'machine', 'incline', 'decline', 'seated', 'standing', 'close', 'wide', 'single', 'weighted', 'assisted'];

function qualifierPenalty(qTokens: readonly string[], cTokens: readonly string[]): number {
  // A qualifier present on the query but contradicted by the candidate is a strong negative signal.
  let penalty = 0;
  const cSet = new Set(cTokens);
  const qSet = new Set(qTokens);
  for (const q of QUALIFIERS) {
    if (qSet.has(q) && !cSet.has(q)) penalty += 0.06;
    if (!qSet.has(q) && cSet.has(q) && q !== 'machine') penalty += 0.03;
  }
  return penalty;
}

interface IndexedExercise {
  readonly def: ExerciseDefinition;
  readonly exactKeys: ReadonlySet<string>;
  readonly aliasKeys: ReadonlySet<string>;
  readonly fuzzyForms: readonly { readonly norm: string; readonly tokens: readonly string[] }[];
}

const indexCache = new WeakMap<readonly ExerciseDefinition[], readonly IndexedExercise[]>();

function buildIndex(all: readonly ExerciseDefinition[]): readonly IndexedExercise[] {
  return all.map((def) => {
    const exactKeys = new Set<string>();
    exactKeys.add(def.id.toLowerCase());
    for (const id of def.legacyIds ?? []) exactKeys.add(id.toLowerCase());
    exactKeys.add(normalizeExerciseName(def.name));
    for (const n of def.legacyNames ?? []) {
      exactKeys.add(normalizeExerciseName(n));
    }
    const aliasKeys = new Set<string>();
    for (const a of getExerciseAliases(def)) {
      aliasKeys.add(normalizeExerciseName(a));
      aliasKeys.add(normalizeForMatch(a));
    }
    const forms = [def.name, ...(def.legacyNames ?? []), ...getExerciseAliases(def)].map((n) => {
      const norm = normalizeForMatch(n);
      return { norm, tokens: norm.split(' ').filter(Boolean) };
    });
    return { def, exactKeys, aliasKeys, fuzzyForms: forms };
  });
}

function getIndex(all: readonly ExerciseDefinition[]): readonly IndexedExercise[] {
  const cached = indexCache.get(all);
  if (cached) return cached;
  const built = buildIndex(all);
  indexCache.set(all, built);
  return built;
}

const baseCatalogCache: { value: readonly ExerciseDefinition[] | null } = { value: null };

function resolveCatalog(custom: readonly ExerciseDefinition[]): readonly ExerciseDefinition[] {
  if (custom.length === 0) {
    if (!baseCatalogCache.value) baseCatalogCache.value = getAllExercises([]);
    return baseCatalogCache.value;
  }
  return getAllExercises(custom);
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function matchExercise(query: string, options: MatchOptions = {}): ExerciseMatchResult {
  const {
    customExercises = [],
    maxCandidates = 5,
    confidentThreshold = 0.82,
    minThreshold = 0.45,
    marginThreshold = 0.06,
  } = options;

  const raw = String(query ?? '').trim();
  const normalizedQuery = normalizeForMatch(raw);
  const rawNorm = normalizeExerciseName(raw);
  if (!normalizedQuery) {
    return { query: raw, normalizedQuery, status: 'unmatched', best: null, candidates: [] };
  }

  const catalog = resolveCatalog(customExercises);
  const index = getIndex(catalog);
  const qTokens = normalizedQuery.split(' ').filter(Boolean);

  const scored: MatchCandidate[] = [];
  for (const item of index) {
    const { def } = item;
    if (item.exactKeys.has(raw.toLowerCase()) || item.exactKeys.has(rawNorm)) {
      scored.push({ exerciseId: def.id, name: def.name, confidence: 1, reason: raw.toLowerCase() === def.id ? 'id' : 'name' });
      continue;
    }
    if (item.aliasKeys.has(rawNorm) || item.aliasKeys.has(normalizedQuery)) {
      scored.push({ exerciseId: def.id, name: def.name, confidence: 0.97, reason: 'alias' });
      continue;
    }
    let best = 0;
    for (const form of item.fuzzyForms) {
      const dice = diceCoefficient(normalizedQuery, form.norm);
      const lev = levenshteinRatio(normalizedQuery, form.norm);
      const tok = tokenScore(qTokens, form.tokens);
      let s = dice * 0.35 + lev * 0.2 + tok * 0.45;
      s -= qualifierPenalty(qTokens, form.tokens);
      if (s > best) best = s;
    }
    const confidence = r3(Math.min(0.95, Math.max(0, best)));
    if (confidence >= minThreshold * 0.8) {
      scored.push({ exerciseId: def.id, name: def.name, confidence, reason: 'fuzzy' });
    }
  }

  scored.sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name));
  const candidates = scored.slice(0, Math.max(1, maxCandidates));
  const best = candidates[0] ?? null;
  if (!best || best.confidence < minThreshold) {
    return { query: raw, normalizedQuery, status: 'unmatched', best: null, candidates };
  }
  const runnerUp = candidates[1];
  let status: MatchStatus;
  if (best.confidence >= 0.995) status = 'exact';
  else if (best.confidence >= confidentThreshold && (!runnerUp || best.confidence - runnerUp.confidence >= marginThreshold)) {
    status = 'confident';
  } else if (best.confidence >= confidentThreshold) status = 'ambiguous';
  else if (best.confidence >= 0.62) status = 'ambiguous';
  else status = 'low';
  return { query: raw, normalizedQuery, status, best, candidates };
}

/** True when the app may use the match without asking the user. */
export function isAutoAcceptable(result: ExerciseMatchResult, minConfidence = 0.82): boolean {
  return (
    (result.status === 'exact' || result.status === 'confident') &&
    result.best !== null &&
    result.best.confidence >= minConfidence
  );
}
