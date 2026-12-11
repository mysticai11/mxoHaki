/**
 * Phase 7 Round 2 — Volumetric Depth, WCAG 2.2 AA Contrast, Input Integrity & Portal Coordination Suite
 *
 * Verifies:
 * 1. WCAG 2.2 AA contrast ratios (>= 4.5:1) across Dark Carbon and Daylight Paper palettes,
 *    including L0 canvas alignment with splash (#0B0C0F / #F4F2EC), textMuted, dangerText,
 *    warningText, copperText, ctaText on ctaBg, accentInk on accent, and dangerInk on danger.
 * 2. Numeric draft parsing & sanitization (`importDraftNumeric.ts`): decimal typing (`"82."`),
 *    comma normalization (`"82,5"`), empty clearing (`""`), bounds clamping, and invalid rejection.
 * 3. Root-portal mutual exclusion (`sheetStore.ts` + `registerExternalSheetCloser`).
 * 4. Pure `computeMassFactor(kg)` physics inertia mapping (`[0.85 .. 1.95]`).
 */

import { computeMassFactor } from '../motion/math';
import {
  parseDurationDraft,
  parseRepsDraft,
  parseWeightDraft,
  sanitizeDecimalInput,
  sanitizeIntegerInput,
} from '../screens/import/importDraftNumeric';
import {
  registerExternalSheetCloser,
  useSheetStore,
} from '../state/sheetStore';
import {
  DARK_CARBON_PALETTE,
  DAYLIGHT_PAPER_PALETTE,
  type HakiPalette,
} from '../theme/tokens';

interface RgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

function parseColor(input: string): RgbaColor {
  const trimmed = input.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex;
    const r = Number.parseInt(full.slice(0, 2), 16);
    const g = Number.parseInt(full.slice(2, 4), 16);
    const b = Number.parseInt(full.slice(4, 6), 16);
    return { r, g, b, a: 1 };
  }
  const match = trimmed.match(
    /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i
  );
  if (!match) {
    throw new Error(`Unsupported color format: ${input}`);
  }
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(c: RgbaColor): number {
  const toLinear = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b);
}

