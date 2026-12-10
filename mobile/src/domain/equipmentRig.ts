/**
 * HAKI Pure Coupled-Physics Kinetic Equipment Rig Solver — 100% Pure TypeScript (Zero DOM / RN-Portable)
 *
 * Deterministically classifies every exercise in the catalog + custom user lifts into
 * 6 authentic physical apparatus rigs, solves exact display-unit plate, dumbbell,
 * selectorized weight-stack, 45° sled, weighted belt, and kettlebell breakdowns,
 * and enforces hard mathematical visual caps so extreme edge cases (0, < bar, 350-999 kg,
 * fractional lb, NaN) never overflow or break the 136px instrument stage.
 */

import { KG_TO_LB } from './formatters';
import type { EquipmentType, WeightUnit } from './types';

export type EquipmentRigType =
  | 'barbell'
  | 'dumbbell'
  | 'cable_stack'
  | 'plate_sled'
  | 'weighted_belt'
  | 'kettlebell';

export type BarbellVariant = 'olympic' | 'ez_bar' | 'trap_bar' | 'smith';
export type SledVariant = 'leg_press_45' | 'plate_loaded_lever';
export type RigAcousticKind =
  | 'plate_clank'
  | 'dumbbell_thud'
  | 'pin_clack'
  | 'chain_clink'
  | 'sled_slide'
  | 'kettlebell_thunk';

export interface RigExerciseInput {
  readonly id?: string;
  readonly name?: string;
  readonly equipment?: EquipmentType | string;
  readonly bodyweight?: boolean;
  readonly bilateralDumbbell?: boolean;
  readonly unilateral?: boolean;
}

export interface RigPlatePiece {
  readonly weight: number;
  readonly count: number;
}

export interface RigSleeveDisk {
  readonly id: string;
  readonly weight: number;
  /** Visual height ratio 0.42..1.0 calibrated to IPF / US steel plate diameters (450mm..160mm). */
  readonly heightRatio: number;
  /** Visual thickness in SVG units 4..9.2 (auto-compressed when stack is dense). */
  readonly thickness: number;
  /** Subtle desaturated hardware band tint key. */
  readonly band: 'red' | 'blue' | 'yellow' | 'green' | 'white' | 'dark' | 'steel';
  /** Stamped numeral shown on large plates (e.g., 25, 20, 15, 10 kg or 45, 35, 25 lb). */
  readonly stampLabel: string | null;
}

export interface RigStackPlateSlot {
  readonly slotIndex: number;
  readonly weightDisplay: number;
  readonly isActiveUpper: boolean;
  readonly isPinned: boolean;
}

export interface RigBreakdownChip {
  readonly label: string;
  readonly tone: 'steel' | 'brass' | 'crimson';
}

export interface RigClassification {
  readonly rigType: EquipmentRigType;
  readonly barVariant?: BarbellVariant;
  readonly sledVariant?: SledVariant;
  readonly isBilateralDumbbell?: boolean;
  readonly rigLabel: string;
  readonly acousticKind: RigAcousticKind;
}

/**
 * Hard mathematical visual bounds preventing any SVG clipping or layout break under
 * worst-case loads (0, < bar, 350-999 kg, 1000+ lb, NaN, rapid spam inputs).
 */
export const RIG_VISUAL_CAPS = {
  maxBarbellDisksPerSide: 8,
  maxSleeveStackWidthPx: 66,
  maxStaticSagPx: 5.5,
  maxTotalSagPx: 10,
  minTotalSagPx: -6,
  maxSleeveAngleDeg: 5.5,
  maxPlateBouncePx: 2.5,
  cableWindowPlates: 5,
  cablePinExtractPx: 14,
  cableLiftMaxPx: 16,
  cableAdderDropPx: 20,
  dumbbellMinDiameterPx: 36,
  dumbbellMaxDiameterPx: 76,
  dumbbellMinHeadWidthPx: 14,
  dumbbellMaxHeadWidthPx: 34,
  sledMaxDisksPerSide: 6,
  sledMaxCompressionPx: 12,
  beltMaxDisks: 5,
  beltMaxChainStretchPx: 8,
  beltMaxPendulumDeg: 14,
  kbMinScale: 0.76,
  kbMaxScale: 1.14,
  kbMaxRockDeg: 10,
} as const;

