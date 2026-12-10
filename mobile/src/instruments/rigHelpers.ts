/**
 * HAKI Native Kinetic Equipment Rig — Pure Geometry, Visual Caps & Palette Helpers
 *
 * 100% Pure TypeScript (zero React Native / Expo / DOM imports) consuming
 * `src/domain/equipmentRig.ts` verbatim so both `KineticEquipmentRig.tsx` and
 * the Node Phase 4 verification suite share exact layout math and safety clamps.
 */

import {
  clampRigValue,
  type EquipmentRigSolution,
  type EquipmentRigType,
  type RigBreakdownChip,
  type RigExerciseInput,
  type RigSleeveDisk,
} from '../domain/equipmentRig';

export const NATIVE_RIG_CAPS = {
  barbellMaxPlatesPerSide: 6,
  sledMaxPlatesPerSide: 5,
  beltMaxPlates: 4,
  cableWindowRows: 6,
  beltMaxSwingDeg: 14,
  kettlebellMaxRockDeg: 10,
  stageViewBoxWidth: 320,
  stageViewBoxHeight: 90,
  dumbbellMinPairGap: 14,
} as const;

export type PlateBandKey = RigSleeveDisk['band'];

export interface RigMetallicPalette {
  readonly steelLight: string;
  readonly steelMid: string;
  readonly steelDark: string;
  readonly sleeveLight: string;
  readonly sleeveMid: string;
  readonly sleeveDark: string;
  readonly brassLight: string;
  readonly brassMid: string;
  readonly brassDark: string;
  readonly knurlStroke: string;
  readonly chamferLight: string;
  readonly chamferDark: string;
  readonly shadowFill: string;
  readonly pinCrimson: string;
  readonly pinCrimsonHighlight: string;
  readonly cableStroke: string;
  readonly labelInk: string;
  readonly labelMuted: string;
  readonly stackPlateTop: string;
  readonly stackPlateMid: string;
  readonly stackPlateBottom: string;
  readonly stackPlateSelectedTop: string;
  readonly stackPlateSelectedBottom: string;
  readonly stackBoreFill: string;
  readonly leatherTop: string;
  readonly leatherBottom: string;
  readonly leatherStitch: string;
  readonly castIronLight: string;
  readonly castIronMid: string;
  readonly castIronDark: string;
}

export function getRigMetallicPalette(isDark: boolean): RigMetallicPalette {
  if (isDark) {
    return {
      steelLight: '#B4B9C2',
      steelMid: '#787E89',
      steelDark: '#3A3E46',
      sleeveLight: '#CED3DC',
      sleeveMid: '#8F96A3',
      sleeveDark: '#4D525C',
      brassLight: '#E5C67A',
      brassMid: '#C9A452',
      brassDark: '#7C6228',
      knurlStroke: 'rgba(18, 20, 24, 0.56)',
      chamferLight: 'rgba(255, 255, 255, 0.28)',
      chamferDark: 'rgba(0, 0, 0, 0.52)',
      shadowFill: 'rgba(0, 0, 0, 0.44)',
      pinCrimson: '#D64C56',
      pinCrimsonHighlight: '#F08890',
      cableStroke: '#9EA5B2',
      labelInk: '#F0EEE9',
      labelMuted: '#989FA9',
      stackPlateTop: '#32363E',
      stackPlateMid: '#24272E',
      stackPlateBottom: '#16181D',
      stackPlateSelectedTop: '#424752',
      stackPlateSelectedBottom: '#262A32',
      stackBoreFill: '#0D0E10',
      leatherTop: '#4A392C',
      leatherBottom: '#2B211A',
      leatherStitch: '#C9A452',
      castIronLight: '#494E58',
      castIronMid: '#2A2D34',
      castIronDark: '#16181D',
    };
  }

  return {
    steelLight: '#CFD4DC',
    steelMid: '#8D939E',
    steelDark: '#555B66',
    sleeveLight: '#DFE3EA',
    sleeveMid: '#A6ACB8',
    sleeveDark: '#6A707C',
    brassLight: '#C9A452',
    brassMid: '#A88332',
    brassDark: '#6D521B',
    knurlStroke: 'rgba(34, 37, 42, 0.42)',
    chamferLight: 'rgba(255, 255, 255, 0.55)',
    chamferDark: 'rgba(26, 28, 32, 0.28)',
    shadowFill: 'rgba(26, 25, 22, 0.16)',
    pinCrimson: '#B83B44',
    pinCrimsonHighlight: '#DA6A72',
    cableStroke: '#6D737E',
    labelInk: '#1F1E1C',
    labelMuted: '#65625A',
    stackPlateTop: '#6B707B',
    stackPlateMid: '#4E535E',
    stackPlateBottom: '#353942',
    stackPlateSelectedTop: '#565D6A',
    stackPlateSelectedBottom: '#323741',
    stackBoreFill: '#1B1D22',
    leatherTop: '#6F5440',
    leatherBottom: '#4A3628',
    leatherStitch: '#C9A452',
    castIronLight: '#686D78',
    castIronMid: '#434852',
    castIronDark: '#262930',
  };
}

