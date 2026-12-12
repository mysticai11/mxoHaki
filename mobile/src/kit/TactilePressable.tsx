/**
 * HAKI TactilePressable — Split-Node Spring Press Wrapper with Low-Luminance Sakuga Tap Impact Mark
 *
 * Architectural Law:
 * - Strict Split-Node Rule: Outer `<Pressable>` owns layout margins, flex, sizing, hitSlop,
 *   and accessibility; inner `<Animated.View>` owns ONLY `transform` and `opacity`; nested `<View>`
 *   owns borders, background, padding, and clips the low-luminance tap impact mark.
 * - Audio-silent by default (caller triggers `tactile.navTap()` or semantic cues explicitly).
 * - Cancels press cleanly when touch travels > 8dp (scroll-intent cancellation).
 * - Uses `SPRING_PRESETS.pressDown` -> `SPRING_PRESETS.pressReleaseQuick` (honors ReduceMotion).
 */

import React, { useRef } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type Insets,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SPRING_PRESETS } from '../motion/tokens';
import { useTheme } from '../theme';

const SCROLL_CANCEL_SLOP_DP = 8;
const IMPACT_MARK_SIZE = 44;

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
  /** Disable subtle low-luminance tap impact mark on tiny/frameless targets if desired. */
  readonly disableImpactMark?: boolean;
  readonly hitSlop?: Insets | number;
}

export function TactilePressable({
  children,
  style,
  contentStyle,
  pressedScale = 0.975,
  pressedOpacity = 1,
  disableImpactMark = false,
  disabled = false,
  onPressIn,
  onPressOut,
  onTouchMove,
  hitSlop,
  ...rest
}: TactilePressableProps): React.ReactElement {
  const { isDark } = useTheme();
  const press = useSharedValue(0);
  const impactX = useSharedValue(0);
  const impactY = useSharedValue(0);
  const impactScale = useSharedValue(0.25);
  const impactOpacity = useSharedValue(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const animatedStyle = useAnimatedStyle(() => {
    const p = press.value;
    const delta = 1 - pressedScale;
    // Volume-preserving subtle Sakuga press compression (slight horizontal spread on down-stroke)
    const scaleX = 1 - p * delta * 0.78;
    const scaleY = 1 - p * delta * 1.12;
    const opacity = pressedOpacity < 1 ? 1 - p * (1 - pressedOpacity) : 1;
    return {
      transform: [{ scaleX }, { scaleY }],
      opacity,
    };
  }, [pressedOpacity, pressedScale]);

  const impactMarkStyle = useAnimatedStyle(() => ({
    opacity: impactOpacity.value,
    transform: [
      { translateX: impactX.value - IMPACT_MARK_SIZE / 2 },
      { translateY: impactY.value - IMPACT_MARK_SIZE / 2 },
      { scale: impactScale.value },
    ],
  }));

  const impactBorderColor = isDark
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(28, 25, 21, 0.10)';
  const impactFillColor = isDark
    ? 'rgba(255, 255, 255, 0.06)'
    : 'rgba(28, 25, 21, 0.045)';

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
          if (!disableImpactMark) {
            impactX.value = e.nativeEvent.locationX ?? 22;
            impactY.value = e.nativeEvent.locationY ?? 22;
            cancelAnimation(impactScale);
            cancelAnimation(impactOpacity);
            impactScale.value = 0.28;
            impactScale.value = withTiming(1.65, {
              duration: 210,
              easing: Easing.out(Easing.cubic),
              reduceMotion: ReduceMotion.System,
            });
            impactOpacity.value = withSequence(
              withTiming(1, {
                duration: 36,
                easing: Easing.out(Easing.quad),
                reduceMotion: ReduceMotion.System,
              }),
              withTiming(0, {
                duration: 185,
                easing: Easing.out(Easing.cubic),
                reduceMotion: ReduceMotion.System,
              })
            );
          }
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
            impactOpacity.value = withTiming(0, {
              duration: 90,
              reduceMotion: ReduceMotion.System,
            });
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
        <View style={[styles.surfaceClip, contentStyle]}>
          {children}
          {!disableImpactMark ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.impactMark,
                {
                  borderColor: impactBorderColor,
                  backgroundColor: impactFillColor,
                },
                impactMarkStyle,
              ]}
            />
          ) : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  surfaceClip: {
    overflow: 'hidden',
  },
  impactMark: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: IMPACT_MARK_SIZE,
    height: IMPACT_MARK_SIZE,
    borderRadius: IMPACT_MARK_SIZE / 2,
    borderWidth: 1,
  },
});
