import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  clampRigValue,
  RIG_VISUAL_CAPS,
  solveEquipmentRig,
  type EquipmentRigSolution,
  type RigExerciseInput,
  type RigSleeveDisk,
} from '../../domain/equipmentRig';
import type { WeightUnit } from '../../domain/types';
import {
  playBarbellPlateRing,
  playBrassAdderClink,
  playDumbbellClink,
  playRigSound,
  playSelectorPinEngage,
  playSelectorPinUnlatch,
} from '../../native/audio';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from '../../web/motion/engine';
import { haptic } from '../../web/motion/haptics';

export interface KineticEquipmentRigProps {
  readonly exercise: RigExerciseInput;
  readonly weightKg: number | null;
  readonly unit: WeightUnit;
  /** Incrementing key (e.g. on Log Set) fires a coupled physical rig impact impulse. */
  readonly impulseKey?: number;
  readonly className?: string;
}

interface Spring1D {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

function stepSpring(s: Spring1D, dt: number): boolean {
  const acc = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += acc * dt;
  s.x += s.v * dt;
  if (Math.abs(s.x - s.t) < 0.015 && Math.abs(s.v) < 0.02) {
    s.x = s.t;
    s.v = 0;
    return false;
  }
  return true;
}

interface RigPalette {
  readonly bayBg: string;
  readonly bayBorder: string;
  readonly datumLine: string;
  readonly steelLight: string;
  readonly steelMid: string;
  readonly steelDark: string;
  readonly ironTop: string;
  readonly ironBody: string;
  readonly ironDeep: string;
  readonly ironEdge: string;
  readonly ironHighlight: string;
  readonly brassLight: string;
  readonly brassDark: string;
  readonly pinLight: string;
  readonly pinDark: string;
  readonly shadowFill: string;
  readonly plateText: string;
  readonly mutedPlateText: string;
  readonly ghostStroke: string;
  readonly chipSteelBg: string;
  readonly chipSteelBorder: string;
  readonly chipBrassBg: string;
  readonly chipBrassBorder: string;
  readonly chipBrassInk: string;
  readonly chipCrimsonBg: string;
  readonly chipCrimsonBorder: string;
  readonly chipCrimsonInk: string;
}

function getBandColor(band: RigSleeveDisk['band'], isDark: boolean): string {
  switch (band) {
    case 'red':
      return isDark ? '#B9544E' : '#B23E38';
    case 'blue':
      return isDark ? '#547DA6' : '#3C648C';
    case 'yellow':
      return isDark ? '#C2A34C' : '#A88332';
    case 'green':
      return isDark ? '#56916E' : '#3A7452';
    case 'white':
      return isDark ? '#D4D1C7' : '#858891';
    case 'dark':
      return isDark ? '#60646F' : '#595D66';
    default:
      return isDark ? '#8B8F99' : '#737780';
  }
}

function fmtRigNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * KineticEquipmentRig v3 — Coupled Rigid-Body & Harmonic Spring 2.5D Instrument
 *
 * Fixed calm 136px recessed instrument stage:
 * 1. Top Micro-Header (18px): plain-English apparatus identity & physical mode.
 * 2. Center 2.5D Physics Canvas (90px): coupled springs with hard visual bounds (0% idle CPU/GPU).
 * 3. Bottom Engraved Breakdown Strip (24px): plain-English math + inline plate/pin chips.
 */
export const KineticEquipmentRig = React.memo(function KineticEquipmentRig({
  exercise,
  weightKg,
  unit,
  impulseKey = 0,
  className = '',
}: KineticEquipmentRigProps) {
  const { palette, mode } = useTheme();
  const isDark = mode === 'dark';
  const reduced = prefersReducedMotion();
  const rawUid = useId();
  const uid = useMemo(() => rawUid.replace(/[^a-zA-Z0-9_-]/g, ''), [rawUid]);

  const solution: EquipmentRigSolution = useMemo(
    () => solveEquipmentRig(exercise, weightKg, unit),
    [exercise, weightKg, unit],
  );

  const rigPalette: RigPalette = useMemo(
    () =>
      isDark
        ? {
            bayBg: '#0A0B0D',
            bayBorder: 'rgba(243,241,234,0.08)',
            datumLine: 'rgba(243,241,234,0.08)',
            steelLight: '#E1E4EB',
            steelMid: '#8F95A3',
            steelDark: '#474C57',
            ironTop: '#565C68',
            ironBody: '#2D313B',
            ironDeep: '#1A1C22',
            ironEdge: 'rgba(243,241,234,0.22)',
            ironHighlight: 'rgba(255,255,255,0.16)',
            brassLight: '#DFBE73',
            brassDark: '#9A782F',
            pinLight: '#D95D5D',
            pinDark: '#8F2D2D',
            shadowFill: 'rgba(0,0,0,0.52)',
            plateText: '#F3F1EA',
            mutedPlateText: 'rgba(243,241,234,0.34)',
            ghostStroke: 'rgba(243,241,234,0.18)',
            chipSteelBg: 'rgba(243,241,234,0.06)',
            chipSteelBorder: 'rgba(243,241,234,0.14)',
            chipBrassBg: 'rgba(201,164,82,0.14)',
            chipBrassBorder: 'rgba(201,164,82,0.34)',
            chipBrassInk: '#DFBE73',
            chipCrimsonBg: 'rgba(200,75,75,0.16)',
            chipCrimsonBorder: 'rgba(200,75,75,0.36)',
            chipCrimsonInk: '#EA8686',
          }
        : {
            bayBg: '#E4DFD4',
            bayBorder: 'rgba(20,21,24,0.13)',
            datumLine: 'rgba(20,21,24,0.14)',
            steelLight: '#FFFFFF',
            steelMid: '#989CA6',
            steelDark: '#4D525E',
            ironTop: '#4A505D',
            ironBody: '#292D36',
            ironDeep: '#16181F',
            ironEdge: 'rgba(20,21,24,0.42)',
            ironHighlight: 'rgba(255,255,255,0.46)',
            brassLight: '#C59F49',
            brassDark: '#7F5D19',
            pinLight: '#C44545',
            pinDark: '#852424',
            shadowFill: 'rgba(20,21,24,0.28)',
            plateText: '#FAF8F4',
            mutedPlateText: 'rgba(250,248,244,0.56)',
            ghostStroke: 'rgba(20,21,24,0.24)',
            chipSteelBg: 'rgba(20,21,24,0.06)',
            chipSteelBorder: 'rgba(20,21,24,0.16)',
            chipBrassBg: 'rgba(168,131,50,0.15)',
            chipBrassBorder: 'rgba(168,131,50,0.34)',
            chipBrassInk: '#785A17',
            chipCrimsonBg: 'rgba(176,58,58,0.14)',
            chipCrimsonBorder: 'rgba(176,58,58,0.32)',
            chipCrimsonInk: '#932626',
          },
    [isDark],
  );

  const rigType = solution.classification.rigType;

  return (
    <div
      className={`h-[126px] rounded-[16px] border px-3 py-1.5 flex flex-col justify-between overflow-hidden select-none ${className}`}
      style={{
        backgroundColor: rigPalette.bayBg,
        borderColor: rigPalette.bayBorder,
        boxShadow: isDark
          ? 'inset 0 1px 0 rgba(255,255,255,0.04), inset 0 2px 8px rgba(0,0,0,0.48)'
          : 'inset 0 1px 0 rgba(255,255,255,0.45), inset 0 2px 6px rgba(20,21,24,0.09)',
      }}
      aria-label={`${solution.classification.rigLabel}: ${solution.breakdownText}`}
    >
      {/* Layer 1: Top Micro-Header (16px) */}
      <div className="h-[16px] flex items-center justify-between gap-2 min-w-0">
        <span
          className="text-[10.5px] font-medium tracking-[0.03em] truncate min-w-0"
          style={{ color: palette.inkSecondary }}
        >
          {solution.headerIdentity}
        </span>
        {solution.displayWeight !== null && solution.displayWeight > 0 && (
          <span
            className="font-mono-num text-[11px] font-semibold shrink-0"
            style={{ color: palette.inkPrimary }}
          >
            {fmtRigNum(solution.displayWeight)}&nbsp;{unit}
          </span>
        )}
      </div>

      {/* Layer 2: Center High-Precision 2.5D Coupled Physics Canvas (84px) */}
      <div className="h-[84px] w-full flex items-center justify-center relative overflow-hidden">
        {rigType === 'barbell' && (
          <BarbellCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
        {rigType === 'cable_stack' && (
          <CableStackCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
        {rigType === 'dumbbell' && (
          <DumbbellCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
        {rigType === 'plate_sled' && (
          <PlateSledCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
        {rigType === 'weighted_belt' && (
          <WeightedBeltCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
        {rigType === 'kettlebell' && (
          <KettlebellCoupledRigSvg
            solution={solution}
            rigPalette={rigPalette}
            isDark={isDark}
            uid={uid}
            reduced={reduced}
            impulseKey={impulseKey}
          />
        )}
      </div>

      {/* Layer 3: Bottom Engraved Breakdown Strip (24px) */}
      <div
        className="h-[24px] flex items-center justify-between gap-2 pt-0.5 border-t min-w-0"
        style={{ borderColor: rigPalette.datumLine }}
      >
        <span
          className="font-mono-num text-[10.5px] leading-none whitespace-nowrap overflow-hidden text-ellipsis min-w-0"
          style={{ color: palette.inkTertiary }}
        >
          {solution.leftMathText}
        </span>

        {solution.breakdownChips.length > 0 && (
          <div className="flex items-center gap-1 shrink-0 max-w-[60%] overflow-x-auto no-scrollbar">
            {solution.breakdownChips.map((chip, idx) => {
              const bg =
                chip.tone === 'brass'
                  ? rigPalette.chipBrassBg
                  : chip.tone === 'crimson'
                    ? rigPalette.chipCrimsonBg
                    : rigPalette.chipSteelBg;
              const border =
                chip.tone === 'brass'
                  ? rigPalette.chipBrassBorder
                  : chip.tone === 'crimson'
                    ? rigPalette.chipCrimsonBorder
                    : rigPalette.chipSteelBorder;
              const ink =
                chip.tone === 'brass'
                  ? rigPalette.chipBrassInk
                  : chip.tone === 'crimson'
                    ? rigPalette.chipCrimsonInk
                    : palette.inkPrimary;
              return (
                <span
                  key={`${chip.label}_${idx}`}
                  className="font-mono-num text-[10px] font-semibold leading-none px-1.5 py-[3px] rounded-[5px] border whitespace-nowrap"
                  style={{
                    backgroundColor: bg,
                    borderColor: border,
                    color: ink,
                  }}
                >
                  {chip.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

interface SubRigProps {
  readonly solution: EquipmentRigSolution;
  readonly rigPalette: RigPalette;
  readonly isDark: boolean;
  readonly uid: string;
  readonly reduced: boolean;
  readonly impulseKey: number;
}

/* ============================================================================
 * 1. OLYMPIC & SPECIALTY BARBELL — Coupled Sleeve-to-Shaft Impact Physics
 * ============================================================================ */
function BarbellCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const variant = solution.classification.barVariant ?? 'olympic';
  const disks = solution.visualSleeveDisks;
  const targetStackWidth = useMemo(
    () => disks.reduce((sum, d) => sum + d.thickness + 1.2, 0),
    [disks],
  );

  const [frame, setFrame] = useState({
    whip: 0,
    staticSag: solution.staticSagPx,
    collarX: targetStackWidth,
    incomingOffsetX: 0,
    incomingOffsetY: 0,
    incomingBounce: 0,
    ejectProgress: 1,
    clackX: 0,
    clackGlint: 0,
  });

  const ejectDiskRef = useRef<RigSleeveDisk | null>(null);
  const ejectStartXRef = useRef(0);
  const prevDiskCountRef = useRef(disks.length);
  const prevDisksRef = useRef<readonly RigSleeveDisk[]>(disks);
  const prevWeightRef = useRef(solution.displayWeight);
  const prevImpulseRef = useRef(impulseKey);
  const hasImpactedRef = useRef(true);
  const incomingMassKgRef = useRef(20);

  const springsRef = useRef({
    whip: { x: 0, v: 0, t: 0, k: 245, c: 12.5 } as Spring1D,
    staticSag: { x: solution.staticSagPx, v: 0, t: solution.staticSagPx, k: 180, c: 19 } as Spring1D,
    collarX: { x: targetStackWidth, v: 0, t: targetStackWidth, k: 260, c: 22 } as Spring1D,
    incomingX: { x: 0, v: 0, t: 0, k: 285, c: 22 } as Spring1D,
    incomingBounce: { x: 0, v: 0, t: 0, k: 420, c: 24 } as Spring1D,
    eject: { x: 1, v: 0, t: 1, k: 210, c: 22 } as Spring1D,
    clackX: { x: 0, v: 0, t: 0, k: 680, c: 26 } as Spring1D,
    clackGlint: { x: 0, v: 0, t: 0, k: 220, c: 24 } as Spring1D,
  });
  const rafRef = useRef<number | null>(null);

  const startLoop = () => {
    if (reduced) {
      const s = springsRef.current;
      s.whip.x = 0;
      s.whip.v = 0;
      s.staticSag.x = s.staticSag.t;
      s.collarX.x = s.collarX.t;
      s.incomingX.x = 0;
      s.incomingBounce.x = 0;
      s.eject.x = 1;
      s.clackX.x = 0;
      s.clackGlint.x = 0;
      setFrame({
        whip: 0,
        staticSag: s.staticSag.t,
        collarX: s.collarX.t,
        incomingOffsetX: 0,
        incomingOffsetY: 0,
        incomingBounce: 0,
        ejectProgress: 1,
        clackX: 0,
        clackGlint: 0,
      });
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const s = springsRef.current;

      let active = false;
      active = stepSpring(s.staticSag, dt) || active;
      active = stepSpring(s.collarX, dt) || active;
      active = stepSpring(s.incomingX, dt) || active;
      active = stepSpring(s.incomingBounce, dt) || active;
      active = stepSpring(s.eject, dt) || active;
      active = stepSpring(s.clackX, dt) || active;
      active = stepSpring(s.clackGlint, dt) || active;

      // Coupled collision detection: incoming plate hits flange/inner stack at offsetX <= 1.2
      if (!hasImpactedRef.current && s.incomingX.x <= 1.2) {
        hasImpactedRef.current = true;
        s.incomingX.x = 0;
        s.incomingX.v = 0;
        // (a) 2px damped rebound bounce + metallic clack recoil & inner collar glint
        s.incomingBounce.v = 48;
        s.clackX.v = -64;
        s.clackGlint.x = 1;
        s.clackGlint.v = -2.2;
        // (b) Transfer momentum directly into knurled shaft bending spring
        const mKg = incomingMassKgRef.current;
        s.whip.v += Math.min(96, mKg * 4.2);
        // (c) Clamp brass locking collars flush against outer plate
        s.collarX.t = targetStackWidth;
        // (d) Mass-pitched metallic ring
        playBarbellPlateRing(mKg);
        haptic.tick();
      }

      active = stepSpring(s.whip, dt) || active;

      const rawIncomingX = Math.max(0, s.incomingX.x);
      const frac = Math.min(1, rawIncomingX / 66);
      const incomingOffsetY = -10 * frac * frac;

      setFrame({
        whip: clampRigValue(s.whip.x, -6, 8),
        staticSag: clampRigValue(s.staticSag.x, 0, RIG_VISUAL_CAPS.maxStaticSagPx),
        collarX: clampRigValue(s.collarX.x, 0, RIG_VISUAL_CAPS.maxSleeveStackWidthPx + 14),
        incomingOffsetX: rawIncomingX,
        incomingOffsetY,
        incomingBounce: clampRigValue(s.incomingBounce.x, 0, RIG_VISUAL_CAPS.maxPlateBouncePx),
        ejectProgress: clampRigValue(s.eject.x, 0, 1),
        clackX: clampRigValue(s.clackX.x, -3.2, 3.2),
        clackGlint: clampRigValue(s.clackGlint.x, 0, 1),
      });

      if (active) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        if (s.eject.x >= 0.99) {
          ejectDiskRef.current = null;
        }
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const s = springsRef.current;
    s.staticSag.t = solution.staticSagPx;
    const prevW = prevWeightRef.current;
    const curW = solution.displayWeight;
    const prevCount = prevDiskCountRef.current;
    const curCount = disks.length;

    if (prevW !== curW && curW !== null && prevW !== null) {
      const increased = curW > prevW;
      if (increased) {
        const outerDisk = disks[disks.length - 1];
        const massKg = outerDisk
          ? solution.unit === 'lb'
            ? outerDisk.weight * 0.45359
            : outerDisk.weight
          : 10;
        incomingMassKgRef.current = massKg;
        // Slide collars slightly wide, spawn incoming plate off sleeve tip (+66px)
        s.collarX.t = targetStackWidth + 9;
        if (curCount > prevCount || curCount > 0) {
          s.incomingX.x = 66;
          s.incomingX.v = -90;
          s.incomingX.t = 0;
          hasImpactedRef.current = false;
        } else {
          s.whip.v += 28;
          s.clackX.v = -42;
          s.clackGlint.x = 0.85;
          playBarbellPlateRing(massKg);
        }
      } else {
        // Unloading choreography: collars clear out first, removed disk glides off sleeve tip
        const removedDisk = prevDisksRef.current[prevDisksRef.current.length - 1] ?? null;
        if (removedDisk && curCount < prevCount) {
          ejectDiskRef.current = removedDisk;
          ejectStartXRef.current = targetStackWidth;
          s.eject.x = 0;
          s.eject.v = 1.6;
          s.eject.t = 1;
        }
        // Upward spring rebound + outward clack relief
        s.whip.v -= 38;
        s.clackX.v = 36;
        s.clackGlint.x = 0.65;
        s.collarX.x = Math.max(s.collarX.x, targetStackWidth + 10);
        s.collarX.t = targetStackWidth;
      }
      startLoop();
    } else {
      s.collarX.t = targetStackWidth;
      startLoop();
    }

    prevWeightRef.current = curW;
    prevDiskCountRef.current = curCount;
    prevDisksRef.current = disks;
  }, [solution.displayWeight, solution.staticSagPx, targetStackWidth, disks.length]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      // Sympathetic harmonic shaft rack oscillation + metallic clack recoil & copper collar glint on Log Set commit
      springsRef.current.whip.v += 88;
      springsRef.current.clackX.v = -78;
      springsRef.current.clackGlint.x = 1;
      springsRef.current.clackGlint.v = -1.6;
      playBarbellPlateRing(Math.min(25, (solution.weightKg ?? 40) / 4));
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const totalSag = clampRigValue(
    frame.staticSag + frame.whip,
    RIG_VISUAL_CAPS.minTotalSagPx,
    RIG_VISUAL_CAPS.maxTotalSagPx,
  );
  const sleeveDeg =
    variant === 'smith'
      ? 0
      : clampRigValue(
          (Math.atan2(2 * totalSag, 160) * 180) / Math.PI,
          -RIG_VISUAL_CAPS.maxSleeveAngleDeg,
          RIG_VISUAL_CAPS.maxSleeveAngleDeg,
        );

  const barY = 48;
  const leftFlangeX = 100;
  const rightFlangeX = 260;

  // Compute stacked plate X coordinates outward from flange
  const placedDisks = useMemo(() => {
    let cursor = 4;
    return disks.map((d, idx) => {
      const x = cursor;
      cursor += d.thickness + 1.2;
      return { disk: d, x, isOuter: idx === disks.length - 1 };
    });
  }, [disks]);

  const renderSleeve = (side: 'left' | 'right') => {
    const dir = side === 'right' ? 1 : -1;
    const flangeX = side === 'right' ? rightFlangeX : leftFlangeX;
    const rot = side === 'right' ? sleeveDeg : -sleeveDeg;
    const clackShift = dir * frame.clackX;

    return (
      <g transform={`translate(${flangeX + clackShift} ${barY}) rotate(${rot})`}>
        {/* Turned-steel Olympic sleeve */}
        <rect
          x={dir === 1 ? 0 : -82}
          y={-4.5}
          width={82}
          height={9}
          rx={2}
          fill={`url(#${uid}-steel-v)`}
          stroke={rigPalette.ironEdge}
          strokeWidth={0.6}
        />
        {/* Inner flange collar */}
        <rect
          x={dir === 1 ? -2 : -5}
          y={-9}
          width={7}
          height={18}
          rx={1.5}
          fill={`url(#${uid}-steel-v)`}
          stroke={rigPalette.ironEdge}
          strokeWidth={0.7}
        />
        {/* Inner flange metallic clack glint on plate impact & set commit */}
        {frame.clackGlint > 0.04 && (
          <line
            x1={dir === 1 ? 5.2 : -5.2}
            y1={-11}
            x2={dir === 1 ? 5.2 : -5.2}
            y2={11}
            stroke={isDark ? '#D48754' : '#B85D2A'}
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={frame.clackGlint * 0.92}
          />
        )}

        {/* Loaded IPF plates */}
        {placedDisks.map(({ disk, x, isOuter }) => {
          const h = Math.round(28 + disk.heightRatio * 46); // 47px .. 74px inside 90px stage
          const halfH = h / 2;
          const animX = isOuter ? frame.incomingOffsetX + frame.incomingBounce : 0;
          const animY = isOuter ? frame.incomingOffsetY : 0;
          const drawX = dir === 1 ? x + animX : -(x + animX + disk.thickness);
          const bandColor = getBandColor(disk.band, isDark);

          return (
            <g key={`${side}_${disk.id}`} transform={`translate(0 ${animY})`}>
              {/* Grounded floor contact shadow */}
              <ellipse
                cx={drawX + disk.thickness / 2}
                cy={40}
                rx={disk.thickness * 0.85}
                ry={2.2}
                fill={rigPalette.shadowFill}
                opacity={0.45}
              />
              {/* Main machined iron plate body */}
              <rect
                x={drawX}
                y={-halfH}
                width={disk.thickness}
                height={h}
                rx={1.9}
                fill={`url(#${uid}-iron-v)`}
                stroke={rigPalette.ironEdge}
                strokeWidth={isDark ? 0.85 : 1.05}
              />
              {/* IPF color ring stripe */}
              <rect
                x={drawX + 0.8}
                y={-halfH + 2.4}
                width={Math.max(2.2, disk.thickness - 1.6)}
                height={3.6}
                rx={0.9}
                fill={bandColor}
              />
              <rect
                x={drawX + 0.8}
                y={halfH - 6.0}
                width={Math.max(2.2, disk.thickness - 1.6)}
                height={3.6}
                rx={0.9}
                fill={bandColor}
              />
              {/* 1px chamfer specular glint */}
              <line
                x1={drawX + 1.2}
                y1={-halfH + 1}
                x2={drawX + disk.thickness - 1.2}
                y2={-halfH + 1}
                stroke={rigPalette.ironHighlight}
                strokeWidth={1.1}
              />
              {/* Stamped weight numeral on large plates */}
              {disk.stampLabel && disk.thickness >= 6.2 && (
                <text
                  x={drawX + disk.thickness / 2}
                  y={3}
                  textAnchor="middle"
                  fill={rigPalette.plateText}
                  fontSize="5.8"
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  opacity={0.9}
                >
                  {disk.stampLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Ejecting ghost plate on weight decrease */}
        {ejectDiskRef.current && frame.ejectProgress < 0.98 && (() => {
          const d = ejectDiskRef.current!;
          const h = Math.round(28 + d.heightRatio * 46);
          const halfH = h / 2;
          const slide = frame.ejectProgress * 70;
          const droop = frame.ejectProgress * frame.ejectProgress * 8;
          const op = Math.max(0, 1 - frame.ejectProgress * 1.15);
          const base = ejectStartXRef.current + 4 + slide;
          const drawX = dir === 1 ? base : -(base + d.thickness);
          return (
            <rect
              x={drawX}
              y={-halfH + droop}
              width={d.thickness}
              height={h}
              rx={1.8}
              fill={`url(#${uid}-iron-v)`}
              stroke={rigPalette.ironEdge}
              strokeWidth={0.7}
              opacity={op}
            />
          );
        })()}

        {/* Machined brass locking collar clamping flush against outer plate */}
        {disks.length > 0 && (
          <g>
            <rect
              x={dir === 1 ? 4 + frame.collarX + 1 : -(4 + frame.collarX + 6.5)}
              y={-8.5}
              width={5.5}
              height={17}
              rx={1.5}
              fill={`url(#${uid}-brass-v)`}
              stroke={rigPalette.ironEdge}
              strokeWidth={0.6}
            />
            <rect
              x={dir === 1 ? 4 + frame.collarX + 2.5 : -(4 + frame.collarX + 4.5)}
              y={-12.5}
              width={2.2}
              height={4.5}
              rx={0.8}
              fill={rigPalette.brassLight}
            />
          </g>
        )}
      </g>
    );
  };

  return (
    <svg
      viewBox="0 0 360 96"
      className="w-full h-full max-w-[360px]"
      role="img"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-steel-v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.steelLight} />
          <stop offset="48%" stopColor={rigPalette.steelMid} />
          <stop offset="100%" stopColor={rigPalette.steelDark} />
        </linearGradient>
        <linearGradient id={`${uid}-iron-v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="42%" stopColor={rigPalette.ironBody} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
        <linearGradient id={`${uid}-brass-v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.brassLight} />
          <stop offset="100%" stopColor={rigPalette.brassDark} />
        </linearGradient>
        <pattern
          id={`${uid}-knurl`}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 0 L4 4 M4 0 L0 4"
            stroke={isDark ? 'rgba(0,0,0,0.45)' : 'rgba(20,21,24,0.34)'}
            strokeWidth="0.7"
          />
        </pattern>
      </defs>

      {/* Grounded floor datum */}
      <line
        x1={22}
        y1={88}
        x2={338}
        y2={88}
        stroke={rigPalette.datumLine}
        strokeWidth={1}
      />

      {/* Smith Machine twin vertical chrome guide rails */}
      {variant === 'smith' && (
        <g opacity={0.62}>
          <rect x={88} y={6} width={3.2} height={82} rx={1} fill={`url(#${uid}-steel-v)`} />
          <rect x={268.8} y={6} width={3.2} height={82} rx={1} fill={`url(#${uid}-steel-v)`} />
        </g>
      )}

      {/* Bending knurled steel shaft (Quadratic Bézier flexing under coupled plate mass + whip) */}
      {variant === 'ez_bar' ? (
        <path
          d={`M100 ${barY} L124 ${barY} L142 ${barY - 7 + totalSag * 0.5} L164 ${barY + 3 + totalSag} L196 ${barY + 3 + totalSag} L218 ${barY - 7 + totalSag * 0.5} L236 ${barY} L260 ${barY}`}
          fill="none"
          stroke={`url(#${uid}-steel-v)`}
          strokeWidth={5.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : variant === 'trap_bar' ? (
        <g>
          <path
            d={`M100 ${barY} L134 ${barY - 12 + totalSag * 0.4} L226 ${barY - 12 + totalSag * 0.4} L260 ${barY} L226 ${barY + 12 + totalSag * 0.7} L134 ${barY + 12 + totalSag * 0.7} Z`}
            fill="none"
            stroke={`url(#${uid}-steel-v)`}
            strokeWidth={4.6}
            strokeLinejoin="round"
          />
          <line x1={150} y1={barY - 16} x2={150} y2={barY - 8} stroke={rigPalette.brassLight} strokeWidth={2.5} />
          <line x1={210} y1={barY - 16} x2={210} y2={barY - 8} stroke={rigPalette.brassLight} strokeWidth={2.5} />
        </g>
      ) : (
        <g>
          <path
            d={`M100 ${barY} Q180 ${barY + totalSag} 260 ${barY}`}
            fill="none"
            stroke={`url(#${uid}-steel-v)`}
            strokeWidth={5.4}
            strokeLinecap="round"
          />
          {/* Left & right knurl bands */}
          <path
            d={`M114 ${barY + totalSag * 0.25} Q142 ${barY + totalSag * 0.72} 166 ${barY + totalSag * 0.92}`}
            fill="none"
            stroke={`url(#${uid}-knurl)`}
            strokeWidth={5.2}
          />
          <path
            d={`M194 ${barY + totalSag * 0.92} Q218 ${barY + totalSag * 0.72} 246 ${barY + totalSag * 0.25}`}
            fill="none"
            stroke={`url(#${uid}-knurl)`}
            strokeWidth={5.2}
          />
          {/* Subtle brass center knurl mark */}
          <circle cx={180} cy={barY + totalSag * 0.5} r={1.4} fill={rigPalette.brassLight} opacity={0.75} />
        </g>
      )}

      {/* Left and Right Sleeves + Colliding Plates + Brass Collars */}
      {renderSleeve('left')}
      {renderSleeve('right')}
    </svg>
  );
}

/* ============================================================================
 * 2. SELECTORIZED CABLE STACK — Zoomed 6-Plate Window + 3-Phase T-Pin + Pulley
 * ============================================================================ */
function CableStackCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const slots = solution.stackWindowSlots;
  const activeIdxInWindow = Math.max(
    0,
    slots.findIndex((s) => s.isPinned),
  );
  const platePitch = 14.4;
  const stackTopY = 20;
  const targetPinY =
    solution.stackSlotIndex > 0
      ? stackTopY + activeIdxInWindow * platePitch + 6.3
      : stackTopY + 6.3;

  const [frame, setFrame] = useState({
    pinX: 0,
    pinY: targetPinY,
    pulleyDeg: solution.stackSlotIndex * 36,
    adderY: solution.hasMicroAdder ? 0 : -20,
    adderOpacity: solution.hasMicroAdder ? 1 : 0,
    liftY: 0,
  });

  const phaseRef = useRef<'idle' | 'extract' | 'glide' | 'engage'>('idle');
  const phaseTimerRef = useRef(0);
  const prevSlotRef = useRef(solution.stackSlotIndex);
  const prevAdderRef = useRef(solution.hasMicroAdder);
  const prevImpulseRef = useRef(impulseKey);
  const rafRef = useRef<number | null>(null);

  const springsRef = useRef({
    pinX: { x: 0, v: 0, t: 0, k: 420, c: 28 } as Spring1D,
    pinY: { x: targetPinY, v: 0, t: targetPinY, k: 295, c: 24 } as Spring1D,
    pulleyDeg: { x: solution.stackSlotIndex * 36, v: 0, t: solution.stackSlotIndex * 36, k: 180, c: 19 } as Spring1D,
    adderY: { x: solution.hasMicroAdder ? 0 : -20, v: 0, t: solution.hasMicroAdder ? 0 : -20, k: 280, c: 22 } as Spring1D,
    liftY: { x: 0, v: 0, t: 0, k: 190, c: 17 } as Spring1D,
  });

  const startLoop = () => {
    if (reduced) {
      const s = springsRef.current;
      phaseRef.current = 'idle';
      s.pinX.x = 0;
      s.pinY.x = s.pinY.t;
      s.pulleyDeg.x = s.pulleyDeg.t;
      s.adderY.x = s.adderY.t;
      s.liftY.x = 0;
      setFrame({
        pinX: 0,
        pinY: s.pinY.t,
        pulleyDeg: s.pulleyDeg.t,
        adderY: s.adderY.t,
        adderOpacity: solution.hasMicroAdder ? 1 : 0,
        liftY: 0,
      });
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const s = springsRef.current;

      // 3-Phase Selector Pin State Machine
      if (phaseRef.current === 'extract') {
        phaseTimerRef.current += dt * 1000;
        s.pinX.t = RIG_VISUAL_CAPS.cablePinExtractPx;
        if (phaseTimerRef.current >= 65) {
          phaseRef.current = 'glide';
        }
      } else if (phaseRef.current === 'glide') {
        s.pinX.t = RIG_VISUAL_CAPS.cablePinExtractPx;
        if (Math.abs(s.pinY.x - s.pinY.t) <= 1.2) {
          phaseRef.current = 'engage';
          s.pinX.t = 0;
          playSelectorPinEngage(solution.weightKg ?? 50);
          haptic.tick();
        }
      } else if (phaseRef.current === 'engage') {
        s.pinX.t = 0;
        if (Math.abs(s.pinX.x) < 0.25 && Math.abs(s.pinX.v) < 0.5) {
          phaseRef.current = 'idle';
        }
      }

      let active = phaseRef.current !== 'idle';
      active = stepSpring(s.pinX, dt) || active;
      if (phaseRef.current !== 'extract') {
        active = stepSpring(s.pinY, dt) || active;
      }
      active = stepSpring(s.pulleyDeg, dt) || active;
      active = stepSpring(s.adderY, dt) || active;
      active = stepSpring(s.liftY, dt) || active;

      const clampedAdderY = clampRigValue(s.adderY.x, -RIG_VISUAL_CAPS.cableAdderDropPx, 0);
      const adderOpacity = clampRigValue(1 - Math.abs(clampedAdderY) / 18, 0, 1);

      setFrame({
        pinX: clampRigValue(s.pinX.x, 0, RIG_VISUAL_CAPS.cablePinExtractPx + 2),
        pinY: clampRigValue(s.pinY.x, stackTopY, stackTopY + 6 * platePitch),
        pulleyDeg: s.pulleyDeg.x,
        adderY: clampedAdderY,
        adderOpacity,
        liftY: clampRigValue(s.liftY.x, -RIG_VISUAL_CAPS.cableLiftMaxPx, 0),
      });

      if (active) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const s = springsRef.current;
    if (prevSlotRef.current !== solution.stackSlotIndex) {
      prevSlotRef.current = solution.stackSlotIndex;
      s.pinY.t = targetPinY;
      s.pulleyDeg.t = solution.stackSlotIndex * 36;
      phaseRef.current = 'extract';
      phaseTimerRef.current = 0;
      playSelectorPinUnlatch();
      startLoop();
    } else {
      s.pinY.t = targetPinY;
      startLoop();
    }
  }, [solution.stackSlotIndex, targetPinY]);

  useEffect(() => {
    if (prevAdderRef.current !== solution.hasMicroAdder) {
      prevAdderRef.current = solution.hasMicroAdder;
      const s = springsRef.current;
      s.adderY.t = solution.hasMicroAdder ? 0 : -RIG_VISUAL_CAPS.cableAdderDropPx;
      if (solution.hasMicroAdder) {
        s.adderY.x = -RIG_VISUAL_CAPS.cableAdderDropPx;
        playBrassAdderClink();
      }
      startLoop();
    }
  }, [solution.hasMicroAdder]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      const s = springsRef.current;
      // Lift selected upper stack + T-pin + brass adder opening a clear air gap
      s.liftY.v = -220;
      s.pulleyDeg.v += 420;
      playSelectorPinEngage(solution.weightKg ?? 50);
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const stackX = 112;
  const stackW = 136;
  const plateH = 12.6;
  const pulleyCx = 180;
  const pulleyCy = 10;

  return (
    <svg
      viewBox="0 0 360 96"
      className="w-full h-full max-w-[360px]"
      role="img"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-csteel`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={rigPalette.steelDark} />
          <stop offset="45%" stopColor={rigPalette.steelLight} />
          <stop offset="100%" stopColor={rigPalette.steelDark} />
        </linearGradient>
        <linearGradient id={`${uid}-cplate-active`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="50%" stopColor={rigPalette.ironBody} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
        <linearGradient id={`${uid}-cbrass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.brassLight} />
          <stop offset="100%" stopColor={rigPalette.brassDark} />
        </linearGradient>
        <linearGradient id={`${uid}-cpin`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.pinLight} />
          <stop offset="100%" stopColor={rigPalette.pinDark} />
        </linearGradient>
        <clipPath id={`${uid}-stack-win`}>
          <rect x={80} y={12} width={220} height={82} rx={6} />
        </clipPath>
      </defs>

      {/* Architectural twin chrome guide rods + tower frame */}
      <rect x={stackX - 10} y={6} width={4.2} height={84} rx={1.5} fill={`url(#${uid}-csteel)`} />
      <rect x={stackX + stackW + 5.8} y={6} width={4.2} height={84} rx={1.5} fill={`url(#${uid}-csteel)`} />
      <line x1={76} y1={91} x2={284} y2={91} stroke={rigPalette.datumLine} strokeWidth={1.2} />

      {/* Overhead spoked pulley wheel + braided steel cable */}
      <g transform={`translate(${pulleyCx} ${pulleyCy})`}>
        <circle r={8.2} fill={rigPalette.ironDeep} stroke={rigPalette.steelMid} strokeWidth={1.6} />
        <g transform={`rotate(${frame.pulleyDeg})`}>
          <line x1={-6} y1={0} x2={6} y2={0} stroke={rigPalette.steelLight} strokeWidth={1} />
          <line x1={0} y1={-6} x2={0} y2={6} stroke={rigPalette.steelLight} strokeWidth={1} />
        </g>
        <circle r={2.1} fill={rigPalette.brassLight} />
      </g>
      {/* Braided vertical cable connecting pulley to top plate */}
      <line
        x1={pulleyCx}
        y1={pulleyCy + 8}
        x2={pulleyCx}
        y2={Math.max(16, stackTopY + frame.liftY)}
        stroke={rigPalette.steelLight}
        strokeWidth={1.8}
        strokeDasharray="2.5 1.2"
      />

      {/* Clipped 6-plate zoomed architectural window */}
      <g clipPath={`url(#${uid}-stack-win)`}>
        {/* Central slotted selector stem */}
        <rect
          x={pulleyCx - 3}
          y={16}
          width={6}
          height={76}
          fill={rigPalette.steelDark}
          opacity={0.45}
        />

        {/* Brass micro-adder block riding cleanly atop plate 1 */}
        {frame.adderOpacity > 0.02 && (
          <g
            transform={`translate(0 ${frame.liftY + frame.adderY})`}
            opacity={frame.adderOpacity}
          >
            <rect
              x={pulleyCx - 26}
              y={stackTopY - 6.5}
              width={52}
              height={5.6}
              rx={1.5}
              fill={`url(#${uid}-cbrass)`}
              stroke={rigPalette.ironEdge}
              strokeWidth={0.6}
            />
            <text
              x={pulleyCx}
              y={stackTopY - 2.3}
              textAnchor="middle"
              fill={isDark ? '#0E0F11' : '#FAF8F4'}
              fontSize="4.6"
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
            >
              +{fmtRigNum(solution.microAdderDisplay)} {solution.unit}
            </text>
          </g>
        )}

        {/* 6 Chunky Milled 2.5D Steel Plates */}
        {slots.map((slot, idx) => {
          const baseY = stackTopY + idx * platePitch;
          // Active upper plates lift together on Log Set commit, opening an air gap above lower stationary plates
          const dy = slot.isActiveUpper ? frame.liftY : 0;
          const plateOpacity = solution.isEmpty ? 0.45 : slot.isActiveUpper ? 1 : 0.44;
          return (
            <g key={slot.slotIndex} transform={`translate(0 ${dy})`} opacity={plateOpacity}>
              <rect
                x={stackX}
                y={baseY}
                width={stackW}
                height={plateH}
                rx={2.2}
                fill={`url(#${uid}-cplate-active)`}
                stroke={slot.isPinned ? rigPalette.pinLight : rigPalette.ironEdge}
                strokeWidth={slot.isPinned ? 1.05 : 0.65}
              />
              {/* 1px chamfer specular top edge */}
              <line
                x1={stackX + 3}
                y1={baseY + 1}
                x2={stackX + stackW - 3}
                y2={baseY + 1}
                stroke={rigPalette.ironHighlight}
                strokeWidth={0.85}
              />
              {/* Center pin bore */}
              <circle
                cx={pulleyCx}
                cy={baseY + plateH / 2}
                r={2.1}
                fill={slot.isPinned ? rigPalette.pinLight : rigPalette.bayBg}
                stroke={rigPalette.ironEdge}
                strokeWidth={0.5}
              />
              {/* Engraved plate weight numeral (>= 10px legible mono) */}
              <text
                x={stackX + 12}
                y={baseY + 9.2}
                fill={slot.isActiveUpper ? rigPalette.plateText : rigPalette.mutedPlateText}
                fontSize="8.6"
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {fmtRigNum(slot.weightDisplay)} {solution.unit}
              </text>
              <text
                x={stackX + stackW - 10}
                y={baseY + 9.0}
                textAnchor="end"
                fill={slot.isPinned ? rigPalette.brassLight : rigPalette.mutedPlateText}
                fontSize="7.4"
                fontWeight="600"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                #{slot.slotIndex}
              </text>
            </g>
          );
        })}

        {/* Compact Protruding Crimson Anodized T-Pin (3-phase extract -> glide -> engage + lifts with active stack) */}
        {!solution.isEmpty && (
          <g transform={`translate(${frame.pinX} ${frame.pinY + frame.liftY})`}>
            {/* Steel pin shaft tucked neatly into selector housing */}
            <rect
              x={pulleyCx + 1}
              y={-1.6}
              width={stackW / 2 + 5}
              height={3.2}
              rx={1}
              fill={`url(#${uid}-csteel)`}
            />
            {/* Compact Crimson T-handle */}
            <rect
              x={stackX + stackW + 4}
              y={-5.5}
              width={6.4}
              height={11}
              rx={2}
              fill={`url(#${uid}-cpin)`}
              stroke={rigPalette.ironEdge}
              strokeWidth={0.65}
            />
            <rect
              x={stackX + stackW + 9.4}
              y={-2.5}
              width={3.6}
              height={5}
              rx={1.2}
              fill={rigPalette.pinLight}
            />
          </g>
        )}
      </g>
    </svg>
  );
}

/* ============================================================================
 * 3. PRO DUMBBELL PAIR — Continuous Parametric Mass Scaling + Center Clink
 * ============================================================================ */
function DumbbellCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const isPair = solution.classification.isBilateralDumbbell ?? true;
  const [frame, setFrame] = useState({
    diameter: solution.dumbbellDiameterPx,
    headW: solution.dumbbellHeadWidthPx,
    liftY: 0,
    clinkX: 0,
  });

  const prevWeightRef = useRef(solution.displayWeight);
  const prevImpulseRef = useRef(impulseKey);
  const rafRef = useRef<number | null>(null);
  const springsRef = useRef({
    diameter: { x: solution.dumbbellDiameterPx, v: 0, t: solution.dumbbellDiameterPx, k: 220, c: 21 } as Spring1D,
    headW: { x: solution.dumbbellHeadWidthPx, v: 0, t: solution.dumbbellHeadWidthPx, k: 220, c: 21 } as Spring1D,
    liftY: { x: 0, v: 0, t: 0, k: 240, c: 19 } as Spring1D,
    clinkX: { x: 0, v: 0, t: 0, k: 280, c: 16 } as Spring1D,
  });

  const startLoop = () => {
    if (reduced) {
      const s = springsRef.current;
      s.diameter.x = s.diameter.t;
      s.headW.x = s.headW.t;
      s.liftY.x = 0;
      s.clinkX.x = 0;
      setFrame({ diameter: s.diameter.t, headW: s.headW.t, liftY: 0, clinkX: 0 });
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const s = springsRef.current;
      let active = false;
      active = stepSpring(s.diameter, dt) || active;
      active = stepSpring(s.headW, dt) || active;
      active = stepSpring(s.liftY, dt) || active;
      active = stepSpring(s.clinkX, dt) || active;

      setFrame({
        diameter: clampRigValue(
          s.diameter.x,
          RIG_VISUAL_CAPS.dumbbellMinDiameterPx,
          RIG_VISUAL_CAPS.dumbbellMaxDiameterPx,
        ),
        headW: clampRigValue(
          s.headW.x,
          RIG_VISUAL_CAPS.dumbbellMinHeadWidthPx,
          RIG_VISUAL_CAPS.dumbbellMaxHeadWidthPx,
        ),
        liftY: clampRigValue(s.liftY.x, -8, 2),
        clinkX: clampRigValue(s.clinkX.x, -4, 18),
      });

      if (active) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const s = springsRef.current;
    s.diameter.t = solution.dumbbellDiameterPx;
    s.headW.t = solution.dumbbellHeadWidthPx;
    const prevW = prevWeightRef.current;
    const curW = solution.displayWeight;
    if (prevW !== curW && prevW !== null && curW !== null) {
      if (curW > prevW) {
        s.liftY.v = -65;
        playRigSound('dumbbell_thud', solution.weightKg ?? 20);
      } else {
        haptic.tick();
      }
    }
    prevWeightRef.current = curW;
    startLoop();
  }, [solution.dumbbellDiameterPx, solution.dumbbellHeadWidthPx, solution.displayWeight]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      // Swing both dumbbells inward to clink cleanly at center + recoil
      springsRef.current.clinkX.v = 195;
      springsRef.current.liftY.v = -55;
      playDumbbellClink(solution.weightKg ?? 22);
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const headH = Math.min(68, Math.max(30, frame.diameter * 0.88));
  const headW = Math.min(26, Math.max(12, frame.headW * 0.78));
  const handleW = 34;
  const handleH = solution.dumbbellHandleGaugePx;
  const floorY = 82;
  const cy = floorY - headH / 2 - 4 + frame.liftY;
  const label = solution.isEmpty ? '—' : fmtRigNum(solution.singleHandDisplayWeight);

  const renderBell = (cx: number, shiftX: number) => {
    const totalHalf = handleW / 2 + headW;
    return (
      <g transform={`translate(${cx + shiftX} 0)`}>
        {/* Floor contact shadow */}
        <ellipse
          cx={0}
          cy={floorY + 2}
          rx={Math.min(62, totalHalf * 0.96)}
          ry={3.2}
          fill={rigPalette.shadowFill}
          opacity={solution.isEmpty ? 0.25 : 0.62}
        />
        {/* Knurled chrome handle */}
        <rect
          x={-handleW / 2}
          y={cy - handleH / 2}
          width={handleW}
          height={handleH}
          rx={2}
          fill={`url(#${uid}-db-steel)`}
          stroke={rigPalette.ironEdge}
          strokeWidth={0.6}
        />
        <rect
          x={-handleW / 2 + 5}
          y={cy - handleH / 2}
          width={handleW - 10}
          height={handleH}
          fill={`url(#${uid}-db-knurl)`}
        />
        {/* Left & Right chamfered pro-round/hex heads */}
        {[-1, 1].map((side) => {
          const x = side === -1 ? -handleW / 2 - headW : handleW / 2;
          return (
            <g key={side}>
              <rect
                x={x}
                y={cy - headH / 2}
                width={headW}
                height={headH}
                rx={4.5}
                fill={`url(#${uid}-db-iron)`}
                stroke={rigPalette.ironEdge}
                strokeWidth={0.9}
              />
              {/* Chamfer specular top & brass ring accent */}
              <line
                x1={x + 3}
                y1={cy - headH / 2 + 1.4}
                x2={x + headW - 3}
                y2={cy - headH / 2 + 1.4}
                stroke={rigPalette.ironHighlight}
                strokeWidth={1.1}
              />
              <rect
                x={side === -1 ? x + headW - 3 : x + 0.8}
                y={cy - headH / 2 + 5}
                width={2.2}
                height={headH - 10}
                rx={1}
                fill={rigPalette.brassLight}
                opacity={0.72}
              />
              {/* Engraved weight stamp */}
              <text
                x={x + headW / 2}
                y={cy + 2.8}
                textAnchor="middle"
                fill={rigPalette.plateText}
                fontSize={headW >= 18 ? '7.5' : '6.2'}
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {label}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <svg viewBox="0 0 360 96" className="w-full h-full max-w-[360px]" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-db-steel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.steelLight} />
          <stop offset="50%" stopColor={rigPalette.steelMid} />
          <stop offset="100%" stopColor={rigPalette.steelDark} />
        </linearGradient>
        <linearGradient id={`${uid}-db-iron`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="45%" stopColor={rigPalette.ironBody} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
        <pattern id={`${uid}-db-knurl`} width="4" height="4" patternUnits="userSpaceOnUse">
          <path
            d="M0 0 L4 4 M4 0 L0 4"
            stroke={isDark ? 'rgba(0,0,0,0.45)' : 'rgba(20,21,24,0.34)'}
            strokeWidth="0.7"
          />
        </pattern>
      </defs>

      <line x1={26} y1={floorY + 3} x2={334} y2={floorY + 3} stroke={rigPalette.datumLine} strokeWidth={1} />
      {isPair ? (
        <>
          {renderBell(106, frame.clinkX)}
          {renderBell(254, -frame.clinkX)}
        </>
      ) : (
        renderBell(180, 0)
      )}
    </svg>
  );
}

/* ============================================================================
 * 4. 45° PLATE-LOADED SLED / LEVER — Inclined Twin Guide Rails + 29° Horn
 * ============================================================================ */
function PlateSledCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const staticComp = clampRigValue(
    solution.loadRatio * RIG_VISUAL_CAPS.sledMaxCompressionPx,
    0,
    RIG_VISUAL_CAPS.sledMaxCompressionPx,
  );
  const [travel, setTravel] = useState(staticComp);
  const prevImpulseRef = useRef(impulseKey);
  const prevWeightRef = useRef(solution.displayWeight);
  const rafRef = useRef<number | null>(null);
  const springRef = useRef<Spring1D>({ x: staticComp, v: 0, t: staticComp, k: 195, c: 19 });

  const startLoop = () => {
    if (reduced) {
      springRef.current.x = springRef.current.t;
      setTravel(springRef.current.t);
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const active = stepSpring(springRef.current, dt);
      setTravel(clampRigValue(springRef.current.x, -10, RIG_VISUAL_CAPS.sledMaxCompressionPx + 4));
      if (active) rafRef.current = requestAnimationFrame(tick);
      else rafRef.current = null;
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    springRef.current.t = staticComp;
    if (prevWeightRef.current !== solution.displayWeight && prevWeightRef.current !== null) {
      springRef.current.v += 36;
      playRigSound('sled_slide', solution.weightKg ?? 100);
    }
    prevWeightRef.current = solution.displayWeight;
    startLoop();
  }, [staticComp, solution.displayWeight]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      // Weighted press stroke up the inclined rails
      springRef.current.v = -170;
      playRigSound('sled_slide', solution.weightKg ?? 120);
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const rad = (-29 * Math.PI) / 180;
  const dx = -Math.cos(rad) * travel;
  const dy = -Math.sin(rad) * travel;

  return (
    <svg viewBox="0 0 360 96" className="w-full h-full max-w-[360px]" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-sl-steel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.steelLight} />
          <stop offset="50%" stopColor={rigPalette.steelMid} />
          <stop offset="100%" stopColor={rigPalette.steelDark} />
        </linearGradient>
        <linearGradient id={`${uid}-sl-iron`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
      </defs>

      <line x1={32} y1={86} x2={328} y2={86} stroke={rigPalette.datumLine} strokeWidth={1.2} />
      {/* Base frame & inclined twin chrome guide rails */}
      <line x1={88} y1={85} x2={252} y2={14} stroke={`url(#${uid}-sl-steel)`} strokeWidth={4.2} strokeLinecap="round" />
      <line x1={104} y1={85} x2={268} y2={14} stroke={`url(#${uid}-sl-steel)`} strokeWidth={4.2} strokeLinecap="round" />

      {/* Moving Sled Carriage + 29° Loading Horn */}
      <g transform={`translate(${dx} ${dy})`}>
        <g transform="translate(182 48) rotate(-29)">
          <rect
            x={-26}
            y={-18}
            width={44}
            height={36}
            rx={4}
            fill={`url(#${uid}-sl-iron)`}
            stroke={rigPalette.ironEdge}
            strokeWidth={0.9}
          />
          {/* Footplate */}
          <rect x={16} y={-24} width={7} height={48} rx={2} fill={`url(#${uid}-sl-steel)`} />
          {/* Loading horn */}
          <rect x={-72} y={-3.5} width={48} height={7} rx={1.5} fill={`url(#${uid}-sl-steel)`} />
          {/* Stacked plates sliding along the 29° horn axis */}
          {solution.visualSleeveDisks.map((disk, idx) => {
            const h = 24 + disk.heightRatio * 26;
            const px = -30 - idx * (disk.thickness * 0.85 + 1.4);
            return (
              <g key={disk.id}>
                <rect
                  x={px - disk.thickness * 0.85}
                  y={-h / 2}
                  width={disk.thickness * 0.85}
                  height={h}
                  rx={1.5}
                  fill={`url(#${uid}-sl-iron)`}
                  stroke={rigPalette.ironEdge}
                  strokeWidth={0.7}
                />
                <rect
                  x={px - disk.thickness * 0.85 + 0.8}
                  y={-h / 2 + 2}
                  width={Math.max(1.8, disk.thickness * 0.85 - 1.6)}
                  height={3}
                  fill={getBandColor(disk.band, isDark)}
                />
              </g>
            );
          })}
          {/* Brass horn stop */}
          <circle cx={-72} cy={0} r={3.6} fill={rigPalette.brassLight} />
        </g>
      </g>
    </svg>
  );
}

/* ============================================================================
 * 5. WEIGHTED DIP BELT — Gravity Chain Stretch + Damped Physical Pendulum
 * ============================================================================ */
function WeightedBeltCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const targetStretch = clampRigValue(
    solution.loadRatio * RIG_VISUAL_CAPS.beltMaxChainStretchPx,
    0,
    RIG_VISUAL_CAPS.beltMaxChainStretchPx,
  );
  const [frame, setFrame] = useState({ angle: 0, stretch: targetStretch });
  const prevWeightRef = useRef(solution.displayWeight);
  const prevImpulseRef = useRef(impulseKey);
  const rafRef = useRef<number | null>(null);
  const springsRef = useRef({
    angle: { x: 0, v: 0, t: 0, k: 68, c: 4.8 } as Spring1D,
    stretch: { x: targetStretch, v: 0, t: targetStretch, k: 220, c: 18 } as Spring1D,
  });

  const startLoop = () => {
    if (reduced) {
      springsRef.current.angle.x = 0;
      springsRef.current.stretch.x = springsRef.current.stretch.t;
      setFrame({ angle: 0, stretch: springsRef.current.stretch.t });
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const s = springsRef.current;
      let active = false;
      active = stepSpring(s.angle, dt) || active;
      active = stepSpring(s.stretch, dt) || active;
      setFrame({
        angle: clampRigValue(s.angle.x, -RIG_VISUAL_CAPS.beltMaxPendulumDeg, RIG_VISUAL_CAPS.beltMaxPendulumDeg),
        stretch: clampRigValue(s.stretch.x, 0, RIG_VISUAL_CAPS.beltMaxChainStretchPx + 2),
      });
      if (active) rafRef.current = requestAnimationFrame(tick);
      else rafRef.current = null;
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    springsRef.current.stretch.t = targetStretch;
    if (prevWeightRef.current !== solution.displayWeight && prevWeightRef.current !== null) {
      springsRef.current.angle.v += (solution.displayWeight ?? 0) > prevWeightRef.current ? 55 : -42;
      springsRef.current.stretch.v += 40;
      playRigSound('chain_clink', solution.weightKg ?? 15);
    }
    prevWeightRef.current = solution.displayWeight;
    startLoop();
  }, [targetStretch, solution.displayWeight]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      springsRef.current.angle.v += 78;
      playRigSound('chain_clink', solution.weightKg ?? 15);
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <svg viewBox="0 0 360 96" className="w-full h-full max-w-[360px]" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bt-iron`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
      </defs>

      {/* Leather/nylon contoured dip belt */}
      <path
        d="M118 14 Q180 28 242 14 L236 28 Q180 40 124 28 Z"
        fill={`url(#${uid}-bt-iron)`}
        stroke={rigPalette.ironEdge}
        strokeWidth={0.9}
      />
      {/* Brass D-ring anchor */}
      <circle cx={180} cy={32} r={4.2} fill="none" stroke={rigPalette.brassLight} strokeWidth={2.2} />

      {/* Swinging pendulum chain + hanging plates */}
      <g transform={`translate(180 34) rotate(${frame.angle})`}>
        {[0, 1, 2].map((link) => (
          <ellipse
            key={link}
            cx={0}
            cy={6 + link * (6 + frame.stretch * 0.28)}
            rx={2.6}
            ry={4.2}
            fill="none"
            stroke={rigPalette.steelMid}
            strokeWidth={1.6}
          />
        ))}
        {!solution.isEmpty && (
          <g transform={`translate(0 ${28 + frame.stretch})`}>
            {solution.visualSleeveDisks.map((disk, idx) => {
              const r = 13 + disk.heightRatio * 10;
              return (
                <g key={disk.id} transform={`translate(${(idx - (solution.visualSleeveDisks.length - 1) / 2) * 4.5} 0)`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={r}
                    fill={`url(#${uid}-bt-iron)`}
                    stroke={getBandColor(disk.band, isDark)}
                    strokeWidth={2}
                  />
                  <circle cx={0} cy={0} r={4.2} fill={rigPalette.bayBg} stroke={rigPalette.brassLight} strokeWidth={1.2} />
                </g>
              );
            })}
          </g>
        )}
      </g>
    </svg>
  );
}

/* ============================================================================
 * 6. COMPETITION KETTLEBELL — IPF Band + Curved-Base Center-of-Gravity Rock
 * ============================================================================ */
function KettlebellCoupledRigSvg({
  solution,
  rigPalette,
  isDark,
  uid,
  reduced,
  impulseKey,
}: SubRigProps) {
  const [frame, setFrame] = useState({ scale: solution.kettlebellScale, rock: 0 });
  const prevWeightRef = useRef(solution.displayWeight);
  const prevImpulseRef = useRef(impulseKey);
  const rafRef = useRef<number | null>(null);
  const springsRef = useRef({
    scale: { x: solution.kettlebellScale, v: 0, t: solution.kettlebellScale, k: 220, c: 20 } as Spring1D,
    rock: { x: 0, v: 0, t: 0, k: 92, c: 6.4 } as Spring1D,
  });

  const startLoop = () => {
    if (reduced) {
      springsRef.current.scale.x = springsRef.current.scale.t;
      springsRef.current.rock.x = 0;
      setFrame({ scale: springsRef.current.scale.t, rock: 0 });
      return;
    }
    if (rafRef.current !== null) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
      last = now;
      const s = springsRef.current;
      let active = false;
      active = stepSpring(s.scale, dt) || active;
      active = stepSpring(s.rock, dt) || active;
      setFrame({
        scale: clampRigValue(s.scale.x, RIG_VISUAL_CAPS.kbMinScale, RIG_VISUAL_CAPS.kbMaxScale),
        rock: clampRigValue(s.rock.x, -RIG_VISUAL_CAPS.kbMaxRockDeg, RIG_VISUAL_CAPS.kbMaxRockDeg),
      });
      if (active) rafRef.current = requestAnimationFrame(tick);
      else rafRef.current = null;
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    springsRef.current.scale.t = solution.kettlebellScale;
    if (prevWeightRef.current !== solution.displayWeight && prevWeightRef.current !== null) {
      springsRef.current.rock.v += 48;
      playRigSound('kettlebell_thunk', solution.weightKg ?? 16);
    }
    prevWeightRef.current = solution.displayWeight;
    startLoop();
  }, [solution.kettlebellScale, solution.displayWeight]);

  useEffect(() => {
    if (impulseKey !== prevImpulseRef.current) {
      prevImpulseRef.current = impulseKey;
      springsRef.current.rock.v += 76;
      playRigSound('kettlebell_thunk', solution.weightKg ?? 16);
      startLoop();
    }
  }, [impulseKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const bandColor = getBandColor(solution.kettlebellBand, isDark);

  return (
    <svg viewBox="0 0 360 96" className="w-full h-full max-w-[360px]" role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-kb-iron`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={rigPalette.ironTop} />
          <stop offset="50%" stopColor={rigPalette.ironBody} />
          <stop offset="100%" stopColor={rigPalette.ironDeep} />
        </linearGradient>
      </defs>

      <line x1={68} y1={86} x2={292} y2={86} stroke={rigPalette.datumLine} strokeWidth={1} />
      <ellipse cx={180} cy={85} rx={30 * frame.scale} ry={3.5} fill={rigPalette.shadowFill} opacity={0.6} />

      <g transform={`translate(180 84) rotate(${frame.rock}) scale(${frame.scale})`}>
        {/* Steel handle arch */}
        <path
          d="M-18 -46 C-20 -72, 20 -72, 18 -46"
          fill="none"
          stroke={rigPalette.steelMid}
          strokeWidth={6}
          strokeLinecap="round"
        />
        {/* IPF handle color band */}
        <path
          d="M-19 -54 L-16 -46 M19 -54 L16 -46"
          stroke={bandColor}
          strokeWidth={4.5}
          strokeLinecap="round"
        />
        {/* Cast-iron bell body */}
        <path
          d="M-24 -38 C-30 -24, -28 -6, -18 0 L18 0 C28 -6, 30 -24, 24 -38 C16 -48, -16 -48, -24 -38 Z"
          fill={`url(#${uid}-kb-iron)`}
          stroke={rigPalette.ironEdge}
          strokeWidth={1}
        />
        {/* Engraved weight stamp */}
        <text
          x={0}
          y={-18}
          textAnchor="middle"
          fill={rigPalette.plateText}
          fontSize="11.5"
          fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {solution.isEmpty ? '—' : fmtRigNum(solution.displayWeight ?? 0)}
        </text>
      </g>
    </svg>
  );
}
