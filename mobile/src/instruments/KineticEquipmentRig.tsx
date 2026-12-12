/**
 * HAKI Native Kinetic Equipment Rig — All 6 Coupled-Physics 2.5D Hardware Rigs
 *
 * Driven 100% by `src/domain/equipmentRig.ts` (`solveEquipmentRig`), rendered
 * inside Phase 3's `<RecessedWell>` (`~136dp` calm 3-layer bay) with
 * `react-native-svg 15.16.0` and `react-native-reanimated 4.7.1`.
 *
 * Engineering guarantees:
 * - Fabric-safe SVG animated props: direct numeric SVG attributes (`d`, `y2`,
 *   `opacity`) and 6-number column-major affine `matrix` (`[a,b,c,d,tx,ty]`).
 * - Unique SVG `<Defs>` IDs per instance via `React.useId()`.
 * - Honors `ReduceMotion.System` on every spring/timing; sleeps at 0% idle CPU/GPU.
 * - Silent initial mount: never fires haptics/audio on first mount; only on
 *   subsequent user-driven load changes or `logPulseKey` increments.
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type WithSpringConfig,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
  type GProps,
  type LineProps,
  type PathProps,
} from 'react-native-svg';
import {
  solveEquipmentRig,
  type EquipmentRigSolution,
  type EquipmentRigType,
  type RigExerciseInput,
} from '../domain/equipmentRig';
import { KG_TO_LB } from '../domain/formatters';
import type { WeightUnit } from '../domain/types';
import { RecessedWell, TactilePressable } from '../kit';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../theme';
import {
  buildPresetExerciseForArchetype,
  buildRigDisplaySummary,
  clampBeltSwingDeg,
  computeCableStackWindow,
  computeDumbbellGeometry,
  computeKettlebellGeometry,
  getCalibratedPlatePalette,
  getRigMetallicPalette,
  layoutCappedBarbellSideDisks,
  layoutCappedBeltDisks,
  layoutCappedSledDisks,
  NATIVE_RIG_CAPS,
  type PlateBandKey,
  type RigMetallicPalette,
} from './rigHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * Fabric-Safe Animated SVG Primitives & Worklet Affine Matrices
 * ─────────────────────────────────────────────────────────────────────────── */

type FabricAnimatedGProps = GProps & { readonly matrix?: number[] };
type FabricAnimatedPathProps = PathProps & { readonly matrix?: number[] };
type FabricAnimatedLineProps = LineProps & { readonly matrix?: number[] };

const AnimatedG = Animated.createAnimatedComponent(
  G as unknown as React.ComponentType<FabricAnimatedGProps>
);
const AnimatedPath = Animated.createAnimatedComponent(
  Path as unknown as React.ComponentType<FabricAnimatedPathProps>
);
const AnimatedLine = Animated.createAnimatedComponent(
  Line as unknown as React.ComponentType<FabricAnimatedLineProps>
);

const SPRING_IRON: WithSpringConfig = {
  stiffness: 440,
  damping: 30,
  mass: 0.65,
  reduceMotion: ReduceMotion.System,
};

const SPRING_WHIP: WithSpringConfig = {
  stiffness: 420,
  damping: 26,
  mass: 0.62,
  reduceMotion: ReduceMotion.System,
};

const SPRING_PIN: WithSpringConfig = {
  stiffness: 460,
  damping: 32,
  mass: 0.62,
  reduceMotion: ReduceMotion.System,
};

const SPRING_SWING: WithSpringConfig = {
  stiffness: 280,
  damping: 18,
  mass: 0.78,
  reduceMotion: ReduceMotion.System,
};

function workletTranslate(tx: number, ty: number): number[] {
  'worklet';
  return [1, 0, 0, 1, tx, ty];
}

function workletRotateAround(
  deg: number,
  cx: number,
  cy: number,
  tx: number = 0,
  ty: number = 0
): number[] {
  'worklet';
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, s, -s, c, cx - c * cx + s * cy + tx, cy - s * cx - c * cy + ty];
}

function workletScaleAround(
  sx: number,
  sy: number,
  cx: number,
  cy: number,
  tx: number = 0,
  ty: number = 0
): number[] {
  'worklet';
  return [sx, 0, 0, sy, cx - sx * cx + tx, cy - sy * cy + ty];
}

/* ───────────────────────────────────────────────────────────────────────────
 * Public Props
 * ─────────────────────────────────────────────────────────────────────────── */

export interface KineticEquipmentRigProps {
  /** Exercise metadata passed directly to `solveEquipmentRig`. */
  readonly exercise?: RigExerciseInput;
  /** Optional archetype override (used by the interactive sandbox or previews). */
  readonly forcedArchetype?: EquipmentRigType;
  /** Load in canonical `kg` (preferred when bound to domain store). */
  readonly weightKg?: number | null;
  /** Convenience load in active display `unit` (converted to canonical kg if `weightKg` omitted). */
  readonly weightDisplay?: number | null;
  readonly unit: WeightUnit;
  /** Incrementing pulse key fired when a set is logged -> triggers coupled mechanical recoil. */
  readonly logPulseKey?: number;
  readonly muteSensory?: boolean;
  /**
   * When true, floats the 2.5D coupled-physics rig frameless directly over Layer 0
   * `VolumetricDepthCanvas` with a 1-tap engraved load breakdown pill.
   */
  readonly frameless?: boolean;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Shared SVG Metallic <Defs> (Instance-Scoped via useId)
 * ─────────────────────────────────────────────────────────────────────────── */

interface RigDefsProps {
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
}

const PLATE_BANDS: readonly PlateBandKey[] = [
  'red',
  'blue',
  'yellow',
  'green',
  'white',
  'dark',
  'steel',
];

const RigSharedDefs = React.memo(function RigSharedDefs({
  prefix,
  metal,
  isDark,
}: RigDefsProps): React.ReactElement {
  return (
    <Defs>
      <LinearGradient id={`${prefix}_steel`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.steelLight} />
        <Stop offset="0.42" stopColor={metal.steelMid} />
        <Stop offset="1" stopColor={metal.steelDark} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_sleeve`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.sleeveLight} />
        <Stop offset="0.48" stopColor={metal.sleeveMid} />
        <Stop offset="1" stopColor={metal.sleeveDark} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_brass`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.brassLight} />
        <Stop offset="0.48" stopColor={metal.brassMid} />
        <Stop offset="1" stopColor={metal.brassDark} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_stack`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.stackPlateTop} />
        <Stop offset="0.52" stopColor={metal.stackPlateMid} />
        <Stop offset="1" stopColor={metal.stackPlateBottom} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_stackSel`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.stackPlateSelectedTop} />
        <Stop offset="1" stopColor={metal.stackPlateSelectedBottom} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_iron`} x1="0.18" y1="0.06" x2="0.82" y2="0.96">
        <Stop offset="0" stopColor={metal.castIronLight} />
        <Stop offset="0.5" stopColor={metal.castIronMid} />
        <Stop offset="1" stopColor={metal.castIronDark} />
      </LinearGradient>

      <LinearGradient id={`${prefix}_leather`} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={metal.leatherTop} />
        <Stop offset="1" stopColor={metal.leatherBottom} />
      </LinearGradient>

      {PLATE_BANDS.map((band) => {
        const p = getCalibratedPlatePalette(band, isDark);
        return (
          <LinearGradient key={band} id={`${prefix}_plate_${band}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.fillTop} />
            <Stop offset="0.52" stopColor={p.fillMid} />
            <Stop offset="1" stopColor={p.fillBottom} />
          </LinearGradient>
        );
      })}
    </Defs>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 1: Olympic & Specialty Barbells (Olympic / EZ / Trap / Smith)
 * ─────────────────────────────────────────────────────────────────────────── */