export interface CalibratedPlateColors {
  readonly fillTop: string;
  readonly fillMid: string;
  readonly fillBottom: string;
  readonly rim: string;
  readonly ink: string;
}

export function getCalibratedPlatePalette(
  band: PlateBandKey,
  isDark: boolean
): CalibratedPlateColors {
  switch (band) {
    case 'red':
      return {
        fillTop: isDark ? '#CE5059' : '#C2424B',
        fillMid: isDark ? '#9E343C' : '#962E36',
        fillBottom: isDark ? '#6B1F25' : '#651C22',
        rim: 'rgba(255, 210, 214, 0.30)',
        ink: '#F8F4F2',
      };
    case 'blue':
      return {
        fillTop: isDark ? '#4F7FA8' : '#457299',
        fillMid: isDark ? '#355B7D' : '#315473',
        fillBottom: isDark ? '#203B52' : '#1E364C',
        rim: 'rgba(210, 232, 255, 0.28)',
        ink: '#F2F5F8',
      };
    case 'yellow':
      return {
        fillTop: isDark ? '#CFA954' : '#C29A42',
        fillMid: isDark ? '#9F7C2E' : '#957326',
        fillBottom: isDark ? '#69501B' : '#634A18',
        rim: 'rgba(255, 244, 212, 0.32)',
        ink: '#181612',
      };
    case 'green':
      return {
        fillTop: isDark ? '#589D7A' : '#4B8E6C',
        fillMid: isDark ? '#3D7358' : '#35684E',
        fillBottom: isDark ? '#264B38' : '#224332',
        rim: 'rgba(212, 248, 228, 0.28)',
        ink: '#F2F6F4',
      };
    case 'white':
      return {
        fillTop: isDark ? '#DFDDD7' : '#EAE8E2',
        fillMid: isDark ? '#B7B5AE' : '#C7C4BC',
        fillBottom: isDark ? '#83817A' : '#95928A',
        rim: 'rgba(255, 255, 255, 0.55)',
        ink: '#1C1B18',
      };
    case 'steel':
      return {
        fillTop: isDark ? '#D0D6DF' : '#DFE4EC',
        fillMid: isDark ? '#9AA1AE' : '#AEB5C2',
        fillBottom: isDark ? '#646B77' : '#7A818E',
        rim: 'rgba(255, 255, 255, 0.50)',
        ink: '#191B1F',
      };
    case 'dark':
    default:
      return {
        fillTop: isDark ? '#565B65' : '#656B76',
        fillMid: isDark ? '#3B3F47' : '#494E58',
        fillBottom: isDark ? '#23262C' : '#2E3138',
        rim: 'rgba(255, 255, 255, 0.22)',
        ink: '#ECEAE4',
      };
  }
}

export function getKettlebellBandHex(
  band: EquipmentRigSolution['kettlebellBand'],
  isDark: boolean
): string {
  switch (band) {
    case 'red':
      return isDark ? '#D64C56' : '#B83B44';
    case 'blue':
      return isDark ? '#4F84B3' : '#3B6D99';
    case 'yellow':
      return isDark ? '#D8B258' : '#B58D2D';
    case 'green':
      return isDark ? '#5BA47E' : '#3F8A66';
    case 'steel':
    default:
      return isDark ? '#C9A452' : '#A88332';
  }
}

