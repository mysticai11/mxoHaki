/**
 * HAKI TactilePressable — Split-Node Spring Press Wrapper
 *
 * Architectural Law:
 * - Strict Split-Node Rule: Outer `<Pressable>` owns layout margins, flex, sizing, hitSlop,
 *   and accessibility; inner `<Animated.View>` owns ONLY `transform` and `opacity`.
 * - Audio-silent by default (caller triggers `tactile.navTap()` or semantic cues explicitly).
 * - Uses `SPRING_PRESETS.pressDown` -> `SPRING_PRESETS.pressReleaseQuick` (honors ReduceMotion).
 */

import React, { useRef } from 'react';
import {
  Pressable,
  View,
  type Insets,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING_PRESETS } from '../motion/tokens';

const SCROLL_CANCEL_SLOP_DP = 8;

export interface TactilePressableProps
  extends Omit<PressableProps, 'style' | 'children'> {
  readonly children: React.ReactNode;
  /** Outer layout style (margins, flex, alignSelf, width). */
  readonly style?: StyleProp<ViewStyle>;
  /** Inner surface style rendered inside the animated node (background, border, padding, layout). */
  readonly contentStyle?: StyleProp<ViewStyle>;
  /** Scale when pressed (`0.975` for rows/cards, `0.92` for icon/back buttons). */
  readonly pressedScale?: number;
  /** Optional pressed opacity (`1` by default). */
  readonly pressedOpacity?: number;
  readonly hitSlop?: Insets | number;
}

export function TactilePressable({
  children,
  style,
  contentStyle,
  pressedScale = 0.975,
  pressedOpacity = 1,
  disabled = false,
  onPressIn,
  onPressOut,
  onTouchMove,
  hitSlop,
  ...rest
}: TactilePressableProps): React.ReactElement {
  const press = useSharedValue(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const animatedStyle = useAnimatedStyle(() => {
    const p = press.value;
    const scale = 1 - p * (1 - pressedScale);
    const opacity = pressedOpacity < 1 ? 1 - p * (1 - pressedOpacity) : 1;
    return {
      transform: [{ scale }],
      opacity,
    };
  }, [pressedOpacity, pressedScale]);

  return (
    <Pressable
      {...rest}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={(e) => {
        if (!disabled) {
          touchStartRef.current = {
            x: e.nativeEvent.pageX,
            y: e.nativeEvent.pageY,
          };
          press.value = withSpring(1, SPRING_PRESETS.pressDown);
        }
        onPressIn?.(e);
      }}
      onTouchMove={(e) => {
        const start = touchStartRef.current;
        if (start) {
          const dx = e.nativeEvent.pageX - start.x;
          const dy = e.nativeEvent.pageY - start.y;
          if (dx * dx + dy * dy > SCROLL_CANCEL_SLOP_DP * SCROLL_CANCEL_SLOP_DP) {
            touchStartRef.current = null;
            press.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
          }
        }
        onTouchMove?.(e);
      }}
      onPressOut={(e) => {
        touchStartRef.current = null;
        press.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
        onPressOut?.(e);
      }}
      style={style}
    >
      <Animated.View style={animatedStyle}>
        <View style={contentStyle}>{children}</View>
      </Animated.View>
    </Pressable>
  );
}
