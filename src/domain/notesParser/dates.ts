import { getLocalDateKey } from '../program';
import { makeDateKey, addDaysToDateKey, diffDateKeys } from '../core/dateKey';

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const WEEKDAY_PREFIX = /^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s*/i;
const SEPARATOR_LEAD = /^[\s\-–—:|,.]+/;

export interface DateLineResult {
  readonly dateKey: string | null;
  readonly raw: string;
  readonly title: string | null;
  readonly ambiguous: boolean;
  readonly inferredYear: boolean;
  readonly invalid: boolean;
}

export interface DateParseOptions {
  readonly dateOrder: 'dmy' | 'mdy';
  readonly todayKey?: string;
  readonly defaultYear?: number;
}

function expandYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function finishTitle(rest: string): string | null {
  const t = rest.replace(SEPARATOR_LEAD, '').replace(/[*_#]+/g, '').trim();
  if (!t) return null;
  if (t.length > 60) return undefined as unknown as null; // sentinel handled by caller
  if (/\d\s*[x×*]\s*\d/i.test(t)) return undefined as unknown as null;
  return t;
}

function resolveYear(
  month: number,
  day: number,
  explicitYear: number | null,
  opts: DateParseOptions
): { key: string | null; inferred: boolean } {
  if (explicitYear !== null) return { key: makeDateKey(expandYear(explicitYear), month, day), inferred: false };
  const fallbackYear =
    opts.defaultYear ?? Number((opts.todayKey ?? getLocalDateKey()).slice(0, 4));
  let key = makeDateKey(fallbackYear, month, day);
  if (key && opts.todayKey && diffDateKeys(opts.todayKey, key) > 7) {
    key = makeDateKey(fallbackYear - 1, month, day);
  }
  return { key, inferred: true };
}

/** Returns null when the line does not look like a date header at all. */
export function parseDateLine(line: string, opts: DateParseOptions): DateLineResult | null {
  let s = line.trim().replace(/^[#>*_\s]+/, '');
  s = s.replace(WEEKDAY_PREFIX, '');
  if (!s || !/^[0-9a-z]/i.test(s)) return null;

  const done = (
    key: string | null,
    rawLen: number,
    restStart: number,
    ambiguous: boolean,
    inferred: boolean
  ): DateLineResult | null => {
    const title = finishTitle(s.slice(restStart));
    if (title === (undefined as unknown as null)) return null;
    return {
      dateKey: key,
      raw: s.slice(0, rawLen).trim(),
      title,
      ambiguous,
      inferredYear: inferred,
      invalid: key === null,
    };
  };

  // 2026-12-06 / 2026/12/06 / 2026.12.06
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])/.exec(s);
  if (m) return done(makeDateKey(Number(m[1]), Number(m[2]), Number(m[3])), m[0].length, m[0].length, false, false);

  // 06/12/2026, 6.12.26 (separators / or .) and 06-12-2026 (dash requires 4-digit year)
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?![\d])/.exec(s) ?? /^(\d{1,2})-(\d{1,2})-(\d{4})(?![\d])/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let day = opts.dateOrder === 'dmy' ? a : b;
    let month = opts.dateOrder === 'dmy' ? b : a;
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const ambiguous = a <= 12 && b <= 12 && a !== b;
    return done(makeDateKey(expandYear(Number(m[3])), month, day), m[0].length, m[0].length, ambiguous, false);
  }

  // 12/6  (slash only, never followed by "x" so `80/8x` style text is not swallowed)
  m = /^(\d{1,2})\/(\d{1,2})(?![\d/]|\s*[x×*])/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let day = opts.dateOrder === 'dmy' ? a : b;
    let month = opts.dateOrder === 'dmy' ? b : a;
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const ambiguous = a <= 12 && b <= 12 && a !== b;
    const y = resolveYear(month, day, null, opts);
    return done(y.key, m[0].length, m[0].length, ambiguous, y.inferred);
  }

  // 6 Dec 2026 / 6th December / 6 Dec
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?(?:\s+(\d{4}))?(?![\w])/i.exec(s);
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    const month = MONTHS[m[2]!.toLowerCase()]!;
    const y = resolveYear(month, Number(m[1]), m[3] ? Number(m[3]) : null, opts);
    return done(y.key, m[0].length, m[0].length, false, y.inferred);
  }

  // Dec 6, 2026 / December 6th / Dec 6
  m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?![\w])/i.exec(s);
  if (m && MONTHS[m[1]!.toLowerCase()]) {
    const month = MONTHS[m[1]!.toLowerCase()]!;
    const y = resolveYear(month, Number(m[2]), m[3] ? Number(m[3]) : null, opts);
    return done(y.key, m[0].length, m[0].length, false, y.inferred);
  }

  return null;
}

export { addDaysToDateKey };
