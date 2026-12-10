/**
 * HAKI Phase 4 Native Visual Instruments Verification Suite
 *
 * Verifies:
 * 1. All 6 KineticEquipmentRig archetypes (barbell 6-plate cap & 400 kg overflow,
 *    cable stack zoomed window & brass micro-adder, dumbbell 120 kg pair
 *    non-overlap guard, 45-degree sled 5-plate cap, weighted belt 4-plate cap &
 *    ±14° pendulum clamp, competition kettlebell finite geometry).
 * 2. SculptedAnatomyStage 3-state style resolver (`resolveAnatomyMuscleStyle`)
 *    enforcing strict Zero-Paint Fresh (`fillColor === null` for >= 85% or 0 sets),
 *    warm terracotta Recovering (`50–84%`), deep crimson Fatigued (`< 50%`),
 *    editorial Dark Carbon `color` + `softLight` / Daylight Paper `multiply`, and
 *    selected hairline focus rules.
 * 3. Exact 240×460 aspect-fit projection round-trip, front/back muscle hit-testing,
 *    and 2-line inspector copy formatting.
 */

import { solveEquipmentRig } from '../domain/equipmentRig';
import {
  computeAnatomyAspectFitRect,
  computeAnatomyPathTransform,
  formatMuscleInspectorCopy,
  getRegionsForSide,
  projectTouchToAnatomyViewBox,
  resolveAnatomyHitFallback,
  resolveAnatomyMuscleStyle,
} from '../instruments/anatomyHelpers';
import {
  buildPresetExerciseForArchetype,
  buildRigDisplaySummary,
  clampBeltSwingDeg,
  computeCableStackWindow,
  computeDumbbellGeometry,
  computeKettlebellGeometry,
  layoutCappedBarbellSideDisks,
  layoutCappedBeltDisks,
  layoutCappedSledDisks,
  NATIVE_RIG_CAPS,
} from '../instruments/rigHelpers';

interface AssertHelpers {
  equal<T>(actual: T, expected: T, message: string): void;
  ok(cond: unknown, message: string): asserts cond;
}

const assert: AssertHelpers = {
  equal<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected) {
      throw new Error(`${message} (expected ${String(expected)}, got ${String(actual)})`);
    }
  },
  ok(cond: unknown, message: string): asserts cond {
    if (!cond) {
      throw new Error(message);
    }
  },
};

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('\nHAKI Phase 4 — Native Visual Instruments Verification');

test('Barbell 400 kg caps rendered sleeves at 6 plates/side with overflow badge and calm unloaded state', () => {
  const barbellEx = buildPresetExerciseForArchetype('barbell');
  const heavy = solveEquipmentRig(barbellEx, 400, 'kg');
  const capped = layoutCappedBarbellSideDisks(heavy);

  assert.equal(heavy.classification.rigType, 'barbell', 'Bench classifies as barbell');
  assert.ok(
    capped.visibleDisks.length <= NATIVE_RIG_CAPS.barbellMaxPlatesPerSide,
    'Barbell visible plates per sleeve must never exceed 6'
  );
  assert.equal(capped.visibleDisks.length, 6, '400 kg barbell renders full 6 compressed plates');
  assert.ok(capped.overflowCount > 0, '400 kg barbell reports positive overflow plate count');
  assert.equal(capped.compressed, true, '5–6 plates engage thickness compression');
  assert.ok(capped.totalStackSpan <= 55, 'Compressed plate span fits cleanly inside sleeve');

  const summary = buildRigDisplaySummary(heavy);
  assert.equal(summary.totalLoadLabel, '400 kg', 'Header displays total load once');
  assert.ok(
    summary.chips.some((c) => c.label.includes('+')),
    'Bottom strip surfaces engraved overflow plate badge'
  );

  const empty = solveEquipmentRig(barbellEx, null, 'kg');
  const emptySummary = buildRigDisplaySummary(empty);
  assert.equal(emptySummary.totalLoadLabel, '—', 'Empty barbell shows calm dash');

  const underBar = solveEquipmentRig(barbellEx, 15, 'kg');
  assert.equal(underBar.isUnderBar, true, '15 kg is under 20 kg bar weight');
  assert.equal(
    layoutCappedBarbellSideDisks(underBar).visibleDisks.length,
    0,
    'Under-bar weight renders zero plates'
  );
});