export interface EquipmentRigSolution {
  readonly classification: RigClassification;
  readonly unit: WeightUnit;
  readonly weightKg: number | null;
  readonly displayWeight: number | null;
  readonly isEmpty: boolean;
  readonly isUnderBar: boolean;
  readonly barDisplayWeight: number;
  readonly perSideDisplayWeight: number;
  readonly perSidePieces: readonly RigPlatePiece[];
  /** Capped visual sleeve disks (max 8 per side) with compressed thickness so 300+ kg loads never overflow sleeves. */
  readonly visualSleeveDisks: readonly RigSleeveDisk[];
  readonly overflowDiskCount: number;
  /** Clamped static barbell sag in SVG units (0..5.5). */
  readonly staticSagPx: number;
  /** Dumbbell specifics (strictly clamped visual dimensions). */
  readonly singleHandDisplayWeight: number;
  readonly pairTotalDisplayWeight: number;
  readonly dumbbellDiameterPx: number;
  readonly dumbbellHeadWidthPx: number;
  readonly dumbbellHandleGaugePx: number;
  readonly dumbbellShadowWidthPx: number;
  /** Cable / selectorized stack specifics */
  readonly stackTotalSlots: number;
  readonly stackSlotIndex: number; // 0 = unloaded, 1..stackTotalSlots = pinned plate
  readonly stackStepDisplay: number;
  readonly stackPinnedBaseDisplay: number;
  /** Always strictly 6 chunky milled plates centered dynamically around active weight. */
  readonly stackWindowSlots: readonly RigStackPlateSlot[];
  readonly hasMicroAdder: boolean;
  readonly microAdderDisplay: number;
  /** Normalized visual load factor 0..1 for bar sag, dumbbell scale, sled travel, kettlebell size */
  readonly loadRatio: number;
  /** Physical spring mass factor: clamp(0.55 + kg / 120, 0.55, 2.25) */
  readonly massFactor: number;
  /** Kettlebell subtle color band & clamped scale */
  readonly kettlebellBand: 'red' | 'blue' | 'yellow' | 'green' | 'steel';
  readonly kettlebellScale: number;
  /** Top micro-header identity string (plain English) */
  readonly headerIdentity: string;
  /** Left side of bottom engraved breakdown strip */
  readonly leftMathText: string;
  /** Right side engraved inline plate/pin chips */
  readonly breakdownChips: readonly RigBreakdownChip[];
  /** Plain-English human-readable breakdown using non-breaking unit spaces */
  readonly breakdownText: string;
}

const NBSP = '\u00A0';

const IPF_METRIC_PLATES_KG: readonly number[] = [25, 20, 15, 10, 5, 2.5, 1.25] as const;
const US_IMPERIAL_PLATES_LB: readonly number[] = [45, 35, 25, 10, 5, 2.5] as const;

export function clampRigValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure load-dependent spring mass factor shared across card physics & rig acoustics:
 * `mf = clamp(0.55 + kg / 120, 0.55, 2.25)`
 */
