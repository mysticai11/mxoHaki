import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { ChevronRight, RotateCw } from 'lucide-react';
import backDarkPng from '../../assets/anatomy/back_dark.png';
import backLightPng from '../../assets/anatomy/back_light.png';
import frontDarkPng from '../../assets/anatomy/front_dark.png';
import frontLightPng from '../../assets/anatomy/front_light.png';
import type { FatigueRegionId, RegionRecoveryState } from '../../domain/fatigue';
import {
  ANATOMY_VIEWBOX_HEIGHT,
  ANATOMY_VIEWBOX_WIDTH,
  BACK_ANATOMY_REGIONS,
  FRONT_ANATOMY_REGIONS,
  type AnatomyRegionSpec,
  type AnatomySide,
} from '../../graphics/anatomy/anatomyVectors';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from './engine';
import { haptic } from './haptics';
import { SPRING } from './tokens';

export interface AnatomyFigureMotionProps {
  readonly side: AnatomySide;
  readonly onChangeSide: (side: AnatomySide) => void;
  readonly selectedRegionId: string;
  readonly onSelectRegion: (region: AnatomyRegionSpec) => void;
  readonly onInspectRegion: (region: AnatomyRegionSpec) => void;
  readonly recoveryMap: Readonly<Record<FatigueRegionId, RegionRecoveryState>>;
}

const ANATOMY_ART = {
  dark: {
    front: frontDarkPng,
    back: backDarkPng,
  },
  light: {
    front: frontLightPng,
    back: backLightPng,
  },
} as const;

const ALL_ANATOMY_SRCS: readonly string[] = [
  frontDarkPng,
  backDarkPng,
  frontLightPng,
  backLightPng,
];

/**
 * Module-level decoded plate cache: once a studio plate has been decoded once,
 * all subsequent Front↔Back flips and tab revisits mount with 0ms loader delay.
 */
const decodedPlateCache = new Set<string>();
const inflightPlateLoads = new Map<string, Promise<boolean>>();

function decodePlateAsset(src: string): Promise<boolean> {
  if (decodedPlateCache.has(src)) return Promise.resolve(true);
  const existing = inflightPlateLoads.get(src);
  if (existing) return existing;

  const promise = new Promise<boolean>((resolve) => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      decodedPlateCache.add(src);
      resolve(true);
      return;
    }

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (ok) decodedPlateCache.add(src);
      inflightPlateLoads.delete(src);
      resolve(ok);
    };

    // Guardrail #3: safety timeout (~1400ms) so an unavailable/slow decode never traps the trace
    const timeoutId = window.setTimeout(() => finish(true), 1400);

    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => finish(true))
          .catch(() => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = src;

    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => finish(true))
          .catch(() => finish(true));
      } else {
        finish(true);
      }
    }
  });

  inflightPlateLoads.set(src, promise);
  return promise;
}

let prewarmedAllPlates = false;
function prewarmAllAnatomyPlates(): void {
  if (prewarmedAllPlates) return;
  prewarmedAllPlates = true;
  for (const src of ALL_ANATOMY_SRCS) {
    void decodePlateAsset(src);
  }
}

// Kick off unconditional 4-plate preload immediately on browser module load for 0ms flip/theme flash
if (typeof window !== 'undefined') {
  prewarmAllAnatomyPlates();
}

/**
 * Sculptural Architectural Blueprint Contour Overlay
 * Rendered strictly while an uncached studio plate is decoding.
 * Uses hairline contour paths + registration ticks (zero spinners, zero shimmer bars).
 */
function ArchitecturalAnatomyTrace({
  viewBox,
  regions,
  strokeColor,
  axisColor,
  reduced,
}: {
  readonly viewBox: string;
  readonly regions: readonly AnatomyRegionSpec[];
  readonly strokeColor: string;
  readonly axisColor: string;
  readonly reduced: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      className="pointer-events-none absolute inset-0 z-10 w-full h-full select-none"
    >
      {/* Vertical centerline + quiet anatomical registration ticks */}
      <line x1="120" y1="22" x2="120" y2="454" stroke={axisColor} strokeWidth="0.65" strokeDasharray="3 4" />
      <line x1="56" y1="104" x2="184" y2="104" stroke={axisColor} strokeWidth="0.6" />
      <line x1="68" y1="216" x2="172" y2="216" stroke={axisColor} strokeWidth="0.6" />
      <line x1="76" y1="336" x2="164" y2="336" stroke={axisColor} strokeWidth="0.6" />

      {/* Hairline contour draw along the anatomical muscle silhouettes */}
      {regions.map((region, rIdx) =>
        region.paths.map((d, pIdx) => (
          <motion.path
            key={`trace-${region.id}-${pIdx}`}
            d={d}
            fill="none"
            stroke={strokeColor}
            strokeWidth="0.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            initial={reduced ? { pathLength: 1, opacity: 0.42 } : { pathLength: 0, opacity: 0.12 }}
            animate={{ pathLength: 1, opacity: 0.45 }}
            transition={
              reduced
                ? { duration: 0 }
                : {
                    duration: 0.58,
                    delay: Math.min(0.24, rIdx * 0.025),
                    ease: [0.22, 1, 0.36, 1],
                  }
            }
          />
        ))
      )}
    </svg>
  );
}