test('Cable stack zoomed 5–6 plate window frames active pin and detects brass micro-adder', () => {
  const cableEx = buildPresetExerciseForArchetype('cable_stack');
  // Default metric stack step is 10 kg -> 62.5 kg pins 60 kg + 2.5 kg brass adder
  const withAdder = solveEquipmentRig(cableEx, 62.5, 'kg');
  const win = computeCableStackWindow(withAdder);

  assert.equal(withAdder.classification.rigType, 'cable_stack', 'Lat pulldown classifies as cable_stack');
  assert.ok(win.rows.length >= 5 && win.rows.length <= 6, 'Cable window shows 5–6 chunky plates');
  assert.ok(win.selectedWindowIndex >= 0, 'Selected pin plate is visible inside zoomed window');
  assert.equal(win.hasMicroAdder, true, '62.5 kg on 10 kg stack activates brass micro-adder');
  assert.equal(win.microAdderLabel, '+2.5 kg', 'Micro-adder label reads +2.5 kg');
  assert.ok(Number.isFinite(win.pinTargetY) && win.pinTargetY > 20, 'Pin Y is finite and on stack');

  const clean = solveEquipmentRig(cableEx, 60, 'kg');
  assert.equal(
    computeCableStackWindow(clean).hasMicroAdder,
    false,
    'Exact 60 kg multiple disables brass micro-adder'
  );
});

test('Pro Dumbbell pair at 120 kg/hand never overlaps or clips inside 320dp stage', () => {
  const dbEx = buildPresetExerciseForArchetype('dumbbell');
  const maxPair = solveEquipmentRig(dbEx, 120, 'kg');
  const geom = computeDumbbellGeometry(maxPair);

  assert.equal(maxPair.classification.rigType, 'dumbbell', 'Incline DB press classifies as dumbbell');
  assert.equal(geom.isPair, true, 'Pair mode renders two bells');
  assert.equal(geom.centersX.length, 2, 'Two horizontal centers computed');
  assert.ok(
    geom.pairGap >= NATIVE_RIG_CAPS.dumbbellMinPairGap,
    `Pair gap (${geom.pairGap}) must stay >= ${NATIVE_RIG_CAPS.dumbbellMinPairGap}`
  );
  const leftOuterEdge = geom.centersX[0] - geom.totalBellWidth / 2;
  const rightOuterEdge = geom.centersX[1] + geom.totalBellWidth / 2;
  assert.ok(leftOuterEdge >= 4, `Left bell must not clip left edge (${leftOuterEdge})`);
  assert.ok(
    rightOuterEdge <= NATIVE_RIG_CAPS.stageViewBoxWidth - 4,
    `Right bell must not clip right edge (${rightOuterEdge})`
  );
  assert.equal(geom.endCapLabel, '120', 'End-cap displays per-hand load');
});

test('Sled 5-plate cap, Weighted Belt 4-plate cap & ±14° swing clamp, Kettlebell scaling', () => {
  const sledEx = buildPresetExerciseForArchetype('plate_sled');
  const heavySled = solveEquipmentRig(sledEx, 420, 'kg');
  const sledLayout = layoutCappedSledDisks(heavySled);
  assert.equal(heavySled.classification.rigType, 'plate_sled', '45° Leg Press classifies as plate_sled');
  assert.ok(
    sledLayout.visibleDisks.length <= NATIVE_RIG_CAPS.sledMaxPlatesPerSide,
    'Sled horn caps at 5 visible plates'
  );
  assert.ok(sledLayout.overflowCount > 0, 'Heavy sled tracks overflow plates');

  const beltEx = buildPresetExerciseForArchetype('weighted_belt');
  const bwBelt = solveEquipmentRig(beltEx, 0, 'kg');
  const bwSummary = buildRigDisplaySummary(bwBelt);
  assert.equal(bwSummary.mathSummary, 'Bodyweight only', 'Zero added belt load reads Bodyweight only');
  assert.equal(bwSummary.totalLoadLabel, 'BW', 'Zero added belt header reads BW');

  const heavyBelt = solveEquipmentRig(beltEx, 125, 'kg');
  const beltLayout = layoutCappedBeltDisks(heavyBelt);
  assert.ok(
    beltLayout.visibleDisks.length <= NATIVE_RIG_CAPS.beltMaxPlates,
    'Belt chain pin caps at 4 hanging plates'
  );
  assert.equal(clampBeltSwingDeg(42), 14, 'Positive belt pendulum strictly clamps at +14°');
  assert.equal(clampBeltSwingDeg(-99), -14, 'Negative belt pendulum strictly clamps at -14°');
  assert.equal(clampBeltSwingDeg(Number.NaN), 0, 'NaN belt swing resets safely to 0°');

  const kbEx = buildPresetExerciseForArchetype('kettlebell');
  const lightKb = computeKettlebellGeometry(solveEquipmentRig(kbEx, 8, 'kg'), true);
  const heavyKb = computeKettlebellGeometry(solveEquipmentRig(kbEx, 48, 'kg'), true);
  assert.ok(heavyKb.bellRadiusX > lightKb.bellRadiusX, 'Heavier kettlebell scales bell radius monotonically');
  assert.ok(heavyKb.bandColor.startsWith('#'), 'Kettlebell resolves valid IPF hex band color');
});

