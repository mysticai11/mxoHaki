import { KG_TO_LB } from '../formatters';
import type { EquipmentType, WeightUnit } from '../types';

const LB_TO_KG = 1 / KG_TO_LB;

export const DEFAULT_BAR_WEIGHT_KG = 20;
export const DEFAULT_BAR_WEIGHT_LB = 45;

export const STANDARD_METRIC_PLATES_KG: readonly number[] = [
  20, 15, 10, 5, 2.5, 1.25,
] as const;

export const STANDARD_IMPERIAL_PLATES_LB: readonly number[] = [
  45, 35, 25, 10, 5, 2.5, 1.25,
] as const;

export interface PlatePiece {
  readonly weightKg: number;
  readonly count: number;
}

export interface DisplayPlatePiece {
  readonly weight: number;
  readonly count: number;
}

export interface PlateSlot {
  readonly weightKg: number;
  readonly isChanged: boolean;
}

export interface DisplayPlateSlot {
  readonly weight: number;
  readonly isChanged: boolean;
}

export interface BarbellPlateSolution {
  readonly unit: WeightUnit;
  readonly barWeightKg: number;
  readonly targetWeightKg: number;
  readonly loadableWeightKg: number;
  readonly perSideWeightKg: number;
  readonly perSide: readonly PlatePiece[];
  readonly sleeveDisks: readonly PlateSlot[];
  readonly displayBarWeight: number;
  readonly displayTargetWeight: number;
  readonly displayLoadableWeight: number;
  readonly displayPerSideWeight: number;
  readonly displayPerSide: readonly DisplayPlatePiece[];
  readonly displaySleeveDisks: readonly DisplayPlateSlot[];
  readonly isBarOnly: boolean;
  readonly isExact: boolean;
  readonly remainderKg: number;
  readonly displayRemainder: number;
  readonly hasChangesFromPrev: boolean;
}

function toQuarterUnits(weight: number): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  return Math.round(weight * 4);
}

function fromUnitToKg(weight: number, unit: WeightUnit): number {
  return unit === 'lb' ? weight * LB_TO_KG : weight;
}

function fromKgToUnit(weightKg: number, unit: WeightUnit): number {
  return unit === 'lb' ? weightKg * KG_TO_LB : weightKg;
}

function solvePerSide(
  perSideQuarter: number,
  inventory: readonly number[]
): {
  readonly pieces: DisplayPlatePiece[];
  readonly loadedQuarter: number;
  readonly remainderQuarter: number;
} {
  const sortedQuarters = [...inventory]
    .filter((weight) => Number.isFinite(weight) && weight > 0)
    .map(toQuarterUnits)
    .filter((quarter) => quarter > 0)
    .sort((a, b) => b - a);

  let remaining = Math.max(0, perSideQuarter);
  let loaded = 0;
  const pieces: DisplayPlatePiece[] = [];

  for (const plateQuarter of sortedQuarters) {
    if (remaining < plateQuarter) continue;
    const count = Math.floor(remaining / plateQuarter);
    if (count <= 0) continue;
    pieces.push({ weight: plateQuarter / 4, count });
    loaded += count * plateQuarter;
    remaining -= count * plateQuarter;
  }

  return { pieces, loadedQuarter: loaded, remainderQuarter: remaining };
}

/**
 * `targetWeightKg` and `prevWeightKg` remain canonical stored kilogram values.
 * With `unit: 'lb'`, plate solving and display fields use quarter-pound steps.
 */
