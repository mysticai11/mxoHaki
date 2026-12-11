/**
 * HAKI Gym Slang, Typo & Abbreviation Lexicon + Equipment Hint Detector
 * 100% Pure TypeScript (Zero DOM)
 */

import type { EquipmentType } from '../types';

export const PHRASE_SYNONYMS: readonly [RegExp, string][] = [
  [/\bflat\s+bp\b/g, 'flat barbell bench press'],
  [/\bincline\s+db\s+bp\b/g, 'incline dumbbell press'],
  [/\bdb\s+incline\s+bp\b/g, 'incline dumbbell press'],
  [/\bdb\s+bp\b/g, 'flat dumbbell press'],
  [/\bincline\s+bp\b/g, 'incline barbell bench press'],
  [/\bbp\b/g, 'flat barbell bench press'],
  [/\bflat\s+bench\b/g, 'flat barbell bench press'],
  [/\bbnch\s*pres+\b/g, 'flat barbell bench press'],
  [/\bbnch\b/g, 'bench'],
  [/\brdl\b/g, 'romanian deadlift'],
  [/\bromanian\s+dedlift\b/g, 'romanian deadlift'],
  [/\bdedlift\b/g, 'deadlift'],
  [/\bdl\b/g, 'barbell deadlift'],
  [/\bohp\b/g, 'barbell overhead press'],
  [/\bsholder\s+pres+\b/g, 'shoulder press'],
  [/\blat\s+pulldowns?\s+close\s+grip\b/g, 'close grip lat pulldown'],
  [/\bclose\s+grip\s+lat\s+pulldowns?\b/g, 'close grip lat pulldown'],
  [/\blat\s+pd\b/g, 'lat pulldown'],
  [/\bpd\b/g, 'pulldown'],
  [/\bpulldowns?\b/g, 'lat pulldown'],
  [/\bpull\s*ups?\b/g, 'pull ups'],
  [/\bchin\s*ups?\b/g, 'chin ups'],
  [/\bskull\s*crushers?\b/g, 'ez bar skull crushers'],
  [/\bpeck?\s*deck(\s+fly)?\b/g, 'pec deck machine fly'],
  [/\bseated\s+leg\s+curls?\b/g, 'leg curl'],
  [/\bham\s+curls?\b/g, 'leg curl'],
  [/\bhamstring\s+curls?\b/g, 'leg curl'],
  [/\bleg\s+ext(ensions?)?\b/g, 'leg extension machine'],
  [/\bbss\b/g, 'bulgarian split squat'],
  [/\bbulgerian\s+split\s+sqaut\b/g, 'bulgarian split squat'],
  [/\bsqaut\b/g, 'squat'],
  [/\bt[\s-]?bar\b/g, 't bar row'],
  [/\btri(ceps?)?\s+rope\s+pushdowns?\b/g, 'triceps rope pushdown'],
  [/\btri(ceps?)?\s+pushdowns?\b/g, 'triceps pushdown'],
  [/\bincline\s+bench\s+(?:db|dumbbells?|dumbells?)\s+curls?\b/g, 'incline dumbbell curl'],
  [/\bface\s*pulls?\b/g, 'face pull rope'],
  [/\bcalf\s+raises?\b/g, 'standing calf raise'],
  [/\bhip\s+thrusts?\b/g, 'barbell hip thrust'],
  [/\bhack\s+squats?\b/g, 'hack squat machine'],
  [/\blat(eral)?\s+raises?\b/g, 'lateral raise'],
  [/\brear\s+delt\s+fly(s|es)?\b/g, 'rear delt fly'],
  [/\bcable\s+rows?\b/g, 'seated cable row'],
  [/\bpreacher\s+curls?\b/g, 'preacher curl'],
  [/\bhammer\s+curls?\b/g, 'dumbbell hammer curl'],
  [/\bcurled\s+z[\s-]?bar\s+biceps?\s+curls?\b/g, 'ez bar curl'],
  [/\b(?:curled\s+)?z[\s-]?bar\b/g, 'ez bar'],
  [/\boverhead\s+tri(?:ceps?)?\s+ext(?:ensions?)?\b/g, 'overhead triceps extension'],
];