export function computeLoadMassFactor(weightKg: number | null | undefined): number {
  const kg =
    weightKg !== null && weightKg !== undefined && Number.isFinite(weightKg) && weightKg > 0
      ? Math.min(1000, weightKg)
      : 0;
  return clampRigValue(0.55 + kg / 120, 0.55, 2.25);
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Snap canonical kg into exact display unit value before solving plates/slots,
 * eliminating IEEE-754 drift (e.g. 220 lb + 5 lb = 225 lb exact).
 */
export function snapKgToExactDisplayLoad(
  weightKg: number | null | undefined,
  unit: WeightUnit,
): number | null {
  if (weightKg === null || weightKg === undefined || !Number.isFinite(weightKg) || weightKg < 0) {
    return null;
  }
  const safeKg = Math.min(1000, weightKg);
  if (safeKg === 0) return 0;
  if (unit === 'lb') {
    const rawLb = safeKg * KG_TO_LB;
    const nearestInt = Math.round(rawLb);
    if (Math.abs(rawLb - nearestInt) <= 0.08) return nearestInt;
    return Math.round(rawLb * 2) / 2;
  }
  const nearestInt = Math.round(safeKg);
  if (Math.abs(safeKg - nearestInt) <= 0.04) return nearestInt;
  return Math.round(safeKg * 4) / 4;
}

function plateVisualMeta(
  weight: number,
  unit: WeightUnit,
): { heightRatio: number; thickness: number; band: RigSleeveDisk['band']; stampLabel: string | null } {
  if (unit === 'lb') {
    if (weight >= 45) return { heightRatio: 1.0, thickness: 9.0, band: 'blue', stampLabel: '45' };
    if (weight >= 35) return { heightRatio: 0.9, thickness: 8.0, band: 'yellow', stampLabel: '35' };
    if (weight >= 25) return { heightRatio: 0.8, thickness: 7.4, band: 'green', stampLabel: '25' };
    if (weight >= 10) return { heightRatio: 0.64, thickness: 5.8, band: 'white', stampLabel: null };
    if (weight >= 5) return { heightRatio: 0.54, thickness: 5.0, band: 'dark', stampLabel: null };
    return { heightRatio: 0.44, thickness: 4.4, band: 'steel', stampLabel: null };
  }
  if (weight >= 25) return { heightRatio: 1.0, thickness: 9.2, band: 'red', stampLabel: '25' };
  if (weight >= 20) return { heightRatio: 0.94, thickness: 8.4, band: 'blue', stampLabel: '20' };
  if (weight >= 15) return { heightRatio: 0.84, thickness: 7.5, band: 'yellow', stampLabel: '15' };
  if (weight >= 10) return { heightRatio: 0.72, thickness: 6.5, band: 'green', stampLabel: '10' };
  if (weight >= 5) return { heightRatio: 0.58, thickness: 5.4, band: 'white', stampLabel: null };
  if (weight >= 2.5) return { heightRatio: 0.48, thickness: 4.6, band: 'dark', stampLabel: null };
  return { heightRatio: 0.4, thickness: 4.1, band: 'steel', stampLabel: null };
}

function solvePlatesExact(
  perSideDisplay: number,
  unit: WeightUnit,
  maxVisualDisks: number = RIG_VISUAL_CAPS.maxBarbellDisksPerSide,
): { pieces: RigPlatePiece[]; loadedPerSide: number; disks: RigSleeveDisk[]; overflowCount: number } {
  const inventory = unit === 'lb' ? US_IMPERIAL_PLATES_LB : IPF_METRIC_PLATES_KG;
  // Quarter-unit integer math eliminates all float rounding bugs
  let remainingQ = Math.max(0, Math.round(clampRigValue(perSideDisplay, 0, 1200) * 4));
  let loadedQ = 0;
  const pieces: RigPlatePiece[] = [];
  const allDisks: RigSleeveDisk[] = [];

  for (const plate of inventory) {
    const pQ = Math.round(plate * 4);
    if (pQ <= 0 || remainingQ < pQ) continue;
    const count = Math.floor(remainingQ / pQ);
    if (count <= 0) continue;
    pieces.push({ weight: plate, count });
    loadedQ += count * pQ;
    remainingQ -= count * pQ;
    const meta = plateVisualMeta(plate, unit);
    for (let i = 0; i < count; i++) {
      allDisks.push({
        id: `${fmtNum(plate)}_${i}`,
        weight: plate,
        heightRatio: meta.heightRatio,
        thickness: meta.thickness,
        band: meta.band,
        stampLabel: meta.stampLabel,
      });
    }
  }

  const capped = allDisks.slice(0, maxVisualDisks);
  const overflowCount = Math.max(0, allDisks.length - maxVisualDisks);

  // Compress thickness gently if stack exceeds sleeve cap so collar + disks never overflow SVG viewBox
  const rawWidth = capped.reduce((sum, d) => sum + d.thickness + 1.2, 0);
  const compression =
    rawWidth > RIG_VISUAL_CAPS.maxSleeveStackWidthPx && rawWidth > 0
      ? RIG_VISUAL_CAPS.maxSleeveStackWidthPx / rawWidth
      : 1;

  const disks: RigSleeveDisk[] =
    compression < 1
      ? capped.map((d) => ({
          ...d,
          thickness: Math.max(3.6, Math.round(d.thickness * compression * 10) / 10),
        }))
      : capped;

  return {
    pieces,
    loadedPerSide: loadedQ / 4,
    disks,
    overflowCount,
  };
}

function buildPlateChips(
  pieces: readonly RigPlatePiece[],
  suffix?: string,
  overflowCount = 0,
): RigBreakdownChip[] {
  const chips: RigBreakdownChip[] = [];
  for (const piece of pieces.slice(0, 4)) {
    chips.push({
      label: piece.count > 1 ? `${piece.count}×${fmtNum(piece.weight)}` : fmtNum(piece.weight),
      tone: 'steel',
    });
  }
  if (overflowCount > 0) {
    chips.push({ label: `+${overflowCount}`, tone: 'brass' });
  } else if (suffix && chips.length > 0) {
    chips.push({ label: suffix, tone: 'brass' });
  }
  return chips;
}

function formatPiecesInline(pieces: readonly RigPlatePiece[]): string {
  if (pieces.length === 0) return '';
  return pieces.map((p) => `${p.count}×${fmtNum(p.weight)}`).join(' + ');
}

/**
 * Deterministically classify any exercise (catalog, extended pack, or custom name)
 * into one of HAKI's 6 physical rigs — never falling back blindly to a barbell.
 */
export function classifyExerciseRig(input: RigExerciseInput): RigClassification {
  const id = (input.id ?? '').toLowerCase();
  const name = (input.name ?? '').toLowerCase();
  const eq = (input.equipment ?? '').toLowerCase();

  // 1. Kettlebell
  if (eq === 'kettlebell' || /\bkettlebell\b|\bkb\b/.test(name) || id.includes('kettlebell')) {
    return {
      rigType: 'kettlebell',
      rigLabel: 'Competition Kettlebell',
      acousticKind: 'kettlebell_thunk',
    };
  }

  // 2. Assisted bodyweight machines use a selectorized weight stack
  if (name.includes('assisted') || id.includes('assisted')) {
    return {
      rigType: 'cable_stack',
      rigLabel: 'Selectorized Stack',
      acousticKind: 'pin_clack',
    };
  }

  // 3. Weighted Bodyweight / Dip & Pull-Up Belt
  if (
    eq === 'bodyweight' ||
    input.bodyweight === true ||
    /\b(pull[- ]?up|chin[- ]?up|dip|push[- ]?up|plank|ab wheel|dead bug|inverted row|glute bridge|hanging leg raise)\b/.test(
      name,
    )
  ) {
    return {
      rigType: 'weighted_belt',
      rigLabel: 'Weighted Dip & Pull-Up Belt',
      acousticKind: 'chain_clink',
    };
  }

  // 4. Smith Machine (guided barbell variant)
  if (name.includes('smith') || id.includes('smith')) {
    return {
      rigType: 'barbell',
      barVariant: 'smith',
      rigLabel: 'Smith Machine Bar',
      acousticKind: 'plate_clank',
    };
  }

  // 5. Plate-Loaded 45° Sled / Lever Machines
  if (
    /\b(leg press|hack squat|pendulum squat|belt squat|sled)\b/.test(name) ||
    id === 'leg_press' ||
    id === 'hack_squat'
  ) {
    return {
      rigType: 'plate_sled',
      sledVariant: 'leg_press_45',
      rigLabel: '45° Plate-Loaded Sled',
      acousticKind: 'sled_slide',
    };
  }
  if (
    /\b(t[- ]?bar|plate[- ]?loaded|hammer strength|iso[- ]?lateral|lever)\b/.test(name) ||
    id === 'tbar_row'
  ) {
    return {
      rigType: 'plate_sled',
      sledVariant: 'plate_loaded_lever',
      rigLabel: 'Plate-Loaded Lever Machine',
      acousticKind: 'sled_slide',
    };
  }

  // 6. Specialty & Olympic Barbells
  if (
    /\b(ez[- ]?bar|skull crusher|preacher curl)\b/.test(name) &&
    eq !== 'machine' &&
    eq !== 'cable' &&
    eq !== 'dumbbell'
  ) {
    return {
      rigType: 'barbell',
      barVariant: 'ez_bar',
      rigLabel: 'EZ-Curl Bar',
      acousticKind: 'plate_clank',
    };
  }
  if (/\b(trap bar|hex bar)\b/.test(name)) {
    return {
      rigType: 'barbell',
      barVariant: 'trap_bar',
      rigLabel: 'Hex Trap Bar',
      acousticKind: 'plate_clank',
    };
  }
  if (eq === 'barbell' || /\bbarbell\b/.test(name)) {
    return {
      rigType: 'barbell',
      barVariant: 'olympic',
      rigLabel: 'Olympic Barbell',
      acousticKind: 'plate_clank',
    };
  }

  // 7. Pro Dumbbell Pair / Single Dumbbell
  if (eq === 'dumbbell' || /\bdumbbell\b|\bdb\b/.test(name)) {
    const isSingle =
      input.unilateral === true ||
      /\b(single[- ]?arm|one[- ]?arm|goblet|overhead dumbbell extension|hip thrust)\b/.test(name);
    const isPair = input.bilateralDumbbell ?? !isSingle;
    return {
      rigType: 'dumbbell',
      isBilateralDumbbell: isPair,
      rigLabel: isPair ? 'Pro Dumbbell Pair' : 'Single Pro Dumbbell',
      acousticKind: 'dumbbell_thud',
    };
  }

  // 8. Selectorized Cable & Weight-Stack Machine
  if (
    eq === 'cable' ||
    eq === 'machine' ||
    /\b(cable|pulldown|pushdown|machine|pec deck|leg extension|leg curl|face pull|calf raise|rope)\b/.test(
      name,
    )
  ) {
    return {
      rigType: 'cable_stack',
      rigLabel:
        eq === 'cable' || name.includes('cable') ? 'Selectorized Cable Stack' : 'Selectorized Stack',
      acousticKind: 'pin_clack',
    };
  }

  // Fallback by name for common free-weight compound lifts without explicit equipment tag
  if (/\b(squat|deadlift|bench press|overhead press|hip thrust)\b/.test(name)) {
    return {
      rigType: 'barbell',
      barVariant: 'olympic',
      rigLabel: 'Olympic Barbell',
      acousticKind: 'plate_clank',
    };
  }

  return {
    rigType: 'cable_stack',
    rigLabel: 'Selectorized Stack',
    acousticKind: 'pin_clack',
  };
}

function getBarDisplayWeight(variant: BarbellVariant, unit: WeightUnit): number {
  if (unit === 'lb') {
    if (variant === 'ez_bar') return 25;
    if (variant === 'trap_bar') return 55;
    if (variant === 'smith') return 25;
    return 45;
  }
  if (variant === 'ez_bar') return 10;
  if (variant === 'trap_bar') return 25;
  if (variant === 'smith') return 10;
  return 20;
}

function getBarLabel(variant: BarbellVariant): string {
  if (variant === 'ez_bar') return 'EZ-bar';
  if (variant === 'trap_bar') return 'trap bar';
  if (variant === 'smith') return 'Smith bar';
  return 'bar';
}

function buildCableWindowSlots(
  totalSlots: number,
  activeSlot: number,
  stepDisplay: number,
): RigStackPlateSlot[] {
  const windowSize = RIG_VISUAL_CAPS.cableWindowPlates;
  const centerSlot = activeSlot > 0 ? activeSlot : 1;
  let start = Math.max(1, centerSlot - 2);
  let end = start + windowSize - 1;
  if (end > totalSlots) {
    end = totalSlots;
    start = Math.max(1, end - windowSize + 1);
  }
  const out: RigStackPlateSlot[] = [];
  for (let slot = start; slot <= end; slot += 1) {
    out.push({
      slotIndex: slot,
      weightDisplay: Math.round(slot * stepDisplay * 100) / 100,
      isActiveUpper: activeSlot > 0 && slot <= activeSlot,
      isPinned: activeSlot > 0 && slot === activeSlot,
    });
  }
  return out;
}

/**
 * Solve full physical rig geometry, exact display-unit plate/stack breakdown,
 * hard-clamped visual dimensions, load mass factor, and plain-English descriptions.
 */
export function solveEquipmentRig(
  exercise: RigExerciseInput,
  weightKg: number | null | undefined,
  unit: WeightUnit,
): EquipmentRigSolution {
  const classification = classifyExerciseRig(exercise);
  const safeKg =
    weightKg !== null && weightKg !== undefined && Number.isFinite(weightKg) && weightKg >= 0
      ? Math.min(1000, weightKg)
      : null;
  const displayWeight = snapKgToExactDisplayLoad(safeKg, unit);
  const massFactor = computeLoadMassFactor(safeKg);

  const defaultStackStep = unit === 'lb' ? 15 : 10;
  const baseEmpty: EquipmentRigSolution = {
    classification,
    unit,
    weightKg: safeKg,
    displayWeight,
    isEmpty: displayWeight === null || displayWeight <= 0,
    isUnderBar: false,
    barDisplayWeight: 0,
    perSideDisplayWeight: 0,
    perSidePieces: [],
    visualSleeveDisks: [],
    overflowDiskCount: 0,
    staticSagPx: 0,
    singleHandDisplayWeight: 0,
    pairTotalDisplayWeight: 0,
    dumbbellDiameterPx: RIG_VISUAL_CAPS.dumbbellMinDiameterPx,
    dumbbellHeadWidthPx: RIG_VISUAL_CAPS.dumbbellMinHeadWidthPx,
    dumbbellHandleGaugePx: 7,
    dumbbellShadowWidthPx: 44,
    stackTotalSlots: 15,
    stackSlotIndex: 0,
    stackStepDisplay: defaultStackStep,
    stackPinnedBaseDisplay: 0,
    stackWindowSlots: buildCableWindowSlots(15, 0, defaultStackStep),
    hasMicroAdder: false,
    microAdderDisplay: 0,
    loadRatio: 0,
    massFactor,
    kettlebellBand: 'steel',
    kettlebellScale: RIG_VISUAL_CAPS.kbMinScale,
    headerIdentity: classification.rigLabel,
    leftMathText: 'Enter load to configure apparatus',
    breakdownChips: [],
    breakdownText: '',
  };

  // 1. BARBELL / SPECIALTY BAR
  if (classification.rigType === 'barbell') {
    const variant = classification.barVariant ?? 'olympic';
    const barDisplayWeight = getBarDisplayWeight(variant, unit);
    const barName = getBarLabel(variant);
    const headerIdentity = classification.rigLabel;

    if (displayWeight === null || displayWeight <= 0) {
      return {
        ...baseEmpty,
        barDisplayWeight,
        headerIdentity,
        leftMathText: 'Enter load to rack plates',
        breakdownChips: [{ label: `${fmtNum(barDisplayWeight)} ${unit} bar`, tone: 'steel' }],
        breakdownText: `Empty ${fmtNum(barDisplayWeight)}${NBSP}${unit} ${barName} · enter load to rack plates`,
      };
    }

    if (displayWeight < barDisplayWeight) {
      return {
        ...baseEmpty,
        isEmpty: false,
        isUnderBar: true,
        barDisplayWeight,
        loadRatio: clampRigValue((displayWeight / barDisplayWeight) * 0.14, 0.05, 0.14),
        staticSagPx: 0,
        headerIdentity,
        leftMathText: `Lighter than ${fmtNum(barDisplayWeight)}${NBSP}${unit} ${barName}`,
        breakdownChips: [{ label: 'Empty shaft', tone: 'steel' }],
        breakdownText: `${fmtNum(displayWeight)}${NBSP}${unit} is lighter than the ${fmtNum(barDisplayWeight)}${NBSP}${unit} ${barName}`,
      };
    }

    const totalPlateLoad = Math.max(0, displayWeight - barDisplayWeight);
    const perSideTarget = totalPlateLoad / 2;
    const solved = solvePlatesExact(perSideTarget, unit, RIG_VISUAL_CAPS.maxBarbellDisksPerSide);
    const maxRef = unit === 'lb' ? 405 : 180;
    const loadRatio = clampRigValue(displayWeight / maxRef, 0.08, 1);
    const staticSagPx =
      variant === 'smith'
        ? 0
        : clampRigValue(loadRatio * RIG_VISUAL_CAPS.maxStaticSagPx, 0, RIG_VISUAL_CAPS.maxStaticSagPx);

    const piecesStr = formatPiecesInline(solved.pieces);
    const leftMathText =
      solved.pieces.length === 0
        ? `Empty ${fmtNum(barDisplayWeight)}${NBSP}${unit} ${barName}`
        : `Bar ${fmtNum(barDisplayWeight)}${NBSP}${unit} · ${fmtNum(solved.loadedPerSide)}${NBSP}${unit}/side`;
    const breakdownChips =
      solved.pieces.length === 0
        ? [{ label: 'Empty bar', tone: 'steel' as const }]
        : buildPlateChips(solved.pieces, '/ side', solved.overflowCount);
    const breakdownText =
      solved.pieces.length === 0
        ? `Empty ${fmtNum(barDisplayWeight)}${NBSP}${unit} ${barName} · no plates added`
        : `${leftMathText} · ${piecesStr} each side`;

    return {
      ...baseEmpty,
      isEmpty: false,
      barDisplayWeight,
      perSideDisplayWeight: solved.loadedPerSide,
      perSidePieces: solved.pieces,
      visualSleeveDisks: solved.disks,
      overflowDiskCount: solved.overflowCount,
      staticSagPx,
      loadRatio,
      headerIdentity,
      leftMathText,
      breakdownChips,
      breakdownText,
    };
  }

  // 2. PRO DUMBBELL PAIR / SINGLE DUMBBELL
  if (classification.rigType === 'dumbbell') {
    const isPair = classification.isBilateralDumbbell ?? true;
    const headerIdentity = isPair
      ? 'Pro Dumbbell Pair · Per hand'
      : 'Single Pro Dumbbell · Unilateral';

    if (displayWeight === null || displayWeight <= 0) {
      return {
        ...baseEmpty,
        headerIdentity,
        leftMathText: isPair ? 'Enter load per hand' : 'Enter dumbbell load',
        breakdownChips: [],
        breakdownText: isPair
          ? 'Enter load per hand to scale the dumbbell pair'
          : 'Enter dumbbell load to scale mass',
      };
    }

    const maxRef = unit === 'lb' ? 120 : 55;
    const loadRatio = clampRigValue(displayWeight / maxRef, 0.06, 1);
    const pairTotal = Math.round(displayWeight * 2 * 100) / 100;
    const dumbbellDiameterPx = clampRigValue(
      RIG_VISUAL_CAPS.dumbbellMinDiameterPx +
        loadRatio * (RIG_VISUAL_CAPS.dumbbellMaxDiameterPx - RIG_VISUAL_CAPS.dumbbellMinDiameterPx),
      RIG_VISUAL_CAPS.dumbbellMinDiameterPx,
      RIG_VISUAL_CAPS.dumbbellMaxDiameterPx,
    );
    const dumbbellHeadWidthPx = clampRigValue(
      RIG_VISUAL_CAPS.dumbbellMinHeadWidthPx +
        loadRatio * (RIG_VISUAL_CAPS.dumbbellMaxHeadWidthPx - RIG_VISUAL_CAPS.dumbbellMinHeadWidthPx),
      RIG_VISUAL_CAPS.dumbbellMinHeadWidthPx,
      RIG_VISUAL_CAPS.dumbbellMaxHeadWidthPx,
    );
    const dumbbellHandleGaugePx = clampRigValue(7 + loadRatio * 3.8, 7, 10.8);
    const dumbbellShadowWidthPx = clampRigValue(46 + loadRatio * 44, 46, 90);

    const leftMathText = isPair
      ? `Per hand · ${fmtNum(pairTotal)}${NBSP}${unit} pair`
      : `Single dumbbell`;
    const breakdownChips: RigBreakdownChip[] = isPair
      ? [
          { label: `${fmtNum(displayWeight)}${NBSP}${unit} × 2`, tone: 'steel' },
        ]
      : [{ label: `${fmtNum(displayWeight)}${NBSP}${unit}`, tone: 'steel' }];

    return {
      ...baseEmpty,
      isEmpty: false,
      singleHandDisplayWeight: displayWeight,
      pairTotalDisplayWeight: pairTotal,
      dumbbellDiameterPx,
      dumbbellHeadWidthPx,
      dumbbellHandleGaugePx,
      dumbbellShadowWidthPx,
      loadRatio,
      headerIdentity,
      leftMathText,
      breakdownChips,
      breakdownText: isPair
        ? `${fmtNum(displayWeight)}${NBSP}${unit} per hand · ${fmtNum(pairTotal)}${NBSP}${unit} pair total`
        : `${fmtNum(displayWeight)}${NBSP}${unit} single dumbbell`,
    };
  }

  // 3. SELECTORIZED CABLE & WEIGHT-STACK MACHINE
  if (classification.rigType === 'cable_stack') {
    const stackStepDisplay = unit === 'lb' ? 15 : 10;
    if (displayWeight === null || displayWeight <= 0) {
      const baseSlots = 15;
      return {
        ...baseEmpty,
        stackTotalSlots: baseSlots,
        stackStepDisplay,
        stackWindowSlots: buildCableWindowSlots(baseSlots, 0, stackStepDisplay),
        headerIdentity: `${classification.rigLabel} · Unpinned`,
        leftMathText: 'Set weight to position pin',
        breakdownChips: [{ label: 'Pin idle', tone: 'steel' }],
        breakdownText: 'Set weight to position the selector pin',
      };
    }

    const rawSlot = Math.floor(displayWeight / stackStepDisplay);
    const remainder = Math.round((displayWeight - rawSlot * stackStepDisplay) * 100) / 100;
    const activeSlot = Math.max(1, rawSlot === 0 ? 1 : rawSlot);
    // Dynamically expand tower ceiling for extreme loads (up to 40 slots = 400 kg / 600 lb) cleanly
    const stackTotalSlots = Math.max(15, Math.min(40, activeSlot + 4));
    const clampedSlot = Math.min(stackTotalSlots, activeSlot);
    const pinnedBase = rawSlot === 0 ? stackStepDisplay : clampedSlot * stackStepDisplay;
    const hasMicroAdder =
      rawSlot > 0 &&
      clampedSlot === rawSlot &&
      remainder >= (unit === 'lb' ? 2.5 : 1.25);
    const microAdderDisplay = hasMicroAdder ? remainder : 0;
    const loadRatio = clampRigValue(displayWeight / (15 * stackStepDisplay), 0.1, 1);
    const stackWindowSlots = buildCableWindowSlots(stackTotalSlots, clampedSlot, stackStepDisplay);

    const headerIdentity = classification.rigLabel;
    const leftMathText = hasMicroAdder
      ? `Slot ${clampedSlot} (${fmtNum(pinnedBase)}${NBSP}${unit}) + brass adder`
      : `Slot ${clampedSlot} of ${stackTotalSlots} · ${fmtNum(stackStepDisplay)}${NBSP}${unit} increments`;
    const breakdownChips: RigBreakdownChip[] = hasMicroAdder
      ? [
          { label: `Pin #${clampedSlot}`, tone: 'crimson' },
          { label: `+${fmtNum(microAdderDisplay)} Brass`, tone: 'brass' },
        ]
      : [{ label: `Pin #${clampedSlot}`, tone: 'crimson' }];

    return {
      ...baseEmpty,
      isEmpty: false,
      stackTotalSlots,
      stackSlotIndex: clampedSlot,
      stackStepDisplay,
      stackPinnedBaseDisplay: pinnedBase,
      stackWindowSlots,
      hasMicroAdder,
      microAdderDisplay,
      loadRatio,
      headerIdentity,
      leftMathText,
      breakdownChips,
      breakdownText: hasMicroAdder
        ? `Pin at ${fmtNum(pinnedBase)}${NBSP}${unit} + ${fmtNum(microAdderDisplay)}${NBSP}${unit} brass micro-adder`
        : `Selector pin locked at ${fmtNum(displayWeight)}${NBSP}${unit} · plate ${clampedSlot} of ${stackTotalSlots}`,
    };
  }

  // 4. PLATE-LOADED SLED / 45° LEG PRESS / LEVER
  if (classification.rigType === 'plate_sled') {
    const isLegPress = classification.sledVariant !== 'plate_loaded_lever';
    const headerIdentity = isLegPress
      ? '45° Plate-Loaded Sled · Twin Horns'
      : 'Plate-Loaded Lever · Twin Pegs';
    if (displayWeight === null || displayWeight <= 0) {
      return {
        ...baseEmpty,
        headerIdentity,
        leftMathText: isLegPress ? 'Empty sled carriage' : 'Empty loading peg',
        breakdownChips: [{ label: 'Unloaded', tone: 'steel' }],
        breakdownText: isLegPress
          ? 'Empty sled carriage · set plate load to load horns'
          : 'Empty loading peg · set weight to add plates',
      };
    }

    const perSideTarget = displayWeight / 2;
    const solved = solvePlatesExact(perSideTarget, unit, RIG_VISUAL_CAPS.sledMaxDisksPerSide);
    const maxRef = unit === 'lb' ? 630 : 280;
    const loadRatio = clampRigValue(displayWeight / maxRef, 0.08, 1);
    const piecesStr = formatPiecesInline(solved.pieces);
    const leftMathText = `${fmtNum(solved.loadedPerSide)}${NBSP}${unit} per horn · ${fmtNum(displayWeight)}${NBSP}${unit} total`;
    const breakdownChips = buildPlateChips(solved.pieces, 'per horn', solved.overflowCount);

    return {
      ...baseEmpty,
      isEmpty: false,
      perSideDisplayWeight: solved.loadedPerSide,
      perSidePieces: solved.pieces,
      visualSleeveDisks: solved.disks,
      overflowDiskCount: solved.overflowCount,
      loadRatio,
      headerIdentity,
      leftMathText,
      breakdownChips,
      breakdownText:
        solved.pieces.length > 0
          ? `${fmtNum(solved.loadedPerSide)}${NBSP}${unit} per horn · ${piecesStr} each side`
          : `${fmtNum(displayWeight)}${NBSP}${unit} total plate load`,
    };
  }

  // 5. WEIGHTED BODYWEIGHT / DIP & PULL-UP BELT
  if (classification.rigType === 'weighted_belt') {
    if (displayWeight === null || displayWeight <= 0) {
      return {
        ...baseEmpty,
        isEmpty: true,
        headerIdentity: 'Weighted Dip Belt · Bodyweight only',
        leftMathText: 'Bodyweight only · chain unloaded',
        breakdownChips: [{ label: 'Bodyweight', tone: 'steel' }],
        breakdownText: 'Bodyweight only · add load to hang plates on chain',
      };
    }

    const solved = solvePlatesExact(displayWeight, unit, RIG_VISUAL_CAPS.beltMaxDisks);
    const maxRef = unit === 'lb' ? 135 : 60;
    const loadRatio = clampRigValue(displayWeight / maxRef, 0.12, 1);
    const piecesStr = formatPiecesInline(solved.pieces);
    const headerIdentity = `Weighted Dip Belt · +${fmtNum(displayWeight)}${NBSP}${unit}`;
    const leftMathText = `Bodyweight + ${fmtNum(displayWeight)}${NBSP}${unit} suspended`;
    const breakdownChips = buildPlateChips(solved.pieces, 'on chain', solved.overflowCount);

    return {
      ...baseEmpty,
      isEmpty: false,
      perSideDisplayWeight: displayWeight,
      perSidePieces: solved.pieces,
      visualSleeveDisks: solved.disks,
      overflowDiskCount: solved.overflowCount,
      loadRatio,
      headerIdentity,
      leftMathText,
      breakdownChips,
      breakdownText: piecesStr
        ? `Bodyweight + ${fmtNum(displayWeight)}${NBSP}${unit} on belt · ${piecesStr}`
        : `Bodyweight + ${fmtNum(displayWeight)}${NBSP}${unit} added load`,
    };
  }

  // 6. COMPETITION KETTLEBELL
  const kbWeight = displayWeight ?? 0;
  const maxRef = unit === 'lb' ? 88 : 40;
  const loadRatio = kbWeight > 0 ? clampRigValue(kbWeight / maxRef, 0.12, 1) : 0;
  const kgEq = safeKg ?? 0;
  const kettlebellBand: EquipmentRigSolution['kettlebellBand'] =
    kgEq >= 32
      ? 'red'
      : kgEq >= 24
        ? 'green'
        : kgEq >= 16
          ? 'yellow'
          : kgEq >= 12
            ? 'blue'
            : 'steel';
  const kettlebellScale = clampRigValue(
    RIG_VISUAL_CAPS.kbMinScale + loadRatio * (RIG_VISUAL_CAPS.kbMaxScale - RIG_VISUAL_CAPS.kbMinScale),
    RIG_VISUAL_CAPS.kbMinScale,
    RIG_VISUAL_CAPS.kbMaxScale,
  );

  return {
    ...baseEmpty,
    isEmpty: kbWeight <= 0,
    loadRatio,
    kettlebellBand,
    kettlebellScale,
    headerIdentity:
      kbWeight > 0
        ? `Competition Kettlebell · ${fmtNum(kbWeight)}${NBSP}${unit}`
        : 'Competition Kettlebell · Cast Iron',
    leftMathText:
      kbWeight > 0 ? `${fmtNum(kbWeight)}${NBSP}${unit} cast-iron bell` : 'Enter load to size bell',
    breakdownChips: kbWeight > 0 ? [{ label: `${fmtNum(kbWeight)} ${unit} IPF`, tone: 'brass' }] : [],
    breakdownText:
      kbWeight > 0
        ? `${fmtNum(kbWeight)}${NBSP}${unit} cast-iron competition kettlebell`
        : 'Enter load to size kettlebell',
  };
}
