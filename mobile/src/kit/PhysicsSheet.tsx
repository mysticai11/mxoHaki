/**
 * HAKI PhysicsSheet — Unified Android-Safe Root-Portal Bottom Sheet (Layer 9998)
 *
 * Architectural Law:
 * - Mounted directly inside `<GestureHandlerRootView>` at `zIndex: 9998`.
 * - ZERO React Native `<Modal>` and ZERO competing `BackHandler` (all Android Back presses
 *   route through the single centralized 8-tier root BackHandler in `Phase5OverlayProvider`).
 * - Coordinates `motionDepth.sheetProgress` with `Phase5OverlayHost` so two scrims never stack.
 * - `1px` top specular hairline, `36×4dp` grabber, `36×36` circular `×` close button (`hitSlop={6}`),
 *   `Keyboard.addListener` `220ms` bottom lift, and `scheduleOnRN(Keyboard.dismiss)` on drag start.
 * - Explicit `fullFill` positioning (ZERO `StyleSheet.absoluteFill*`).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Platform,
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
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { projectVelocity, rubberBand } from '../motion/math';
import { useMotionDepth } from '../motion/MotionDepthProvider';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { isPhase5SheetCurrentlyOpen } from '../navigation/Phase5OverlayHost';
import { useSheetStore, type ActiveSheetEntry } from '../state/sheetStore';
import { NATIVE_FONT_FAMILY, RADII, SPACING, useTheme } from '../theme';
import { TactilePressable } from './TactilePressable';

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
  const motionDepth = useMotionDepth();

  const activeSheet = useSheetStore((s) => s.activeSheet);
  const stackDepth = useSheetStore((s) => s.stack.length);
  const closeSheet = useSheetStore((s) => s.closeSheet);
  const goBackSheet = useSheetStore((s) => s.goBackSheet);

  const [renderedSheet, setRenderedSheet] = useState<ActiveSheetEntry | null>(activeSheet);
  const [isVisible, setIsVisible] = useState<boolean>(activeSheet !== null);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);

  const sheetHeightSV = useSharedValue(Math.round(windowHeight * 0.56));
  const translateYSV = useSharedValue(windowHeight);
  const dragStartYSV = useSharedValue(0);
  const keyboardLiftSV = useSharedValue(0);
  const backdropSV = useSharedValue(0);

  // Single-source keyboard ownership: Android uses softwareKeyboardLayoutMode="resize"
  // so the OS already shrinks windowHeight; only iOS needs explicit translateY lift.
  useEffect(() => {
    const isIOS = Platform.OS === 'ios';
    const showEvent = isIOS ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = isIOS ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(h);
      if (isIOS) {
        const lift = h > 0 ? Math.max(0, h - insets.bottom) : 0;
        keyboardLiftSV.value = withTiming(lift, { duration: 220 });
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      if (isIOS) {
        keyboardLiftSV.value = withTiming(0, { duration: 220 });
      }
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [insets.bottom, keyboardLiftSV]);

  const finalizeUnmount = useCallback(() => {
    setIsVisible(false);
    setRenderedSheet(null);
    if (!useSheetStore.getState().activeSheet && !isPhase5SheetCurrentlyOpen()) {
      motionDepth.sheetProgress.value = 0;
    }
  }, [motionDepth.sheetProgress]);

  const dismissWithFeedback = useCallback(() => {
    if (!useSheetStore.getState().activeSheet) return;
    Keyboard.dismiss();
    tactile.glide(false);
    closeSheet();
  }, [closeSheet]);

  const handleBackStep = useCallback(() => {
    tactile.glide(false);
    goBackSheet();
  }, [goBackSheet]);

  const dismissKeyboardFromWorklet = useCallback(() => {
    Keyboard.dismiss();
  }, []);

  useEffect(() => {
    if (activeSheet) {
      if (!isVisible) {
        translateYSV.value = windowHeight;
      }
      setRenderedSheet(activeSheet);
      setIsVisible(true);
      tactile.glide(true);
      translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
      backdropSV.value = withTiming(1, { duration: 220 });
      motionDepth.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
    } else if (isVisible) {
      Keyboard.dismiss();
      const offscreenY = Math.max(windowHeight * 0.72, sheetHeightSV.value + 64);
      backdropSV.value = withTiming(0, { duration: 190 });
      if (!isPhase5SheetCurrentlyOpen()) {
        motionDepth.sheetProgress.value = withSpring(0, SPRING_PRESETS.settle);
      }
      translateYSV.value = withTiming(offscreenY, { duration: 220 }, (finished) => {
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
    motionDepth.sheetProgress,
    sheetHeightSV,
    translateYSV,
    windowHeight,
  ]);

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
        .onStart(() => {
          'worklet';
          cancelAnimation(translateYSV);
          cancelAnimation(backdropSV);
          cancelAnimation(motionDepth.sheetProgress);
          dragStartYSV.value = translateYSV.value;
          scheduleOnRN(dismissKeyboardFromWorklet);
        })
        .onUpdate((event) => {
          'worklet';
          const dy = dragStartYSV.value + event.translationY;
          if (dy < 0) {
            translateYSV.value = rubberBand(dy, 28, 0.45);
          } else {
            translateYSV.value = dy;
            const h = Math.max(180, sheetHeightSV.value);
            const openRatio = Math.max(0, Math.min(1, 1 - dy / h));
            backdropSV.value = openRatio;
            motionDepth.sheetProgress.value = openRatio;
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
            motionDepth.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
          }
        }),
    [
      backdropSV,
      dismissKeyboardFromWorklet,
      dismissWithFeedback,
      dragStartYSV,
      motionDepth.sheetProgress,
      sheetHeightSV,
      translateYSV,
    ]
  );

  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropSV.value,
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateYSV.value - keyboardLiftSV.value }],
  }));

  const handleBarAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(backdropSV.value, [0, 1], [0.4, 1]),
  }));

  if (!isVisible || !renderedSheet) {
    return null;
  }

  const descriptor = resolveSheet(renderedSheet);
  const iosKeyboardReserve = Platform.OS === 'ios' ? keyboardHeight * 0.85 : 0;
  const maxSheetHeight = Math.max(
    260,
    Math.round(windowHeight - Math.max(insets.top, 24) - 24 - iosKeyboardReserve)
  );

  return (
    <View
      style={styles.portalRoot}
      pointerEvents={activeSheet ? 'auto' : 'none'}
      accessibilityViewIsModal={Boolean(activeSheet)}
    >
      {/* Dimmed Backdrop */}
      <Pressable
        style={styles.fullFill}
        disabled={!activeSheet}
        onPress={dismissWithFeedback}
        accessibilityRole="button"
        accessibilityLabel="Dismiss bottom sheet"
      >
        <Animated.View
          style={[
            styles.fullFill,
            { backgroundColor: palette.scrim },
            backdropAnimatedStyle,
          ]}
        />
      </Pressable>

      {/* Machined L2 Root-Portal Sheet Container (Strict Split-Node Rule: outer transform, inner surface) */}
      <Animated.View style={[styles.sheetPositioner, sheetAnimatedStyle]} pointerEvents="box-none">
        <View
          onLayout={handleSheetLayout}
          style={[
            styles.sheetFrame,
            {
              maxHeight: maxSheetHeight,
              borderTopLeftRadius: RADII.sheet,
              borderTopRightRadius: RADII.sheet,
              backgroundColor: palette.elevated,
              borderColor: palette.borderStrong,
              paddingBottom:
                keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 16) + 8,
            },
          ]}
        >
          <LinearGradient
            colors={palette.elevatedGradient}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.fullFill}
            pointerEvents="none"
          />

        {/* 1px top specular hairline */}
        <View
          pointerEvents="none"
          style={[styles.topLip, { backgroundColor: palette.topSpecularLip }]}
        />

        {/* Drag-to-dismiss header zone (Back & Close buttons live OUTSIDE GestureDetector) */}
        <View style={styles.dragHeaderZone}>
          <GestureDetector gesture={dragDismissGesture}>
            <View style={styles.grabTouchBand}>
              <Animated.View
                style={[
                  styles.grabHandle,
                  { backgroundColor: palette.grabHandle },
                  handleBarAnimatedStyle,
                ]}
              />
            </View>
          </GestureDetector>

          <View style={styles.titleRow}>
            {stackDepth > 0 ? (
              <TactilePressable
                onPress={handleBackStep}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Go back to previous sheet"
                style={styles.headerActionSlot}
                contentStyle={[
                  styles.circleBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <ChevronLeft size={18} strokeWidth={2} color={palette.textPrimary} />
              </TactilePressable>
            ) : null}

            <GestureDetector gesture={dragDismissGesture}>
              <View style={styles.titleStack}>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.35}
                  style={[styles.sheetTitle, { color: palette.textPrimary }]}
                >
                  {descriptor.title}
                </Text>
                {descriptor.subtitle ? (
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.35}
                    style={[styles.sheetSubtitle, { color: palette.textMuted }]}
                  >
                    {descriptor.subtitle}
                  </Text>
                ) : null}
              </View>
            </GestureDetector>

            <TactilePressable
              onPress={dismissWithFeedback}
              hitSlop={6}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Close sheet"
              style={styles.headerActionSlot}
              contentStyle={[
                styles.circleBtn,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <X size={17} strokeWidth={2} color={palette.textSecondary} />
            </TactilePressable>
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: palette.hairline }]} />

        <View style={styles.body}>{descriptor.content}</View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fullFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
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
  sheetPositioner: {
    width: '100%',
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
    paddingTop: 2,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: 12,
  },
  grabTouchBand: {
    width: '100%',
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
  },
  grabHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerActionSlot: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: -4,
  },
  titleStack: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 4,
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
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
    width: '100%',
  },
  body: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 16,
  },
});
