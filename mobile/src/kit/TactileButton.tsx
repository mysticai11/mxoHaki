/**
 * HAKI TactileButton — Machined Hardware Keycap & Tier-1 CTA
 *
 * Guarantees:
 * - Strictly machined `14–16dp` rounded hardware geometry (NEVER `999` pills on CTAs).
 * - Variants: `primary`, `secondary`, `ghost`, `danger`, `icon`, `chip`.
 * - `+1.6dp` Z-travel + volume-preserving `squashX` on press.
 * - Clipped specular highlight sweep across `primary` buttons on commit.
 * - Wired to `haptics` + `audio.playCue(...)`, suppressing release click on cancel/drag-out.
 * - `>= 48dp` effective hit area (`hitSlop` expansion for compact variants).
 * - Zero `TouchableOpacity`, zero `android_ripple`, strict Split-Node Rule.
 */

import React, { useCallback, useRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { squashX } from '../motion/engine';
import { MOTION_DURATIONS, MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';

export type TactileButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'icon'
  | 'chip';

export type TactileButtonSize = 'sm' | 'md' | 'lg';

export interface TactileButtonProps {
  readonly label?: string;
  readonly variant?: TactileButtonVariant;
  readonly size?: TactileButtonSize;
  readonly selected?: boolean;
  readonly leftIcon?: React.ReactNode;
  readonly rightIcon?: React.ReactNode;
  readonly children?: React.ReactNode;
  readonly fullWidth?: boolean;
  readonly disabled?: boolean;
  readonly silent?: boolean;
  readonly onPress?: (origin: { readonly x: number; readonly y: number }) => void;
  readonly onLongPress?: () => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly textStyle?: StyleProp<TextStyle>;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

const MIN_HIT_DP = 48;

export function TactileButton({
  label,
  variant = 'primary',
  size = 'md',
  selected = false,
  leftIcon,
  rightIcon,
  children,
  fullWidth = false,
  disabled = false,
  silent = false,
  onPress,
  onLongPress,
  style,
  textStyle,
  accessibilityLabel,
  testID,
}: TactileButtonProps): React.ReactElement {
  const { palette } = useTheme();
  const pressSV = useSharedValue(0);
  const sweepSV = useSharedValue(-1.2);
  const dragCancelledRef = useRef(false);
  const startCoordRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const isHeavy = variant === 'primary' || variant === 'danger';

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (disabled) return;
      dragCancelledRef.current = false;
      startCoordRef.current = {
        x: event.nativeEvent.pageX,
        y: event.nativeEvent.pageY,
      };
      pressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
    },
    [disabled, pressSV]
  );

  const handleTouchMove = useCallback(
    (event: GestureResponderEvent) => {
      if (disabled || dragCancelledRef.current) return;
      const dist = Math.hypot(
        event.nativeEvent.pageX - startCoordRef.current.x,
        event.nativeEvent.pageY - startCoordRef.current.y
      );
      if (dist > 18) {
        // Finger dragged out: cancel press silently without release click
        dragCancelledRef.current = true;
        pressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
      }
    },
    [disabled, pressSV]
  );

  const handlePressOut = useCallback(() => {
    if (disabled) return;
    pressSV.value = withSpring(
      0,
      isHeavy && !dragCancelledRef.current
        ? SPRING_PRESETS.pressReleaseHeavy
        : SPRING_PRESETS.pressReleaseQuick
    );
  }, [disabled, isHeavy, pressSV]);

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (disabled || dragCancelledRef.current) return;

      if (!silent) {
        if (variant === 'primary') {
          tactile.magneticSnap();
        } else if (variant === 'danger') {
          tactile.hydraulicRelease();
        } else {
          tactile.scrubDetent(0.45, 1);
        }
      }

      if (variant === 'primary') {
        sweepSV.value = -1.2;
        sweepSV.value = withSequence(
          withTiming(1.4, {
            duration: MOTION_DURATIONS.specularSweepMs,
            easing: Easing.out(Easing.cubic),
          }),
          withTiming(-1.2, { duration: 0 })
        );
      }

      onPress?.({
        x: event.nativeEvent.pageX,
        y: event.nativeEvent.pageY,
      });
    },
    [disabled, onPress, silent, sweepSV, variant]
  );

  const animatedCapStyle = useAnimatedStyle(() => {
    const p = pressSV.value;
    const sy = 1 - p * 0.032;
    const sx = squashX(sy, 0.45);
    return {
      transform: [
        { translateY: p * MOTION_THRESHOLDS.buttonPressTravelDp },
        { scaleX: sx },
        { scaleY: sy },
      ],
    };
  });

  const animatedSweepStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sweepSV.value * 180 }, { skewX: '-18deg' }],
    opacity: sweepSV.value > -1.1 && sweepSV.value < 1.35 ? 1 : 0,
  }));

  // Visual sizing & machined radii (14–16dp on CTAs, never 999 pill on primary/secondary)
  const baseHeight =
    variant === 'icon'
      ? size === 'sm'
        ? 38
        : size === 'lg'
          ? 48
          : 44
      : variant === 'chip'
        ? 36
        : size === 'sm'
          ? 40
          : size === 'lg'
            ? 54
            : 48;

  const radius =
    variant === 'icon'
      ? RADII.buttonCompact
      : variant === 'chip'
        ? RADII.chip
        : size === 'lg'
          ? 16
          : RADII.button;

  const padH =
    variant === 'icon'
      ? 0
      : variant === 'chip'
        ? 13
        : size === 'sm'
          ? 14
          : size === 'lg'
            ? 22
            : 18;

  const verticalHitPad = Math.max(0, Math.ceil((MIN_HIT_DP - baseHeight) / 2));
  const horizontalHitPad =
    variant === 'icon' ? Math.max(0, Math.ceil((MIN_HIT_DP - baseHeight) / 2)) : 0;

  let bgColor: string = palette.ctaBg;
  let borderColor: string = 'transparent';
  let fgColor: string = palette.ctaText;
  let showTopLip = false;

  if (variant === 'secondary') {
    bgColor = palette.elevated;
    borderColor = palette.borderStrong;
    fgColor = palette.textPrimary;
    showTopLip = true;
  } else if (variant === 'ghost') {
    bgColor = 'transparent';
    borderColor = 'transparent';
    fgColor = palette.textSecondary;
  } else if (variant === 'danger') {
    bgColor = palette.danger;
    borderColor = palette.dangerBorder;
    fgColor = palette.dangerInk;
    showTopLip = true;
  } else if (variant === 'icon') {
    bgColor = selected ? palette.accentSoft : palette.elevated;
    borderColor = selected ? palette.accentBorder : palette.border;
    fgColor = selected ? palette.accentBright : palette.textPrimary;
    showTopLip = true;
  } else if (variant === 'chip') {
    bgColor = selected ? palette.accentSoft : palette.surface;
    borderColor = selected ? palette.accentBorder : palette.border;
    fgColor = selected ? palette.accentBright : palette.textSecondary;
    showTopLip = !selected;
  }

  return (
    <View style={[fullWidth ? styles.fullWidth : styles.selfWrap, style]} testID={testID}>
      <Pressable
        disabled={disabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        onLongPress={onLongPress}
        onTouchMove={handleTouchMove}
        hitSlop={{
          top: verticalHitPad,
          bottom: verticalHitPad,
          left: horizontalHitPad,
          right: horizontalHitPad,
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled, selected }}
      >
        <Animated.View
          style={[
            styles.cap,
            {
              minHeight: baseHeight,
              height: variant === 'icon' ? baseHeight : undefined,
              minWidth: variant === 'icon' ? baseHeight : undefined,
              paddingVertical: variant === 'icon' ? 0 : 7,
              borderRadius: radius,
              paddingHorizontal: padH,
              backgroundColor: bgColor,
              borderColor,
              borderWidth: variant === 'ghost' ? 0 : 1,
              opacity: disabled ? 0.42 : 1,
            },
            animatedCapStyle,
          ]}
        >
          {showTopLip ? (
            <View
              pointerEvents="none"
              style={[
                styles.topLip,
                {
                  backgroundColor: palette.topSpecularLip,
                  left: Math.max(6, radius * 0.45),
                  right: Math.max(6, radius * 0.45),
                },
              ]}
            />
          ) : null}

          {variant === 'primary' ? (
            <Animated.View
              pointerEvents="none"
              style={[styles.sweepContainer, animatedSweepStyle]}
            >
              <LinearGradient
                colors={palette.specularSweep}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.fullFill}
              />
            </Animated.View>
          ) : null}

          <View style={styles.contentRow}>
            {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
            {children ??
              (label ? (
                <Text
                  numberOfLines={2}
                  style={[
                    styles.label,
                    {
                      color: fgColor,
                      fontSize:
                        variant === 'chip'
                          ? 13
                          : size === 'sm'
                            ? 13
                            : size === 'lg'
                              ? 15
                              : 14,
                    },
                    textStyle,
                  ]}
                >
                  {label}
                </Text>
              ) : null)}
            {rightIcon ? <View style={styles.iconSlot}>{rightIcon}</View> : null}
          </View>
        </Animated.View>
      </Pressable>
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
  fullWidth: {
    width: '100%',
  },
  selfWrap: {
    alignSelf: 'flex-start',
  },
  cap: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  topLip: {
    position: 'absolute',
    top: 0,
    height: 1,
  },
  sweepContainer: {
    position: 'absolute',
    top: -12,
    bottom: -12,
    width: 86,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  label: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    letterSpacing: -0.1,
    textAlign: 'center',
    flexShrink: 1,
  },
});
