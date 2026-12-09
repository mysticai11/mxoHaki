/**
 * Set-text lexer for gym-note shorthand. Scans left to right with sticky regexes and never throws;
 * anything it cannot read becomes a DomainIssue so the UI can show the exact line to fix.
 *
 * Supported (examples):
 *   80x8, 82.5x6 @1          weight x reps, with RIR
 *   80 x 8 x 3               weight x reps x sets
 *   65kg 3x10  /  3x10 @65kg sets x reps at a weight
 *   40kg - 12, 10, 8         one weight, a list of reps
 *   2x F  /  80x F           sets to failure (weight inherited when omitted)
 *   BW x 10 / BW 3x8 / BW+10 x 8 / +10kg x 8 / -20kg x 8   bodyweight, weighted, assisted
 *   (warmup) 60x5            warm-up marker (applies to the line, or to the preceding set group)
 *   @8 / RPE 8 / RIR 2       effort (bare @N <= 5 is RIR, >= 6 is RPE; RPE converts to RIR)
 */

import type { DomainIssue, LoadMode } from '../core/types';
import { unitToKg } from '../formatters';
import type { SetType, WeightUnit } from '../types';
import type { ParsedSet } from './types';

export interface LexContext {
  readonly line: number;
  readonly defaultUnit: WeightUnit;
  /** Exercise is bodyweight-based (pull-ups, dips…): `3x8` means sets x reps, signs mean BW+/assisted. */
  readonly isBodyweight: boolean;
  /** Last weight used in this exercise, inherited by `2x F` and unweighted `3x10`. */
  readonly lastWeightKg: number | null;
  readonly lastLoadMode: LoadMode | null;
  readonly startInWarmup: boolean;
}

export interface LexResult {
  readonly sets: ParsedSet[];
  readonly notes: string[];
  readonly issues: DomainIssue[];
}

const UNIT = '(kg|kgs|lbs?|#)';
const NUM = '(\\d+(?:\\.\\d+)?)';