test('SculptedAnatomyStage enforces strict Zero-Paint Fresh (>= 85% or 0 sets) and 3-state editorial blending', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const pct of [85, 92, 100]) {
      const unselected = resolveAnatomyMuscleStyle(pct, theme, false, 3);
      assert.equal(unselected.tier, 'fresh', `${pct}% is fresh`);
      assert.equal(unselected.fillColor, null, `Fresh ${pct}% (${theme}) must have null fillColor`);
      assert.equal(unselected.primaryOpacity, 0, 'Fresh primaryOpacity must be 0');
      assert.equal(unselected.strokeColor, null, 'Unselected muscle must have zero stroke');
      assert.equal(unselected.selectedFreshRimFill, null, 'Unselected Fresh has no rim fill');

      const selected = resolveAnatomyMuscleStyle(pct, theme, true, 0);
      assert.equal(selected.fillColor, null, 'Selected Fresh still has null wash fill');
      assert.equal(selected.strokeWidth, 1.1, 'Selected Fresh renders crisp 1.1dp hairline outline');
      assert.ok(selected.strokeColor !== null, 'Selected Fresh has crisp perimeter stroke');
      assert.ok(
        selected.selectedFreshRimFill !== null && selected.selectedFreshRimOpacity > 0,
        'Selected Fresh includes whisper-subtle sage rim tint'
      );
    }

    const zeroSets = resolveAnatomyMuscleStyle(40, theme, false, 0);
    assert.equal(zeroSets.tier, 'fresh', '0 stimulus sets stays Fresh');
    assert.equal(zeroSets.fillColor, null, '0 stimulus sets has strictly null fill');
  }

  // Recovering (50%–84%) -> terracotta/copper (luminance-preserving color + softLight in both themes, ZERO multiply)
  const recLight = resolveAnatomyMuscleStyle(64, 'light', false, 5);
  assert.equal(recLight.tier, 'recovering', '64% is recovering');
  assert.equal(recLight.fillColor, '#D87E45', 'Daylight Paper recovering uses warm terracotta #D87E45');
  assert.equal(recLight.primaryBlendMode, 'color', 'Daylight Paper uses luminance-preserving color blend (never muddy multiply)');
  assert.equal(recLight.secondaryBlendMode, 'softLight', 'Daylight Paper uses subtle softLight pass');
  assert.ok(recLight.featherRadius >= 0.8 && recLight.featherRadius <= 1.2, 'Daylight Paper recovering feather radius stays crisp');

  const recDark = resolveAnatomyMuscleStyle(64, 'dark', false, 5);
  assert.equal(recDark.fillColor, '#D48754', 'Dark Carbon recovering uses warm copper #D48754');
  assert.equal(recDark.primaryBlendMode, 'color', 'Dark Carbon uses color primary blend');
  assert.equal(recDark.secondaryBlendMode, 'softLight', 'Dark Carbon uses whisper softLight pass');
  assert.ok(recDark.secondaryOpacity > 0 && recDark.secondaryOpacity <= 0.3, 'Dark Carbon softLight stays editorial');
  assert.ok(recDark.featherRadius >= 0.8 && recDark.featherRadius <= 1.2, 'Dark Carbon recovering feather radius stays crisp');

  // Fatigued (< 50%) -> crisp crimson (color + softLight, ZERO multiply)
  const fatLight = resolveAnatomyMuscleStyle(24, 'light', true, 8);
  assert.equal(fatLight.tier, 'fatigued', '24% is fatigued');
  assert.equal(fatLight.fillColor, '#D64550', 'Daylight Paper fatigued uses crimson #D64550');
  assert.equal(fatLight.primaryBlendMode, 'color', 'Daylight Paper fatigued uses luminance-preserving color blend');
  assert.equal(fatLight.secondaryBlendMode, 'softLight', 'Daylight Paper fatigued uses subtle softLight pass');
  assert.equal(fatLight.strokeWidth, 1.1, 'Selected fatigued muscle renders 1.1dp hairline outline');
  assert.ok(fatLight.featherRadius >= 0.8 && fatLight.featherRadius <= 1.2, 'Daylight Paper fatigued feather radius stays crisp');

  const fatDark = resolveAnatomyMuscleStyle(24, 'dark', false, 8);
  assert.equal(fatDark.fillColor, '#DE505B', 'Dark Carbon fatigued uses crimson #DE505B');
  assert.equal(fatDark.primaryBlendMode, 'color', 'Dark Carbon fatigued uses color primary blend');
  assert.equal(fatDark.secondaryBlendMode, 'softLight', 'Dark Carbon fatigued uses softLight secondary pass');
  assert.ok(
    fatDark.primaryOpacity > recDark.primaryOpacity,
    'Fatigued wash has higher intensity than recovering wash'
  );
  assert.ok(fatDark.featherRadius >= 0.8 && fatDark.featherRadius <= 1.2, 'Dark Carbon fatigued feather radius stays crisp');
});

