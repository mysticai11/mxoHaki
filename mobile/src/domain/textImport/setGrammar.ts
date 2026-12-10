/**
 * HAKI Messy Set & Load Shorthand Grammar Parser — 100% Pure TypeScript (Zero DOM)
 *
 * Handles:
 * - "3x8 @ 80kg", "80kg 3x8", "80 x 8 x 3", "3 sets of 10 at 60", "80 for 8"
 * - Multi-set lines: "80x8, 80x8, 80x7", "60-10, 70-8, 80-6", "185/5, 185/5, 185/4"
 * - Carry-forward weight across rep drops: "80kg: 8, 8, 7", "80 x 8, 7, 6", "80 8/8/7"
 * - Bodyweight, weighted belt & assisted: "bw x 12", "bw+15kg x 8", "+20 x 6", "assisted -20kg x 10"
 * - Set types & effort: "warmup", "drop", "failure", "rir 2", "rpe 8" -> Reps Left = clamp(10-rpe, 0, 4)
 * - Mixed kg/lb, European comma decimals ("72,5 kg" -> 72.5 kg), rep ranges ("3x8-10"),
 *   and safe clamping (weight: 0..1000 kg, reps: 1..200, sets: 1..30).
 */

import type { LoadMode } from '../core/types';
import { KG_TO_LB } from '../formatters';
import type { SetType, WeightUnit } from '../types';
import type { ParsedSet } from './types';

const LB_TO_KG = 1 / KG_TO_LB;

const MAX_WEIGHT_KG = 1000;
const MAX_REPS = 200;
const MAX_SETS_PER_LINE = 30;

function parseDecimal(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  if (!clean) return null;
  const num = Number(clean);
  if (!Number.isFinite(num)) return null;
  return num;
}

function clampWeightKg(val: number | null): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  if (val < 0) return null;
  return Math.round(Math.min(MAX_WEIGHT_KG, val) * 100) / 100;
}

function clampReps(val: number): number {
  if (!Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(MAX_REPS, Math.round(val)));
}

function clampSetCount(val: number): number {
  if (!Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(MAX_SETS_PER_LINE, Math.round(val)));
}

function toKg(display: number, unit: WeightUnit): number {
  const raw = unit === 'lb' ? display * LB_TO_KG : display;
  return Math.round(Math.min(MAX_WEIGHT_KG, Math.max(0, raw)) * 100) / 100;
}

function detectUnit(text: string, fallback: WeightUnit): WeightUnit {
  if (/\b(?:lbs?|pounds?)\b/i.test(text)) return 'lb';
  if (/\b(?:kgs?|kilos?|kilograms?)\b/i.test(text)) return 'kg';
  return fallback;
}

function detectSetType(text: string): SetType {
  if (/\b(?:warm[\s-]?up|wu)\b/i.test(text)) return 'warmup';
  if (/\b(?:drop[\s-]?set|drop)\b/i.test(text)) return 'drop';
  if (/\b(?:fail(?:ure)?|amrap|to\s+failure)\b/i.test(text)) return 'failure';
  return 'working';
}