/**
 * AnatomyFigureMotion v4 — 1:1 Parity with Mobile SculptedAnatomyStage
 *
 * - Preloads ALL 4 bundled studio PNGs (`front`/`back` x `dark`/`light`) unconditionally for 0ms flip/theme flash.
 * - Critically damped `SPRING.anatomyFlip` (`stiffness: 260, damping: 31, mass: 0.9`) with 90° midpoint face swap.
 * - Strict Zero-Paint Fresh Policy (`>= 85%` or `0` stimulus sets -> pure neutral monochrome sculpture).
 * - Audio-silent UI flip & scroll-safe horizontal pan (`|dx| > 10 && |dx| > |dy| * 1.5`).
 */
export function AnatomyFigureMotion({
  side,
  onChangeSide,
  selectedRegionId,
  onSelectRegion,
  onInspectRegion,
  recoveryMap,
}: AnatomyFigureMotionProps) {
  const { palette, mode } = useTheme();
  const reduced = prefersReducedMotion();

  const uid = useId().replace(/:/g, '');
  const angleRaw = useMotionValue(side === 'front' ? 0 : 180);
  const angle = useSpring(angleRaw, SPRING.anatomyFlip);
  const [renderedSide, setRenderedSide] = useState<AnatomySide>(side);
  const [imgFailed, setImgFailed] = useState(false);

  const artSrc = ANATOMY_ART[mode][renderedSide];
  const [plateReady, setPlateReady] = useState<boolean>(() => decodedPlateCache.has(artSrc));

  useEffect(() => {
    prewarmAllAnatomyPlates();
  }, []);

  useEffect(() => {
    if (decodedPlateCache.has(artSrc)) {
      setPlateReady(true);
      setImgFailed(false);
      return;
    }
    let cancelled = false;
    void decodePlateAsset(artSrc).then((ok) => {
      if (cancelled) return;
      if (ok) {
        setImgFailed(false);
        setPlateReady(true);
      } else {
        setImgFailed(true);
        setPlateReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [artSrc]);

  // Swap rendered face cleanly right at the 90° edge-on midpoint during animated flips
  useEffect(() => {
    return angle.on('change', (deg) => {
      const midSide: AnatomySide = deg >= 90 ? 'back' : 'front';
      setRenderedSide((prev) => (prev === midSide ? prev : midSide));
    });
  }, [angle]);

  useEffect(() => {
    angleRaw.set(side === 'front' ? 0 : 180);
    if (reduced) {
      setRenderedSide(side);
    }
  }, [side, angleRaw, reduced]);

  const figureScaleX = useTransform(angle, (deg) => {
    const rad = (deg * Math.PI) / 180;
    return Math.max(0.04, Math.abs(Math.cos(rad)));
  });

  const turnSheenOpacity = useTransform(angle, (deg) => {
    const rad = (deg * Math.PI) / 180;
    return Math.sin(rad) * 0.16;
  });

  const dragRef = useRef<{
    active: boolean;
    axis: 'none' | 'horizontal' | 'vertical';
    pointerId: number | null;
    startX: number;
    startY: number;
    startAngle: number;
    didDrag: boolean;
    crossedMid: boolean;
  }>({
    active: false,
    axis: 'none',
    pointerId: null,
    startX: 0,
    startY: 0,
    startAngle: 0,
    didDrag: false,
    crossedMid: false,
  });

  useEffect(() => {
    const settleInterruptedDrag = () => {
      const st = dragRef.current;
      if (!st.active) return;
      st.active = false;
      st.pointerId = null;
      const targetSide: AnatomySide = angleRaw.get() >= 90 ? 'back' : 'front';
      angleRaw.set(targetSide === 'front' ? 0 : 180);
      setRenderedSide(targetSide);
    };
    window.addEventListener('blur', settleInterruptedDrag);
    document.addEventListener('visibilitychange', settleInterruptedDrag);
    return () => {
      window.removeEventListener('blur', settleInterruptedDrag);
      document.removeEventListener('visibilitychange', settleInterruptedDrag);
    };
  }, [angleRaw]);

  const flipSide = () => {
    const next: AnatomySide = renderedSide === 'front' ? 'back' : 'front';
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(6);
    }
    angleRaw.set(next === 'front' ? 0 : 180);
    if (reduced) {
      setRenderedSide(next);
    }
    onChangeSide(next);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const liveAngle = angle.get();
    dragRef.current = {
      active: true,
      axis: 'none',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startAngle: Number.isFinite(liveAngle) ? liveAngle : renderedSide === 'front' ? 0 : 180,
      didDrag: false,
      crossedMid: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active || st.pointerId !== e.pointerId || reduced) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (st.axis === 'none') {
      if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx)) {
        st.axis = 'vertical';
        st.active = false;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        st.axis = 'horizontal';
        st.didDrag = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    if (st.axis !== 'horizontal') return;
    const nextAngle = Math.max(0, Math.min(180, st.startAngle + dx * 0.92));
    angleRaw.set(nextAngle);

    const nextSide: AnatomySide = nextAngle >= 90 ? 'back' : 'front';
    if (nextSide !== renderedSide) {
      setRenderedSide(nextSide);
      if (!st.crossedMid) {
        st.crossedMid = true;
        haptic.medium();
      }
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active) return;
    st.active = false;
    if (st.pointerId !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(st.pointerId)) {
          e.currentTarget.releasePointerCapture(st.pointerId);
        }
      } catch {
        // ignore
      }
      st.pointerId = null;
    }
    if (st.axis !== 'horizontal') return;

    const currentAngle = angleRaw.get();
    const targetSide: AnatomySide = currentAngle >= 90 ? 'back' : 'front';
    angleRaw.set(targetSide === 'front' ? 0 : 180);
    setRenderedSide(targetSide);
    if (targetSide !== side) {
      onChangeSide(targetSide);
    }
  };

  const regions = renderedSide === 'front' ? FRONT_ANATOMY_REGIONS : BACK_ANATOMY_REGIONS;
  const activeRegion = regions.find((r) => r.id === selectedRegionId) ?? regions[0];
  const activeRecovery = recoveryMap[activeRegion.id as FatigueRegionId];
  const activeFreshness = Math.round(activeRecovery?.freshnessPct ?? 100);
  const activeState: 'fresh' | 'recovering' | 'fatigued' =
    activeFreshness >= 85 ? 'fresh' : activeFreshness >= 50 ? 'recovering' : 'fatigued';

  const workedCount = Object.values(recoveryMap).filter(
    (r) => (r?.stimulusSets ?? 0) > 0 && (r?.freshnessPct ?? 100) < 85,
  ).length;

  const maskStyle: React.CSSProperties | undefined = imgFailed
    ? undefined
    : {
        maskImage: `url(${artSrc})`,
        WebkitMaskImage: `url(${artSrc})`,
        maskSize: 'contain',
        WebkitMaskSize: 'contain',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
        maskMode: 'alpha',
      };

  const recoveringColor = mode === 'dark' ? '#D08452' : '#C97A4A';
  const fatiguedColor = mode === 'dark' ? '#D64C56' : '#B83B44';
  const recoveringBorder =
    mode === 'dark' ? 'rgba(208, 132, 82, 0.34)' : 'rgba(201, 122, 74, 0.34)';
  const blurFilterId = `haki-anat-feather-${uid}-${renderedSide}-${mode}`;
  const svgViewBox = imgFailed
    ? `0 0 ${ANATOMY_VIEWBOX_WIDTH} ${ANATOMY_VIEWBOX_HEIGHT}`
    : renderedSide === 'front'
      ? '20 13 200 456'
      : '22 14 196 476';

  /**
   * Calibrated 3-state optical fill parameters (Fresh >=85%, Recovering 50-84%, Fatigued <50%).
   * Fresh stays pure neutral sculpture (null) unless actively selected.
   */
  const getOpticalFillSpec = (
    freshnessPct: number,
  ): {
    readonly color: string;
    readonly pass1Opacity: number;
    readonly pass2Opacity: number;
  } | null => {
    if (freshnessPct >= 85) return null;
    if (freshnessPct >= 50) {
      if (mode === 'dark') {
        return {
          color: recoveringColor,
          pass1Opacity: 0.65,
          pass2Opacity: 0.22,
        };
      }
      const t = Math.max(0, Math.min(1, (84 - freshnessPct) / 34));
      return {
        color: recoveringColor,
        pass1Opacity: 0.28 + t * 0.14,
        pass2Opacity: 0,
      };
    }
    if (mode === 'dark') {
      return {
        color: fatiguedColor,
        pass1Opacity: 0.78,
        pass2Opacity: 0.30,
      };
    }
    const t = Math.max(0, Math.min(1, (50 - freshnessPct) / 50));
    return {
      color: fatiguedColor,
      pass1Opacity: 0.48 + t * 0.16,
      pass2Opacity: 0,
    };
  };

  return (
    <section
      className="rounded-[22px] border p-4 transition-colors"
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.hairline,
        boxShadow:
          mode === 'dark'
            ? 'inset 0 1px 0 rgba(255,255,255,0.065), 0 8px 24px rgba(0,0,0,0.34)'
            : '0 2px 12px rgba(20,21,24,0.05)',
      }}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2 mb-1">
        <div className="min-w-0">
          <h2
            className="font-display text-[19px] font-medium leading-tight"
            style={{ color: palette.inkPrimary }}
          >
            Muscle Recovery
          </h2>
          <p className="text-[12.5px] mt-0.5 leading-snug" style={{ color: palette.inkSecondary }}>
            {workedCount === 0
              ? 'All muscles fresh'
              : `${workedCount} ${workedCount === 1 ? 'muscle' : 'muscles'} recovering`}
          </p>
        </div>

        <button
          type="button"
          onClick={flipSide}
          aria-label={`Flip body to ${renderedSide === 'front' ? 'back' : 'front'} view`}
          className="shrink-0 min-h-[44px] min-w-[44px] px-3.5 rounded-full border text-[12px] font-medium flex items-center gap-1.5 transition-transform active:scale-[0.96] cursor-pointer"
          style={{
            backgroundColor: palette.surfaceElevated,
            borderColor: palette.hairlineStrong,
            color: palette.inkPrimary,
          }}
        >
          <RotateCw className="w-3.5 h-3.5" style={{ color: palette.inkSecondary }} strokeWidth={1.9} />
          <span>{renderedSide === 'front' ? 'Front' : 'Back'}</span>
        </button>
      </div>

      {/* Interactive 3D Drag Stage (Calibrated Silhouette Container) */}
      <div
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        className="relative flex items-center justify-center py-2 touch-pan-y select-none cursor-grab active:cursor-grabbing overflow-hidden rounded-[16px]"
        style={{ contain: 'layout paint' }}
      >
        {/* Subtle 3D Turn Specular Sheen */}
        {!reduced && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              opacity: turnSheenOpacity,
              background:
                mode === 'dark'
                  ? 'radial-gradient(ellipse at center, rgba(243,241,234,0.22) 0%, transparent 65%)'
                  : 'radial-gradient(ellipse at center, rgba(20,21,24,0.14) 0%, transparent 65%)',
            }}
          />
        )}

        <motion.div
          style={{
            scaleX: reduced ? 1 : figureScaleX,
            isolation: 'isolate',
            aspectRatio: renderedSide === 'front' ? '373 / 791' : '359 / 792',
          }}
          className="relative w-[186px] flex items-center justify-center"
        >
          {/* Sculptural Architectural Blueprint Trace (strictly while uncached plate decodes; 0ms when cached) */}
          {!plateReady && !imgFailed && (
            <ArchitecturalAnatomyTrace
              viewBox={svgViewBox}
              regions={regions}
              strokeColor={mode === 'dark' ? 'rgba(243,241,234,0.52)' : 'rgba(20,21,24,0.42)'}
              axisColor={mode === 'dark' ? 'rgba(243,241,234,0.14)' : 'rgba(20,21,24,0.12)'}
              reduced={reduced}
            />
          )}

          {/* Layer A: Real Locally Bundled Studio Anatomy PNG (Monochrome Sculptural Plate) */}
          {!imgFailed && (
            <img
              src={artSrc}
              alt={`${renderedSide} anatomical muscle diagram`}
              draggable={false}
              decoding="async"
              onLoad={() => {
                decodedPlateCache.add(artSrc);
                setPlateReady(true);
              }}
              onError={() => {
                setImgFailed(true);
                setPlateReady(true);
              }}
              className="pointer-events-none absolute inset-0 w-full h-full object-contain select-none"
              style={{
                opacity: plateReady ? 1 : 0,
                transform: plateReady || reduced ? 'scale(1)' : 'scale(0.985)',
                transition: reduced ? 'none' : 'opacity 260ms cubic-bezier(0.22,1,0.36,1), transform 260ms cubic-bezier(0.22,1,0.36,1)',
                filter:
                  mode === 'dark'
                    ? 'grayscale(1) contrast(1.08) brightness(0.95)'
                    : 'grayscale(1) contrast(1.02) brightness(1.16)',
              }}
            />
          )}

          {/* Layer B1: Primary Clinical Recovery Chromatic SVG (Skipped entirely when workedCount === 0 for 0% idle GPU filter cost) */}
          {workedCount > 0 && plateReady && (
            <svg
              aria-hidden="true"
              viewBox={svgViewBox}
              preserveAspectRatio={imgFailed ? 'xMidYMid meet' : 'none'}
              className="pointer-events-none absolute inset-0 z-10 w-full h-full select-none"
              style={{
                ...maskStyle,
                mixBlendMode: imgFailed ? 'normal' : mode === 'dark' ? 'color' : 'multiply',
              }}
            >
              <defs>
                <filter id={blurFilterId} x="-15%" y="-15%" width="130%" height="130%">
                  <feGaussianBlur stdDeviation="1.6" />
                </filter>
              </defs>

              {/* Softly feathered luminance-preserving fills inside the PNG silhouette mask */}
              <g filter={imgFailed ? undefined : `url(#${blurFilterId})`}>
                {regions.map((region) => {
                  const rec = recoveryMap[region.id as FatigueRegionId];
                  const freshness = rec?.freshnessPct ?? 100;
                  const spec = getOpticalFillSpec(freshness);
                  if (!spec) return null;

                  return (
                    <g key={`soft-${region.id}`}>
                      {region.paths.map((d, idx) => (
                        <path
                          key={`soft-${region.id}-p-${idx}`}
                          d={d}
                          fill={spec.color}
                          fillOpacity={spec.pass1Opacity}
                          stroke="none"
                          style={{ transition: 'fill-opacity 220ms ease, fill 220ms ease' }}
                        />
                      ))}
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          {/* Layer B2: Dark Carbon Soft-Light Relief Lift Layer (Pass 2 of optical stack; skipped when workedCount === 0) */}
          {workedCount > 0 && plateReady && !imgFailed && mode === 'dark' && (
            <svg
              aria-hidden="true"
              viewBox={svgViewBox}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-10 w-full h-full select-none"
              style={{
                ...maskStyle,
                mixBlendMode: 'soft-light',
              }}
            >
              <defs>
                <filter id={`${blurFilterId}-lift`} x="-15%" y="-15%" width="130%" height="130%">
                  <feGaussianBlur stdDeviation="1.6" />
                </filter>
              </defs>
              <g filter={`url(#${blurFilterId}-lift)`}>
                {regions.map((region) => {
                  const rec = recoveryMap[region.id as FatigueRegionId];
                  const freshness = rec?.freshnessPct ?? 100;
                  const spec = getOpticalFillSpec(freshness);
                  if (!spec || spec.pass2Opacity <= 0) return null;

                  return (
                    <g key={`lift-${region.id}`}>
                      {region.paths.map((d, idx) => (
                        <path
                          key={`lift-${region.id}-p-${idx}`}
                          d={d}
                          fill={spec.color}
                          fillOpacity={spec.pass2Opacity}
                          stroke="none"
                        />
                      ))}
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          {/* Layer B3: Interactive Hit Layer + Crisp 1.1px Hairline Rim ONLY on Selected Muscle */}
          <svg
            viewBox={svgViewBox}
            preserveAspectRatio={imgFailed ? 'xMidYMid meet' : 'none'}
            className="relative z-20 w-full h-full select-none"
            style={maskStyle}
            role="img"
            aria-label={`${renderedSide} interactive muscle selector`}
          >
            {regions.map((region) => {
              const rec = recoveryMap[region.id as FatigueRegionId];
              const freshness = rec?.freshnessPct ?? 100;
              const isSelected = region.id === activeRegion.id;
              const spec = getOpticalFillSpec(freshness);
              const isWorked = spec !== null;

              const selectedRimColor =
                mode === 'dark' ? 'rgba(243,241,234,0.65)' : 'rgba(20,21,24,0.55)';

              return (
                <g
                  key={region.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${region.label}: ${Math.round(freshness)}% fresh`}
                  onClick={(e) => {
                    if (dragRef.current.didDrag) {
                      e.stopPropagation();
                      return;
                    }
                    haptic.tick();
                    onSelectRegion(region);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      haptic.tick();
                      onSelectRegion(region);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  {region.paths.map((d, idx) => (
                    <path
                      key={`${region.id}-hit-${idx}`}
                      d={d}
                      fill={
                        imgFailed
                          ? isWorked
                            ? spec.color
                            : palette.anatomyNeutral
                          : isSelected && !isWorked
                            ? palette.sage
                            : 'rgba(0,0,0,0.001)'
                      }
                      fillOpacity={
                        imgFailed
                          ? isWorked
                            ? 0.55
                            : 0.85
                          : isSelected && !isWorked
                            ? 0.18
                            : 1
                      }
                      stroke={isSelected ? selectedRimColor : imgFailed ? palette.anatomyRim : 'none'}
                      strokeWidth={isSelected ? 1.1 : imgFailed ? 0.8 : 0}
                      vectorEffect="non-scaling-stroke"
                      style={{ transition: 'stroke-opacity 160ms ease, fill-opacity 160ms ease, fill 160ms ease' }}
                    />
                  ))}
                </g>
              );
            })}
          </svg>
        </motion.div>
      </div>

      {/* Ultra-Clean 3-Dot Architectural Legend + Turn Hint */}
      <div
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-1 py-1.5 text-[11px] min-[360px]:text-[11.5px]"
        style={{ color: palette.inkTertiary }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="w-2.5 h-2.5 rounded-full border shrink-0"
              style={{
                backgroundColor: palette.anatomyNeutral,
                borderColor: palette.anatomyRim,
              }}
            />
            Fresh
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: recoveringColor }}
            />
            Recovering
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: fatiguedColor }}
            />
            Fatigued
          </span>
        </div>
        <span className="whitespace-nowrap" style={{ color: palette.inkMuted }}>
          Drag to turn
        </span>
      </div>

      {/* Selected Muscle Callout Row */}
      <motion.button
        key={activeRegion.id}
        type="button"
        initial={reduced ? false : { opacity: 0.82, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SPRING.callout}
        onClick={() => {
          haptic.tick();
          onInspectRegion(activeRegion);
        }}
        className="mt-1.5 w-full min-w-0 min-h-[54px] rounded-[15px] border px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-transform active:scale-[0.985] cursor-pointer"
        style={{
          backgroundColor: palette.well,
          borderColor:
            activeState === 'fatigued'
              ? palette.dangerBorder
              : activeState === 'recovering'
                ? recoveringBorder
                : palette.wellBorder,
        }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 min-w-0">
            <span
              className="text-[14px] font-semibold leading-tight break-words line-clamp-2"
              style={{ color: palette.inkPrimary }}
            >
              {activeRegion.label}
            </span>
            <span style={{ color: palette.inkMuted }}>·</span>
            <span
              className="text-[12px] font-medium shrink-0"
              style={{
                color:
                  activeState === 'fatigued'
                    ? fatiguedColor
                    : activeState === 'recovering'
                      ? recoveringColor
                      : palette.sage,
              }}
            >
              {activeState === 'fatigued'
                ? 'Fatigued'
                : activeState === 'recovering'
                  ? 'Recovering'
                  : 'Fresh'}
            </span>
          </div>
          <p className="text-[12px] mt-0.5 leading-snug break-words" style={{ color: palette.inkTertiary }}>
            {activeRecovery && activeRecovery.hoursRemaining > 0
              ? `Ready in ~${Math.ceil(activeRecovery.hoursRemaining)}h · View exercises`
              : 'Ready to train · View exercises'}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span
            className="font-mono-num text-[14px] font-semibold"
            style={{
              color:
                activeState === 'fatigued'
                  ? fatiguedColor
                  : activeState === 'recovering'
                    ? recoveringColor
                    : palette.inkPrimary,
            }}
          >
            {activeFreshness}%
          </span>
          <ChevronRight className="w-4 h-4" style={{ color: palette.inkMuted }} />
        </div>
      </motion.button>
    </section>
  );
}
