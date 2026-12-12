/**
 * HAKI Native Wavefront Theme Reveal (Layer 9999)
 *
 * Guarantees:
 * - Pre-captures a native Skia snapshot (`makeImageFromView`) of the `collapsable={false}`
 *   root viewport container BEFORE flipping `ThemeProvider` mode.
 * - Renders the old-theme snapshot above the freshly painted new theme and punches an
 *   anti-aliased expanding circular `ClipOp.Difference` hole from the tap origin so the
 *   new theme sweeps seamlessly across the entire screen (zero half-dark box artifacts).
 * - Explicitly calls `SkImage.dispose()` on animation completion, cancellation, or unmount.
 * - Automatic clean `200 ms` full-screen opacity crossfade fallback whenever snapshot capture
 *   returns `null`, throws, or OS Reduced Motion is enabled.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  type View,
} from 'react-native';
import {
  Canvas,
  ClipOp,
  createPicture,
  makeImageFromView,
  Picture,
  Skia,
  type SkImage,
  type SkPicture,
} from '@shopify/react-native-skia';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTheme, type ThemeRevealOrigin } from '../theme';
import { MOTION_DURATIONS } from './tokens';

export interface WavefrontThemeRevealProps {
  /** Ref pointing to the root `<View collapsable={false}>` wrapping Layers 0..9998 */
  readonly captureRef: React.RefObject<React.ComponentRef<typeof View> | null>;
}

interface SnapshotRevealState {
  readonly image: SkImage;
  readonly originX: number;
  readonly originY: number;
  readonly maxRadius: number;
}

interface FallbackFadeState {
  readonly prevBg: string;
}

export function WavefrontThemeReveal({
  captureRef,
}: WavefrontThemeRevealProps): React.ReactElement | null {
  const { width, height } = useWindowDimensions();
  const { palette, registerRevealHandler } = useTheme();

  const [snapshotState, setSnapshotState] = useState<SnapshotRevealState | null>(null);
  const [fallbackState, setFallbackState] = useState<FallbackFadeState | null>(null);

  const activeImageRef = useRef<SkImage | null>(null);
  const mountedRef = useRef<boolean>(true);
  const rafIdRef = useRef<number | null>(null);
  const disposeRafIdRef = useRef<number | null>(null);
  const currentBgRef = useRef<string>(palette.bg);
  const reduceMotionRef = useRef<boolean>(false);
  const transitionSeqRef = useRef<number>(0);

  const progress = useSharedValue(0);
  const fallbackOpacity = useSharedValue(0);

  useEffect(() => {
    currentBgRef.current = palette.bg;
  }, [palette.bg]);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) reduceMotionRef.current = Boolean(enabled);
      })
      .catch(() => {
        // Ignore platform query error
      });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      reduceMotionRef.current = Boolean(enabled);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const disposeActiveSnapshot = useCallback((immediate = false) => {
    const img = activeImageRef.current;
    activeImageRef.current = null;
    if (mountedRef.current) {
      // Unmount Skia <Canvas> BEFORE disposing outgoing SkImage
      setSnapshotState(null);
    }
    if (!img) return;
    if (immediate || !mountedRef.current) {
      try {
        img.dispose();
      } catch {
        // Already disposed
      }
      return;
    }
    if (disposeRafIdRef.current !== null) {
      cancelAnimationFrame(disposeRafIdRef.current);
      disposeRafIdRef.current = null;
    }
    disposeRafIdRef.current = requestAnimationFrame(() => {
      disposeRafIdRef.current = null;
      try {
        img.dispose();
      } catch {
        // Already disposed
      }
    });
  }, []);

  const finishTransition = useCallback(
    (seq: number) => {
      if (!mountedRef.current || seq !== transitionSeqRef.current) return;
      disposeActiveSnapshot(false);
      setFallbackState(null);
    },
    [disposeActiveSnapshot]
  );

  // Guarantee zero SkImage leaks & cancel pending RAFs on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (disposeRafIdRef.current !== null) {
        cancelAnimationFrame(disposeRafIdRef.current);
        disposeRafIdRef.current = null;
      }
      cancelAnimation(progress);
      cancelAnimation(fallbackOpacity);
      const img = activeImageRef.current;
      if (img) {
        activeImageRef.current = null;
        try {
          img.dispose();
        } catch {
          // Ignore teardown error
        }
      }
    };
  }, [fallbackOpacity, progress]);

  const runFallbackCrossfade = useCallback(
    (seq: number, prevBg: string, commitTheme: () => void) => {
      if (!mountedRef.current) return;
      setFallbackState({ prevBg });
      fallbackOpacity.value = 1;
      commitTheme();
      fallbackOpacity.value = withTiming(
        0,
        {
          duration: MOTION_DURATIONS.themeCrossfadeFallbackMs,
          easing: Easing.out(Easing.cubic),
        },
        (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(finishTransition, seq);
          }
        }
      );
    },
    [fallbackOpacity, finishTransition]
  );

  useEffect(() => {
    registerRevealHandler((commitTheme: () => void, origin?: ThemeRevealOrigin) => {
      if (!mountedRef.current) return;
      transitionSeqRef.current += 1;
      const seq = transitionSeqRef.current;
      const prevBg = currentBgRef.current;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      // Cancel any in-flight reveal and release previous SkImage safely
      cancelAnimation(progress);
      cancelAnimation(fallbackOpacity);
      disposeActiveSnapshot(false);
      setFallbackState(null);

      // Honor Reduced Motion immediately with a calm 200 ms crossfade
      if (reduceMotionRef.current) {
        runFallbackCrossfade(seq, prevBg, commitTheme);
        return;
      }

      const ox = origin ? Math.max(0, Math.min(width, origin.x)) : width * 0.5;
      const oy = origin ? Math.max(0, Math.min(height, origin.y)) : height * 0.28;
      const dx = Math.max(ox, width - ox);
      const dy = Math.max(oy, height - oy);
      const maxRadius = Math.hypot(dx, dy) + 16;

      void (async () => {
        let captured: SkImage | null = null;
        try {
          if (captureRef.current) {
            captured = await makeImageFromView(
              captureRef as unknown as Parameters<typeof makeImageFromView>[0]
            );
          }
        } catch {
          captured = null;
        }

        // Abort & immediately dispose if unmounted or superseded while capturing
        if (!mountedRef.current || seq !== transitionSeqRef.current) {
          if (captured) {
            try {
              captured.dispose();
            } catch {
              // Ignore
            }
          }
          return;
        }

        if (!captured) {
          runFallbackCrossfade(seq, prevBg, commitTheme);
          return;
        }

        activeImageRef.current = captured;
        progress.value = 0;
        setSnapshotState({
          image: captured,
          originX: ox,
          originY: oy,
          maxRadius,
        });

        // Commit the new theme right after mounting the snapshot overlay
        rafIdRef.current = requestAnimationFrame(() => {
          rafIdRef.current = null;
          if (!mountedRef.current || seq !== transitionSeqRef.current) return;
          commitTheme();
          progress.value = withTiming(
            1,
            {
              duration: MOTION_DURATIONS.wavefrontRevealMs,
              easing: Easing.out(Easing.cubic),
            },
            (finished) => {
              'worklet';
              if (finished) {
                scheduleOnRN(finishTransition, seq);
              }
            }
          );
        });
      })();
    });

    return () => {
      registerRevealHandler(null);
    };
  }, [
    captureRef,
    disposeActiveSnapshot,
    fallbackOpacity,
    finishTransition,
    height,
    progress,
    registerRevealHandler,
    runFallbackCrossfade,
    width,
  ]);

  if (snapshotState) {
    return (
      <WavefrontSnapshotCanvas
        snapshotState={snapshotState}
        progress={progress}
        width={width}
        height={height}
      />
    );
  }

  if (fallbackState) {
    return (
      <WavefrontFallbackOverlay
        prevBg={fallbackState.prevBg}
        fallbackOpacity={fallbackOpacity}
      />
    );
  }

  return null;
}

