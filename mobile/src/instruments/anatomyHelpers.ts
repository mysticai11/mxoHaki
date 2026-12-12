/**
 * HAKI Native Sculpted Anatomy Stage — Pure 3-State Style, Aspect-Fit & Hit-Test Helpers
 *
 * 100% Pure TypeScript (zero React Native / Skia / Expo / DOM imports) so both
 * `SculptedAnatomyStage.tsx` and the Node Phase 4 verification suite share the
 * exact same 3-state color rules and touch-to-viewBox geometry.
 *
 * Strict Zero-Paint Fresh Policy & Luminance-Preserving Color Blend:
 * - Fresh (`>= 85%` OR `0` stimulus sets) -> `fillColor: null` (100% untouched studio PNG; ZERO green paint).
 * - Recovering (`50%–84%`) -> warm terracotta (`#D87E45` Light / `#D48754` Dark) via `color` blend + whisper `softLight`.
 * - Fatigued (`< 50%`) -> architectural crimson (`#D64550` Light / `#DE505B` Dark) via `color` blend + whisper `softLight`.
 * - Tight `0.95–1.05` feathering keeps every anatomical muscle belly crisp (never muddy shadows).
 */

import type { RegionRecoveryState } from '../domain/fatigue';
import {
  BACK_ANATOMY_REGIONS,
  FRONT_ANATOMY_REGIONS,
  LATERAL_LEFT_ANATOMY_REGIONS,
  LATERAL_RIGHT_ANATOMY_REGIONS,
  hitTestAnatomyQuadrant,
  hitTestAnatomyRegion,
  type AnatomyQuadrant,
  type AnatomyRegionId,
  type AnatomyRegionSpec,
  type AnatomySide,
  type LateralAnatomyRegionSpec,
} from '../graphics/anatomy/anatomyVectors';

export type AnatomyThemeMode = 'dark' | 'light';
export type AnatomyRecoveryTier = 'fresh' | 'recovering' | 'fatigued';
export type AnatomyBlendMode = 'color' | 'softLight';

export interface AnatomyMuscleVisualStyle {
  readonly tier: AnatomyRecoveryTier;
  /** Strictly `null` for Fresh (`>= 85%` or `0` sets logged) — zero green paint! */
  readonly fillColor: string | null;
  readonly primaryBlendMode: AnatomyBlendMode | null;
  readonly primaryOpacity: number;
  readonly secondaryBlendMode: AnatomyBlendMode | null;
  readonly secondaryOpacity: number;
  readonly featherRadius: number;
  /** Strictly `null` when unselected; crisp `1.1dp` hairline perimeter strictly when selected. */
  readonly strokeColor: string | null;
  readonly strokeWidth: number;
  /** Whisper-subtle sage rim tint ONLY when an actively tapped/selected muscle is Fresh. */
  readonly selectedFreshRimFill: string | null;
  readonly selectedFreshRimOpacity: number;
}

export const ANATOMY_FRESH_THRESHOLD = 85;
export const ANATOMY_RECOVERING_THRESHOLD = 50;

export const ANATOMY_STUDIO_ASPECT: Readonly<Record<AnatomySide, number>> = {
  front: 373 / 791,
  back: 359 / 792,
};

/**
 * Calibrated viewBox alignment mapping the `240 × 460` normalized anatomy vector
 * atlas directly onto the studio sculpture PNG silhouettes (`front` & `back`).
 */
export const ANATOMY_CALIBRATED_VIEWBOX: Readonly<
  Record<AnatomySide, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>
> = {
  front: { x: 20, y: 13, w: 200, h: 456 },
  back: { x: 22, y: 14, w: 196, h: 476 },
};

export const ANATOMY_QUADRANT_ASPECT: Readonly<Record<AnatomyQuadrant, number>> = {
  front: 373 / 791,
  right: 373 / 791,
  back: 359 / 792,
  left: 373 / 791,
};

