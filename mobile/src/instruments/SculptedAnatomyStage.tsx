/**
 * HAKI Native Sculpted Anatomy Stage — 3-State Skia Alpha-Masked Studio Figure
 *
 * Renders HAKI's bundled studio anatomy sculpture PNGs (`front`/`back` × `dark`/`light`)
 * with `@shopify/react-native-skia 2.14.0`:
 * - Strict Zero-Paint Fresh Policy (`>= 85%` or `0` sets logged -> untouched studio PNG).
 * - Proper GPU layer compositing: draws base studio `<Image>` first, then composites
 *   feathered muscle washes through outer `<Group layer={<Paint blendMode="..." />}>`
 *   wrapping `<Mask mode="alpha" mask={<Image ... />}>` so every tint clips strictly
 *   inside the PNG silhouette AND genuinely blends onto underlying muscle striations
 *   (`color` + whisper `softLight` in both Daylight Paper and Dark Carbon — zero `multiply` muddiness).
 * - Preloads BOTH Front & Back PNGs simultaneously via `useImage` for 0ms flip flash,
 *   showing a calm hairline anatomical trace only while initial uncached PNG decodes.
 * - Scroll-safe horizontal pan (`activeOffsetX([-10, 10]).failOffsetY([-12, 12])`)
 *   for inertial `0° ↔ 180°` flip + exact `SkPath.contains(nx, ny)` tap hit-testing.
 * - Zero-collision layout: `Front` / `Back` left + `↻ 180°` button top-right header,
 *   centered 3-dot legend below figure, and clean 2-line muscle inspection bar below.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageRequireSource,
  type LayoutChangeEvent,
} from 'react-native';
import {
  BlurMask,
  Canvas,
  ColorMatrix,
  Group,
  Image as SkiaImage,
  Mask,
  Paint,
  Path as SkiaPath,
  Skia,
  useImage,
  vec,
  type SkPath,
} from '@shopify/react-native-skia';
import { ChevronRight, RotateCw } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  ReduceMotion,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
  withSpring,
  type WithSpringConfig,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { FatigueRegionId, RegionRecoveryState } from '../domain/fatigue';
import {
  type AnatomyRegionId,
  type AnatomyRegionSpec,
  type AnatomySide,
} from '../graphics/anatomy/anatomyVectors';
import { RecessedWell, TactileButton, TactilePressable } from '../kit';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../theme';
import {
  computeAnatomyAspectFitRect,
  computeAnatomyPathTransform,
  formatMuscleInspectorCopy,
  getRegionsForSide,
  projectTouchToAnatomyViewBox,
  resolveAnatomyHitFallback,
  resolveAnatomyMuscleStyle,
  type AnatomyMuscleVisualStyle,
} from './anatomyHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * Static Bundled Studio Anatomy PNG Plates (Preloaded for 0ms Flip Flash)
 * ─────────────────────────────────────────────────────────────────────────── */

/* eslint-disable @typescript-eslint/no-require-imports */
const FRONT_DARK_PNG: ImageRequireSource = require('../assets/anatomy/front_dark.png');
const BACK_DARK_PNG: ImageRequireSource = require('../assets/anatomy/back_dark.png');
const FRONT_LIGHT_PNG: ImageRequireSource = require('../assets/anatomy/front_light.png');
const BACK_LIGHT_PNG: ImageRequireSource = require('../assets/anatomy/back_light.png');
/* eslint-enable @typescript-eslint/no-require-imports */

// Critically damped flip spring (zeta = damping / (2 * sqrt(stiffness * mass)) ≈ 1.01)
const FLIP_SPRING: WithSpringConfig = {
  stiffness: 260,
  damping: 31,
  mass: 0.9,
  reduceMotion: ReduceMotion.System,
};

/**
 * Pure Rec.601 luminance desaturation matrix applied strictly to the base studio
 * `<SkiaImage>` so baked-in PNG red/green casts are stripped before live fatigue
 * `<Group layer={<Paint blendMode="color" />}>` composites over it.
 */
const MONOCHROME_SCULPTURE_MATRIX: number[] = [
  0.299, 0.587, 0.114, 0, 0,
  0.299, 0.587, 0.114, 0, 0,
  0.299, 0.587, 0.114, 0, 0,
  0, 0, 0, 1, 0,
];