export function buildPresetExerciseForArchetype(
  archetype: EquipmentRigType
): RigExerciseInput {
  switch (archetype) {
    case 'barbell':
      return { name: 'Barbell Bench Press', equipment: 'barbell' };
    case 'cable_stack':
      return { name: 'Lat Pulldown', equipment: 'cable' };
    case 'dumbbell':
      return { name: 'Incline Dumbbell Press', equipment: 'dumbbell', bilateralDumbbell: true };
    case 'plate_sled':
      return { name: '45° Leg Press', equipment: 'machine' };
    case 'weighted_belt':
      return { name: 'Weighted Pull-Up', equipment: 'bodyweight', bodyweight: true };
    case 'kettlebell':
      return { name: 'Kettlebell Swing', equipment: 'kettlebell' };
  }
}

export interface CappedDiskLayout {
  readonly visibleDisks: readonly (RigSleeveDisk & {
    readonly renderThickness: number;
    readonly renderHeight: number;
    readonly offsetFromCollar: number;
  })[];
  readonly overflowCount: number;
  readonly totalPhysicalDisks: number;
  readonly totalStackSpan: number;
  readonly compressed: boolean;
}

/**
 * Caps barbell sleeves cleanly at max `6` physical plates per side, compressing
 * thickness when 5–6 plates are loaded so collars always seat inside the sleeve
 * without overflow, even on extreme 300–500 kg loads.
 */
export function layoutCappedBarbellSideDisks(
  solution: EquipmentRigSolution,
  maxPlates: number = NATIVE_RIG_CAPS.barbellMaxPlatesPerSide
): CappedDiskLayout {
  const source = solution.visualSleeveDisks;
  const sliceCount = Math.min(source.length, maxPlates);
  const clippedFromSlice = Math.max(0, source.length - sliceCount);
  const overflowCount = solution.overflowDiskCount + clippedFromSlice;
  const totalPhysicalDisks = source.length + solution.overflowDiskCount;
  const compressed = sliceCount >= 5;

  const rawGap = compressed ? 1.0 : 1.3;
  const maxSleeveLoadSpan = 52;
  const rawWidthSum = source
    .slice(0, sliceCount)
    .reduce((acc: number, d: RigSleeveDisk) => acc + clampRigValue(d.thickness * 0.92, 4.5, 9.5), 0);
  const availableForPlates = Math.max(
    20,
    maxSleeveLoadSpan - Math.max(0, sliceCount - 1) * rawGap
  );
  const scaleFactor = rawWidthSum > availableForPlates ? availableForPlates / rawWidthSum : 1;

  let cursor = 0;
  const visibleDisks = source.slice(0, sliceCount).map((disk: RigSleeveDisk) => {
    const renderThickness =
      Math.round(clampRigValue(disk.thickness * 0.92 * scaleFactor, 3.8, 9.2) * 10) / 10;
    const renderHeight =
      Math.round(clampRigValue(disk.heightRatio * 58, 22, 58) * 10) / 10;
    const offsetFromCollar = Math.round(cursor * 10) / 10;
    cursor += renderThickness + rawGap;
    return {
      ...disk,
      renderThickness,
      renderHeight,
      offsetFromCollar,
    };
  });

  return {
    visibleDisks,
    overflowCount,
    totalPhysicalDisks,
    totalStackSpan: Math.round(Math.max(0, cursor - rawGap) * 10) / 10,
    compressed,
  };
}

/**
 * Caps 45-degree sled loading horn at max `5` physical plates per side.
 */
export function layoutCappedSledDisks(
  solution: EquipmentRigSolution,
  maxPlates: number = NATIVE_RIG_CAPS.sledMaxPlatesPerSide
): CappedDiskLayout {
  const source = solution.visualSleeveDisks;
  const sliceCount = Math.min(source.length, maxPlates);
  const clippedFromSlice = Math.max(0, source.length - sliceCount);
  const overflowCount = solution.overflowDiskCount + clippedFromSlice;
  const totalPhysicalDisks = source.length + solution.overflowDiskCount;
  const compressed = sliceCount >= 4;

  const gap = compressed ? 1.1 : 1.4;
  let cursor = 0;
  const visibleDisks = source.slice(0, sliceCount).map((disk: RigSleeveDisk) => {
    const renderThickness =
      Math.round(clampRigValue(disk.thickness * (compressed ? 0.72 : 0.82), 4.2, 7.6) * 10) / 10;
    const renderHeight =
      Math.round(clampRigValue(disk.heightRatio * 42, 18, 42) * 10) / 10;
    const offsetFromCollar = Math.round(cursor * 10) / 10;
    cursor += renderThickness + gap;
    return {
      ...disk,
      renderThickness,
      renderHeight,
      offsetFromCollar,
    };
  });

  return {
    visibleDisks,
    overflowCount,
    totalPhysicalDisks,
    totalStackSpan: Math.round(Math.max(0, cursor - gap) * 10) / 10,
    compressed,
  };
}