function contrastRatio(fgStr: string, bgStr: string): number {
  const bg = parseColor(bgStr);
  const fg = compositeOver(parseColor(fgStr), bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`ASSERTION FAILED: ${msg} — expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertPaletteWcagAA(name: string, p: HakiPalette): void {
  const pairs: readonly (readonly [string, string, string, number])[] = [
    ['textPrimary on bg', p.textPrimary, p.bg, 7.0],
    ['textPrimary on surface', p.textPrimary, p.surface, 7.0],
    ['textSecondary on bg', p.textSecondary, p.bg, 4.5],
    ['textSecondary on surface', p.textSecondary, p.surface, 4.5],
    ['textMuted on bg', p.textMuted, p.bg, 4.5],
    ['textMuted on surface', p.textMuted, p.surface, 4.5],
    ['textMuted on well', p.textMuted, p.well, 4.5],
    ['dangerText on bg', p.dangerText, p.bg, 4.5],
    ['dangerText on surface', p.dangerText, p.surface, 4.5],
    ['warningText on bg', p.warningText, p.bg, 4.5],
    ['warningText on surface', p.warningText, p.surface, 4.5],
    ['copperText on bg', p.copperText, p.bg, 4.5],
    ['copperText on surface', p.copperText, p.surface, 4.5],
    ['accentBright on bg', p.accentBright, p.bg, 4.5],
    ['accentBright on surface', p.accentBright, p.surface, 4.5],
    ['ctaText on ctaBg', p.ctaText, p.ctaBg, 7.0],
    ['accentInk on accent', p.accentInk, p.accent, 4.5],
    ['dangerInk on danger', p.dangerInk, p.danger, 4.5],
  ];

  for (const [label, fg, bg, minRatio] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert(
      ratio >= minRatio,
      `${name} ${label} contrast ${ratio.toFixed(2)}:1 < ${minRatio}:1 (${fg} on ${bg})`
    );
  }
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('\nPhase 7 Round 2 — UI Contrast, Numeric Integrity & Portal Coordination');

test('R2.10: Dark Carbon & Daylight Paper L0 canvas align with splash hexes', () => {
  assertEqual(DARK_CARBON_PALETTE.bg, '#0B0C0F', 'Dark Carbon L0 canvas');
  assertEqual(DAYLIGHT_PAPER_PALETTE.bg, '#F4F2EC', 'Daylight Paper L0 canvas');
});

test('R2.10: Dark Carbon passes strict WCAG 2.2 AA (>= 4.5:1) across all semantic inks', () => {
  assertPaletteWcagAA('Dark Carbon', DARK_CARBON_PALETTE);
});

test('R2.10: Daylight Paper passes strict WCAG 2.2 AA (>= 4.5:1) across all semantic inks', () => {
  assertPaletteWcagAA('Daylight Paper', DAYLIGHT_PAPER_PALETTE);
});

test('R2.8: sanitizeDecimalInput preserves intermediate decimals and normalizes commas', () => {
  assertEqual(sanitizeDecimalInput('82.'), '82.', 'trailing dot preserved');
  assertEqual(sanitizeDecimalInput('82,5'), '82.5', 'comma converted to dot');
  assertEqual(sanitizeDecimalInput('82.5.3'), '82.53', 'second dot stripped');
  assertEqual(sanitizeDecimalInput(''), '', 'empty string preserved');
  assertEqual(sanitizeDecimalInput('100kg'), '100', 'alpha stripped');
  assertEqual(sanitizeIntegerInput('12a3'), '123', 'integer sanitization');
});

test('R2.8: parseWeightDraft handles empty, decimal kg/lb, lone dot, and bounds', () => {
  const empty = parseWeightDraft('', 'kg');
  assertEqual(empty.valid, true, 'empty is valid bodyweight');
  assertEqual(empty.weightKg, null, 'empty weightKg is null');

  const kg = parseWeightDraft('82.5', 'kg');
  assertEqual(kg.valid, true, '82.5 kg valid');
  assertEqual(kg.displayWeight, 82.5, 'displayWeight 82.5');
  assertEqual(kg.weightKg, 82.5, 'weightKg 82.5');

  const lb = parseWeightDraft('135', 'lb');
  assertEqual(lb.valid, true, '135 lb valid');
  assert(lb.weightKg !== null && Math.abs(lb.weightKg - 61.235) < 0.05, '135 lb -> ~61.24 kg');

  const loneDot = parseWeightDraft('.', 'kg');
  assertEqual(loneDot.valid, false, 'lone dot rejected');

  const over = parseWeightDraft('2500', 'kg');
  assertEqual(over.valid, false, '> 2000 rejected');
});

test('R2.8: parseRepsDraft & parseDurationDraft clamp safely and allow empty fallback', () => {
  assertEqual(parseRepsDraft('', null), null, 'empty reps returns null fallback');
  assertEqual(parseRepsDraft('10', null), 10, 'normal reps');
  assertEqual(parseRepsDraft('999', null), 200, 'reps clamped to 200');
  assertEqual(parseRepsDraft('0', 8), 8, 'zero reps falls back');

  assertEqual(parseDurationDraft('', 45), 45, 'empty duration falls back');
  assertEqual(parseDurationDraft('65', 45), 65, 'normal duration');
  assertEqual(parseDurationDraft('900', 45), 360, 'duration clamped to 360');
});

test('R2.5: sheetStore synchronously dismisses external portal sheet via registerExternalSheetCloser', () => {
  let externalClosedCount = 0;
  const unregister = registerExternalSheetCloser(() => {
    externalClosedCount += 1;
  });
  try {
    useSheetStore.getState().closeAllSheets();
    useSheetStore.getState().openSheet('weight_log', {});
    assertEqual(externalClosedCount, 1, 'openSheet invoked external closer');
    assertEqual(useSheetStore.getState().activeSheet?.id, 'weight_log', 'activeSheet is weight_log');

    useSheetStore.getState().replaceSheet('plate_calculator', { initialWeightKg: 100 });
    assertEqual(externalClosedCount, 2, 'replaceSheet invoked external closer');
    assertEqual(
      useSheetStore.getState().activeSheet?.id,
      'plate_calculator',
      'activeSheet replaced with plate_calculator'
    );
  } finally {
    useSheetStore.getState().closeAllSheets();
    unregister();
  }
});

test('R2.1: computeMassFactor monotonically maps 0..220+ kg to [0.85 .. 1.95]', () => {
  assertEqual(computeMassFactor(0), 0.85, '0 kg baseline');
  assertEqual(computeMassFactor(-10), 0.85, 'negative clamped');
  const mid = computeMassFactor(110);
  assert(mid > 1.35 && mid < 1.45, `110 kg mid mass factor ~1.40, got ${mid}`);
  assertEqual(computeMassFactor(220), 1.95, '220 kg cap');
  assertEqual(computeMassFactor(400), 1.95, 'above 220 kg clamped');
});

console.log(`\n✅ Phase 7 Round 2 Suite passed (${passed}/${passed} assertions).\n`);