/* ───────────────────────────────────────────────────────────────────────────
 * Memoized Compiled SkPath Atlas (Zero Per-Frame SVG String Parsing)
 * ─────────────────────────────────────────────────────────────────────────── */

interface CompiledRegionPaths {
  readonly region: AnatomyRegionSpec;
  readonly mainPaths: readonly SkPath[];
  readonly detailPaths: readonly SkPath[];
  /** Union bounding box in anatomy viewBox space for accessible screen-reader overlay buttons (UX-007). */
  readonly viewBoxBounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
}

let cachedCompiledAtlas: Readonly<Record<AnatomySide, readonly CompiledRegionPaths[]>> | null = null;

function compileRegionsForView(view: AnatomySide): readonly CompiledRegionPaths[] {
  const specs = getRegionsForSide(view);
  return specs.map((region) => {
    const mainPaths: SkPath[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const d of region.paths) {
      const parsed = Skia.Path.MakeFromSVGString(d);
      if (parsed) {
        mainPaths.push(parsed);
        const b = parsed.getBounds();
        if (Number.isFinite(b.x) && Number.isFinite(b.y) && b.width > 0 && b.height > 0) {
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          maxX = Math.max(maxX, b.x + b.width);
          maxY = Math.max(maxY, b.y + b.height);
        }
      }
    }
    const detailPaths: SkPath[] = [];
    if (region.detailPaths) {
      for (const d of region.detailPaths) {
        const parsed = Skia.Path.MakeFromSVGString(d);
        if (parsed) detailPaths.push(parsed);
      }
    }
    const viewBoxBounds =
      Number.isFinite(minX) && maxX > minX && maxY > minY
        ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
        : null;
    return { region, mainPaths, detailPaths, viewBoxBounds };
  });
}