export function computeBarbellPlates(
  targetWeightKg: number | null,
  options?: {
    readonly unit?: WeightUnit;
    readonly barWeightKg?: number;
    readonly plateInventoryKg?: readonly number[];
    readonly barWeightLb?: number;
    readonly plateInventoryLb?: readonly number[];
    readonly prevWeightKg?: number | null;
  }
): BarbellPlateSolution {
  const unit = options?.unit ?? 'kg';
  const displayBarWeight =
    unit === 'lb'
      ? options?.barWeightLb ?? DEFAULT_BAR_WEIGHT_LB
      : options?.barWeightKg ?? DEFAULT_BAR_WEIGHT_KG;
  const inventory =
    unit === 'lb'
      ? options?.plateInventoryLb ?? STANDARD_IMPERIAL_PLATES_LB
      : options?.plateInventoryKg ?? STANDARD_METRIC_PLATES_KG;
  const safeTargetKg =
    targetWeightKg !== null && Number.isFinite(targetWeightKg) && targetWeightKg > 0
      ? targetWeightKg
      : 0;
  const displayTargetWeight =
    toQuarterUnits(fromKgToUnit(safeTargetKg, unit)) / 4;
  const barQuarter = toQuarterUnits(displayBarWeight);
  const targetQuarter = toQuarterUnits(displayTargetWeight);
  const previousWeight = options?.prevWeightKg;
  const hasPrevious =
    previousWeight !== null &&
    previousWeight !== undefined &&
    Number.isFinite(previousWeight) &&
    previousWeight > 0;

  if (targetQuarter <= barQuarter) {
    const loadable = targetQuarter === barQuarter ? displayBarWeight : displayTargetWeight;
    const remainder = targetQuarter < barQuarter && targetQuarter > 0
      ? (barQuarter - targetQuarter) / 4
      : 0;
    const loadableKg = fromUnitToKg(loadable, unit);
    return {
      unit,
      barWeightKg: fromUnitToKg(displayBarWeight, unit),
      targetWeightKg: safeTargetKg,
      loadableWeightKg: loadableKg,
      perSideWeightKg: 0,
      perSide: [],
      sleeveDisks: [],
      displayBarWeight,
      displayTargetWeight,
      displayLoadableWeight: loadable,
      displayPerSideWeight: 0,
      displayPerSide: [],
      displaySleeveDisks: [],
      isBarOnly: targetQuarter > 0 && targetQuarter <= barQuarter,
      isExact: targetQuarter === barQuarter,
      remainderKg: fromUnitToKg(remainder, unit),
      displayRemainder: remainder,
      hasChangesFromPrev: false,
    };
  }

  const totalPlateQuarter = targetQuarter - barQuarter;
  const perSideTargetQuarter = Math.floor(totalPlateQuarter / 2);
  const oddTotalRemainderQuarter = totalPlateQuarter - perSideTargetQuarter * 2;
  const solved = solvePerSide(perSideTargetQuarter, inventory);
  const remainderQuarter = solved.remainderQuarter * 2 + oddTotalRemainderQuarter;
  const loadable = barQuarter / 4 + solved.loadedQuarter / 2;
  const previousCounts = new Map<number, number>();

  if (hasPrevious) {
    const previousInUnit = fromKgToUnit(previousWeight, unit);
    const previousQuarter = toQuarterUnits(previousInUnit);
    if (previousQuarter > barQuarter) {
      const previousSolved = solvePerSide(
        Math.floor((previousQuarter - barQuarter) / 2),
        inventory
      );
      for (const piece of previousSolved.pieces) {
        previousCounts.set(piece.weight, piece.count);
      }
    }
  }

  let hasChangesFromPrev = false;
  const displaySleeveDisks: DisplayPlateSlot[] = [];
  for (const piece of solved.pieces) {
    const previousCount = previousCounts.get(piece.weight) ?? 0;
    for (let index = 0; index < piece.count; index += 1) {
      const isChanged = hasPrevious && index >= previousCount;
      hasChangesFromPrev ||= isChanged;
      displaySleeveDisks.push({ weight: piece.weight, isChanged });
    }
  }

  const displayRemainder = remainderQuarter / 4;
  const perSide = solved.pieces.map((piece) => ({
    weightKg: fromUnitToKg(piece.weight, unit),
    count: piece.count,
  }));
  const sleeveDisks = displaySleeveDisks.map((disk) => ({
    weightKg: fromUnitToKg(disk.weight, unit),
    isChanged: disk.isChanged,
  }));

  return {
    unit,
    barWeightKg: fromUnitToKg(displayBarWeight, unit),
    targetWeightKg: safeTargetKg,
    loadableWeightKg: fromUnitToKg(loadable, unit),
    perSideWeightKg: fromUnitToKg(solved.loadedQuarter / 4, unit),
    perSide,
    sleeveDisks,
    displayBarWeight,
    displayTargetWeight,
    displayLoadableWeight: loadable,
    displayPerSideWeight: solved.loadedQuarter / 4,
    displayPerSide: solved.pieces,
    displaySleeveDisks,
    isBarOnly: solved.pieces.length === 0,
    isExact: remainderQuarter === 0,
    remainderKg: fromUnitToKg(displayRemainder, unit),
    displayRemainder,
    hasChangesFromPrev,
  };
}

export function isBarbellExercise(
  equipment?: EquipmentType | string,
  name?: string
): boolean {
  if (equipment === 'barbell') return true;
  if (
    equipment === 'machine' ||
    equipment === 'cable' ||
    equipment === 'dumbbell' ||
    equipment === 'bodyweight' ||
    equipment === 'kettlebell' ||
    equipment === 'band'
  ) {
    return false;
  }
  if (!name) return false;
  const lower = name.toLowerCase();
  if (lower.includes('smith') || lower.includes('machine') || lower.includes('dumbbell') || lower.includes('cable')) {
    return false;
  }
  return lower.includes('barbell') || lower.includes('ez-bar') || lower.includes('ez bar');
}

export function getPlateHeightRatio(plateWeight: number, unit: WeightUnit = 'kg'): number {
  const thresholds = unit === 'lb'
    ? [45, 35, 25, 10, 5, 2.5]
    : [20, 15, 10, 5, 2.5, 0];
  if (plateWeight >= thresholds[0]!) return 1;
  if (plateWeight >= thresholds[1]!) return 0.9;
  if (plateWeight >= thresholds[2]!) return 0.78;
  if (plateWeight >= thresholds[3]!) return 0.64;
  if (plateWeight >= thresholds[4]!) return 0.54;
  return 0.45;
}
