/**
 * HAKI Native Ambient Wave Canvas — Skia 2.14 `<Picture>` + Mandatory Thermal Sleep
 *
 * Guarantees:
 * - Single full-bleed `<Canvas pointerEvents="none">` behind Layer 10 content.
 * - Reuses a pre-allocated `SkPathBuilder` and `SkPaint` across frames (zero per-frame
 *   JS object/paint allocations; immediately disposes transient detached `SkPath` handles).
 * - Clamps architectural line deflection to `MAX_DISP <= 8dp`.
 * - Strictly `0.00` Dark Carbon rest alpha (quiet pitch-black carbon at rest; strings emerge
 *   subtly only when plucked by touch or scroll).
 * - Mandatory Thermal Sleep: `frameCallback.setActive(false)` triggers automatically once wave
 *   energy decays below threshold, whenever `AppState !== 'active'`, or when OS Reduced Motion
 *   is enabled (`0%` idle CPU/GPU draw).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  StyleSheet,
  useWindowDimensions,
  type AppStateStatus,
} from 'react-native';
import {
  Canvas,
  createPicture,
  PaintStyle,
  Picture,
  Skia,
  StrokeCap,
  type SkPicture,
} from '@shopify/react-native-skia';
import {
  useAnimatedReaction,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTheme } from '../theme';
import { useMotionField } from './engine';
import { MOTION_THRESHOLDS } from './tokens';

const STRING_COUNT = 7;
const SLEEP_ENERGY_EPSILON = 0.004;
const MAX_DISP = MOTION_THRESHOLDS.maxWaveDisplacementDp;

function buildEmptyPicture(width: number, height: number): SkPicture {
  'worklet';
  return createPicture(
    () => {
      // Quiet empty picture in thermal sleep (Dark Carbon 0.00 rest alpha)
    },
    { width: Math.max(1, width), height: Math.max(1, height) }
  );
}

export function AmbientWaveCanvas(): React.ReactElement {
  const { width, height } = useWindowDimensions();
  const { palette } = useTheme();
  const field = useMotionField();

  const [isAppActive, setIsAppActive] = useState<boolean>(
    AppState.currentState === 'active'
  );
  const [reduceMotionEnabled, setReduceMotionEnabled] = useState<boolean>(false);

  // Sync theme visual parameters into flat numeric SharedValues for zero-allocation UI-thread reads
  const isDarkSV = useSharedValue(palette.isDark ? 1 : 0);
  const restAlphaSV = useSharedValue(palette.waveRestAlpha);
  const peakAlphaSV = useSharedValue(palette.wavePeakAlpha);
  const widthSV = useSharedValue(Math.max(1, width));
  const heightSV = useSharedValue(Math.max(1, height));
  const phaseSV = useSharedValue(0);
  const allowActiveSV = useSharedValue(1);

  // Pre-allocated reusable Skia paint & path builder (never allocated per frame)
  const reusablePaint = useMemo(() => {
    const paint = Skia.Paint();
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(1);
    paint.setStrokeCap(StrokeCap.Round);
    paint.setAntiAlias(true);
    return paint;
  }, []);

  const reusableBuilder = useMemo(() => Skia.PathBuilder.Make(), []);

  useEffect(() => {
    return () => {
      reusablePaint.dispose();
      reusableBuilder.dispose();
    };
  }, [reusableBuilder, reusablePaint]);

  useEffect(() => {
    isDarkSV.value = palette.isDark ? 1 : 0;
    restAlphaSV.value = palette.waveRestAlpha;
    peakAlphaSV.value = palette.wavePeakAlpha;
    reusablePaint.setColor(Skia.Color(palette.waveStroke));
  }, [
    isDarkSV,
    palette.isDark,
    palette.wavePeakAlpha,
    palette.waveRestAlpha,
    palette.waveStroke,
    peakAlphaSV,
    restAlphaSV,
    reusablePaint,
  ]);

  useEffect(() => {
    widthSV.value = Math.max(1, width);
    heightSV.value = Math.max(1, height);
  }, [height, heightSV, width, widthSV]);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotionEnabled(Boolean(enabled));
      })
      .catch(() => {
        // Ignore platform query failure
      });

    const rmSub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduceMotionEnabled(Boolean(enabled));
    });
    const appSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      setIsAppActive(nextState === 'active');
    });

    return () => {
      mounted = false;
      rmSub.remove();
      appSub.remove();
    };
  }, []);

  const canAnimate = isAppActive && !reduceMotionEnabled;

  useEffect(() => {
    allowActiveSV.value = canAnimate ? 1 : 0;
  }, [allowActiveSV, canAnimate]);

  const pictureSV = useSharedValue<SkPicture>(buildEmptyPicture(width, height));

  const renderWaveFrameWorklet = (energy: number, phase: number) => {
    'worklet';
    const w = widthSV.value;
    const h = heightSV.value;
    const restAlpha = restAlphaSV.value;
    const peakAlpha = peakAlphaSV.value;
    const alpha = restAlpha + energy * (peakAlpha - restAlpha);

    // Strictly quiet when alpha <= 0.001 (e.g. Dark Carbon 0.00 rest alpha)
    if (alpha <= 0.001) {
      pictureSV.value = buildEmptyPicture(w, h);
      return;
    }

    const tx = field.touchX.value;
    const ty = field.touchY.value;
    const scrollBias = field.scrollImpulse.value;

    pictureSV.value = createPicture(
      (canvas) => {
        reusablePaint.setAlphaf(alpha);
        const topInset = h * 0.14;
        const usableH = h * 0.72;
        const stepY = usableH / (STRING_COUNT - 1);

        for (let i = 0; i < STRING_COUNT; i += 1) {
          const baseY = topInset + i * stepY;
          const distY = Math.abs(ty - baseY);
          const proximity = Math.exp(-(distY * distY) / (2 * 130 * 130));
          const harmonic = Math.sin(phase * 0.0055 + i * 0.92);
          const rawDisp =
            (proximity * energy * MAX_DISP * (0.65 + 0.35 * harmonic)) +
            scrollBias * energy * 2.8 * (1 - Math.abs(i - 3) * 0.14);
          const disp = Math.max(-MAX_DISP, Math.min(MAX_DISP, rawDisp));

          const ctrlX = Math.max(w * 0.15, Math.min(w * 0.85, tx));
          reusableBuilder.reset();
          reusableBuilder.moveTo(0, baseY);
          reusableBuilder.quadTo(ctrlX, baseY + disp, w, baseY);
          const builtPath = reusableBuilder.detach();
          canvas.drawPath(builtPath, reusablePaint);
          builtPath.dispose();
        }
      },
      { width: w, height: h }
    );
  };

  // Thermal-sleeping frame callback: starts paused (`autostart = false`) -> 0% idle CPU/GPU
  const frameCallback = useFrameCallback((frameInfo) => {
    'worklet';
    if (allowActiveSV.value === 0) {
      field.impulseEnergy.value = 0;
      field.scrollImpulse.value = 0;
      renderWaveFrameWorklet(0, 0);
      frameCallback.setActive(false);
      return;
    }

    const dt = Math.min(32, frameInfo.timeSincePreviousFrame ?? 16);
    phaseSV.value = phaseSV.value + dt;

    // Exponential decay when finger is lifted; hold gently while touch stays active
    const decay = field.touchActive.value > 0 ? 0.965 : 0.915;
    const nextEnergy = field.impulseEnergy.value * Math.pow(decay, dt / 16);
    const nextScroll = field.scrollImpulse.value * Math.pow(0.88, dt / 16);

    field.impulseEnergy.value = nextEnergy;
    field.scrollImpulse.value = nextScroll;

    if (nextEnergy < SLEEP_ENERGY_EPSILON && field.touchActive.value === 0) {
      field.impulseEnergy.value = 0;
      field.scrollImpulse.value = 0;
      renderWaveFrameWorklet(0, phaseSV.value);
      frameCallback.setActive(false);
      return;
    }

    renderWaveFrameWorklet(nextEnergy, phaseSV.value);
  }, false);

  const wakeFromRN = () => {
    if (!canAnimate) return;
    frameCallback.setActive(true);
  };

  // Wake frame loop strictly on kinetic energy injection (`wakeToken` increment)
  useAnimatedReaction(
    () => field.wakeToken.value,
    (next, prev) => {
      if (prev === null || next === prev) return;
      if (allowActiveSV.value === 0) return;
      scheduleOnRN(wakeFromRN);
    },
    [canAnimate]
  );

  // Render static resting state once on theme/size/visibility changes, then sleep immediately
  useEffect(() => {
    if (!canAnimate) {
      frameCallback.setActive(false);
      pictureSV.value = buildEmptyPicture(width, height);
      return;
    }
    // In Daylight Paper (restAlpha > 0) draw resting lines once; in Dark Carbon (0.00) stays empty
    if (palette.waveRestAlpha <= 0.001) {
      pictureSV.value = buildEmptyPicture(width, height);
      return;
    }
    reusablePaint.setColor(Skia.Color(palette.waveStroke));
    reusablePaint.setAlphaf(palette.waveRestAlpha);
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    pictureSV.value = createPicture(
      (canvas) => {
        const topInset = h * 0.14;
        const usableH = h * 0.72;
        const stepY = usableH / (STRING_COUNT - 1);
        for (let i = 0; i < STRING_COUNT; i += 1) {
          const baseY = topInset + i * stepY;
          reusableBuilder.reset();
          reusableBuilder.moveTo(0, baseY);
          reusableBuilder.lineTo(w, baseY);
          const builtPath = reusableBuilder.detach();
          canvas.drawPath(builtPath, reusablePaint);
          builtPath.dispose();
        }
      },
      { width: w, height: h }
    );
  }, [
    canAnimate,
    frameCallback,
    height,
    palette.waveRestAlpha,
    palette.waveStroke,
    pictureSV,
    reusableBuilder,
    reusablePaint,
    width,
  ]);

  return (
    <Canvas style={styles.canvas} pointerEvents="none">
      <Picture picture={pictureSV} />
    </Canvas>
  );
}

const styles = StyleSheet.create({
  canvas: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
});