export const ANATOMY_QUADRANT_VIEWBOX: Readonly<
  Record<AnatomyQuadrant, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>
> = {
  front: { x: 20, y: 13, w: 200, h: 456 },
  right: { x: 20, y: 13, w: 200, h: 456 },
  back: { x: 22, y: 14, w: 196, h: 476 },
  left: { x: 20, y: 13, w: 200, h: 456 },
};

export const ANATOMY_QUADRANT_LABELS: Readonly<Record<AnatomyQuadrant, string>> = {
  front: 'Front',
  right: 'Right',
  back: 'Back',
  left: 'Left',
};

/**
 * Normalizes any continuous 360° turntable angle into `[0, 360)`.
 */
export function normalizeAnatomyAngle(deg: number): number {
  'worklet';
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/**
 * Resolves the active anatomical viewing quadrant for any continuous turntable angle:
 * - `315°..45°` -> `front` (0°)
 * - `45°..135°` -> `right` (90°)
 * - `135°..225°` -> `back` (180°)
 * - `225°..315°` -> `left` (270°)
 */
export function resolveAnatomyQuadrant(deg: number): AnatomyQuadrant {
  'worklet';
  const norm = normalizeAnatomyAngle(deg);
  if (norm >= 45 && norm < 135) return 'right';
  if (norm >= 135 && norm < 225) return 'back';
  if (norm >= 225 && norm < 315) return 'left';
  return 'front';
}

/**
 * Snaps a continuous projected turntable angle to the nearest 90° cardinal face
 * without wrapping backwards across the 0°/360° boundary.
 */
export function snapAnatomyAngleToQuadrant(deg: number): number {
  'worklet';
  if (!Number.isFinite(deg)) return 0;
  return Math.round(deg / 90) * 90;
}

export function getRegionsForSide(side: AnatomySide): readonly AnatomyRegionSpec[] {
  return side === 'front' ? FRONT_ANATOMY_REGIONS : BACK_ANATOMY_REGIONS;
}

export type AnyAnatomyRegionSpec = AnatomyRegionSpec | LateralAnatomyRegionSpec;

export function getRegionsForQuadrant(quadrant: AnatomyQuadrant): readonly AnyAnatomyRegionSpec[] {
  switch (quadrant) {
    case 'front':
      return FRONT_ANATOMY_REGIONS;
    case 'back':
      return BACK_ANATOMY_REGIONS;
    case 'right':
      return LATERAL_RIGHT_ANATOMY_REGIONS;
    case 'left':
      return LATERAL_LEFT_ANATOMY_REGIONS;
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Resolves exact 3-state Skia compositing parameters for an anatomical region:
 * - Fresh (`>= 85%` or `stimulusSets === 0`): ZERO colored fill (`fillColor: null`).
 * - Recovering (`50%–84%`): warm terracotta (`#D87E45` Light / `#D48754` Dark) via `color` + whisper `softLight`.
 * - Fatigued (`< 50%`): architectural crimson (`#D64550` Light / `#DE505B` Dark) via `color` + whisper `softLight`.
 * - Selected Focus: `1.1dp` crisp hairline perimeter strictly on the tapped muscle (+ whisper-subtle sage rim tint only if Fresh).
 */
export function resolveAnatomyMuscleStyle(
  recoveryPct: number,
  theme: AnatomyThemeMode,
  isSelected: boolean,
  stimulusSets?: number
): AnatomyMuscleVisualStyle {
  const safePct = Number.isFinite(recoveryPct) ? Math.max(0, Math.min(100, recoveryPct)) : 100;
  const hasZeroWork = typeof stimulusSets === 'number' && stimulusSets <= 0;

  if (hasZeroWork || safePct >= ANATOMY_FRESH_THRESHOLD) {
    return {
      tier: 'fresh',
      fillColor: null,
      primaryBlendMode: null,
      primaryOpacity: 0,
      secondaryBlendMode: null,
      secondaryOpacity: 0,
      featherRadius: 0,
      strokeColor: isSelected ? (theme === 'dark' ? '#E8E6E1' : '#2C2B28') : null,
      strokeWidth: isSelected ? 1.1 : 0,
      selectedFreshRimFill: isSelected ? (theme === 'dark' ? '#6BBF94' : '#3F8A66') : null,
      selectedFreshRimOpacity: isSelected ? (theme === 'dark' ? 0.14 : 0.12) : 0,
    };
  }

  if (safePct >= ANATOMY_RECOVERING_THRESHOLD) {
    // 50%..84% Recovering — luminance-preserving terracotta wash (zero muddy darkening)
    const severity = clamp01((ANATOMY_FRESH_THRESHOLD - safePct) / 35);
    if (theme === 'light') {
      return {
        tier: 'recovering',
        fillColor: '#D87E45',
        primaryBlendMode: 'color',
        primaryOpacity: Math.round((0.55 + severity * 0.17) * 1000) / 1000,
        secondaryBlendMode: 'softLight',
        secondaryOpacity: Math.round((0.10 + severity * 0.04) * 1000) / 1000,
        featherRadius: 1.0,
        strokeColor: isSelected ? '#9E5326' : null,
        strokeWidth: isSelected ? 1.1 : 0,
        selectedFreshRimFill: null,
        selectedFreshRimOpacity: 0,
      };
    }

    // Dark Carbon — luminance-preserving color wash keeping every studio striation crisp
    return {
      tier: 'recovering',
      fillColor: '#D48754',
      primaryBlendMode: 'color',
      primaryOpacity: Math.round((0.62 + severity * 0.16) * 1000) / 1000,
      secondaryBlendMode: 'softLight',
      secondaryOpacity: Math.round((0.12 + severity * 0.04) * 1000) / 1000,
      featherRadius: 1.05,
      strokeColor: isSelected ? '#F0B28B' : null,
      strokeWidth: isSelected ? 1.1 : 0,
      selectedFreshRimFill: null,
      selectedFreshRimOpacity: 0,
    };
  }

  // < 50% Fatigued — architectural crimson wash preserving studio shading
  const severity = clamp01((ANATOMY_RECOVERING_THRESHOLD - safePct) / 50);
  if (theme === 'light') {
    return {
      tier: 'fatigued',
      fillColor: '#D64550',
      primaryBlendMode: 'color',
      primaryOpacity: Math.round((0.72 + severity * 0.16) * 1000) / 1000,
      secondaryBlendMode: 'softLight',
      secondaryOpacity: Math.round((0.11 + severity * 0.03) * 1000) / 1000,
      featherRadius: 0.95,
      strokeColor: isSelected ? '#8F232C' : null,
      strokeWidth: isSelected ? 1.1 : 0,
      selectedFreshRimFill: null,
      selectedFreshRimOpacity: 0,
    };
  }

  // Dark Carbon — architectural crimson color blend preserving muscle fiber highlights
  return {
    tier: 'fatigued',
    fillColor: '#DE505B',
    primaryBlendMode: 'color',
    primaryOpacity: Math.round((0.76 + severity * 0.14) * 1000) / 1000,
    secondaryBlendMode: 'softLight',
    secondaryOpacity: Math.round((0.14 + severity * 0.04) * 1000) / 1000,
    featherRadius: 1.0,
    strokeColor: isSelected ? '#F38B93' : null,
    strokeWidth: isSelected ? 1.1 : 0,
    selectedFreshRimFill: null,
    selectedFreshRimOpacity: 0,
  };
}

export interface AspectFitRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Computes exact centered aspect-fit rectangle for the front/back studio PNG
 * inside the Skia stage canvas.
 */
export function computeAnatomyAspectFitRect(
  stageWidth: number,
  stageHeight: number,
  side: AnatomySide,
  verticalPadding: number = 6
): AspectFitRect {
  const safeW = Math.max(1, Number.isFinite(stageWidth) ? stageWidth : 1);
  const safeH = Math.max(1, Number.isFinite(stageHeight) ? stageHeight : 1);
  const innerH = Math.max(1, safeH - verticalPadding * 2);
  const aspect = ANATOMY_STUDIO_ASPECT[side];

  let height = innerH;
  let width = height * aspect;

  if (width > safeW - 12) {
    width = Math.max(1, safeW - 12);
    height = width / aspect;
  }

  return {
    x: Math.round(((safeW - width) / 2) * 100) / 100,
    y: Math.round(((safeH - height) / 2) * 100) / 100,
    width: Math.round(width * 100) / 100,
    height: Math.round(height * 100) / 100,
  };
}

export interface AnatomyPathTransform {
  readonly translateX: number;
  readonly translateY: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/**
 * Computes the exact affine transform mapping `240 × 460` normalized anatomy
 * vector coordinates directly onto `imageRect` (aligned with `ANATOMY_CALIBRATED_VIEWBOX`).
 */
export function computeAnatomyPathTransform(
  imageRect: AspectFitRect,
  side: AnatomySide
): AnatomyPathTransform {
  const vb = ANATOMY_CALIBRATED_VIEWBOX[side];
  const scaleX = imageRect.width / vb.w;
  const scaleY = imageRect.height / vb.h;
  const translateX = imageRect.x - vb.x * scaleX;
  const translateY = imageRect.y - vb.y * scaleY;
  return { translateX, translateY, scaleX, scaleY };
}

export interface ProjectedAnatomyPoint {
  readonly nx: number;
  readonly ny: number;
  readonly insideImage: boolean;
}

/**
 * Projects a touch `(touchX, touchY)` in Skia canvas coordinates directly into
 * normalized `240 × 460` anatomy path coordinates.
 */
export function projectTouchToAnatomyViewBox(
  touchX: number,
  touchY: number,
  imageRect: AspectFitRect,
  side: AnatomySide
): ProjectedAnatomyPoint {
  const vb = ANATOMY_CALIBRATED_VIEWBOX[side];
  const insideImage =
    touchX >= imageRect.x - 10 &&
    touchX <= imageRect.x + imageRect.width + 10 &&
    touchY >= imageRect.y - 10 &&
    touchY <= imageRect.y + imageRect.height + 10;

  const u = (touchX - imageRect.x) / Math.max(1, imageRect.width);
  const v = (touchY - imageRect.y) / Math.max(1, imageRect.height);

  return {
    nx: Math.round((vb.x + u * vb.w) * 100) / 100,
    ny: Math.round((vb.y + v * vb.h) * 100) / 100,
    insideImage,
  };
}

/**
 * Pure bounding-box + proximity hit-test helper (used as deterministic fallback
 * when a tap lands on the border of a slender muscle such as forearms or calves,
 * and directly testable in Node without Skia native runtime).
 */
export function resolveAnatomyHitFallback(
  nx: number,
  ny: number,
  side: AnatomySide
): AnatomyRegionId | null {
  return hitTestAnatomyRegion(side, nx, ny, 10);
}

export function resolveAnatomyQuadrantHitFallback(
  nx: number,
  ny: number,
  quadrant: AnatomyQuadrant
): AnatomyRegionId | null {
  return hitTestAnatomyQuadrant(quadrant, nx, ny, 12);
}

export function computeAnatomyQuadrantRect(
  stageWidth: number,
  stageHeight: number,
  quadrant: AnatomyQuadrant,
  verticalPadding: number = 6
): AspectFitRect {
  const safeW = Math.max(1, Number.isFinite(stageWidth) ? stageWidth : 1);
  const safeH = Math.max(1, Number.isFinite(stageHeight) ? stageHeight : 1);
  const innerH = Math.max(1, safeH - verticalPadding * 2);
  const aspect = ANATOMY_QUADRANT_ASPECT[quadrant];

  let height = innerH;
  let width = height * aspect;
  if (width > safeW - 12) {
    width = Math.max(1, safeW - 12);
    height = width / aspect;
  }

  return {
    x: Math.round(((safeW - width) / 2) * 100) / 100,
    y: Math.round(((safeH - height) / 2) * 100) / 100,
    width: Math.round(width * 100) / 100,
    height: Math.round(height * 100) / 100,
  };
}

export function computeAnatomyQuadrantTransform(
  imageRect: AspectFitRect,
  quadrant: AnatomyQuadrant
): AnatomyPathTransform {
  const vb = ANATOMY_QUADRANT_VIEWBOX[quadrant];
  const scaleX = imageRect.width / vb.w;
  const scaleY = imageRect.height / vb.h;
  const translateX = imageRect.x - vb.x * scaleX;
  const translateY = imageRect.y - vb.y * scaleY;
  return { translateX, translateY, scaleX, scaleY };
}

export function projectTouchToAnatomyQuadrant(
  touchX: number,
  touchY: number,
  imageRect: AspectFitRect,
  quadrant: AnatomyQuadrant
): ProjectedAnatomyPoint {
  const vb = ANATOMY_QUADRANT_VIEWBOX[quadrant];
  const insideImage =
    touchX >= imageRect.x - 10 &&
    touchX <= imageRect.x + imageRect.width + 10 &&
    touchY >= imageRect.y - 10 &&
    touchY <= imageRect.y + imageRect.height + 10;

  const u = (touchX - imageRect.x) / Math.max(1, imageRect.width);
  const v = (touchY - imageRect.y) / Math.max(1, imageRect.height);

  return {
    nx: Math.round((vb.x + u * vb.w) * 100) / 100,
    ny: Math.round((vb.y + v * vb.h) * 100) / 100,
    insideImage,
  };
}

export interface MuscleInspectorCopy {
  readonly primaryLine: string;
  readonly secondaryLine: string;
  readonly tier: AnatomyRecoveryTier | null;
}

/**
 * Clean 2-line plain-English inspector copy displayed beneath the studio anatomy figure.
 */
export function formatMuscleInspectorCopy(
  regionLabel: string | null,
  recovery: RegionRecoveryState | null
): MuscleInspectorCopy {
  if (!regionLabel || !recovery) {
    return {
      primaryLine: 'Tap any muscle to inspect',
      secondaryLine: 'Drag horizontally or tap 180° to view Front and Back',
      tier: null,
    };
  }

  const pct = Math.round(Math.max(0, Math.min(100, recovery.freshnessPct)));
  const isFresh = recovery.stimulusSets <= 0 || pct >= ANATOMY_FRESH_THRESHOLD;

  if (isFresh) {
    return {
      primaryLine: `${regionLabel} · Fresh (${pct}%)`,
      secondaryLine:
        recovery.stimulusSets > 0
          ? `${recovery.stimulusSets} recent sets · Fully recovered`
          : 'No recent fatigue · Ready to train',
      tier: 'fresh',
    };
  }

  if (pct >= ANATOMY_RECOVERING_THRESHOLD) {
    const horizon =
      recovery.hoursRemaining > 0 ? `~${recovery.hoursRemaining}h to fresh` : 'Nearly fresh';
    return {
      primaryLine: `${regionLabel} · Recovering (${pct}%)`,
      secondaryLine: `${recovery.stimulusSets} sets logged · ${horizon}`,
      tier: 'recovering',
    };
  }

  const horizon =
    recovery.hoursRemaining > 0 ? `~${recovery.hoursRemaining}h to fresh` : 'Active recovery';
  return {
    primaryLine: `${regionLabel} · Fatigued (${pct}%)`,
    secondaryLine: `${recovery.stimulusSets} sets logged · ${horizon}`,
    tier: 'fatigued',
  };
}
