/**
 * HAKI MachinedCard — 4-Level Architectural Depth Surface (L1 / L2)
 *
 * Guarantees:
 * - Renders vertical `LinearGradient` sheen, `1dp` top inner specular lip, `1dp` hairline
 *   border, and elevation shadow in BOTH Dark Carbon and Daylight Paper (never stripped in dark).
 * - Strict Split-Node Rule: outer `<View>` holds layout margins & shadow; inner `<Animated.View>`
 *   exclusively runs `useAnimatedStyle` (`transform`/`opacity`), never combined with Reanimated
 *   `layout`/`entering`/`exiting`.
 * - `variant="static"` (default) is 100% still.
 * - `variant="interactive"` provides `+1.5dp` Z-travel on press and optional `<= ±1.4°`
 *   micro-tilt ONLY when `allowTilt` is explicitly enabled on static hero/hub cards (`0°` in lists),
 *   guarded by a `35ms` / `8dp` scroll-intent cancellation rule.
 */

import React, { useCallback, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { MOTION_DURATIONS, MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { RADII, useTheme } from '../theme';

export interface MachinedCardProps {
  readonly children: React.ReactNode;
  readonly variant?: 'static' | 'interactive';
  readonly elevation?: 'L1' | 'L2';
  /** Enable subtle <= ±1.4° micro-tilt ONLY on static hero/hub cards (never inside scroll lists). */
  readonly allowTilt?: boolean;
  readonly radius?: number;
  readonly padding?: number;
  readonly onPress?: (origin: { readonly x: number; readonly y: number }) => void;
  readonly onLongPress?: () => void;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

export function MachinedCard({
  children,
  variant = 'static',
  elevation = 'L1',
  allowTilt = false,
  radius = RADII.card,
  padding = 16,
  onPress,
  onLongPress,
  disabled = false,
  style,
  contentStyle,
  accessibilityLabel,
  testID,
}: MachinedCardProps): React.ReactElement {
  const { palette } = useTheme();
  const isInteractive = variant === 'interactive' && !disabled;

  const pressProgress = useSharedValue(0);
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 320,
    height: 140,
  });

  const touchStartRef = useRef<{
    x: number;
    y: number;
    ts: number;
    cancelled: boolean;
  }>({ x: 0, y: 0, ts: 0, cancelled: false });

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize({ width, height });
    }
  }, []);

  const resetPhysics = useCallback(
    (heavy: boolean) => {
      pressProgress.value = withSpring(
        0,
        heavy ? SPRING_PRESETS.pressReleaseHeavy : SPRING_PRESETS.pressReleaseQuick
      );
      tiltX.value = withSpring(0, SPRING_PRESETS.tilt);
      tiltY.value = withSpring(0, SPRING_PRESETS.tilt);
    },
    [pressProgress, tiltX, tiltY]
  );

  const updateTiltFromEvent = useCallback(
    (event: GestureResponderEvent) => {
      if (!allowTilt || !isInteractive) return;
      const { locationX, locationY } = event.nativeEvent;
      const nx = Math.max(-1, Math.min(1, (locationX / Math.max(1, size.width)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (locationY / Math.max(1, size.height)) * 2 - 1));
      tiltX.value = withSpring(-ny * MOTION_THRESHOLDS.cardMaxTiltDeg, SPRING_PRESETS.tilt);
      tiltY.value = withSpring(nx * MOTION_THRESHOLDS.cardMaxTiltDeg, SPRING_PRESETS.tilt);
    },
    [allowTilt, isInteractive, size.height, size.width, tiltX, tiltY]
  );

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (!isInteractive) return;
      const { pageX, pageY } = event.nativeEvent;
      touchStartRef.current = {
        x: pageX,
        y: pageY,
        ts: Date.now(),
        cancelled: false,
      };
      pressProgress.value = withSpring(1, SPRING_PRESETS.pressDown);
      updateTiltFromEvent(event);
    },
    [isInteractive, pressProgress, updateTiltFromEvent]
  );

  const handleTouchMove = useCallback(
    (event: GestureResponderEvent) => {
      if (!isInteractive || touchStartRef.current.cancelled) return;
      const { pageX, pageY } = event.nativeEvent;
      const dist = Math.hypot(
        pageX - touchStartRef.current.x,
        pageY - touchStartRef.current.y
      );
      const elapsed = Date.now() - touchStartRef.current.ts;
      // 35ms / 8dp scroll-intent cancellation guard
      if (
        dist > MOTION_THRESHOLDS.scrollCancelDp &&
        (elapsed >= MOTION_DURATIONS.scrollCancelMs || dist > MOTION_THRESHOLDS.scrollCancelDp * 1.35)
      ) {
        touchStartRef.current.cancelled = true;
        resetPhysics(false);
        return;
      }
      updateTiltFromEvent(event);
    },
    [isInteractive, resetPhysics, updateTiltFromEvent]
  );

  const handlePressOut = useCallback(() => {
    if (!isInteractive) return;
    resetPhysics(!touchStartRef.current.cancelled);
  }, [isInteractive, resetPhysics]);

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (!isInteractive || touchStartRef.current.cancelled) return;
      tactile.glide(true);
      onPress?.({
        x: event.nativeEvent.pageX,
        y: event.nativeEvent.pageY,
      });
    },
    [isInteractive, onPress]
  );

  const animatedSurfaceStyle = useAnimatedStyle(() => {
    const p = pressProgress.value;
    const tx = tiltX.value;
    const ty = tiltY.value;
    return {
      transform: [
        { perspective: 900 },
        { translateY: p * MOTION_THRESHOLDS.cardPressTravelDp },
        { scale: 1 - p * 0.012 },
        { rotateX: `${tx}deg` },
        { rotateY: `${ty}deg` },
      ],
    };
  });

  const washStyle = useAnimatedStyle(() => ({
    opacity: pressProgress.value,
  }));

  const gradientColors =
    elevation === 'L2' ? palette.elevatedGradient : palette.surfaceGradient;
  const shadowOpacity =
    elevation === 'L2' ? palette.elevatedShadowOpacity : palette.cardShadowOpacity;

  const outerShadowStyle: ViewStyle = {
    borderRadius: radius,
    shadowColor: palette.shadowColor,
    shadowOffset: { width: 0, height: elevation === 'L2' ? 10 : 6 },
    shadowOpacity,
    shadowRadius: elevation === 'L2' ? 20 : 12,
    elevation: Platform.OS === 'android' ? 0 : 0,
  };

  const innerContent = (
    <Animated.View
      onLayout={handleLayout}
      style={[
        styles.surfaceClip,
        {
          borderRadius: radius,
          borderColor: palette.border,
          backgroundColor: elevation === 'L2' ? palette.elevated : palette.surface,
        },
        animatedSurfaceStyle,
      ]}
    >
      <LinearGradient
        colors={gradientColors}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.fullFill}
        pointerEvents="none"
      />
      {/* 1dp top inner specular lip — active in BOTH Dark Carbon & Daylight Paper */}
      <View
        pointerEvents="none"
        style={[
          styles.topSpecularLip,
          {
            backgroundColor: palette.topSpecularLip,
            left: Math.max(8, radius * 0.45),
            right: Math.max(8, radius * 0.45),
          },
        ]}
      />
      {/* Interactive press wash */}
      {isInteractive ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fullFill,
            { backgroundColor: palette.pressWash },
            washStyle,
          ]}
        />
      ) : null}
      <View style={[{ padding }, contentStyle]}>{children}</View>
    </Animated.View>
  );

  if (variant === 'interactive') {
    return (
      <View style={[outerShadowStyle, style]} testID={testID}>
        <Pressable
          disabled={disabled}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          onPress={handlePress}
          onLongPress={onLongPress}
          onTouchMove={handleTouchMove}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled }}
        >
          {innerContent}
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[outerShadowStyle, style]} testID={testID}>
      {innerContent}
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
  surfaceClip: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  topSpecularLip: {
    position: 'absolute',
    top: 0,
    height: 1,
    zIndex: 2,
  },
});