/**
 * Caps weighted dip / pull-up belt hanging plates at max `4` plates.
 */
export function layoutCappedBeltDisks(
  solution: EquipmentRigSolution,
  maxPlates: number = NATIVE_RIG_CAPS.beltMaxPlates
): CappedDiskLayout {
  const source = solution.visualSleeveDisks;
  const sliceCount = Math.min(source.length, maxPlates);
  const clippedFromSlice = Math.max(0, source.length - sliceCount);
  const overflowCount = solution.overflowDiskCount + clippedFromSlice;
  const totalPhysicalDisks = source.length + solution.overflowDiskCount;
  const compressed = sliceCount >= 4;

  const gap = 1.1;
  let cursor = 0;
  const visibleDisks = source.slice(0, sliceCount).map((disk: RigSleeveDisk) => {
    const renderThickness =
      Math.round(clampRigValue(disk.thickness * 0.72, 4.0, 6.6) * 10) / 10;
    const renderHeight =
      Math.round(clampRigValue(disk.heightRatio * 34, 17, 34) * 10) / 10;
    const offsetFromCollar = Math.round(cursor * 10) / 10;
    cursor += renderThickness + gap;
    return {
      ...disk,
      renderThickness,
      renderHeight,
      offsetFromCollar,
    };
  });

  return {
    visibleDisks,
    overflowCount,
    totalPhysicalDisks,
    totalStackSpan: Math.round(Math.max(0, cursor - gap) * 10) / 10,
    compressed,
  };
}

export interface CableStackWindowRow {
  readonly plateIndex: number;
  readonly weightDisplay: number;
  readonly label: string;
  readonly isSelected: boolean;
  readonly isAboveSelected: boolean;
  readonly y: number;
  readonly height: number;
}

export interface CableStackWindowLayout {
  readonly rows: readonly CableStackWindowRow[];
  readonly selectedWindowIndex: number;
  readonly pinTargetY: number;
  readonly stackTopY: number;
  readonly plateHeight: number;
  readonly plateGap: number;
  readonly hasMicroAdder: boolean;
  readonly microAdderLabel: string | null;
  readonly hasMoreAbove: boolean;
  readonly hasMoreBelow: boolean;
}

/**
 * Builds a zoomed 5–6 chunky milled-steel plate window (`>= 10dp` legible numerals)
 * directly from `EquipmentRigSolution`'s solved cable stack window.
 */
export function computeCableStackWindow(
  solution: EquipmentRigSolution
): CableStackWindowLayout {
  const slots = solution.stackWindowSlots;
  const stackTopY = 26;
  const count = Math.max(5, Math.min(6, slots.length));
  const plateHeight = count <= 5 ? 10.6 : 9.2;
  const plateGap = count <= 5 ? 1.6 : 1.4;

  let selectedWindowIndex = -1;
  const rows: CableStackWindowRow[] = slots.slice(0, count).map((slot, i) => {
    if (slot.isPinned) {
      selectedWindowIndex = i;
    }
    const y = Math.round((stackTopY + i * (plateHeight + plateGap)) * 10) / 10;
    return {
      plateIndex: slot.slotIndex,
      weightDisplay: slot.weightDisplay,
      label: Number.isInteger(slot.weightDisplay)
        ? String(slot.weightDisplay)
        : slot.weightDisplay.toFixed(1),
      isSelected: slot.isPinned,
      isAboveSelected: slot.isActiveUpper,
      y,
      height: plateHeight,
    };
  });

  const pinTargetY =
    selectedWindowIndex >= 0
      ? Math.round((rows[selectedWindowIndex].y + plateHeight * 0.5) * 10) / 10
      : Math.round((stackTopY + plateHeight * 0.5) * 10) / 10;

  const hasMicroAdder = solution.hasMicroAdder && solution.microAdderDisplay > 0;
  const microAdderLabel = hasMicroAdder
    ? `+${Number.isInteger(solution.microAdderDisplay) ? solution.microAdderDisplay : solution.microAdderDisplay.toFixed(1)} ${solution.unit}`
    : null;

  const firstSlot = rows[0]?.plateIndex ?? 1;
  const lastSlot = rows[rows.length - 1]?.plateIndex ?? count;

  return {
    rows,
    selectedWindowIndex,
    pinTargetY,
    stackTopY,
    plateHeight,
    plateGap,
    hasMicroAdder,
    microAdderLabel,
    hasMoreAbove: firstSlot > 1,
    hasMoreBelow: lastSlot < solution.stackTotalSlots,
  };
}