function detectRir(text: string, setType: SetType): number | null {
  // Prefix RIR: "rir 2", "rir: 1.5", "rir=2"
  const rirPrefix = /\brir\s*[:=]?\s*(\d+(?:[.,]\d+)?)\+?\b/i.exec(text);
  if (rirPrefix) {
    const v = parseDecimal(rirPrefix[1]!);
    if (v !== null) return Math.max(0, Math.min(4, Math.round(v)));
  }
  // Suffix RIR: "2+rir", "2+ rir", "1rir", "2 rir", "3 rir"
  const rirSuffix = /(?:^|[\s,(])(\d+(?:[.,]\d+)?)\s*\+?\s*rir\b/i.exec(text);
  if (rirSuffix) {
    const v = parseDecimal(rirSuffix[1]!);
    if (v !== null) return Math.max(0, Math.min(4, Math.round(v)));
  }
  const rpeMatch = /\brpe\s*[:=]?\s*(\d+(?:[.,]\d+)?)\b/i.exec(text);
  if (rpeMatch) {
    const rpe = parseDecimal(rpeMatch[1]!);
    if (rpe !== null) return Math.max(0, Math.min(4, Math.round(10 - rpe)));
  }
  if (setType === 'failure') {
    return 0;
  }
  return null;
}

function stripEffortAndTags(text: string): string {
  return text
    .replace(/\b(?:warm[\s-]?up|wu|drop[\s-]?set|drop|to\s+failure|fail(?:ure)?|amrap)\b/gi, ' ')
    .replace(/\brir\s*[:=]?\s*\d+(?:[.,]\d+)?\+?/gi, ' ')
    .replace(/(?:^|[\s,(])\d+(?:[.,]\d+)?\s*\+?\s*rir\b/gi, ' ')
    .replace(/\brpe\s*[:=]?\s*\d+(?:[.,]\d+)?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeSet(params: {
  readonly id: string;
  readonly displayWeight: number | null;
  readonly unit: WeightUnit;
  readonly reps: number;
  readonly setType: SetType;
  readonly loadMode: LoadMode | null;
  readonly rir: number | null;
  readonly rawText: string;
}): ParsedSet {
  const safeDisplay =
    params.displayWeight !== null && Number.isFinite(params.displayWeight) && params.displayWeight >= 0
      ? Math.round(Math.min(params.unit === 'lb' ? 2204 : 1000, params.displayWeight) * 100) / 100
      : null;
  const weightKg =
    safeDisplay !== null ? clampWeightKg(toKg(safeDisplay, params.unit)) : null;
  return {
    id: params.id,
    weightKg,
    displayWeight: safeDisplay,
    unit: params.unit,
    reps: clampReps(params.reps),
    setType: params.setType,
    loadMode: params.loadMode,
    rir: params.rir,
    rawText: params.rawText,
  };
}

/**
 * Parses a single messy shorthand line into 0..30 structured ParsedSet rows.
 */
export function parseSetLine(
  rawLine: string,
  defaultUnit: WeightUnit = 'kg',
  idPrefix = 'ps',
): ParsedSet[] {
  const trimmed = rawLine.trim();
  if (!trimmed) return [];
  // Guard hostile NaN / Infinity tokens
  if (/\b(?:nan|infinity)\b/i.test(trimmed)) return [];

  const unit = detectUnit(trimmed, defaultUnit);
  const setType = detectSetType(trimmed);
  const rir = detectRir(trimmed, setType);
  // Normalize European decimal commas strictly between digits ("72,5" -> "72.5") without breaking ", " separators
  const normalized = stripEffortAndTags(trimmed).replace(/(\d),(\d)/g, '$1.$2');
  if (!normalized) return [];

  let seq = 1;
  const nextId = () => `${idPrefix}_${seq++}`;

  // 1. Assisted bodyweight ("assisted -20kg x 10" or "assist -15 x 8, 8")
  const assistedMatch =
    /\bassist(?:ed)?\s*[-–]?\s*(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?:x|×|\*|for)\s*(\d+(?:\s*[,/]\s*\d+)*)/i.exec(
      normalized,
    );
  if (assistedMatch) {
    const disp = parseDecimal(assistedMatch[1]!);
    const repTokens = assistedMatch[2]!.split(/[,/]/).map((r) => parseDecimal(r)).filter((n): n is number => n !== null && n > 0);
    if (disp !== null && repTokens.length > 0) {
      return repTokens.slice(0, MAX_SETS_PER_LINE).map((reps) =>
        makeSet({
          id: nextId(),
          displayWeight: disp,
          unit,
          reps,
          setType,
          loadMode: 'assisted',
          rir,
          rawText: trimmed,
        }),
      );
    }
  }

  // 2. Bodyweight + added load ("bw+15kg x 8", "bw + 15 x 8, 8, 7", "+20 x 6")
  const bwPlusMatch =
    /(?:\bbw\s*\+|\B\+)\s*(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?:(?:x|×|\*|for)\s*)?(\d+(?:\s*[,/]\s*\d+)*)(?:\s*(?:x|×)\s*(\d+))?/i.exec(
      normalized,
    );
  if (bwPlusMatch) {
    const disp = parseDecimal(bwPlusMatch[1]!);
    const repsList = bwPlusMatch[2]!
      .split(/[,/]/)
      .map((r) => parseDecimal(r))
      .filter((n): n is number => n !== null && n > 0);
    const repeatCount = bwPlusMatch[3] ? clampSetCount(Number(bwPlusMatch[3])) : 1;
    if (disp !== null && repsList.length > 0) {
      const out: ParsedSet[] = [];
      for (const r of repsList) {
        for (let k = 0; k < repeatCount && out.length < MAX_SETS_PER_LINE; k += 1) {
          out.push(
            makeSet({
              id: nextId(),
              displayWeight: disp,
              unit,
              reps: r,
              setType,
              loadMode: 'bw_plus',
              rir,
              rawText: trimmed,
            }),
          );
        }
      }
      return out;
    }
  }

  // 3. Pure bodyweight ("bw x 12", "bw 3x12", "bodyweight: 12, 10, 9")
  const bwOnlyMatch =
    /\b(?:bw|bodyweight)\b\s*[:@]?\s*(?:(\d+)\s*[x×]\s*(\d+)(?:\s*[-–]\s*\d+)?|x\s*(\d+(?:\s*[,/]\s*\d+)*)|(\d+(?:\s*[,/]\s*\d+)+))/i.exec(
      normalized,
    );
  if (bwOnlyMatch) {
    if (bwOnlyMatch[1] && bwOnlyMatch[2]) {
      const count = clampSetCount(Number(bwOnlyMatch[1]));
      const reps = Number(bwOnlyMatch[2]);
      return Array.from({ length: count }, () =>
        makeSet({ id: nextId(), displayWeight: 0, unit, reps, setType, loadMode: 'bw', rir, rawText: trimmed }),
      );
    }
    const listRaw = bwOnlyMatch[3] ?? bwOnlyMatch[4] ?? '';
    const repsList = listRaw
      .split(/[,/]/)
      .map((r) => parseDecimal(r))
      .filter((n): n is number => n !== null && n > 0);
    if (repsList.length > 0) {
      return repsList.slice(0, MAX_SETS_PER_LINE).map((reps) =>
        makeSet({ id: nextId(), displayWeight: 0, unit, reps, setType, loadMode: 'bw', rir, rawText: trimmed }),
      );
    }
  }

  // Reject explicitly negative weights ("-50 x 8" when NOT assisted)
  if (/(?:^|\s)-\d+(?:\.\d+)?\s*(?:kgs?|lbs?)?\s*(?:x|×|for|@)/i.test(normalized)) {
    return [];
  }

  // 4. Carry-forward weight across rep drops: "80kg: 8, 8, 7" or "80 x 8, 7, 6" or "80 8/8/7"
  const carryMatch =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?::|\s*[x×]\s*|\s+)(\d+(?:\s*[,/]\s*\d+)+)$/i.exec(
      normalized,
    );
  if (carryMatch) {
    const disp = parseDecimal(carryMatch[1]!);
    const repsList = carryMatch[2]!
      .split(/[,/]/)
      .map((r) => parseDecimal(r))
      .filter((n): n is number => n !== null && n > 0);
    if (disp !== null && disp >= 0 && repsList.length >= 2) {
      return repsList.slice(0, MAX_SETS_PER_LINE).map((reps) =>
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      );
    }
  }

  // 5. Multi-set comma-separated entries: "80x8, 80x8, 80x7" | "60-10, 70-8, 80-6" | "185/5, 185/5, 185/4"
  if (normalized.includes(',')) {
    const segments = normalized.split(',').map((seg) => seg.trim()).filter(Boolean);
    if (segments.length >= 2) {
      const multiOut: ParsedSet[] = [];
      let carriedWeight: number | null = null;
      let carriedUnit = unit;
      let allMatched = true;
      for (const seg of segments) {
        const segUnit = detectUnit(seg, carriedUnit);
        const pairMatch =
          /^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?:[x×/*\-–]|for)\s*(\d+)(?:\s*[-–]\s*\d+)?$/i.exec(
            seg,
          );
        if (pairMatch) {
          const w = parseDecimal(pairMatch[1]!);
          const r = parseDecimal(pairMatch[2]!);
          if (w !== null && w >= 0 && r !== null && r > 0) {
            carriedWeight = w;
            carriedUnit = segUnit;
            multiOut.push(
              makeSet({ id: nextId(), displayWeight: w, unit: segUnit, reps: r, setType, loadMode: null, rir, rawText: seg }),
            );
            continue;
          }
        }
        // Carry-forward bare or x-prefixed rep after initial weight ("80x8, 8, 7" or "80kg x8, x8, x7")
        const bareRep = /^(?:[x×]\s*)?(\d+)$/i.exec(seg);
        if (bareRep && carriedWeight !== null) {
          multiOut.push(
            makeSet({
              id: nextId(),
              displayWeight: carriedWeight,
              unit: carriedUnit,
              reps: Number(bareRep[1]),
              setType,
              loadMode: null,
              rir,
              rawText: seg,
            }),
          );
          continue;
        }
        allMatched = false;
      }
      if (multiOut.length > 0 && (allMatched || multiOut.length >= 2)) {
        return multiOut.slice(0, MAX_SETS_PER_LINE);
      }
    }
  }

  // 6. "3 sets of 10 at 60kg" / "3 sets of 8-10 @ 60"
  const verboseMatch =
    /(\d+)\s+sets?\s+(?:of\s+)?(\d+)(?:\s*[-–]\s*\d+)?\s*(?:reps?)?\s*(?:@|at|with)?\s*(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?/i.exec(
      normalized,
    );
  if (verboseMatch) {
    const sets = clampSetCount(Number(verboseMatch[1]));
    const reps = Number(verboseMatch[2]);
    const disp = parseDecimal(verboseMatch[3]!);
    if (disp !== null && disp >= 0) {
      return Array.from({ length: sets }, () =>
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      );
    }
  }

  // 7. "3x8 @ 80kg" / "3x8-10 @ 80" / "3 x 8 80kg"
  const setsRepsAtWeight =
    /^(\d+)\s*[x×]\s*(\d+)(?:\s*[-–]\s*\d+)?\s*(?:@|at|with|\s)\s*(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?$/i.exec(
      normalized,
    );
  if (setsRepsAtWeight) {
    const sets = clampSetCount(Number(setsRepsAtWeight[1]));
    const reps = Number(setsRepsAtWeight[2]);
    const disp = parseDecimal(setsRepsAtWeight[3]!);
    if (disp !== null && disp >= 0) {
      return Array.from({ length: sets }, () =>
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      );
    }
  }

  // 8. "80kg 3x8" / "80 kg 3x8-10"
  const weightSetsReps =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s+(\d+)\s*[x×]\s*(\d+)(?:\s*[-–]\s*\d+)?$/i.exec(
      normalized,
    );
  if (weightSetsReps) {
    const disp = parseDecimal(weightSetsReps[1]!);
    const sets = clampSetCount(Number(weightSetsReps[2]));
    const reps = Number(weightSetsReps[3]);
    if (disp !== null && disp >= 0) {
      return Array.from({ length: sets }, () =>
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      );
    }
  }

  // 9. "80 x 8 x 3" (weight x reps x sets)
  const weightRepsSets =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*[x×]\s*(\d+)(?:\s*[-–]\s*\d+)?\s*[x×]\s*(\d+)$/i.exec(
      normalized,
    );
  if (weightRepsSets) {
    const disp = parseDecimal(weightRepsSets[1]!);
    const reps = Number(weightRepsSets[2]);
    const sets = clampSetCount(Number(weightRepsSets[3]));
    if (disp !== null && disp >= 0) {
      return Array.from({ length: sets }, () =>
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      );
    }
  }

  // 10. Single set: "80kg x 8", "80 for 8", "80/8", "80-8", "80 x 8-10"
  const singleSet =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|lbs?)?\s*(?:[x×/]|for|-)\s*(\d+)(?:\s*[-–]\s*\d+)?$/i.exec(
      normalized,
    );
  if (singleSet) {
    const disp = parseDecimal(singleSet[1]!);
    const reps = Number(singleSet[2]);
    if (disp !== null && disp >= 0 && reps > 0) {
      return [
        makeSet({ id: nextId(), displayWeight: disp, unit, reps, setType, loadMode: null, rir, rawText: trimmed }),
      ];
    }
  }

  // 11. Space-separated real-world phone note line:
  //     "35kg 10 rep", "40 kg 12 rep", "7.5 kg 12 reps 2 sets",
  //     "7.5 kg 18 reps counting both hands or 9 each 2 sets", "50 kg 15 reps x2 sets"
  const spaceWeightReps =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|kilos?|kilograms?|lbs?|pounds?)?\s+(?:(?:for|x|×|@)\s*)?(\d+)(?:\s*[-–]\s*\d+)?\s*reps?\b(.*)$/i.exec(
      normalized,
    );
  if (spaceWeightReps) {
    const disp = parseDecimal(spaceWeightReps[1]!);
    const reps = Number(spaceWeightReps[2]);
    const tail = (spaceWeightReps[3] ?? '').trim();
    const multMatch = /(?:(?:^|[\s,;(])(?:x|×)?\s*(\d+)\s*sets?\b|\bsets?\s*[:=]?\s*(\d+)\b)/i.exec(tail);
    const setCount = multMatch
      ? clampSetCount(Number(multMatch[1] ?? multMatch[2] ?? 1))
      : 1;
    if (disp !== null && disp >= 0 && reps > 0) {
      return Array.from({ length: setCount }, () =>
        makeSet({
          id: nextId(),
          displayWeight: disp,
          unit,
          reps,
          setType,
          loadMode: null,
          rir,
          rawText: trimmed,
        }),
      );
    }
  }

  // 12. Shorthand "<weight>kg <reps>" with explicit unit and optional "N sets" multiplier ("35kg 10", "20 kg 9 2 sets")
  const unitWeightReps =
    /^(\d+(?:\.\d+)?)\s*(?:kgs?|kilos?|lbs?|pounds?)\s+(\d+)(?:\s+(?:x|×)?\s*(\d+)\s*sets?)?$/i.exec(
      normalized,
    );
  if (unitWeightReps) {
    const disp = parseDecimal(unitWeightReps[1]!);
    const reps = Number(unitWeightReps[2]);
    const setCount = unitWeightReps[3] ? clampSetCount(Number(unitWeightReps[3])) : 1;
    if (disp !== null && disp >= 0 && reps > 0) {
      return Array.from({ length: setCount }, () =>
        makeSet({
          id: nextId(),
          displayWeight: disp,
          unit,
          reps,
          setType,
          loadMode: null,
          rir,
          rawText: trimmed,
        }),
      );
    }
  }

  return [];
}

/**
 * Attempts to split an inline combined line like "Bench press 3x8 @ 80kg" or "RDL: 100kg x 8, 8, 7"
 * into `{ exerciseHeading, setRemainder }`.
 */
export function splitInlineExerciseAndSets(
  rawLine: string,
  defaultUnit: WeightUnit = 'kg',
): { readonly exercisePart: string; readonly sets: ParsedSet[] } | null {
  const cleaned = rawLine
    .replace(/^\[?\d{1,4}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\]?\s*[-–]?\s*(?:[^:\n]{1,28}:\s*)?/i, '')
    .replace(/^[\s•◦▪︎‣*\-–—]+/, '')
    .replace(/^\d{1,2}[.)]\s+/, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .trim();

  if (!cleaned) return null;

  // Try splitting on colon or dash separator first ("Bench Press: 80kg: 8, 8, 7")
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 1) {
    const left = cleaned.slice(0, colonIdx).trim();
    const right = cleaned.slice(colonIdx + 1).trim();
    if (/[a-zA-Z]/.test(left) && !/^\d+(?:[.,]\d+)?\s*(?:kgs?|lbs?)?$/i.test(left)) {
      const sets = parseSetLine(right, defaultUnit);
      if (sets.length > 0) return { exercisePart: left, sets };
    }
  }

  // Try finding first numeric / bw / assisted set token boundary
  const boundary =
    /\s+(?=(?:\d+(?:[.,]\d+)?\s*(?:kgs?|lbs?)?\s*(?:[x×:/\-–]|for|\d+\s*[x×]|\d+\s*[,/]\s*\d+|sets?\b)|(?:bw|bodyweight|assist(?:ed)?|\+\d+)))/i.exec(
      cleaned,
    );
  if (boundary && boundary.index > 1) {
    const left = cleaned.slice(0, boundary.index).replace(/[-–—:|]+$/, '').trim();
    const right = cleaned.slice(boundary.index).trim();
    if (/[a-zA-Z]{2,}/.test(left)) {
      const sets = parseSetLine(right, defaultUnit);
      if (sets.length > 0) return { exercisePart: left, sets };
    }
  }

  return null;
}