export const TOKEN_EXPANSIONS: Readonly<Record<string, string>> = {
  db: 'dumbbell',
  dbs: 'dumbbell',
  dumbell: 'dumbbell',
  dumbells: 'dumbbell',
  dumbbel: 'dumbbell',
  bb: 'barbell',
  barbel: 'barbell',
  inc: 'incline',
  incl: 'incline',
  dec: 'decline',
  tri: 'triceps',
  tris: 'triceps',
  tricep: 'triceps',
  bi: 'biceps',
  bis: 'biceps',
  bicep: 'biceps',
  ext: 'extension',
  exts: 'extension',
  pres: 'press',
  sholder: 'shoulder',
  shldrs: 'shoulder',
  delts: 'delt',
  hams: 'hamstrings',
  quads: 'quad',
  mach: 'machine',
  cbl: 'cable',
  kb: 'kettlebell',
  bw: 'bodyweight',
  ez: 'ez',
  lat: 'lat',
  lats: 'lat',
  row: 'row',
  rows: 'row',
  curl: 'curl',
  curls: 'curl',
  flys: 'fly',
  flies: 'fly',
  raises: 'raise',
  squats: 'squat',
  lunges: 'lunge',
  dips: 'dip',
  shrugs: 'shrug',
};

export interface EquipmentHint {
  readonly equipment: EquipmentType | null;
  readonly isSmith: boolean;
  readonly isEz: boolean;
}

/**
 * Extracts explicit equipment hints from normalized exercise text so equipment-locked
 * scoring prevents e.g. "incline db press" from ever matching a Barbell lift.
 */
export function extractEquipmentHint(raw: string): EquipmentHint {
  const lower = raw.toLowerCase();
  const isSmith = /\bsmith\b/.test(lower);
  const isEz = /\b(?:ez|z)[\s-]?bar\b|\bez\b|\bcurled\s+z\b/.test(lower);

  if (/\b(dumbbell|dumbbells|dumbell|dumbells|db|dbs)\b/.test(lower)) {
    return { equipment: 'dumbbell', isSmith, isEz };
  }
  if (/\b(cable|rope|pulley|v-bar|face\s*pull|bayesian|pulldown|pushdown)\b/.test(lower)) {
    return { equipment: 'cable', isSmith, isEz };
  }
  if (isSmith || /\b(machine|peck?\s*deck|hack\s*squat|leg\s*press|leg\s*ext|leg\s*curl|assisted)\b/.test(lower)) {
    return { equipment: 'machine', isSmith, isEz };
  }
  if (/\b(barbell|barbel|bb)\b/.test(lower) || isEz) {
    return { equipment: 'barbell', isSmith, isEz };
  }
  if (/\b(bodyweight|bw|pull[- ]?ups?|chin[- ]?ups?|push[- ]?ups?|plank|ab\s*wheel)\b/.test(lower)) {
    return { equipment: 'bodyweight', isSmith, isEz };
  }
  return { equipment: null, isSmith, isEz };
}

/**
 * Strips WhatsApp timestamps, bullets, numbering, emojis, and parenthetical noise
 * while expanding gym slang & typos into clean canonical tokens.
 */
export function normalizeExerciseLine(raw: string): string {
  let s = raw
    // Strip WhatsApp "[12/4/26, 6:15 PM] Name:" or "12/4/26, 18:15 - Name:"
    .replace(/^\[?\d{1,4}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\]?\s*[-–]?\s*(?:[^:\n]{1,28}:\s*)?/i, '')
    // Strip leading bullets / numbering ("1.", "2)", "•", "-", "*")
    .replace(/^[\s•◦▪︎‣*\-–—]+/, '')
    .replace(/^\d{1,2}[.)]\s+/, '')
    // Strip non-ASCII emojis / pictographs
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .toLowerCase();

  for (const [pattern, replacement] of PHRASE_SYNONYMS) {
    s = s.replace(pattern, replacement);
  }

  const tokens = s
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => TOKEN_EXPANSIONS[tok] ?? tok);

  return tokens.join(' ');
}