export interface DumbbellRigGeometry {
  readonly isPair: boolean;
  readonly headHeight: number;
  readonly headWidth: number;
  readonly handleLength: number;
  readonly handleThickness: number;
  readonly totalBellWidth: number;
  readonly centersX: readonly number[];
  readonly centerY: number;
  readonly pairGap: number;
  readonly endCapLabel: string;
}

/**
 * Parametric Pro Dumbbell geometry guaranteed NEVER to overlap or clip inside the
 * `320 × 90` viewBox — even at `120 kg/hand` (`265 lb/hand`).
 */
export function computeDumbbellGeometry(
  solution: EquipmentRigSolution
): DumbbellRigGeometry {
  const isPair = solution.classification.isBilateralDumbbell !== false;
  const ratio = clampRigValue(solution.loadRatio, 0, 1);
  const isEmpty = solution.isEmpty;

  const headHeight = Math.round((isEmpty ? 28 : 30 + ratio * 24) * 10) / 10; // 28..54
  const headWidth = Math.round((isEmpty ? 15 : 16 + ratio * 15) * 10) / 10; // 15..31
  const handleLength = Math.round((isEmpty ? 42 : 42 + ratio * 12) * 10) / 10; // 42..54
  const handleThickness = Math.round((isEmpty ? 6.4 : 6.6 + ratio * 2.2) * 10) / 10; // 6.4..8.8

  const rawBellWidth = headWidth * 2 + handleLength;
  const maxSafeBellWidth = isPair ? 132 : 168;
  const fitScale = rawBellWidth > maxSafeBellWidth ? maxSafeBellWidth / rawBellWidth : 1;

  const clampedHeadWidth = Math.round(headWidth * fitScale * 10) / 10;
  const clampedHandleLength = Math.round(handleLength * fitScale * 10) / 10;
  const totalBellWidth = Math.round((clampedHeadWidth * 2 + clampedHandleLength) * 10) / 10;

  const centerX = NATIVE_RIG_CAPS.stageViewBoxWidth / 2;
  const centerY = 47;

  let centersX: readonly number[];
  let pairGap = 0;

  if (isPair) {
    const desiredHalfOffset = Math.max(
      totalBellWidth / 2 + NATIVE_RIG_CAPS.dumbbellMinPairGap / 2,
      78
    );
    const maxSafeHalfOffset = centerX - totalBellWidth / 2 - 10;
    const halfOffset = Math.round(Math.min(desiredHalfOffset, maxSafeHalfOffset) * 10) / 10;
    const leftCenterX = Math.round((centerX - halfOffset) * 10) / 10;
    const rightCenterX = Math.round((centerX + halfOffset) * 10) / 10;
    pairGap = Math.round((rightCenterX - leftCenterX - totalBellWidth) * 10) / 10;
    centersX = [leftCenterX, rightCenterX];
  } else {
    centersX = [centerX];
  }

  const perHand = solution.singleHandDisplayWeight;
  const endCapLabel =
    isEmpty || perHand <= 0
      ? '—'
      : Number.isInteger(perHand)
        ? String(perHand)
        : perHand.toFixed(1);

  return {
    isPair,
    headHeight,
    headWidth: clampedHeadWidth,
    handleLength: clampedHandleLength,
    handleThickness,
    totalBellWidth,
    centersX,
    centerY,
    pairGap,
    endCapLabel,
  };
}

/**
 * Strictly clamps Weighted Dip / Pull-Up Belt pendulum angle to `±14°`.
 */
export function clampBeltSwingDeg(degrees: number): number {
  const safe = Number.isFinite(degrees) ? degrees : 0;
  return clampRigValue(safe, -NATIVE_RIG_CAPS.beltMaxSwingDeg, NATIVE_RIG_CAPS.beltMaxSwingDeg);
}

export interface KettlebellRigGeometry {
  readonly centerX: number;
  readonly baseY: number;
  readonly bellRadiusX: number;
  readonly bellRadiusY: number;
  readonly handleSpan: number;
  readonly handleRise: number;
  readonly handleStroke: number;
  readonly bandY: number;
  readonly bandColor: string;
  readonly stampLabel: string;
}