function getCompiledAnatomyAtlas(): Readonly<Record<AnatomySide, readonly CompiledRegionPaths[]>> {
  if (!cachedCompiledAtlas) {
    cachedCompiledAtlas = {
      front: compileRegionsForView('front'),
      back: compileRegionsForView('back'),
    };
  }
  return cachedCompiledAtlas;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Public Props
 * ─────────────────────────────────────────────────────────────────────────── */

export interface SculptedAnatomyStageProps {
  /** 14-region recovery state map from `computeAnatomy14Recovery()`. */
  readonly recoveryMap: Readonly<Partial<Record<FatigueRegionId, RegionRecoveryState>>>;
  /** Currently inspected/selected muscle region (controlled). */
  readonly selectedMuscle?: AnatomyRegionId | null;
  /** Fires on tap with the tapped `AnatomyRegionId` (or `null` when cleared). */
  readonly onSelectMuscle?: (muscleId: AnatomyRegionId | null) => void;
  /** Optional callback to open full muscle detail sheet from the selected muscle inspector bar. */
  readonly onInspectMuscle?: (muscleId: AnatomyRegionId) => void;
  /** Hide the bottom inspector well when tapping any muscle directly opens `MuscleDetailSheet`. */
  readonly hideInspectorBar?: boolean;
  /** Initial viewing side (`front` default). */
  readonly initialSide?: AnatomySide;
  /** Optional stage canvas height in dp (default `308`). */
  readonly stageHeight?: number;
  /** Optional subtitle right under Front / Back header (default `Drag to flip`). */
  readonly subtitle?: string;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Component
 * ─────────────────────────────────────────────────────────────────────────── */

export const SculptedAnatomyStage = React.memo(function SculptedAnatomyStage({
  recoveryMap,
  selectedMuscle = null,
  onSelectMuscle,
  onInspectMuscle,
  hideInspectorBar = false,
  initialSide = 'front',
  stageHeight = 308,
  subtitle = 'Drag to flip',
}: SculptedAnatomyStageProps): React.ReactElement {
  const { palette, isDark } = useTheme();
  const themeMode = isDark ? 'dark' : 'light';

  // Preload ALL 4 studio anatomy PNG plates unconditionally (0ms flip & 0ms theme-toggle flash)
  const frontDarkImage = useImage(FRONT_DARK_PNG);
  const backDarkImage = useImage(BACK_DARK_PNG);
  const frontLightImage = useImage(FRONT_LIGHT_PNG);
  const backLightImage = useImage(BACK_LIGHT_PNG);

  const frontImage = isDark ? frontDarkImage : frontLightImage;
  const backImage = isDark ? backDarkImage : backLightImage;

  const [visibleSide, setVisibleSide] = useState<AnatomySide>(initialSide);
  const [stageWidth, setStageWidth] = useState<number>(0);

  // Inertial flip angle (0 = Front, 180 = Back)
  const flipDeg = useSharedValue<number>(initialSide === 'back' ? 180 : 0);
  const dragStartDeg = useSharedValue<number>(initialSide === 'back' ? 180 : 0);

  const compiledAtlas = useMemo(() => getCompiledAnatomyAtlas(), []);
  const activeCompiledRegions = compiledAtlas[visibleSide];
  const activeImage = visibleSide === 'front' ? frontImage : backImage;

  const imageRect = useMemo(
    () => computeAnatomyAspectFitRect(stageWidth, stageHeight, visibleSide, 6),
    [stageWidth, stageHeight, visibleSide]
  );

  const pathTransform = useMemo(
    () => computeAnatomyPathTransform(imageRect, visibleSide),
    [imageRect, visibleSide]
  );

  const skiaGroupTransform = useMemo(
    () => [
      { translateX: pathTransform.translateX },
      { translateY: pathTransform.translateY },
      { scaleX: pathTransform.scaleX },
      { scaleY: pathTransform.scaleY },
    ],
    [pathTransform]
  );

  const avgScale = useMemo(
    () => Math.max(0.25, (pathTransform.scaleX + pathTransform.scaleY) / 2),
    [pathTransform.scaleX, pathTransform.scaleY]
  );

  // Swap visible face cleanly at 90° edge-on crossing (zero horizontal mirroring)
  useAnimatedReaction(
    () => (flipDeg.value >= 90 ? 'back' : 'front') as AnatomySide,
    (nextSide, prevSide) => {
      if (nextSide !== prevSide) {
        scheduleOnRN(setVisibleSide, nextSide);
      }
    }
  );

  const notifyFlipHaptic = useCallback(() => {
    tactile.glide(true);
  }, []);

  const handleToggleFlip = useCallback(() => {
    const nextSide: AnatomySide = flipDeg.value >= 90 ? 'front' : 'back';
    tactile.glide(nextSide === 'back');
    flipDeg.value = withSpring(nextSide === 'back' ? 180 : 0, FLIP_SPRING);
  }, [flipDeg]);

  // Ref-stabilize tap handler deps so RNGH Gesture.Exclusive NEVER tears down mid-drag at 90° swap
  const tapStateRef = useRef({
    imageRect,
    visibleSide,
    activeCompiledRegions,
    selectedMuscle,
    onSelectMuscle,
    hideInspectorBar,
  });
  tapStateRef.current = {
    imageRect,
    visibleSide,
    activeCompiledRegions,
    selectedMuscle,
    onSelectMuscle,
    hideInspectorBar,
  };

  const handleCanvasTap = useCallback((touchX: number, touchY: number) => {
    const {
      imageRect: curRect,
      visibleSide: curSide,
      activeCompiledRegions: curRegions,
      selectedMuscle: curSelected,
      onSelectMuscle: curOnSelect,
      hideInspectorBar: curHideInspector,
    } = tapStateRef.current;

    const projected = projectTouchToAnatomyViewBox(touchX, touchY, curRect, curSide);
    if (!projected.insideImage) {
      if (curSelected !== null) {
        tactile.navTap();
        curOnSelect?.(null);
      }
      return;
    }

    // 1. Exact Skia SkPath.contains(nx, ny) hit-test on visible face
    let matchedId: AnatomyRegionId | null = null;
    for (const entry of curRegions) {
      for (const p of entry.mainPaths) {
        if (p.contains(projected.nx, projected.ny)) {
          matchedId = entry.region.id;
          break;
        }
      }
      if (matchedId) break;
    }

    // 2. Tolerance fallback for slender muscles (forearms, calves)
    if (!matchedId) {
      matchedId = resolveAnatomyHitFallback(projected.nx, projected.ny, curSide);
    }

    if (matchedId) {
      tactile.navTap();
      curOnSelect?.(matchedId === curSelected && !curHideInspector ? null : matchedId);
    } else if (curSelected !== null) {
      tactile.navTap();
      curOnSelect?.(null);
    }
  }, []);

  const handleAccessibleMusclePress = useCallback(
    (muscleId: AnatomyRegionId) => {
      tactile.navTap();
      onSelectMuscle?.(muscleId);
    },
    [onSelectMuscle]
  );

  // Scroll-safe horizontal pan (vertical scroll always wins) + ref-stable tap hit-test
  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-10, 10])
      .failOffsetY([-12, 12])
      .onBegin(() => {
        'worklet';
        cancelAnimation(flipDeg);
        dragStartDeg.value = flipDeg.value;
      })
      .onUpdate((e) => {
        'worklet';
        const next = dragStartDeg.value + e.translationX * 0.72;
        flipDeg.value = Math.max(0, Math.min(180, next));
      })
      .onEnd((e) => {
        'worklet';
        const projected = flipDeg.value + e.velocityX * 0.08;
        const target = projected >= 90 ? 180 : 0;
        const crossed = (dragStartDeg.value < 90 && target === 180) || (dragStartDeg.value >= 90 && target === 0);
        flipDeg.value = withSpring(target, FLIP_SPRING);
        if (crossed) {
          scheduleOnRN(notifyFlipHaptic);
        }
      });

    const tap = Gesture.Tap()
      .maxDuration(260)
      .maxDistance(10)
      .onEnd((e, success) => {
        'worklet';
        if (success) {
          scheduleOnRN(handleCanvasTap, e.x, e.y);
        }
      });

    return Gesture.Exclusive(pan, tap);
  }, [dragStartDeg, flipDeg, handleCanvasTap, notifyFlipHaptic]);

  // Pure Skia GPU scaleX flip inside <Group> (zero outer Animated.View surface clipping)
  const flipOrigin = useMemo(
    () => vec(stageWidth / 2, stageHeight / 2),
    [stageWidth, stageHeight]
  );

  const flipGroupTransform = useDerivedValue(() => {
    'worklet';
    const raw = flipDeg.value;
    const rad = (raw * Math.PI) / 180;
    const sx = Math.max(0.04, Math.abs(Math.cos(rad)));
    return [{ scaleX: sx }];
  });

  const handleStageLayout = useCallback((e: LayoutChangeEvent) => {
    const nextW = Math.round(e.nativeEvent.layout.width);
    if (nextW > 0 && nextW !== stageWidth) {
      setStageWidth(nextW);
    }
  }, [stageWidth]);

  // Compute 3-state Skia visual styles for every region on the visible face
  const styledRegions = useMemo(() => {
    return activeCompiledRegions.map((entry) => {
      const recovery = recoveryMap[entry.region.id] ?? null;
      const recoveryPct = recovery ? recovery.freshnessPct : 100;
      const stimulusSets = recovery ? recovery.stimulusSets : 0;
      const isSelected = selectedMuscle === entry.region.id;
      const visual: AnatomyMuscleVisualStyle = resolveAnatomyMuscleStyle(
        recoveryPct,
        themeMode,
        isSelected,
        stimulusSets
      );
      return {
        entry,
        recovery,
        recoveryPct,
        isSelected,
        visual,
      };
    });
  }, [activeCompiledRegions, recoveryMap, selectedMuscle, themeMode]);

  const paintedRegions = useMemo(
    () => styledRegions.filter((r) => r.visual.fillColor !== null),
    [styledRegions]
  );

  const selectedRegionEntry = useMemo(
    () => styledRegions.find((r) => r.isSelected) ?? null,
    [styledRegions]
  );

  // Selected inspector bar supports inspecting a muscle even after flipping to the opposite side
  const inspectedRegionSpec = useMemo(() => {
    if (!selectedMuscle) return null;
    for (const side of ['front', 'back'] as const) {
      const found = compiledAtlas[side].find((c) => c.region.id === selectedMuscle);
      if (found) return found.region;
    }
    return null;
  }, [compiledAtlas, selectedMuscle]);

  const inspectorCopy = useMemo(
    () =>
      formatMuscleInspectorCopy(
        inspectedRegionSpec?.label ?? null,
        selectedMuscle ? (recoveryMap[selectedMuscle] ?? null) : null
      ),
    [inspectedRegionSpec, selectedMuscle, recoveryMap]
  );

  const recoveringDotColor = isDark ? '#D48754' : '#D87E45';
  const fatiguedDotColor = isDark ? '#DE505B' : '#D64550';
  const freshDotRingColor = palette.textMuted;

  return (
    <View style={styles.root}>
      {/* Top Header Row — Plain-English Front / Back left, compact ↻ 180° button top-right */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={[styles.sideTitle, { color: palette.textPrimary }]}>
            {visibleSide === 'front' ? 'Front' : 'Back'}
          </Text>
          <Text style={[styles.sideSubtitle, { color: palette.textMuted }]}>{subtitle}</Text>
        </View>

        <TactileButton
          label="180°"
          variant="chip"
          size="sm"
          leftIcon={<RotateCw size={13} strokeWidth={2.1} color={palette.textSecondary} />}
          accessibilityLabel={`Flip anatomy to ${visibleSide === 'front' ? 'Back' : 'Front'}`}
          onPress={handleToggleFlip}
        />
      </View>

      {/* Center Skia Studio Figure Stage + Invisible Accessible Per-Muscle Overlay Buttons (UX-007) */}
      <GestureDetector gesture={gesture}>
        <View
          style={[styles.stageShell, { height: stageHeight }]}
          onLayout={handleStageLayout}
        >
          <View
            style={styles.flipSurface}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {stageWidth > 0 ? (
            <Canvas style={{ width: stageWidth, height: stageHeight }}>
              <Group origin={flipOrigin} transform={flipGroupTransform}>
              {activeImage ? (
                <Group>
                  {/* 1. Base Studio Sculpture PNG desaturated strictly to neutral monochrome before live fatigue passes */}
                  <SkiaImage
                    image={activeImage}
                    x={imageRect.x}
                    y={imageRect.y}
                    width={imageRect.width}
                    height={imageRect.height}
                    fit="contain"
                  >
                    <ColorMatrix matrix={MONOCHROME_SCULPTURE_MATRIX} />
                  </SkiaImage>

                  {/* 2. Masked Luminance-Preserving Color Passes (ONLY Recovering 50–84% & Fatigued < 50%) */}
                  {paintedRegions.length > 0 ? (
                    <Group>
                      {/* Pass A: Luminance-preserving `color` blend preserves 100% of studio striations in both Light & Dark */}
                      <Group layer={<Paint blendMode="color" />}>
                        <Mask
                          mode="alpha"
                          mask={
                            <SkiaImage
                              image={activeImage}
                              x={imageRect.x}
                              y={imageRect.y}
                              width={imageRect.width}
                              height={imageRect.height}
                              fit="contain"
                            />
                          }
                        >
                          <Group transform={skiaGroupTransform}>
                            {paintedRegions.map(({ entry, visual }) =>
                              entry.mainPaths.map((skPath, idx) => (
                                <SkiaPath
                                  key={`tint_c_${entry.region.id}_${idx}`}
                                  path={skPath}
                                  color={visual.fillColor!}
                                  opacity={visual.primaryOpacity}
                                >
                                  <BlurMask blur={visual.featherRadius} style="normal" />
                                </SkiaPath>
                              ))
                            )}
                          </Group>
                        </Mask>
                      </Group>

                      {/* Pass B: Whisper-subtle `softLight` editorial depth (zero dark multiply crushing) */}
                      <Group layer={<Paint blendMode="softLight" />}>
                        <Mask
                          mode="alpha"
                          mask={
                            <SkiaImage
                              image={activeImage}
                              x={imageRect.x}
                              y={imageRect.y}
                              width={imageRect.width}
                              height={imageRect.height}
                              fit="contain"
                            />
                          }
                        >
                          <Group transform={skiaGroupTransform}>
                            {paintedRegions.map(({ entry, visual }) =>
                              visual.secondaryOpacity > 0
                                ? entry.mainPaths.map((skPath, idx) => (
                                    <SkiaPath
                                      key={`tint_sl_${entry.region.id}_${idx}`}
                                      path={skPath}
                                      color={visual.fillColor!}
                                      opacity={visual.secondaryOpacity}
                                    >
                                      <BlurMask blur={visual.featherRadius} style="normal" />
                                    </SkiaPath>
                                  ))
                                : null
                            )}
                          </Group>
                        </Mask>
                      </Group>
                    </Group>
                  ) : null}

                  {/* 3. Active Tapped Muscle Focus (zero strokes on unselected muscles) */}
                  {selectedRegionEntry ? (
                    <Mask
                      mode="alpha"
                      mask={
                        <SkiaImage
                          image={activeImage}
                          x={imageRect.x}
                          y={imageRect.y}
                          width={imageRect.width}
                          height={imageRect.height}
                          fit="contain"
                        />
                      }
                    >
                      <Group transform={skiaGroupTransform}>
                        {/* Whisper-subtle sage rim tint ONLY when actively selected muscle is Fresh */}
                        {selectedRegionEntry.visual.selectedFreshRimFill ? (
                          <Group>
                            {selectedRegionEntry.entry.mainPaths.map((skPath, idx) => (
                              <SkiaPath
                                key={`sel_rim_${selectedRegionEntry.entry.region.id}_${idx}`}
                                path={skPath}
                                color={selectedRegionEntry.visual.selectedFreshRimFill!}
                                opacity={selectedRegionEntry.visual.selectedFreshRimOpacity}
                              >
                                <BlurMask blur={1.1} style="normal" />
                              </SkiaPath>
                            ))}
                          </Group>
                        ) : null}

                        {/* Crisp 1.1dp hairline perimeter outline strictly on selected muscle */}
                        {selectedRegionEntry.visual.strokeColor ? (
                          <Group>
                            {selectedRegionEntry.entry.mainPaths.map((skPath, idx) => (
                              <SkiaPath
                                key={`sel_stroke_${selectedRegionEntry.entry.region.id}_${idx}`}
                                path={skPath}
                                style="stroke"
                                strokeWidth={selectedRegionEntry.visual.strokeWidth / avgScale}
                                strokeJoin="round"
                                strokeCap="round"
                                color={selectedRegionEntry.visual.strokeColor!}
                              />
                            ))}
                          </Group>
                        ) : null}
                      </Group>
                    </Mask>
                  ) : null}
                </Group>
              ) : (
                /* Calm hairline anatomical blueprint trace ONLY while initial uncached PNG decodes */
                <Group transform={skiaGroupTransform}>
                  {activeCompiledRegions.map((entry) =>
                    entry.mainPaths.map((skPath, idx) => (
                      <SkiaPath
                        key={`trace_${entry.region.id}_${idx}`}
                        path={skPath}
                        style="stroke"
                        strokeWidth={1 / avgScale}
                        color={isDark ? 'rgba(232, 230, 225, 0.22)' : 'rgba(32, 31, 28, 0.20)'}
                      />
                    ))
                  )}
                </Group>
              )}
              </Group>
            </Canvas>
            ) : null}
          </View>

          {/* Invisible Accessible Per-Muscle Overlay Buttons for VoiceOver & TalkBack (UX-007) — ZERO floating visual callouts */}
          <View style={styles.a11yOverlay} pointerEvents="box-none">
            {styledRegions.map(({ entry, recoveryPct, isSelected }) => {
              const b = entry.viewBoxBounds;
              if (!b) return null;
              const left = Math.max(0, b.x * pathTransform.scaleX + pathTransform.translateX);
              const top = Math.max(0, b.y * pathTransform.scaleY + pathTransform.translateY);
              const width = Math.max(36, b.width * pathTransform.scaleX);
              const height = Math.max(32, b.height * pathTransform.scaleY);
              const pct = Math.round(recoveryPct);
              const status = pct >= 85 ? 'Fresh' : pct >= 50 ? 'Recovering' : 'Fatigued';
              return (
                <Pressable
                  key={`a11y_${visibleSide}_${entry.region.id}`}
                  onPress={() => handleAccessibleMusclePress(entry.region.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${entry.region.label}, ${pct}% ready, ${status}`}
                  accessibilityState={{ selected: isSelected }}
                  style={[
                    styles.a11yRegionTarget,
                    { left, top, width, height },
                  ]}
                />
              );
            })}
          </View>
        </View>
      </GestureDetector>

      {/* Centered 3-Dot Fatigue Legend Below Figure (Zero Collision down to 320dp) */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendHollowDot, { borderColor: freshDotRingColor }]} />
          <Text style={[styles.legendLabel, { color: palette.textMuted }]}>Fresh</Text>
        </View>
        <Text style={[styles.legendSep, { color: palette.textMuted }]}>·</Text>
        <View style={styles.legendItem}>
          <View style={[styles.legendSolidDot, { backgroundColor: recoveringDotColor }]} />
          <Text style={[styles.legendLabel, { color: palette.textMuted }]}>Recovering</Text>
        </View>
        <Text style={[styles.legendSep, { color: palette.textMuted }]}>·</Text>
        <View style={styles.legendItem}>
          <View style={[styles.legendSolidDot, { backgroundColor: fatiguedDotColor }]} />
          <Text style={[styles.legendLabel, { color: palette.textMuted }]}>Fatigued</Text>
        </View>
      </View>

      {/* Optional 2-Line Selected Muscle Inspector Bar (omitted when TrainScreen opens sheet directly) */}
      {!hideInspectorBar ? (
        <TactilePressable
          disabled={!selectedMuscle || !onInspectMuscle}
          pressedScale={0.985}
          onPress={() => {
            if (selectedMuscle && onInspectMuscle) {
              tactile.navTap();
              onInspectMuscle(selectedMuscle);
            }
          }}
          accessibilityRole={selectedMuscle && onInspectMuscle ? 'button' : 'text'}
          accessibilityLabel={
            selectedMuscle && onInspectMuscle
              ? `Inspect ${inspectedRegionSpec?.label ?? 'muscle'} recovery details`
              : inspectorCopy.primaryLine
          }
        >
          <RecessedWell radius={12} padding={10}>
            <View style={styles.inspectorRow}>
              <View style={styles.inspectorStack}>
                <View style={styles.inspectorTopRow}>
                  {inspectorCopy.tier !== null ? (
                    <View
                      style={
                        inspectorCopy.tier === 'fresh'
                          ? [styles.legendHollowDot, { borderColor: freshDotRingColor }]
                          : [
                              styles.legendSolidDot,
                              {
                                backgroundColor:
                                  inspectorCopy.tier === 'recovering'
                                    ? recoveringDotColor
                                    : fatiguedDotColor,
                              },
                            ]
                      }
                    />
                  ) : null}
                  <Text
                    style={[
                      styles.inspectorPrimary,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {inspectorCopy.primaryLine}
                  </Text>
                </View>
                <Text
                  style={[styles.inspectorSecondary, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}
                  numberOfLines={1}
                >
                  {inspectorCopy.secondaryLine}
                </Text>
              </View>
              {selectedMuscle && onInspectMuscle ? (
                <View style={styles.inspectorAction}>
                  <Text style={[styles.inspectorActionText, { color: palette.textSecondary }]}>
                    Details
                  </Text>
                  <ChevronRight size={14} strokeWidth={2} color={palette.textMuted} />
                </View>
              ) : null}
            </View>
          </RecessedWell>
        </TactilePressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexShrink: 1,
  },
  sideTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
    letterSpacing: -0.15,
  },
  sideSubtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11.5,
  },
  stageShell: {
    width: '100%',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  a11yOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  a11yRegionTarget: {
    position: 'absolute',
    backgroundColor: 'transparent',
  },
  flipSurface: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendHollowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.4,
  },
  legendSolidDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
  },
  legendSep: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
    opacity: 0.5,
  },
  inspectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  inspectorStack: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  inspectorTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  inspectorPrimary: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
    lineHeight: 18,
    flexShrink: 1,
  },
  inspectorSecondary: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  inspectorAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  inspectorActionText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
  },
});
