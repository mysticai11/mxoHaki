/**
 * HAKI ChoiceChip — Accessible Spring-Physics Radio / Checkbox Option Chip
 *
 * Guarantees:
 * - Crisp Reanimated spring compression (`scale: 0.94`, `translateY: 1`) on press-in and
 *   lively hardware rebound on release (no flat opacity-only blink).
 * - Proper VoiceOver & TalkBack semantics (`accessibilityRole="radio" | "checkbox"`,
 *   `accessibilityState={{ selected, checked: selected, disabled }}`).
 * - Dynamic Type & 320dp safe (`minHeight: 38` + `hitSlop={5}`).
 * - Routes feedback strictly through `tactile`.
 */

import React, { useCallback } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';

export interface ChoiceChipProps {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly role?: 'radio' | 'checkbox';
  readonly disabled?: boolean;
  readonly silent?: boolean;
  readonly accessibilityLabel?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly textStyle?: StyleProp<TextStyle>;
  readonly testID?: string;
}

export function ChoiceChip({
  label,
  selected,
  onPress,
  role = 'radio',
  disabled = false,
  silent = false,
  accessibilityLabel,
  style,
  textStyle,
  testID,
}: ChoiceChipProps): React.ReactElement {
  const { palette } = useTheme();
  const pressSV = useSharedValue(0);

  const handlePressIn = useCallback(() => {
    if (disabled) return;
    pressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
  }, [disabled, pressSV]);

  const handlePressOut = useCallback(() => {
    if (disabled) return;
    pressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
  }, [disabled, pressSV]);

  const handlePress = useCallback(() => {
    if (disabled) return;
    if (!silent) {
      tactile.scrubDetent(0.45, 1, { silentAudio: true });
    }
    onPress();
  }, [disabled, onPress, silent]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = pressSV.value;
    return {
      transform: [
        { translateY: p * 1.2 },
        { scale: 1 - p * 0.055 },
      ],
    };
  });

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      disabled={disabled}
      hitSlop={5}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected, disabled }}
      testID={testID}
      style={style}
    >
      <Animated.View
        style={[
          styles.chip,
          {
            backgroundColor: selected ? palette.ctaBg : palette.surface,
            borderColor: selected ? palette.ctaBg : palette.border,
            opacity: disabled ? 0.42 : 1,
          },
          animatedStyle,
        ]}
      >
        <Text
          numberOfLines={2}
          style={[
            styles.label,
            { color: selected ? palette.ctaText : palette.textSecondary },
            textStyle,
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.chip,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  label: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
    textAlign: 'center',
  },
});
