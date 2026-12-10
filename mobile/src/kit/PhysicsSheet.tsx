/**
 * HAKI PhysicsSheet — Unified Android-Safe Root-Portal Bottom Sheet (Layer 9998)
 *
 * Architectural Law:
 * - Mounted directly inside `<GestureHandlerRootView>` at `zIndex: 9998`, `elevation: 9998`.
 * - ZERO React Native `<Modal>` (which spawns a detached Android Window that breaks
 *   Gesture Handler buttons and swipe-to-dismiss).
 * - Driven by `useSheetStore` (`activeSheet`, `stack`, `goBackSheet`, `closeSheet`).
 * - Exact sheet header anatomy: `10dp` top padding + `38×4dp` grab handle + `12dp` gap +
 *   `Fraunces-SemiBold` title left + `36×36` circular `×` close button right (`>= 48dp` hitSlop).
 * - Velocity-projected swipe dismiss (`y + vy * 0.12 > 34%` of sheet height) + hyperbolic
 *   `rubberBand` upward overscroll past `0`.
 * - Android hardware `BackHandler` support + smooth `0.976` viewport Z-recession via
 *   `motionField.sheetProgress`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, X } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { projectVelocity, rubberBand, useMotionField } from '../motion/engine';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { audio } from '../native/audio';
import { haptics } from '../native/haptics';
import { useSheetStore, type ActiveSheetEntry } from '../state/sheetStore';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';

export interface SheetDescriptor {
  readonly title: string;
  readonly subtitle?: string;
  readonly content: React.ReactNode;
}

export interface PhysicsSheetPortalProps {
  readonly resolveSheet: (entry: ActiveSheetEntry) => SheetDescriptor;
}

export function PhysicsSheetPortal({
  resolveSheet,
}: PhysicsSheetPortalProps): React.ReactElement | null {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const motionField = useMotionField();

  const activeSheet = useSheetStore((s) => s.activeSheet);
  const stackDepth = useSheetStore((s) => s.stack.length);
  const closeSheet = useSheetStore((s) => s.closeSheet);
  const goBackSheet = useSheetStore((s) => s.goBackSheet);

  // Keep last rendered sheet mounted during exit animation for silky zero-cut dismissal
  const [renderedSheet, setRenderedSheet] = useState<ActiveSheetEntry | null>(activeSheet);
  const [isVisible, setIsVisible] = useState<boolean>(activeSheet !== null);

  const sheetHeightSV = useSharedValue(Math.round(windowHeight * 0.56));
  const translateYSV = useSharedValue(windowHeight);
  const backdropSV = useSharedValue(0);

  const finalizeUnmount = useCallback(() => {
    setIsVisible(false);
    setRenderedSheet(null);
  }, []);

  const dismissWithFeedback = useCallback(() => {
    haptics.light();
    void audio.playCue('light');
    closeSheet();
  }, [closeSheet]);

  const handleBackStep = useCallback(() => {
    haptics.light();
    void audio.playCue('tick');
    goBackSheet();
  }, [goBackSheet]);

  useEffect(() => {
    if (activeSheet) {
      setRenderedSheet(activeSheet);
      setIsVisible(true);
      translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
      backdropSV.value = withTiming(1, { duration: 220 });
      motionField.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
    } else if (isVisible) {
      const offscreenY = Math.max(windowHeight * 0.72, sheetHeightSV.value + 64);
      backdropSV.value = withTiming(0, { duration: 190 });
      motionField.sheetProgress.value = withSpring(0, SPRING_PRESETS.settle);
      translateYSV.value = withSpring(offscreenY, SPRING_PRESETS.settle, (finished) => {
        'worklet';
        if (finished) {
          scheduleOnRN(finalizeUnmount);
        }
      });
    }
  }, [
    activeSheet,
    backdropSV,
    finalizeUnmount,
    isVisible,
    motionField.sheetProgress,
    sheetHeightSV,
    translateYSV,
    windowHeight,
  ]);

  // Android hardware Back button interception while any root-portal sheet is open
  useEffect(() => {
    if (!activeSheet) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (useSheetStore.getState().stack.length > 0) {
        goBackSheet();
      } else {
        closeSheet();
      }
      return true;
    });
    return () => sub.remove();
  }, [activeSheet, closeSheet, goBackSheet]);

  const handleSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const h = event.nativeEvent.layout.height;
      if (h > 40) {
        sheetHeightSV.value = h;
      }
    },
    [sheetHeightSV]
  );

  const dragDismissGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .onUpdate((event) => {
          'worklet';
          const dy = event.translationY;
          if (dy < 0) {
            // Hyperbolic upward overscroll past 0
            translateYSV.value = rubberBand(dy, 28, 0.45);
          } else {
            translateYSV.value = dy;
            const h = Math.max(180, sheetHeightSV.value);
            const openRatio = Math.max(0, Math.min(1, 1 - dy / h));
            backdropSV.value = openRatio;
            motionField.sheetProgress.value = openRatio;
          }
        })
        .onEnd((event) => {
          'worklet';
          const h = Math.max(180, sheetHeightSV.value);
          const projectedY = projectVelocity(
            Math.max(0, translateYSV.value),
            Math.max(0, event.velocityY),
            MOTION_THRESHOLDS.sheetVelocityProjectionSec
          );
          if (projectedY > h * MOTION_THRESHOLDS.sheetDismissHeightRatio) {
            scheduleOnRN(dismissWithFeedback);
          } else {
            translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
            backdropSV.value = withTiming(1, { duration: 160 });
            motionField.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
          }
        }),
    [backdropSV, dismissWithFeedback, motionField.sheetProgress, sheetHeightSV, translateYSV]
  );

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropSV.value,
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateYSV.value }],
  }));

  const handleBarAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(backdropSV.value, [0, 1], [0.4, 1]),
  }));

  if (!isVisible || !renderedSheet) {
    return null;
  }

  const descriptor = resolveSheet(renderedSheet);
  const maxSheetHeight = Math.round(windowHeight - Math.max(insets.top, 24) - 24);

  return (
    <View
      style={styles.portalRoot}
      pointerEvents={activeSheet ? 'auto' : 'none'}
      accessibilityViewIsModal
    >
      {/* Dimmed Backdrop */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={dismissWithFeedback}
        accessibilityRole="button"
        accessibilityLabel="Dismiss bottom sheet"
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: palette.scrim },
            backdropAnimatedStyle,
          ]}
        />
      </Pressable>

      {/* Machined L2 Root-Portal Sheet Container (Strict Split-Node Rule) */}
      <Animated.View
        onLayout={handleSheetLayout}
        style={[
          styles.sheetFrame,
          {
            maxHeight: maxSheetHeight,
            borderTopLeftRadius: RADII.sheet,
            borderTopRightRadius: RADII.sheet,
            backgroundColor: palette.elevated,
            borderColor: palette.borderStrong,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          },
          sheetAnimatedStyle,
        ]}
      >
        <LinearGradient
          colors={palette.elevatedGradient}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* 1dp top specular lip */}
        <View
          pointerEvents="none"
          style={[styles.topLip, { backgroundColor: palette.topSpecularLip }]}
        />

        {/* Drag-to-dismiss header zone */}
        <GestureDetector gesture={dragDismissGesture}>
          <View style={styles.dragHeaderZone}>
            {/* Exact anatomy: 10dp top pad + 38x4dp grab handle */}
            <Animated.View
              style={[
                styles.grabHandle,
                { backgroundColor: palette.grabHandle },
                handleBarAnimatedStyle,
              ]}
            />

            {/* 12dp gap + Fraunces title left + 36x36 circular X close right */}
            <View style={styles.titleRow}>
              <View style={styles.titleLeft}>
                {stackDepth > 0 ? (
                  <Pressable
                    onPress={handleBackStep}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Go back to previous sheet"
                    style={[
                      styles.circleBtn,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <ChevronLeft size={18} strokeWidth={2} color={palette.textPrimary} />
                  </Pressable>
                ) : null}

                <View style={styles.titleStack}>
                  <Text
                    numberOfLines={1}
                    style={[styles.sheetTitle, { color: palette.textPrimary }]}
                  >
                    {descriptor.title}
                  </Text>
                  {descriptor.subtitle ? (
                    <Text
                      numberOfLines={1}
                      style={[styles.sheetSubtitle, { color: palette.textMuted }]}
                    >
                      {descriptor.subtitle}
                    </Text>
                  ) : null}
                </View>
              </View>

              <Pressable
                onPress={dismissWithFeedback}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close sheet"
                style={[
                  styles.circleBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <X size={17} strokeWidth={2} color={palette.textSecondary} />
              </Pressable>
            </View>
          </View>
        </GestureDetector>

        <View style={[styles.divider, { backgroundColor: palette.hairline }]} />

        <View style={styles.body}>{descriptor.content}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  portalRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9998,
    elevation: 9998,
    justifyContent: 'flex-end',
  },
  sheetFrame: {
    width: '100%',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden',
  },
  topLip: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    zIndex: 2,
  },
  dragHeaderZone: {
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  grabHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  titleStack: {
    flex: 1,
    minWidth: 0,
  },
  sheetTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  sheetSubtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    marginTop: 2,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
    width: '100%',
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
});