function WavefrontSnapshotCanvas({
  snapshotState,
  progress,
  width,
  height,
}: {
  readonly snapshotState: SnapshotRevealState;
  readonly progress: SharedValue<number>;
  readonly width: number;
  readonly height: number;
}): React.ReactElement {
  const snapshotPicture = useDerivedValue<SkPicture>(() => {
    'worklet';
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const { image, originX, originY, maxRadius } = snapshotState;
    const radius = progress.value * maxRadius;
    const imgW = image.width();
    const imgH = image.height();

    return createPicture(
      (canvas) => {
        if (radius > 0.5) {
          const builder = Skia.PathBuilder.Make();
          builder.addCircle(originX, originY, radius);
          const clipPath = builder.detach();
          canvas.clipPath(clipPath, ClipOp.Difference, true);
          clipPath.dispose();
          builder.dispose();
        }
        const paint = Skia.Paint();
        canvas.drawImageRect(
          image,
          Skia.XYWHRect(0, 0, imgW, imgH),
          Skia.XYWHRect(0, 0, w, h),
          paint,
          false
        );
        paint.dispose();
      },
      { width: w, height: h }
    );
  }, [height, snapshotState, width]);

  return (
    <Canvas style={styles.overlay} pointerEvents="none">
      <Picture picture={snapshotPicture} />
    </Canvas>
  );
}

function WavefrontFallbackOverlay({
  prevBg,
  fallbackOpacity,
}: {
  readonly prevBg: string;
  readonly fallbackOpacity: SharedValue<number>;
}): React.ReactElement {
  const fallbackStyle = useAnimatedStyle(() => ({
    opacity: fallbackOpacity.value,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.overlay,
        { backgroundColor: prevBg },
        fallbackStyle,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9999,
  },
});