test('Anatomy aspect-fit projection round-trips cleanly and hit-tests Front & Back regions', () => {
  for (const side of ['front', 'back'] as const) {
    const rect = computeAnatomyAspectFitRect(320, 308, side, 6);
    assert.ok(rect.x >= 0 && rect.y >= 0, `${side} rect sits inside canvas`);
    assert.ok(rect.x + rect.width <= 320.01 && rect.y + rect.height <= 308.01, `${side} rect stays bounded`);

    const xform = computeAnatomyPathTransform(rect, side);
    const regions = getRegionsForSide(side);
    const sample = regions[0];
    assert.ok(sample, `${side} has regions`);

    const canvasX = xform.translateX + sample.centroid.x * xform.scaleX;
    const canvasY = xform.translateY + sample.centroid.y * xform.scaleY;
    const projected = projectTouchToAnatomyViewBox(canvasX, canvasY, rect, side);

    assert.equal(projected.insideImage, true, `${side} centroid projects inside fitted image rect`);
    assert.ok(
      Math.abs(projected.nx - sample.centroid.x) < 0.15 &&
        Math.abs(projected.ny - sample.centroid.y) < 0.15,
      `${side} projection round-trips accurately`
    );

    const hitId = resolveAnatomyHitFallback(projected.nx, projected.ny, side);
    assert.equal(hitId, sample.id, `${side} hit-test resolves ${sample.id} at its centroid`);
  }

  const idleCopy = formatMuscleInspectorCopy(null, null);
  assert.equal(idleCopy.tier, null, 'Unselected inspector copy has null tier');

  const fatiguedCopy = formatMuscleInspectorCopy('Chest', {
    regionId: 'chest',
    canonicalMuscle: 'chest',
    freshnessPct: 28,
    status: 'fatigued',
    hoursSinceStimulus: 12,
    hoursRemaining: 34,
    stimulusSets: 8,
  });
  assert.equal(fatiguedCopy.tier, 'fatigued', 'Inspector tier classifies 28% as fatigued');
  assert.ok(
    fatiguedCopy.primaryLine.includes('Chest') && fatiguedCopy.primaryLine.includes('28%'),
    'Inspector primary line shows muscle and percentage'
  );
  assert.ok(
    fatiguedCopy.secondaryLine.includes('~34h'),
    'Inspector secondary line shows recovery horizon'
  );
});

console.log(`\nPhase 4 Instrument Suite: ${passed}/${passed} passed.\n`);
