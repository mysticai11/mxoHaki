/**
 * HAKI Native Phase 3 Verification Suite (Node Pure TS)
 *
 * Verifies:
 * 1. Exact 4-level Dark Carbon & Daylight Paper tokens, 0.00 Dark Carbon wave rest alpha,
 *    and active specular lips in BOTH themes.
 * 2. Exact 11 bundled static upright font keys (zero missing Fraunces-Bold reference).
 * 3. Concentric radius law (`Math.max(4, outerRadius - padding)`) and non-pill hardware CTA radii.
 * 4. Pure worklet physics math (`rubberBand`, `squashX`, `computeLoadMassFactor`, `projectVelocity`).
 */

import {
  concentricRadius,
  DARK_CARBON_PALETTE,
  DAYLIGHT_PAPER_PALETTE,
  getPaletteForMode,
  NATIVE_FONT_FAMILY,
  RADII,
} from '../theme/tokens';
import {
  clampNumber,
  computeLoadMassFactor,
  projectVelocity,
  rubberBand,
  squashX,
} from '../motion/math';

interface AssertHelpers {
  equal: <T>(actual: T, expected: T, message?: string) => void;
  ok: (cond: unknown, message?: string) => asserts cond;
}

const assert: AssertHelpers = {
  equal(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(
        `${message ?? 'Assertion failed'}: expected ${String(expected)}, received ${String(actual)}`
      );
    }
  },
  ok(cond, message) {
    if (!cond) {
      throw new Error(message ?? 'Assertion failed: expected truthy value');
    }
  },
};

let passed = 0;

function runTest(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('\nHAKI Phase 3 — Theme, Typography & Motion Math Verification\n');

runTest('1. 4-level Dark Carbon & Daylight Paper depth hierarchy + 0.00 dark wave rest alpha', () => {
  assert.equal(DARK_CARBON_PALETTE.bg, '#0B0C0F');
  assert.equal(DARK_CARBON_PALETTE.surface, '#14161C');
  assert.equal(DARK_CARBON_PALETTE.elevated, '#1C1E24');
  assert.equal(DARK_CARBON_PALETTE.well, '#090A0C');
  assert.equal(DARK_CARBON_PALETTE.waveRestAlpha, 0.0, 'Dark Carbon wave rest alpha must be 0.00');
  assert.equal(DARK_CARBON_PALETTE.topSpecularLip, 'rgba(255,255,255,0.085)');
  assert.equal(DARK_CARBON_PALETTE.ctaBg, '#F3F1EA');
  assert.equal(DARK_CARBON_PALETTE.ctaText, '#0B0C0F');

  assert.equal(DAYLIGHT_PAPER_PALETTE.bg, '#F4F2EC');
  assert.equal(DAYLIGHT_PAPER_PALETTE.surface, '#FAF9F5');
  assert.equal(DAYLIGHT_PAPER_PALETTE.elevated, '#FFFFFF');
  assert.equal(DAYLIGHT_PAPER_PALETTE.well, '#E5E0D5');
  assert.equal(DAYLIGHT_PAPER_PALETTE.topSpecularLip, 'rgba(255,255,255,0.90)');
  assert.equal(DAYLIGHT_PAPER_PALETTE.ctaBg, '#141518');
  assert.equal(DAYLIGHT_PAPER_PALETTE.ctaText, '#FAF9F5');

  assert.equal(getPaletteForMode('dark'), DARK_CARBON_PALETTE);
  assert.equal(getPaletteForMode('light'), DAYLIGHT_PAPER_PALETTE);
});

runTest('2. Exact 11 bundled static upright font family cuts (no missing Fraunces-Bold)', () => {
  const expectedFonts = [
    'Fraunces-Regular',
    'Fraunces-Medium',
    'Fraunces-SemiBold',
    'Inter-Regular',
    'Inter-Medium',
    'Inter-SemiBold',
    'Inter-Bold',
    'JetBrainsMono-Regular',
    'JetBrainsMono-Medium',
    'JetBrainsMono-SemiBold',
    'JetBrainsMono-Bold',
  ];
  const fontValues = Object.values(NATIVE_FONT_FAMILY);
  assert.equal(fontValues.length, 11, 'Must match exact 11 bundled static upright .ttf cuts');
  for (const expected of expectedFonts) {
    assert.ok(fontValues.includes(expected as (typeof fontValues)[number]), `Missing font key: ${expected}`);
  }
  assert.ok(!fontValues.includes('Fraunces-Bold' as (typeof fontValues)[number]), 'Must never reference Fraunces-Bold');
});

runTest('3. Concentric radius law & machined 14-16dp CTA radii (no pill CTAs)', () => {
  assert.equal(concentricRadius(16, 4), 12);
  assert.equal(concentricRadius(22, 5), 17);
  assert.equal(concentricRadius(6, 4), 4, 'Concentric radius must clamp floor at 4dp');
  assert.ok(RADII.button >= 14 && RADII.button <= 16, 'Primary button radius must be 14–16dp');
  assert.ok(
    RADII.buttonCompact >= 14 && RADII.buttonCompact <= 16,
    'Compact button radius must be 14–16dp'
  );
});

runTest('4. Hyperbolic rubberBand asymptotically approaches limit and preserves sign', () => {
  assert.equal(rubberBand(0, 24), 0);
  const posSmall = rubberBand(10, 24);
  const posHuge = rubberBand(10_000, 24);
  const negSmall = rubberBand(-10, 24);
  assert.ok(posSmall > 0 && posSmall < 10, 'Rubber band must damp positive overscroll');
  assert.ok(posHuge > 20 && posHuge < 24, 'Rubber band must stay strictly below limit');
  assert.equal(negSmall, -posSmall, 'Rubber band must be odd-symmetric');
});

runTest('5. Volume-preserving squashX & load-weighted massFactor behave monotonically', () => {
  assert.equal(squashX(1), 1);
  const compressedX = squashX(0.968);
  assert.ok(compressedX > 1 && compressedX < 1.03, 'Vertical press must expand X subtly');

  const lightMass = computeLoadMassFactor(20, 220);
  const heavyMass = computeLoadMassFactor(200, 220);
  assert.ok(lightMass >= 1 && heavyMass > lightMass && heavyMass <= 1.42);
});

runTest('6. Velocity projection & numeric clamping work accurately for rails and sheets', () => {
  assert.equal(projectVelocity(100, 1000, 0.085), 185);
  assert.equal(projectVelocity(80, 1500, 0.12), 260);
  assert.equal(clampNumber(-5, 0, 10), 0);
  assert.equal(clampNumber(15, 0, 10), 10);
  assert.equal(clampNumber(4, 0, 10), 4);
});

console.log(`\nPhase 3 suite passed: ${passed}/6\n`);