export function computeKettlebellGeometry(
  solution: EquipmentRigSolution,
  isDark: boolean
): KettlebellRigGeometry {
  const ratio = clampRigValue(solution.loadRatio, 0, 1);
  const isEmpty = solution.isEmpty;

  const bellRadiusX = Math.round((isEmpty ? 18 : 19 + ratio * 10.5) * 10) / 10; // 18..29.5
  const bellRadiusY = Math.round((isEmpty ? 16.5 : 17.5 + ratio * 9.5) * 10) / 10; // 16.5..27
  const handleSpan = Math.round(bellRadiusX * 0.76 * 10) / 10;
  const handleRise = Math.round((18 + ratio * 4.5) * 10) / 10;
  const handleStroke = Math.round((4.2 + ratio * 1.3) * 10) / 10;
  const baseY = 78;
  const bandY = Math.round((baseY - bellRadiusY * 1.48) * 10) / 10;
  const w = solution.displayWeight ?? 0;
  const stampLabel =
    isEmpty || w <= 0 ? '—' : Number.isInteger(w) ? String(w) : w.toFixed(1);

  return {
    centerX: NATIVE_RIG_CAPS.stageViewBoxWidth / 2,
    baseY,
    bellRadiusX,
    bellRadiusY,
    handleSpan,
    handleRise,
    handleStroke,
    bandY,
    bandColor: getKettlebellBandHex(solution.kettlebellBand, isDark),
    stampLabel,
  };
}

export interface RigDisplaySummary {
  readonly apparatusLabel: string;
  readonly totalLoadLabel: string;
  readonly mathSummary: string;
  readonly chips: readonly RigBreakdownChip[];
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/**
 * Produces the 3-layer bay header + engraved bottom strip copy with zero
 * redundant total-weight repetition and zero truncation down to 320dp.
 */
export function buildRigDisplaySummary(
  solution: EquipmentRigSolution
): RigDisplaySummary {
  const unit = solution.unit;
  const rigType = solution.classification.rigType;
  const apparatusLabel = solution.headerIdentity;

  let totalLoadLabel = '—';
  if (rigType === 'weighted_belt') {
    totalLoadLabel =
      solution.isEmpty || (solution.displayWeight ?? 0) <= 0
        ? 'BW'
        : `+${fmtNum(solution.displayWeight ?? 0)} ${unit}`;
  } else if (rigType === 'dumbbell') {
    if (!solution.isEmpty && solution.singleHandDisplayWeight > 0) {
      totalLoadLabel =
        solution.classification.isBilateralDumbbell !== false
          ? `${fmtNum(solution.singleHandDisplayWeight)} ${unit} × 2`
          : `${fmtNum(solution.singleHandDisplayWeight)} ${unit}`;
    }
  } else if (!solution.isEmpty && (solution.displayWeight ?? 0) > 0) {
    totalLoadLabel = `${fmtNum(solution.displayWeight ?? 0)} ${unit}`;
  }

  // Keep chips compact so narrow 320dp devices never truncate
  const baseChips = solution.breakdownChips.slice(0, 3);
  const chips: RigBreakdownChip[] = [...baseChips];

  if (rigType === 'barbell') {
    const capped = layoutCappedBarbellSideDisks(solution);
    if (capped.overflowCount > 0 && !chips.some((c) => c.label.includes('+'))) {
      chips.push({ label: `+${capped.overflowCount}/side`, tone: 'brass' });
    }
  } else if (rigType === 'plate_sled') {
    const capped = layoutCappedSledDisks(solution);
    if (capped.overflowCount > 0 && !chips.some((c) => c.label.includes('+'))) {
      chips.push({ label: `+${capped.overflowCount}/side`, tone: 'brass' });
    }
  } else if (rigType === 'weighted_belt') {
    const capped = layoutCappedBeltDisks(solution);
    if (capped.overflowCount > 0 && !chips.some((c) => c.label.includes('+'))) {
      chips.push({ label: `+${capped.overflowCount}`, tone: 'brass' });
    }
  }

  const mathSummary =
    rigType === 'weighted_belt' && (solution.isEmpty || (solution.displayWeight ?? 0) <= 0)
      ? 'Bodyweight only'
      : solution.leftMathText;

  return {
    apparatusLabel,
    totalLoadLabel,
    mathSummary,
    chips,
  };
}