const BarbellRigStage = React.memo(function BarbellRigStage({
  solution,
  prefix,
  metal,
  isDark,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
  readonly logPulseKey: number;
}): React.ReactElement {
  const capped = useMemo(() => layoutCappedBarbellSideDisks(solution), [solution]);
  const baseY = 47;
  const staticSag = solution.isEmpty || solution.isUnderBar ? 0 : solution.staticSagPx;
  const currentWeight = solution.displayWeight ?? 0;

  const sagVal = useSharedValue(staticSag);
  const slideOffset = useSharedValue(0);
  const collarSlide = useSharedValue(0);
  // Sakuga metallic barbell clack recoil: high-frequency micro-ringing + inner collar impact glint
  const clackXSV = useSharedValue(0);
  const clackYSV = useSharedValue(0);
  const clackGlintSV = useSharedValue(0);

  const prevWeightRef = useRef<number>(currentWeight);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    const prevW = prevWeightRef.current;
    prevWeightRef.current = currentWeight;
    const weightChanged = prevW !== currentWeight;

    cancelAnimation(slideOffset);
    cancelAnimation(collarSlide);
    cancelAnimation(sagVal);
    cancelAnimation(clackXSV);
    cancelAnimation(clackYSV);
    cancelAnimation(clackGlintSV);

    if (weightChanged) {
      const heavier = currentWeight > prevW;
      slideOffset.value = heavier ? 10 : -4;
      slideOffset.value = withSpring(0, SPRING_IRON);
      collarSlide.value = heavier ? 12 : 4;
      collarSlide.value = withSpring(0, SPRING_PIN);
      sagVal.value = withSequence(
        withTiming(staticSag + (heavier ? 2.1 : -0.8), {
          duration: 55,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(staticSag, SPRING_WHIP)
      );
      // Immediate crisp iron plate clack recoil (zero sluggish delay)
      clackXSV.value = withSequence(
        withTiming(heavier ? -2.0 : 1.2, { duration: 22, reduceMotion: ReduceMotion.System }),
        withTiming(heavier ? 0.9 : -0.5, { duration: 24, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: 36, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System })
      );
      clackYSV.value = withSequence(
        withTiming(heavier ? 1.15 : -0.5, { duration: 22, reduceMotion: ReduceMotion.System }),
        withTiming(-0.35, { duration: 24, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: 38, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System })
      );
      clackGlintSV.value = withSequence(
        withTiming(0.65, { duration: 24, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: 110, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })
      );
    } else {
      sagVal.value = withSpring(staticSag, SPRING_IRON);
    }
  }, [currentWeight, staticSag, sagVal, slideOffset, collarSlide, clackXSV, clackYSV, clackGlintSV]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(sagVal);
    cancelAnimation(clackXSV);
    cancelAnimation(clackYSV);
    cancelAnimation(clackGlintSV);
    sagVal.value = withSequence(
      withTiming(staticSag + 3.2, {
        duration: 60,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(staticSag, SPRING_WHIP)
    );
    // Heavy rack-slam barbell clack recoil on set commit
    clackXSV.value = withSequence(
      withTiming(-2.6, { duration: 22, reduceMotion: ReduceMotion.System }),
      withTiming(1.4, { duration: 26, reduceMotion: ReduceMotion.System }),
      withTiming(-0.6, { duration: 26, reduceMotion: ReduceMotion.System }),
      withTiming(0, { duration: 42, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System })
    );
    clackYSV.value = withSequence(
      withTiming(1.9, { duration: 24, reduceMotion: ReduceMotion.System }),
      withTiming(-0.8, { duration: 28, reduceMotion: ReduceMotion.System }),
      withTiming(0, { duration: 45, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System })
    );
    clackGlintSV.value = withSequence(
      withTiming(0.82, { duration: 28, reduceMotion: ReduceMotion.System }),
      withTiming(0, { duration: 145, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })
    );
  }, [logPulseKey, staticSag, sagVal, clackXSV, clackYSV, clackGlintSV]);

  const variant = solution.classification.barVariant ?? 'olympic';
  const shaftPathProps = useAnimatedProps<FabricAnimatedPathProps>(() => {
    'worklet';
    const s = sagVal.value + clackYSV.value * 0.45;
    if (variant === 'ez_bar') {
      return {
        d: `M 78 ${baseY} L 106 ${baseY} L 122 ${baseY - 7 + s * 0.55} L 142 ${baseY + 4 + s * 0.85} L 160 ${baseY + 4 + s} L 178 ${baseY + 4 + s * 0.85} L 198 ${baseY - 7 + s * 0.55} L 214 ${baseY} L 242 ${baseY}`,
      };
    }
    if (variant === 'trap_bar') {
      return {
        d: `M 78 ${baseY} L 104 ${baseY} L 126 ${baseY - 11 + s * 0.5} L 194 ${baseY - 11 + s * 0.5} L 216 ${baseY} L 242 ${baseY}`,
      };
    }
    return {
      d: `M 78 ${baseY} Q 160 ${baseY + s * 1.85} 242 ${baseY}`,
    };
  });

  const trapLowerPathProps = useAnimatedProps<FabricAnimatedPathProps>(() => {
    'worklet';
    const s = sagVal.value + clackYSV.value * 0.45;
    return {
      d: `M 104 ${baseY} L 126 ${baseY + 12 + s * 0.75} L 194 ${baseY + 12 + s * 0.75} L 216 ${baseY}`,
    };
  });

  const leftSleeveGroupProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const dy = sagVal.value * 0.28 + clackYSV.value * 0.4;
    const tilt = sagVal.value * 0.35;
    return {
      matrix: workletRotateAround(-tilt, 78, baseY, 0, dy),
    };
  });

  const rightSleeveGroupProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const dy = sagVal.value * 0.28 + clackYSV.value * 0.4;
    const tilt = sagVal.value * 0.35;
    return {
      matrix: workletRotateAround(tilt, 242, baseY, 0, dy),
    };
  });

  const leftPlatesProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletTranslate(-slideOffset.value - clackXSV.value, clackYSV.value * 0.35),
    };
  });

  const rightPlatesProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletTranslate(slideOffset.value + clackXSV.value, clackYSV.value * 0.35),
    };
  });

  const leftCollarProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletTranslate(-collarSlide.value - clackXSV.value * 1.15, 0),
    };
  });

  const rightCollarProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletTranslate(collarSlide.value + clackXSV.value * 1.15, 0),
    };
  });

  const collarImpactGlintProps = useAnimatedProps<FabricAnimatedLineProps>(() => {
    'worklet';
    return {
      opacity: clackGlintSV.value,
    };
  });

  const leftSleeveInnerX = 76;
  const rightSleeveInnerX = 244;
  const sleeveLength = 60;
  const hasPlates = capped.visibleDisks.length > 0 && !solution.isEmpty && !solution.isUnderBar;

  const knurlZones = useMemo(() => {
    if (variant === 'trap_bar' || variant === 'ez_bar') return [];
    const xs: number[] = [];
    for (let x = 96; x <= 128; x += 4) xs.push(x);
    for (let x = 192; x <= 224; x += 4) xs.push(x);
    return xs;
  }, [variant]);

  const leftCollarX = leftSleeveInnerX - 5 - capped.totalStackSpan - (hasPlates ? 6.5 : 0);
  const rightCollarX = rightSleeveInnerX + 5 + capped.totalStackSpan + (hasPlates ? 1.5 : 0);

  return (
    <G>
      <Ellipse cx={160} cy={82} rx={hasPlates ? 126 : 108} ry={4.2} fill={metal.shadowFill} />

      {variant === 'smith' ? (
        <G opacity={0.82}>
          <Rect x={82} y={7} width={4.2} height={74} rx={2} fill={`url(#${prefix}_sleeve)`} />
          <Rect x={233.8} y={7} width={4.2} height={74} rx={2} fill={`url(#${prefix}_sleeve)`} />
          <Rect x={79.5} y={baseY - 6} width={9.2} height={12} rx={2.5} fill={`url(#${prefix}_brass)`} />
          <Rect x={231.3} y={baseY - 6} width={9.2} height={12} rx={2.5} fill={`url(#${prefix}_brass)`} />
        </G>
      ) : null}

      <AnimatedPath
        animatedProps={shaftPathProps}
        stroke={`url(#${prefix}_steel)`}
        strokeWidth={5.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {variant === 'trap_bar' ? (
        <AnimatedPath
          animatedProps={trapLowerPathProps}
          stroke={`url(#${prefix}_steel)`}
          strokeWidth={4.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : null}

      {knurlZones.map((kx) => (
        <Line
          key={kx}
          x1={kx}
          y1={baseY - 2.2}
          x2={kx}
          y2={baseY + 2.2}
          stroke={metal.knurlStroke}
          strokeWidth={1.1}
        />
      ))}

      {/* LEFT SLEEVE + PLATES + BRASS COLLAR */}
      <AnimatedG animatedProps={leftSleeveGroupProps}>
        <Rect
          x={leftSleeveInnerX - 5}
          y={baseY - 7.5}
          width={5}
          height={15}
          rx={1.5}
          fill={`url(#${prefix}_sleeve)`}
        />
        <Rect
          x={leftSleeveInnerX - 5 - sleeveLength}
          y={baseY - 4.4}
          width={sleeveLength}
          height={8.8}
          rx={2}
          fill={`url(#${prefix}_sleeve)`}
        />
        <Line
          x1={leftSleeveInnerX - 5 - sleeveLength + 2}
          y1={baseY - 3.3}
          x2={leftSleeveInnerX - 6}
          y2={baseY - 3.3}
          stroke={metal.chamferLight}
          strokeWidth={1}
        />

        {hasPlates ? (
          <AnimatedG animatedProps={leftPlatesProps}>
            {capped.visibleDisks.map((disk) => {
              const x = leftSleeveInnerX - 5 - disk.offsetFromCollar - disk.renderThickness;
              const y = baseY - disk.renderHeight / 2;
              const platePalette = getCalibratedPlatePalette(disk.band, isDark);
              return (
                <G key={`L_${disk.id}`}>
                  <Rect
                    x={x}
                    y={y}
                    width={disk.renderThickness}
                    height={disk.renderHeight}
                    rx={1.8}
                    fill={`url(#${prefix}_plate_${disk.band})`}
                    stroke={metal.chamferDark}
                    strokeWidth={0.7}
                  />
                  <Line
                    x1={x + 0.9}
                    y1={y + 1.1}
                    x2={x + disk.renderThickness - 0.9}
                    y2={y + 1.1}
                    stroke={platePalette.rim}
                    strokeWidth={1}
                  />
                </G>
              );
            })}
          </AnimatedG>
        ) : null}

        {hasPlates ? (
          <AnimatedG animatedProps={leftCollarProps}>
            <Rect
              x={leftCollarX}
              y={baseY - 7}
              width={5}
              height={14}
              rx={1.4}
              fill={`url(#${prefix}_brass)`}
              stroke={metal.chamferDark}
              strokeWidth={0.6}
            />
            <Line
              x1={leftCollarX + 1}
              y1={baseY - 5.6}
              x2={leftCollarX + 4}
              y2={baseY - 5.6}
              stroke={metal.chamferLight}
              strokeWidth={0.9}
            />
          </AnimatedG>
        ) : null}

        {hasPlates ? (
          <AnimatedLine
            animatedProps={collarImpactGlintProps}
            x1={leftSleeveInnerX - 5.4}
            y1={baseY - 12}
            x2={leftSleeveInnerX - 5.4}
            y2={baseY + 12}
            stroke={metal.brassLight}
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        ) : null}
      </AnimatedG>

      {/* RIGHT SLEEVE + PLATES + BRASS COLLAR */}
      <AnimatedG animatedProps={rightSleeveGroupProps}>
        <Rect
          x={rightSleeveInnerX}
          y={baseY - 7.5}
          width={5}
          height={15}
          rx={1.5}
          fill={`url(#${prefix}_sleeve)`}
        />
        <Rect
          x={rightSleeveInnerX + 5}
          y={baseY - 4.4}
          width={sleeveLength}
          height={8.8}
          rx={2}
          fill={`url(#${prefix}_sleeve)`}
        />
        <Line
          x1={rightSleeveInnerX + 6}
          y1={baseY - 3.3}
          x2={rightSleeveInnerX + 5 + sleeveLength - 2}
          y2={baseY - 3.3}
          stroke={metal.chamferLight}
          strokeWidth={1}
        />

        {hasPlates ? (
          <AnimatedG animatedProps={rightPlatesProps}>
            {capped.visibleDisks.map((disk) => {
              const x = rightSleeveInnerX + 5 + disk.offsetFromCollar;
              const y = baseY - disk.renderHeight / 2;
              const platePalette = getCalibratedPlatePalette(disk.band, isDark);
              return (
                <G key={`R_${disk.id}`}>
                  <Rect
                    x={x}
                    y={y}
                    width={disk.renderThickness}
                    height={disk.renderHeight}
                    rx={1.8}
                    fill={`url(#${prefix}_plate_${disk.band})`}
                    stroke={metal.chamferDark}
                    strokeWidth={0.7}
                  />
                  <Line
                    x1={x + 0.9}
                    y1={y + 1.1}
                    x2={x + disk.renderThickness - 0.9}
                    y2={y + 1.1}
                    stroke={platePalette.rim}
                    strokeWidth={1}
                  />
                </G>
              );
            })}
          </AnimatedG>
        ) : null}

        {hasPlates ? (
          <AnimatedG animatedProps={rightCollarProps}>
            <Rect
              x={rightCollarX}
              y={baseY - 7}
              width={5}
              height={14}
              rx={1.4}
              fill={`url(#${prefix}_brass)`}
              stroke={metal.chamferDark}
              strokeWidth={0.6}
            />
            <Line
              x1={rightCollarX + 1}
              y1={baseY - 5.6}
              x2={rightCollarX + 4}
              y2={baseY - 5.6}
              stroke={metal.chamferLight}
              strokeWidth={0.9}
            />
          </AnimatedG>
        ) : null}

        {hasPlates ? (
          <AnimatedLine
            animatedProps={collarImpactGlintProps}
            x1={rightSleeveInnerX + 5.4}
            y1={baseY - 12}
            x2={rightSleeveInnerX + 5.4}
            y2={baseY + 12}
            stroke={metal.brassLight}
            strokeWidth={1.4}
            strokeLinecap="round"
          />
        ) : null}

        {capped.overflowCount > 0 ? (
          <G>
            <Rect
              x={276}
              y={10}
              width={36}
              height={15}
              rx={4}
              fill={isDark ? 'rgba(201, 164, 82, 0.16)' : 'rgba(168, 131, 50, 0.14)'}
              stroke={metal.brassMid}
              strokeWidth={0.8}
            />
            <SvgText
              x={294}
              y={20.5}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight="700"
              fontFamily={NATIVE_FONT_FAMILY.monoBold}
              fill={metal.brassMid}
            >
              +{capped.overflowCount}/s
            </SvgText>
          </G>
        ) : null}
      </AnimatedG>
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 2: Selectorized Cable / Machine Stack
 * ─────────────────────────────────────────────────────────────────────────── */

const CableStackRigStage = React.memo(function CableStackRigStage({
  solution,
  prefix,
  metal,
  isDark,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
  readonly logPulseKey: number;
}): React.ReactElement {
  const win = useMemo(() => computeCableStackWindow(solution), [solution]);

  const pinY = useSharedValue(win.pinTargetY);
  const pinExtractX = useSharedValue(0);
  const adderDropY = useSharedValue(win.hasMicroAdder ? 0 : -14);
  const adderOpacity = useSharedValue(win.hasMicroAdder ? 1 : 0);
  const stackLiftY = useSharedValue(0);
  const pulleyRotDeg = useSharedValue(0);

  const prevPinYRef = useRef<number>(win.pinTargetY);
  const prevAdderRef = useRef<boolean>(win.hasMicroAdder);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    if (prevPinYRef.current !== win.pinTargetY) {
      prevPinYRef.current = win.pinTargetY;
      cancelAnimation(pinExtractX);
      cancelAnimation(pinY);
      pinExtractX.value = withSequence(
        withTiming(9, {
          duration: 38,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(0, SPRING_PIN)
      );
      pinY.value = withSpring(win.pinTargetY, SPRING_PIN);
    }

    if (prevAdderRef.current !== win.hasMicroAdder) {
      prevAdderRef.current = win.hasMicroAdder;
      cancelAnimation(adderDropY);
      cancelAnimation(adderOpacity);
      if (win.hasMicroAdder) {
        adderDropY.value = -10;
        adderOpacity.value = withTiming(1, { duration: 80, reduceMotion: ReduceMotion.System });
        adderDropY.value = withSpring(0, SPRING_IRON);
      } else {
        adderOpacity.value = withTiming(0, { duration: 80, reduceMotion: ReduceMotion.System });
        adderDropY.value = withTiming(-10, { duration: 80, reduceMotion: ReduceMotion.System });
      }
    }
  }, [win.pinTargetY, win.hasMicroAdder, pinExtractX, pinY, adderDropY, adderOpacity]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(stackLiftY);
    cancelAnimation(pulleyRotDeg);
    stackLiftY.value = withSequence(
      withTiming(-7.5, {
        duration: 105,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_IRON)
    );
    pulleyRotDeg.value = withSequence(
      withTiming(46, {
        duration: 105,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_IRON)
    );
  }, [logPulseKey, stackLiftY, pulleyRotDeg]);

  const upperStackProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return { matrix: workletTranslate(0, stackLiftY.value) };
  });

  const pinGroupProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const lift = stackLiftY.value;
    return { matrix: workletTranslate(pinExtractX.value, pinY.value + lift) };
  });

  const adderGroupProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletTranslate(0, adderDropY.value + stackLiftY.value),
      opacity: adderOpacity.value,
    };
  });

  const baseSlotDy = win.stackTopY;
  const cableLineProps = useAnimatedProps<FabricAnimatedLineProps>(() => {
    'worklet';
    return {
      y2: baseSlotDy + stackLiftY.value,
    };
  }, [baseSlotDy]);

  const pulleyProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return {
      matrix: workletRotateAround(pulleyRotDeg.value, 160, 12),
    };
  });

  const stackX = 96;
  const stackWidth = 128;

  return (
    <G>
      <Rect x={108} y={6} width={3.6} height={80} rx={1.6} fill={`url(#${prefix}_sleeve)`} />
      <Rect x={208.4} y={6} width={3.6} height={80} rx={1.6} fill={`url(#${prefix}_sleeve)`} />

      <Line x1={142} y1={12} x2={178} y2={12} stroke={metal.steelDark} strokeWidth={2.4} />
      <AnimatedG animatedProps={pulleyProps}>
        <Circle
          cx={160}
          cy={12}
          r={8.2}
          fill={`url(#${prefix}_steel)`}
          stroke={metal.chamferDark}
          strokeWidth={1}
        />
        <Line x1={154.5} y1={12} x2={165.5} y2={12} stroke={metal.chamferDark} strokeWidth={1.1} />
        <Line x1={160} y1={6.5} x2={160} y2={17.5} stroke={metal.chamferDark} strokeWidth={1.1} />
        <Circle cx={160} cy={12} r={2.3} fill={`url(#${prefix}_brass)`} />
      </AnimatedG>

      <AnimatedLine
        x1={160}
        y1={20}
        x2={160}
        y2={win.stackTopY}
        animatedProps={cableLineProps}
        stroke={metal.cableStroke}
        strokeWidth={2}
        strokeDasharray={[2.5, 1.5]}
      />

      <G>
        {win.rows
          .filter((r) => !r.isAboveSelected)
          .map((row) => (
            <G key={`low_${row.plateIndex}`}>
              <Rect
                x={stackX}
                y={row.y}
                width={stackWidth}
                height={row.height}
                rx={2}
                fill={`url(#${prefix}_stack)`}
                stroke={metal.chamferDark}
                strokeWidth={0.7}
              />
              <Line
                x1={stackX + 1.5}
                y1={row.y + 1}
                x2={stackX + stackWidth - 1.5}
                y2={row.y + 1}
                stroke={metal.chamferLight}
                strokeWidth={0.75}
                opacity={0.45}
              />
              <Circle cx={160} cy={row.y + row.height / 2} r={2.1} fill={metal.stackBoreFill} />
              <SvgText
                x={stackX + 16}
                y={row.y + row.height - 1.5}
                fontSize={10}
                fontWeight="600"
                fontFamily={NATIVE_FONT_FAMILY.monoSemiBold}
                fill={metal.labelMuted}
              >
                {row.label}
              </SvgText>
            </G>
          ))}
      </G>

      <AnimatedG animatedProps={upperStackProps}>
        {win.rows
          .filter((r) => r.isAboveSelected)
          .map((row) => (
            <G key={`up_${row.plateIndex}`}>
              <Rect
                x={stackX}
                y={row.y}
                width={stackWidth}
                height={row.height}
                rx={2}
                fill={row.isSelected ? `url(#${prefix}_stackSel)` : `url(#${prefix}_stack)`}
                stroke={row.isSelected ? metal.pinCrimson : metal.chamferDark}
                strokeWidth={row.isSelected ? 1.05 : 0.7}
              />
              <Line
                x1={stackX + 1.5}
                y1={row.y + 1}
                x2={stackX + stackWidth - 1.5}
                y2={row.y + 1}
                stroke={metal.chamferLight}
                strokeWidth={0.85}
                opacity={0.7}
              />
              <Circle cx={160} cy={row.y + row.height / 2} r={2.2} fill={metal.stackBoreFill} />
              <SvgText
                x={stackX + 16}
                y={row.y + row.height - 1.5}
                fontSize={10}
                fontWeight={row.isSelected ? '700' : '600'}
                fontFamily={
                  row.isSelected ? NATIVE_FONT_FAMILY.monoBold : NATIVE_FONT_FAMILY.monoSemiBold
                }
                fill={row.isSelected ? '#F5F2EC' : isDark ? '#D2D6DE' : '#EAE8E2'}
              >
                {row.label}
              </SvgText>
            </G>
          ))}
      </AnimatedG>

      <AnimatedG animatedProps={adderGroupProps}>
        <Rect
          x={132}
          y={win.stackTopY - 6.4}
          width={56}
          height={5.6}
          rx={1.6}
          fill={`url(#${prefix}_brass)`}
          stroke={metal.chamferDark}
          strokeWidth={0.65}
        />
        <Line
          x1={134}
          y1={win.stackTopY - 5.4}
          x2={186}
          y2={win.stackTopY - 5.4}
          stroke={metal.chamferLight}
          strokeWidth={0.8}
        />
      </AnimatedG>

      {!solution.isEmpty ? (
        <AnimatedG animatedProps={pinGroupProps}>
          <Rect x={160} y={-1.6} width={74} height={3.2} rx={1.4} fill={metal.pinCrimson} />
          <Rect
            x={231}
            y={-6.2}
            width={6.8}
            height={12.4}
            rx={2.2}
            fill={metal.pinCrimson}
            stroke={metal.chamferDark}
            strokeWidth={0.65}
          />
          <Line
            x1={232.6}
            y1={-4.6}
            x2={232.6}
            y2={4.6}
            stroke={metal.pinCrimsonHighlight}
            strokeWidth={1.1}
          />
        </AnimatedG>
      ) : null}

      {win.hasMoreAbove ? (
        <SvgText
          x={82}
          y={34}
          textAnchor="middle"
          fontSize={9}
          fontFamily={NATIVE_FONT_FAMILY.monoMedium}
          fill={metal.labelMuted}
        >
          ▲
        </SvgText>
      ) : null}
      {win.hasMoreBelow ? (
        <SvgText
          x={82}
          y={82}
          textAnchor="middle"
          fontSize={9}
          fontFamily={NATIVE_FONT_FAMILY.monoMedium}
          fill={metal.labelMuted}
        >
          ▼
        </SvgText>
      ) : null}
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 3: Pro Dumbbell Pair / Single Dumbbell
 * ─────────────────────────────────────────────────────────────────────────── */

const DumbbellRigStage = React.memo(function DumbbellRigStage({
  solution,
  prefix,
  metal,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly logPulseKey: number;
}): React.ReactElement {
  const geom = useMemo(() => computeDumbbellGeometry(solution), [solution]);
  const scaleBounce = useSharedValue(1);
  const clinkShift = useSharedValue(0);
  const clinkTilt = useSharedValue(0);

  const prevWeightRef = useRef<number>(solution.singleHandDisplayWeight);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    if (prevWeightRef.current !== solution.singleHandDisplayWeight) {
      prevWeightRef.current = solution.singleHandDisplayWeight;
      cancelAnimation(scaleBounce);
      scaleBounce.value = withSequence(
        withTiming(1.055, {
          duration: 50,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(1, SPRING_IRON)
      );
    }
  }, [solution.singleHandDisplayWeight, scaleBounce]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(clinkShift);
    cancelAnimation(clinkTilt);
    clinkShift.value = withSequence(
      withTiming(6.5, {
        duration: 55,
        easing: Easing.in(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_WHIP)
    );
    clinkTilt.value = withSequence(
      withTiming(4.5, {
        duration: 55,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_WHIP)
    );
  }, [logPulseKey, clinkShift, clinkTilt]);

  const leftCx = geom.centersX[0] ?? 160;
  const rightCx = geom.centersX[1] ?? 160;
  const cy = geom.centerY;

  const isPair = geom.isPair;

  const leftBellProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const sx = scaleBounce.value;
    const shift = isPair ? clinkShift.value : 0;
    const tilt = isPair ? clinkTilt.value : clinkTilt.value * 0.6;
    if (Math.abs(tilt) > 0.01) {
      return { matrix: workletRotateAround(tilt, leftCx, cy, shift, 0) };
    }
    return { matrix: workletScaleAround(sx, sx, leftCx, cy, shift, 0) };
  }, [isPair, leftCx, cy]);

  const rightBellProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const sx = scaleBounce.value;
    const shift = -clinkShift.value;
    const tilt = -clinkTilt.value;
    if (Math.abs(tilt) > 0.01) {
      return { matrix: workletRotateAround(tilt, rightCx, cy, shift, 0) };
    }
    return { matrix: workletScaleAround(sx, sx, rightCx, cy, shift, 0) };
  });

  const renderBell = (cx: number, keyPrefix: string) => {
    const halfHandle = geom.handleLength / 2;
    const leftHeadX = cx - halfHandle - geom.headWidth;
    const rightHeadX = cx + halfHandle;
    const headTopY = cy - geom.headHeight / 2;

    return (
      <G key={keyPrefix}>
        <Ellipse
          cx={cx}
          cy={cy + geom.headHeight / 2 + 5}
          rx={geom.totalBellWidth * 0.44}
          ry={3.5}
          fill={metal.shadowFill}
        />

        <Rect
          x={cx - halfHandle - 2}
          y={cy - geom.handleThickness / 2}
          width={geom.handleLength + 4}
          height={geom.handleThickness}
          rx={2}
          fill={`url(#${prefix}_sleeve)`}
          stroke={metal.chamferDark}
          strokeWidth={0.6}
        />
        {[-12, -8, -4, 0, 4, 8, 12].map((dx) => (
          <Line
            key={`${keyPrefix}_k_${dx}`}
            x1={cx + dx}
            y1={cy - geom.handleThickness / 2 + 0.8}
            x2={cx + dx}
            y2={cy + geom.handleThickness / 2 - 0.8}
            stroke={metal.knurlStroke}
            strokeWidth={1}
          />
        ))}

        <Rect
          x={leftHeadX}
          y={headTopY}
          width={geom.headWidth}
          height={geom.headHeight}
          rx={4.2}
          fill={`url(#${prefix}_iron)`}
          stroke={metal.chamferDark}
          strokeWidth={0.9}
        />
        <Line
          x1={leftHeadX + 2.5}
          y1={headTopY + 1.3}
          x2={leftHeadX + geom.headWidth - 2.5}
          y2={headTopY + 1.3}
          stroke={metal.chamferLight}
          strokeWidth={1}
        />
        <Rect
          x={leftHeadX + geom.headWidth - 3}
          y={headTopY + 3.5}
          width={2.2}
          height={geom.headHeight - 7}
          rx={1}
          fill={`url(#${prefix}_brass)`}
        />

        <Rect
          x={rightHeadX}
          y={headTopY}
          width={geom.headWidth}
          height={geom.headHeight}
          rx={4.2}
          fill={`url(#${prefix}_iron)`}
          stroke={metal.chamferDark}
          strokeWidth={0.9}
        />
        <Line
          x1={rightHeadX + 2.5}
          y1={headTopY + 1.3}
          x2={rightHeadX + geom.headWidth - 2.5}
          y2={headTopY + 1.3}
          stroke={metal.chamferLight}
          strokeWidth={1}
        />
        <Rect
          x={rightHeadX + 0.8}
          y={headTopY + 3.5}
          width={2.2}
          height={geom.headHeight - 7}
          rx={1}
          fill={`url(#${prefix}_brass)`}
        />

        <SvgText
          x={leftHeadX + geom.headWidth * 0.45}
          y={cy + 3.4}
          textAnchor="middle"
          fontSize={geom.headWidth >= 22 ? 9.5 : 8}
          fontWeight="700"
          fontFamily={NATIVE_FONT_FAMILY.monoBold}
          fill={metal.brassLight}
        >
          {geom.endCapLabel}
        </SvgText>
        <SvgText
          x={rightHeadX + geom.headWidth * 0.55}
          y={cy + 3.4}
          textAnchor="middle"
          fontSize={geom.headWidth >= 22 ? 9.5 : 8}
          fontWeight="700"
          fontFamily={NATIVE_FONT_FAMILY.monoBold}
          fill={metal.brassLight}
        >
          {geom.endCapLabel}
        </SvgText>
      </G>
    );
  };

  return (
    <G>
      <AnimatedG animatedProps={leftBellProps}>{renderBell(leftCx, 'db_L')}</AnimatedG>
      {geom.isPair ? (
        <AnimatedG animatedProps={rightBellProps}>{renderBell(rightCx, 'db_R')}</AnimatedG>
      ) : null}
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 4: 45-Degree Plate-Loaded Sled / Lever Machine
 * ─────────────────────────────────────────────────────────────────────────── */

const SledRigStage = React.memo(function SledRigStage({
  solution,
  prefix,
  metal,
  isDark,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
  readonly logPulseKey: number;
}): React.ReactElement {
  const capped = useMemo(() => layoutCappedSledDisks(solution), [solution]);
  const loadSag = Math.min(7, capped.visibleDisks.length * 1.15);
  const currentWeight = solution.displayWeight ?? 0;

  const carriageTravel = useSharedValue(-loadSag);
  const hornPlateSlide = useSharedValue(0);

  const prevWeightRef = useRef<number>(currentWeight);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    cancelAnimation(hornPlateSlide);
    cancelAnimation(carriageTravel);
    if (prevWeightRef.current !== currentWeight) {
      const heavier = currentWeight > prevWeightRef.current;
      prevWeightRef.current = currentWeight;
      hornPlateSlide.value = heavier ? 9 : -3.5;
      hornPlateSlide.value = withSpring(0, SPRING_IRON);
      carriageTravel.value = withSequence(
        withTiming(-loadSag - (heavier ? 3.2 : -1.4), {
          duration: 60,
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(-loadSag, SPRING_IRON)
      );
    } else {
      carriageTravel.value = withSpring(-loadSag, SPRING_IRON);
    }
  }, [currentWeight, loadSag, carriageTravel, hornPlateSlide]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(carriageTravel);
    carriageTravel.value = withSequence(
      withTiming(16 - loadSag, {
        duration: 110,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(-loadSag, SPRING_IRON)
    );
  }, [logPulseKey, loadSag, carriageTravel]);

  const carriageProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const d = carriageTravel.value;
    const tx = d * 0.8746;
    const ty = -d * 0.4848;
    return { matrix: workletTranslate(tx, ty) };
  });

  const hornPlatesProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    return { matrix: workletTranslate(hornPlateSlide.value, 0) };
  });

  return (
    <G>
      <Rect x={48} y={76} width={224} height={5} rx={2} fill={`url(#${prefix}_iron)`} />

      <Path
        d="M 64 76 L 86 48 L 96 54 L 78 76 Z"
        fill={`url(#${prefix}_leather)`}
        stroke={metal.chamferDark}
        strokeWidth={0.8}
      />

      <Line
        x1={104}
        y1={76}
        x2={244}
        y2={14}
        stroke={`url(#${prefix}_sleeve)`}
        strokeWidth={4.2}
        strokeLinecap="round"
      />
      <Line
        x1={116}
        y1={76}
        x2={256}
        y2={14}
        stroke={`url(#${prefix}_steel)`}
        strokeWidth={3.2}
        strokeLinecap="round"
      />
      <Rect x={242} y={14} width={6} height={62} rx={1.5} fill={`url(#${prefix}_iron)`} />

      <AnimatedG animatedProps={carriageProps}>
        <Path
          d="M 164 26 L 194 40 L 188 47 L 158 33 Z"
          fill={`url(#${prefix}_iron)`}
          stroke={metal.chamferLight}
          strokeWidth={0.8}
        />
        <Path
          d="M 150 56 L 186 40 L 191 49 L 155 65 Z"
          fill={`url(#${prefix}_steel)`}
          stroke={metal.chamferDark}
          strokeWidth={0.8}
        />

        <G transform="translate(172, 48) rotate(-29)">
          <Rect x={0} y={-3.5} width={44} height={7} rx={2} fill={`url(#${prefix}_sleeve)`} />
          <Rect x={39} y={-4.6} width={5} height={9.2} rx={1.5} fill={`url(#${prefix}_brass)`} />

          <AnimatedG animatedProps={hornPlatesProps}>
            {capped.visibleDisks.map((disk) => {
              const platePalette = getCalibratedPlatePalette(disk.band, isDark);
              const x = 4 + disk.offsetFromCollar;
              const y = -disk.renderHeight / 2;
              return (
                <G key={`sled_${disk.id}`}>
                  <Rect
                    x={x}
                    y={y}
                    width={disk.renderThickness}
                    height={disk.renderHeight}
                    rx={1.5}
                    fill={`url(#${prefix}_plate_${disk.band})`}
                    stroke={metal.chamferDark}
                    strokeWidth={0.65}
                  />
                  <Line
                    x1={x + 0.8}
                    y1={y + 1}
                    x2={x + disk.renderThickness - 0.8}
                    y2={y + 1}
                    stroke={platePalette.rim}
                    strokeWidth={0.9}
                  />
                </G>
              );
            })}
          </AnimatedG>
        </G>
      </AnimatedG>

      {capped.overflowCount > 0 ? (
        <G>
          <Rect
            x={268}
            y={10}
            width={42}
            height={15}
            rx={4}
            fill={isDark ? 'rgba(201, 164, 82, 0.16)' : 'rgba(168, 131, 50, 0.14)'}
            stroke={metal.brassMid}
            strokeWidth={0.8}
          />
          <SvgText
            x={289}
            y={20.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight="700"
            fontFamily={NATIVE_FONT_FAMILY.monoBold}
            fill={metal.brassMid}
          >
            +{capped.overflowCount}/s
          </SvgText>
        </G>
      ) : null}
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 5: Weighted Dip / Pull-Up Belt (Strictly ±14° Clamped Pendulum)
 * ─────────────────────────────────────────────────────────────────────────── */

const WeightedBeltRigStage = React.memo(function WeightedBeltRigStage({
  solution,
  prefix,
  metal,
  isDark,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
  readonly logPulseKey: number;
}): React.ReactElement {
  const capped = useMemo(() => layoutCappedBeltDisks(solution), [solution]);
  const addedWeight = solution.displayWeight ?? 0;
  const hasAddedLoad = !solution.isEmpty && addedWeight > 0;
  const targetStretch = hasAddedLoad ? Math.min(4.5, capped.visibleDisks.length * 1.1) : 0;

  const swingDeg = useSharedValue(0);
  const chainStretch = useSharedValue(targetStretch);

  const prevWeightRef = useRef<number>(addedWeight);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    if (prevWeightRef.current !== addedWeight) {
      const heavier = addedWeight > prevWeightRef.current;
      prevWeightRef.current = addedWeight;
      cancelAnimation(swingDeg);
      cancelAnimation(chainStretch);
      const impulse = clampBeltSwingDeg(heavier ? 10.0 : -7.0);
      swingDeg.value = withSequence(
        withTiming(impulse, {
          duration: 75,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(0, SPRING_SWING)
      );
      chainStretch.value = withSpring(targetStretch, SPRING_IRON);
    }
  }, [addedWeight, targetStretch, swingDeg, chainStretch]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(swingDeg);
    const impulse = clampBeltSwingDeg(13.0);
    swingDeg.value = withSequence(
      withTiming(impulse, {
        duration: 75,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_SWING)
    );
  }, [logPulseKey, swingDeg]);

  const pivotX = 160;
  const pivotY = 26;

  const maxSwingDeg = NATIVE_RIG_CAPS.beltMaxSwingDeg;

  const pendulumProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const clamped = Math.max(-maxSwingDeg, Math.min(maxSwingDeg, swingDeg.value));
    return {
      matrix: workletRotateAround(clamped, pivotX, pivotY, 0, chainStretch.value),
    };
  }, [maxSwingDeg, pivotX, pivotY]);

  const pinStartX = pivotX - capped.totalStackSpan / 2;

  return (
    <G>
      <Path
        d="M 102 18 Q 160 8 218 18 L 214 29 Q 160 21 106 29 Z"
        fill={`url(#${prefix}_leather)`}
        stroke={metal.chamferDark}
        strokeWidth={0.9}
      />
      <Path
        d="M 108 21 Q 160 12.5 212 21"
        stroke={metal.leatherStitch}
        strokeWidth={0.9}
        strokeDasharray={[3, 2.5]}
        fill="none"
        opacity={0.75}
      />
      <Rect
        x={pivotX - 5}
        y={pivotY - 3}
        width={10}
        height={7}
        rx={3}
        fill={`url(#${prefix}_brass)`}
        stroke={metal.chamferDark}
        strokeWidth={0.7}
      />

      <AnimatedG animatedProps={pendulumProps}>
        {[0, 1, 2, 3].map((idx) => (
          <Rect
            key={`link_${idx}`}
            x={pivotX - 2.3}
            y={pivotY + 4 + idx * 6.5}
            width={4.6}
            height={8}
            rx={2.3}
            fill="none"
            stroke={`url(#${prefix}_sleeve)`}
            strokeWidth={1.7}
          />
        ))}

        <Rect
          x={pivotX - 22}
          y={pivotY + 32}
          width={44}
          height={5}
          rx={2}
          fill={`url(#${prefix}_steel)`}
        />

        {hasAddedLoad ? (
          <G>
            {capped.visibleDisks.map((disk) => {
              const platePalette = getCalibratedPlatePalette(disk.band, isDark);
              const x = pinStartX + disk.offsetFromCollar;
              const y = pivotY + 34.5 - disk.renderHeight / 2;
              return (
                <G key={`belt_${disk.id}`}>
                  <Rect
                    x={x}
                    y={y}
                    width={disk.renderThickness}
                    height={disk.renderHeight}
                    rx={1.6}
                    fill={`url(#${prefix}_plate_${disk.band})`}
                    stroke={metal.chamferDark}
                    strokeWidth={0.65}
                  />
                  <Line
                    x1={x + 0.8}
                    y1={y + 1}
                    x2={x + disk.renderThickness - 0.8}
                    y2={y + 1}
                    stroke={platePalette.rim}
                    strokeWidth={0.9}
                  />
                </G>
              );
            })}
          </G>
        ) : (
          <SvgText
            x={pivotX}
            y={pivotY + 51}
            textAnchor="middle"
            fontSize={9.5}
            fontFamily={NATIVE_FONT_FAMILY.sansMedium}
            fill={metal.labelMuted}
          >
            Bodyweight only
          </SvgText>
        )}
      </AnimatedG>

      {capped.overflowCount > 0 ? (
        <G>
          <Rect
            x={268}
            y={10}
            width={40}
            height={15}
            rx={4}
            fill={isDark ? 'rgba(201, 164, 82, 0.16)' : 'rgba(168, 131, 50, 0.14)'}
            stroke={metal.brassMid}
            strokeWidth={0.8}
          />
          <SvgText
            x={288}
            y={20.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight="700"
            fontFamily={NATIVE_FONT_FAMILY.monoBold}
            fill={metal.brassMid}
          >
            +{capped.overflowCount}
          </SvgText>
        </G>
      ) : null}
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Archetype 6: Competition Kettlebell
 * ─────────────────────────────────────────────────────────────────────────── */

const KettlebellRigStage = React.memo(function KettlebellRigStage({
  solution,
  prefix,
  metal,
  isDark,
  logPulseKey,
}: {
  readonly solution: EquipmentRigSolution;
  readonly prefix: string;
  readonly metal: RigMetallicPalette;
  readonly isDark: boolean;
  readonly logPulseKey: number;
}): React.ReactElement {
  const geom = useMemo(() => computeKettlebellGeometry(solution, isDark), [solution, isDark]);
  const currentWeight = solution.displayWeight ?? 0;
  const rockDeg = useSharedValue(0);

  const prevWeightRef = useRef<number>(currentWeight);
  const prevPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    if (prevWeightRef.current !== currentWeight) {
      const heavier = currentWeight > prevWeightRef.current;
      prevWeightRef.current = currentWeight;
      cancelAnimation(rockDeg);
      rockDeg.value = withSequence(
        withTiming(heavier ? 7.5 : -5.5, {
          duration: 65,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(0, SPRING_SWING)
      );
    }
  }, [currentWeight, rockDeg]);

  useEffect(() => {
    if (logPulseKey === prevPulseRef.current) return;
    prevPulseRef.current = logPulseKey;
    cancelAnimation(rockDeg);
    rockDeg.value = withSequence(
      withTiming(9.2, {
        duration: 70,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
      withSpring(0, SPRING_SWING)
    );
  }, [logPulseKey, rockDeg]);

  const maxRockDeg = NATIVE_RIG_CAPS.kettlebellMaxRockDeg;
  const kbCenterX = geom.centerX;
  const kbBaseY = geom.baseY;

  const kbProps = useAnimatedProps<FabricAnimatedGProps>(() => {
    'worklet';
    const clamped = Math.max(-maxRockDeg, Math.min(maxRockDeg, rockDeg.value));
    return {
      matrix: workletRotateAround(clamped, kbCenterX, kbBaseY),
    };
  }, [maxRockDeg, kbCenterX, kbBaseY]);

  const bellCenterY = geom.baseY - geom.bellRadiusY;
  const handleTopY = bellCenterY - geom.bellRadiusY - geom.handleRise + 5;

  return (
    <G>
      <Ellipse
        cx={geom.centerX}
        cy={geom.baseY + 3.5}
        rx={geom.bellRadiusX * 0.92}
        ry={3.8}
        fill={metal.shadowFill}
      />

      <AnimatedG animatedProps={kbProps}>
        <Path
          d={`M ${geom.centerX - geom.handleSpan} ${bellCenterY - geom.bellRadiusY * 0.55} C ${geom.centerX - geom.handleSpan - 4} ${handleTopY}, ${geom.centerX + geom.handleSpan + 4} ${handleTopY}, ${geom.centerX + geom.handleSpan} ${bellCenterY - geom.bellRadiusY * 0.55}`}
          fill="none"
          stroke={`url(#${prefix}_sleeve)`}
          strokeWidth={geom.handleStroke}
          strokeLinecap="round"
        />

        {!solution.isEmpty ? (
          <G>
            <Rect
              x={geom.centerX - geom.handleSpan - 3.2}
              y={geom.bandY}
              width={6.4}
              height={4.2}
              rx={1.2}
              fill={geom.bandColor}
            />
            <Rect
              x={geom.centerX + geom.handleSpan - 3.2}
              y={geom.bandY}
              width={6.4}
              height={4.2}
              rx={1.2}
              fill={geom.bandColor}
            />
          </G>
        ) : null}

        <Path
          d={`M ${geom.centerX - geom.bellRadiusX * 0.65} ${geom.baseY} C ${geom.centerX - geom.bellRadiusX * 1.15} ${geom.baseY - geom.bellRadiusY * 0.5}, ${geom.centerX - geom.bellRadiusX * 1.05} ${bellCenterY - geom.bellRadiusY}, ${geom.centerX} ${bellCenterY - geom.bellRadiusY} C ${geom.centerX + geom.bellRadiusX * 1.05} ${bellCenterY - geom.bellRadiusY}, ${geom.centerX + geom.bellRadiusX * 1.15} ${geom.baseY - geom.bellRadiusY * 0.5}, ${geom.centerX + geom.bellRadiusX * 0.65} ${geom.baseY} Z`}
          fill={`url(#${prefix}_iron)`}
          stroke={metal.chamferDark}
          strokeWidth={1}
        />

        <Path
          d={`M ${geom.centerX - geom.bellRadiusX * 0.45} ${bellCenterY - geom.bellRadiusY + 3} Q ${geom.centerX} ${bellCenterY - geom.bellRadiusY + 0.5} ${geom.centerX + geom.bellRadiusX * 0.45} ${bellCenterY - geom.bellRadiusY + 3}`}
          fill="none"
          stroke={metal.chamferLight}
          strokeWidth={1.1}
          strokeLinecap="round"
        />

        <SvgText
          x={geom.centerX}
          y={bellCenterY + 5}
          textAnchor="middle"
          fontSize={12}
          fontWeight="700"
          fontFamily={NATIVE_FONT_FAMILY.monoBold}
          fill={metal.brassLight}
        >
          {geom.stampLabel}
        </SvgText>
      </AnimatedG>
    </G>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * Root Component: KineticEquipmentRig (Calm ~136dp 3-Layer Recessed Bay)
 * ─────────────────────────────────────────────────────────────────────────── */

function areKineticRigPropsEqual(
  prev: KineticEquipmentRigProps,
  next: KineticEquipmentRigProps
): boolean {
  return (
    prev.exercise?.id === next.exercise?.id &&
    prev.exercise?.name === next.exercise?.name &&
    prev.exercise?.equipment === next.exercise?.equipment &&
    prev.forcedArchetype === next.forcedArchetype &&
    prev.weightKg === next.weightKg &&
    prev.weightDisplay === next.weightDisplay &&
    prev.unit === next.unit &&
    prev.logPulseKey === next.logPulseKey &&
    prev.muteSensory === next.muteSensory &&
    prev.frameless === next.frameless
  );
}

export const KineticEquipmentRig = React.memo(function KineticEquipmentRig({
  exercise,
  forcedArchetype,
  weightKg,
  weightDisplay,
  unit,
  logPulseKey = 0,
  muteSensory = false,
  frameless = false,
}: KineticEquipmentRigProps): React.ReactElement {
  const { palette, isDark } = useTheme();
  const rawId = useId();
  const defsPrefix = useMemo(() => `rig_${rawId.replace(/[^a-zA-Z0-9_]/g, '')}`, [rawId]);
  const metal = useMemo(() => getRigMetallicPalette(isDark), [isDark]);
  const [breakdownExpanded, setBreakdownExpanded] = useState<boolean>(false);

  const resolvedExercise: RigExerciseInput = useMemo(
    () =>
      forcedArchetype
        ? buildPresetExerciseForArchetype(forcedArchetype)
        : (exercise ?? { name: 'Barbell Bench Press', equipment: 'barbell' }),
    [exercise, forcedArchetype]
  );

  const canonicalKg = useMemo(() => {
    if (weightKg !== undefined) return weightKg;
    if (weightDisplay === null || weightDisplay === undefined) return null;
    return unit === 'lb' ? weightDisplay / KG_TO_LB : weightDisplay;
  }, [weightKg, weightDisplay, unit]);

  const solution: EquipmentRigSolution = useMemo(
    () => solveEquipmentRig(resolvedExercise, canonicalKg, unit),
    [resolvedExercise, canonicalKg, unit]
  );

  const summary = useMemo(() => buildRigDisplaySummary(solution), [solution]);
  const rigType = solution.classification.rigType;

  // Silent initial mount guard: only emit haptics/audio on subsequent user changes
  const mountedRef = useRef<boolean>(false);
  const prevSensoryLoadRef = useRef<string>(
    `${rigType}:${solution.displayWeight ?? 'null'}:${unit}`
  );
  const prevSensoryPulseRef = useRef<number>(logPulseKey);

  useEffect(() => {
    const loadSignature = `${rigType}:${solution.displayWeight ?? 'null'}:${unit}`;
    if (!mountedRef.current) {
      mountedRef.current = true;
      prevSensoryLoadRef.current = loadSignature;
      prevSensoryPulseRef.current = logPulseKey;
      return;
    }

    if (muteSensory) {
      prevSensoryLoadRef.current = loadSignature;
      prevSensoryPulseRef.current = logPulseKey;
      return;
    }

    if (logPulseKey !== prevSensoryPulseRef.current) {
      prevSensoryPulseRef.current = logPulseKey;
      tactile.setLatch(1.0, false);
      return;
    }

    if (loadSignature !== prevSensoryLoadRef.current) {
      prevSensoryLoadRef.current = loadSignature;
      tactile.scrubDetent(1.0, 0);
    }
  }, [rigType, solution.displayWeight, unit, logPulseKey, muteSensory]);

  const svgStage = (
    <Svg
      width="100%"
      height={frameless ? 94 : NATIVE_RIG_CAPS.stageViewBoxHeight}
      viewBox={`0 0 ${NATIVE_RIG_CAPS.stageViewBoxWidth} ${NATIVE_RIG_CAPS.stageViewBoxHeight}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <RigSharedDefs prefix={defsPrefix} metal={metal} isDark={isDark} />

      {rigType === 'barbell' ? (
        <BarbellRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          isDark={isDark}
          logPulseKey={logPulseKey}
        />
      ) : null}

      {rigType === 'cable_stack' ? (
        <CableStackRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          isDark={isDark}
          logPulseKey={logPulseKey}
        />
      ) : null}

      {rigType === 'dumbbell' ? (
        <DumbbellRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          logPulseKey={logPulseKey}
        />
      ) : null}

      {rigType === 'plate_sled' ? (
        <SledRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          isDark={isDark}
          logPulseKey={logPulseKey}
        />
      ) : null}

      {rigType === 'weighted_belt' ? (
        <WeightedBeltRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          isDark={isDark}
          logPulseKey={logPulseKey}
        />
      ) : null}

      {rigType === 'kettlebell' ? (
        <KettlebellRigStage
          solution={solution}
          prefix={defsPrefix}
          metal={metal}
          isDark={isDark}
          logPulseKey={logPulseKey}
        />
      ) : null}
    </Svg>
  );

  if (frameless) {
    const compactChips =
      solution.perSidePieces.length > 0
        ? solution.perSidePieces
            .map((p) => {
              const label = Number.isInteger(p.weight)
                ? String(p.weight)
                : p.weight.toFixed(2).replace(/\.?0+$/, '');
              return p.count > 1 ? `${p.count}×${label}` : label;
            })
            .join(' + ')
        : summary.chips
            .filter(
              (c) => c.label !== '/ side' && c.label !== 'per horn' && c.label !== 'on chain'
            )
            .map((c) => c.label)
            .join(' · ');
    const compactBreakdown = compactChips
      ? `${summary.mathSummary} · ${compactChips}`
      : summary.mathSummary;
    return (
      <TactilePressable
        onPress={() => {
          tactile.navTap();
          setBreakdownExpanded((prev) => !prev);
        }}
        pressedScale={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${summary.apparatusLabel}, ${summary.totalLoadLabel}. ${summary.mathSummary}`}
        accessibilityHint="Tap to toggle detailed load breakdown"
        contentStyle={styles.framelessContainer}
      >
        <View style={styles.framelessStageWrap}>{svgStage}</View>
        <View
          style={[
            styles.framelessPill,
            {
              backgroundColor: isDark
                ? 'rgba(20, 22, 28, 0.78)'
                : 'rgba(250, 249, 245, 0.88)',
              borderColor: breakdownExpanded ? palette.borderStrong : palette.border,
            },
          ]}
        >
          <Text
            style={[
              styles.framelessPillText,
              TABULAR_NUMS_STYLE,
              { color: breakdownExpanded ? palette.textPrimary : palette.textSecondary },
            ]}
            numberOfLines={2}
            maxFontSizeMultiplier={1.25}
          >
            {breakdownExpanded
              ? `${summary.apparatusLabel} · ${compactBreakdown}`
              : compactBreakdown}
          </Text>
        </View>
      </TactilePressable>
    );
  }

  return (
    <RecessedWell radius={16} padding={0} style={styles.bayContainer}>
      {/* Layer 1: Top Micro-Header (20dp) — Apparatus left, Total Load ONCE right */}
      <View style={styles.headerRow}>
        <Text
          style={[styles.apparatusLabel, { color: palette.textMuted }]}
          numberOfLines={1}
        >
          {summary.apparatusLabel}
        </Text>
        <Text
          style={[styles.totalLoadLabel, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
          numberOfLines={1}
        >
          {summary.totalLoadLabel}
        </Text>
      </View>

      {/* Layer 2: Center 2.5D Coupled-Physics SVG Stage (90dp) */}
      <View
        style={styles.stageWrap}
        accessible
        accessibilityLabel={`${summary.apparatusLabel}, ${summary.totalLoadLabel}`}
      >
        {svgStage}
      </View>

      {/* Layer 3: Bottom Engraved Breakdown Strip (26dp) — Zero truncation down to 320dp */}
      <View style={[styles.footerStrip, { borderTopColor: palette.hairline }]}>
        <Text
          style={[styles.mathSummary, { color: palette.textSecondary }]}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
          numberOfLines={1}
        >
          {summary.mathSummary}
        </Text>
        <View style={styles.chipRow}>
          {summary.chips.map((chip, idx) => {
            const chipColor =
              chip.tone === 'brass'
                ? metal.brassMid
                : chip.tone === 'crimson'
                  ? metal.pinCrimson
                  : palette.textMuted;
            const chipBorder =
              chip.tone === 'brass'
                ? isDark
                  ? 'rgba(201, 164, 82, 0.36)'
                  : 'rgba(168, 131, 50, 0.36)'
                : chip.tone === 'crimson'
                  ? isDark
                    ? 'rgba(214, 76, 86, 0.38)'
                    : 'rgba(184, 59, 68, 0.38)'
                  : palette.hairline;
            return (
              <View
                key={`${chip.label}_${idx}`}
                style={[
                  styles.engravedChip,
                  {
                    borderColor: chipBorder,
                    backgroundColor: isDark
                      ? 'rgba(255, 255, 255, 0.03)'
                      : 'rgba(0, 0, 0, 0.03)',
                  },
                ]}
              >
                <Text
                  style={[styles.engravedChipText, TABULAR_NUMS_STYLE, { color: chipColor }]}
                  numberOfLines={1}
                >
                  {chip.label}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </RecessedWell>
  );
}, areKineticRigPropsEqual);

const styles = StyleSheet.create({
  framelessContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    gap: 5,
  },
  framelessStageWrap: {
    width: '100%',
    height: 94,
    justifyContent: 'center',
    alignItems: 'center',
  },
  framelessPill: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: '96%',
  },
  framelessPillText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    lineHeight: 14.5,
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  bayContainer: {
    height: 136,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  headerRow: {
    height: 20,
    paddingHorizontal: 12,
    paddingTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  apparatusLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
    letterSpacing: 0.15,
    flexShrink: 1,
  },
  totalLoadLabel: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
  stageWrap: {
    height: NATIVE_RIG_CAPS.stageViewBoxHeight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerStrip: {
    height: 26,
    paddingHorizontal: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  mathSummary: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 10.5,
    flexShrink: 1,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  engravedChip: {
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  engravedChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 9.5,
  },
});