const RE = {
  skip: /[\s,;|]+/y,
  warmup: /\(?\s*(?:warm[\s-]?up|w\/u|wu)\s*\)?/iy,
  failSets: new RegExp(`${NUM}\\s*${UNIT}?\\s*[x×*]\\s*(?:f|fail(?:ure)?|amrap|max)(?![a-z])`, 'iy'),
  failBare: /(?:to\s+)?(?:failure|amrap)(?![a-z])|f(?![a-z])/iy,
  weightList: new RegExp(`([+-]?)${NUM}\\s*${UNIT}?\\s*[-–:]\\s*(\\d+(?:\\s*[,/]\\s*\\d+)*)(?![\\d.]|\\s*[x×*])`, 'iy'),
  bw: new RegExp(`(?:bw|bodyweight)\\s*(?:([+-])\\s*${NUM}\\s*${UNIT}?)?\\s*(?:[x×*]\\s*)?(\\d+)(?:\\s*[x×*]\\s*(\\d+))?`, 'iy'),
  bwBare: /(?:bw|bodyweight)(?![a-z])/iy,
  sxr: new RegExp(`([+-]?)${NUM}\\s*${UNIT}?\\s*[x×*]\\s*(\\d+)(?:\\s*[-–]\\s*(\\d+))?(?:\\s*[x×*]\\s*(\\d+))?(?![\\d])`, 'iy'),
  atWeight: new RegExp(`@\\s*${NUM}\\s*${UNIT}`, 'iy'),
  weightOnly: new RegExp(`([+-]?)${NUM}\\s*${UNIT}(?![a-z])`, 'iy'),
  rir: /(?:@\s*rir|rir)\s*[:=]?\s*(\d+(?:\.\d+)?)/iy,
  rpe: /(?:@\s*rpe|rpe)\s*[:=@]?\s*(\d+(?:\.\d+)?)/iy,
  at: /@\s*(\d+(?:\.\d+)?)/iy,
  word: /[a-z][a-z'’-]*/iy,
  junk: /[^\s,;|]+/y,
} as const;

function toKg(value: number, unitText: string | undefined, defaultUnit: WeightUnit): number {
  const u = unitText ? (unitText.toLowerCase().startsWith('k') ? 'kg' : 'lb') : defaultUnit;
  return unitToKg(value, u);
}

function exec(re: RegExp, text: string, pos: number): RegExpExecArray | null {
  re.lastIndex = pos;
  return re.exec(text);
}

interface Pending {
  weightKg: number | null;
  rir: number | null;
  rirSource: 'rir' | 'rpe' | null;
}

export function lexSets(inputText: string, ctx: LexContext): LexResult {
  let text = inputText;
  const sets: ParsedSet[] = [];
  const notes: string[] = [];
  const issues: DomainIssue[] = [];
  const pending: Pending = { weightKg: null, rir: null, rirSource: null };
  let warmupAll = ctx.startInWarmup;
  let lastWeightKg = ctx.lastWeightKg;
  let lastMode: LoadMode | null = ctx.lastLoadMode;
  let groupStart = 0; // index in `sets` where the most recent token's sets begin
  const warn = (code: string, message: string, severity: DomainIssue['severity'] = 'warning') =>
    issues.push({ code, message, severity, line: ctx.line });

  const push = (p: Omit<ParsedSet, 'setType' | 'rir' | 'rirSource'> & { setType?: SetType }, count: number) => {
    groupStart = sets.length;
    for (let i = 0; i < count; i++) {
      sets.push({
        ...p,
        setType: warmupAll ? 'warmup' : p.toFailure ? 'failure' : (p.setType ?? 'working'),
        rir: pending.rir,
        rirSource: pending.rirSource,
      });
    }
    if (p.weightKg !== null) lastWeightKg = p.weightKg;
    lastMode = p.loadMode;
    pending.rir = null;
    pending.rirSource = null;
  };

  const attachEffort = (value: number, kind: 'rir' | 'rpe' | 'at') => {
    let rir: number;
    let source: 'rir' | 'rpe';
    if (kind === 'rir' || (kind === 'at' && value <= 5)) {
      rir = value;
      source = 'rir';
    } else {
      if (value < 5 || value > 10) {
        warn('rpe_out_of_range', 'RPE ' + String(value) + ' is outside 5–10 and was ignored.');
        return;
      }
      rir = Math.max(0, 10 - value);
      source = 'rpe';
    }
    if (rir < 0 || rir > 10) {
      warn('rir_out_of_range', 'RIR ' + String(rir) + ' is outside 0–10 and was ignored.');
      return;
    }
    if (kind === 'at' && value === 5) warn('ambiguous_effort', '@5 was read as RIR 5; write RPE 5 to mean RPE.', 'info');
    if (sets.length > groupStart) {
      for (let i = groupStart; i < sets.length; i++) {
        const s = sets[i]!;
        sets[i] = { ...s, rir, rirSource: source };
      }
    } else {
      pending.rir = rir;
      pending.rirSource = source;
    }
  };

  const signedMode = (sign: string, source: string, atStart: boolean): { mode: LoadMode | null; ok: boolean } => {
    if (sign === '+') return { mode: ctx.isBodyweight ? 'bw_plus' : null, ok: true };
    if (sign === '-' && ctx.isBodyweight && atStart && source.length > 0) return { mode: 'assisted', ok: true };
    return { mode: null, ok: false };
  };

  // "3x10 @65kg": a trailing "@weight" applies to the whole line, so read it before the sets.
  const atMatches = [...text.matchAll(new RegExp(`@\\s*${NUM}\\s*${UNIT}`, 'gi'))];
  if (atMatches.length === 1) {
    pending.weightKg = toKg(Number(atMatches[0]![1]), atMatches[0]![2], ctx.defaultUnit);
    text = text.replace(atMatches[0]![0], ' ');
  }
  let unfilled: { start: number; end: number } | null = null;

  const n = text.length;
  let pos = 0;
  while (pos < n) {
    let m: RegExpExecArray | null;

    if ((m = exec(RE.skip, text, pos))) {
      pos += m[0].length;
      continue;
    }

    if ((m = exec(RE.warmup, text, pos)) && m[0].replace(/[()\s]/g, '').length > 0) {
      if (sets.length === 0) {
        warmupAll = true;
      } else {
        for (let i = groupStart; i < sets.length; i++) sets[i] = { ...sets[i]!, setType: 'warmup' };
      }
      pos += m[0].length;
      continue;
    }

    // RIR / RPE / bare @N (but not "@65kg", handled below as a weight)
    if ((m = exec(RE.rir, text, pos))) {
      attachEffort(Number(m[1]), 'rir');
      pos += m[0].length;
      continue;
    }
    if ((m = exec(RE.rpe, text, pos))) {
      attachEffort(Number(m[1]), 'rpe');
      pos += m[0].length;
      continue;
    }
    if ((m = exec(RE.atWeight, text, pos))) {
      pending.weightKg = toKg(Number(m[1]), m[2], ctx.defaultUnit);
      pos += m[0].length;
      continue;
    }
    if ((m = exec(RE.at, text, pos))) {
      attachEffort(Number(m[1]), 'at');
      pos += m[0].length;
      continue;
    }

    // N x F / 80 x F
    if ((m = exec(RE.failSets, text, pos))) {
      const first = Number(m[1]);
      const hasUnit = Boolean(m[2]);
      let weight: number | null;
      let count: number;
      if (hasUnit || (!ctx.isBodyweight && first > 6 && pending.weightKg === null)) {
        weight = toKg(first, m[2], ctx.defaultUnit);
        count = 1;
      } else {
        count = Math.max(1, Math.min(20, Math.round(first)));
        weight = pending.weightKg ?? lastWeightKg;
        if (weight !== null && pending.weightKg === null) warn('inherit_weight', 'Weight carried over from the previous set.', 'info');
      }
      push(
        { weightKg: weight, reps: null, toFailure: true, loadMode: lastMode ?? (ctx.isBodyweight && weight === null ? 'bw' : 'external'), sourceText: m[0].trim() },
        count
      );
      pos += m[0].length;
      continue;
    }

    // BW x 10 / BW+10 x 8 / BW 3x8
    if ((m = exec(RE.bw, text, pos))) {
      const sign = m[1] ?? '';
      const extra = m[2] ? toKg(Number(m[2]), m[3], ctx.defaultUnit) : 0;
      const a = Number(m[4]);
      const b = m[5] !== undefined ? Number(m[5]) : null;
      const setCount = b !== null ? a : 1;
      const reps = b !== null ? b : a;
      const mode: LoadMode = sign === '+' ? 'bw_plus' : sign === '-' ? 'assisted' : 'bw';
      push(
        { weightKg: mode === 'bw' ? null : extra, reps, toFailure: false, loadMode: mode, sourceText: m[0].trim() },
        Math.max(1, Math.min(30, setCount))
      );
      pos += m[0].length;
      continue;
    }

    // 40kg - 12, 10, 8   (needs a unit OR at least two reps to avoid eating rep ranges like 12-15)
    if ((m = exec(RE.weightList, text, pos))) {
      const reps = m[4]!.split(/[,/]/).map((r) => Number(r.trim()));
      if (m[3] || reps.length >= 2) {
        const sign = m[1] ?? '';
        const atStart = pos === 0 || /\s/.test(text[pos - 1] ?? ' ');
        const sm = signedMode(sign, m[0], atStart);
        const weight = toKg(Number(m[2]), m[3], ctx.defaultUnit);
        const mode: LoadMode = sm.mode ?? (ctx.isBodyweight ? 'bw_plus' : 'external');
        const startLen = sets.length;
        push({ weightKg: weight, reps: 0, toFailure: false, loadMode: sm.mode ?? (ctx.isBodyweight && sign === '+' ? 'bw_plus' : 'external'), sourceText: m[0].trim() }, 0);
        groupStart = startLen;
        for (const r of reps) {
          sets.push({
            weightKg: weight,
            reps: r,
            toFailure: false,
            setType: warmupAll ? 'warmup' : 'working',
            rir: null,
            rirSource: null,
            loadMode: mode === 'bw_plus' && sign !== '+' && !ctx.isBodyweight ? 'external' : mode,
            sourceText: m[0].trim(),
          });
        }
        lastWeightKg = weight;
        pos += m[0].length;
        continue;
      }
    }

    // 80x8 / 3x10 / +10x8 / 80x8x3
    if ((m = exec(RE.sxr, text, pos))) {
      const sign = m[1] ?? '';
      const first = Number(m[2]);
      const unit = m[3];
      const reps = Number(m[4]);
      const repsUpper = m[5] !== undefined ? Number(m[5]) : null;
      const third = m[6] !== undefined ? Number(m[6]) : null;
      const atStart = pos === 0 || /\s/.test(text[pos - 1] ?? ' ');
      const sm = signedMode(sign, m[0], atStart);

      let weight: number | null = null;
      let count = 1;
      let mode: LoadMode = ctx.isBodyweight ? 'bw' : 'external';

      if (third !== null) {
        weight = toKg(first, unit, ctx.defaultUnit);
        count = Math.max(1, Math.min(30, third));
        mode = sm.mode ?? (ctx.isBodyweight ? 'bw_plus' : 'external');
      } else if (unit) {
        weight = toKg(first, unit, ctx.defaultUnit);
        mode = sm.mode ?? (ctx.isBodyweight ? 'bw_plus' : 'external');
      } else if (sm.mode) {
        weight = toKg(first, undefined, ctx.defaultUnit);
        mode = sm.mode;
      } else if (pending.weightKg !== null) {
        count = Math.max(1, Math.min(30, Math.round(first)));
        weight = pending.weightKg;
        mode = ctx.isBodyweight ? 'bw_plus' : 'external';
      } else if (ctx.isBodyweight) {
        count = Math.max(1, Math.min(30, Math.round(first)));
        weight = null;
        mode = 'bw';
      } else if (Number.isInteger(first) && first <= 6) {
        count = first;
        weight = lastWeightKg;
        mode = lastMode ?? 'external';
        if (weight === null) {
          unfilled = { start: sets.length, end: sets.length + count };
          warn('missing_weight', 'No weight found for "' + m[0].trim() + '"; add one (e.g. 60kg 3x10).');
        }
        else warn('inherit_weight', 'Weight carried over from the previous set.', 'info');
      } else {
        weight = toKg(first, undefined, ctx.defaultUnit);
        if (Number.isInteger(first) && first <= 10) {
          warn('ambiguous_sets_or_weight', '"' + m[0].trim() + '" was read as weight x reps; write "3x10" with a weight for sets x reps.', 'info');
        }
      }

      if (repsUpper !== null) warn('rep_range', 'Rep range "' + String(reps) + '-' + String(repsUpper) + '": used ' + String(reps) + '.', 'info');
      if (reps > 100) {
        warn('reps_out_of_range', 'Reps above 100 were skipped.');
      } else {
        push({ weightKg: weight, reps, toFailure: false, loadMode: mode, sourceText: m[0].trim() }, count);
      }
      pos += m[0].length;
      continue;
    }

    // 65kg (carries to the next "3x10")
    if ((m = exec(RE.weightOnly, text, pos))) {
      const w = toKg(Number(m[2]), m[3], ctx.defaultUnit);
      if (unfilled) {
        // "3x10 65kg": the weight follows the sets it belongs to.
        for (let i = unfilled.start; i < unfilled.end; i++) sets[i] = { ...sets[i]!, weightKg: w };
        const idx = issues.findIndex((x) => x.code === 'missing_weight');
        if (idx >= 0) issues.splice(idx, 1);
        lastWeightKg = w;
        unfilled = null;
      } else {
        pending.weightKg = w;
      }
      pos += m[0].length;
      continue;
    }

    if ((m = exec(RE.bwBare, text, pos))) {
      pos += m[0].length;
      continue;
    }

    if ((m = exec(RE.failBare, text, pos))) {
      push(
        { weightKg: pending.weightKg ?? lastWeightKg, reps: null, toFailure: true, loadMode: lastMode ?? 'external', sourceText: m[0].trim() },
        1
      );
      pos += m[0].length;
      continue;
    }

    // Free text such as "felt heavy" is kept as a note, numeric junk is a warning.
    if ((m = exec(RE.word, text, pos))) {
      notes.push(m[0]);
      pos += m[0].length;
      continue;
    }
    if ((m = exec(RE.junk, text, pos))) {
      warn('unparsed_text', 'Could not read "' + m[0] + '".');
      pos += m[0].length;
      continue;
    }
    pos += 1;
  }

  if (pending.weightKg !== null && sets.length === 0) {
    warn('weight_without_reps', 'A weight was written without reps.');
  }
  return { sets, notes: mergeNotes(notes), issues };
}

function mergeNotes(words: readonly string[]): string[] {
  return words.length > 0 ? [words.join(' ')] : [];
}
