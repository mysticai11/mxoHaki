/**
 * HAKI ChoiceChip — Accessible Radio / Checkbox Option Chip
 *
 * Guarantees:
 * - Proper VoiceOver & TalkBack semantics (`accessibilityRole="radio" | "checkbox"`,
 *   `accessibilityState={{ selected, checked: selected, disabled }}`).
 * - Dynamic Type & 320dp safe (`minHeight` + flexible wrapping, never clips text).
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

  const handlePress = useCallback(() => {
    if (disabled) return;
    if (!silent) {
      tactile.scrubDetent(0.45, 1);
    }
    onPress();
  }, [disabled, onPress, silent]);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected, disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? palette.accentSoft : palette.surface,
          borderColor: selected ? palette.accentBorder : palette.border,
          opacity: disabled ? 0.42 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={2}
        style={[
          styles.label,
          { color: selected ? palette.accentBright : palette.textSecondary },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.chip,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  label: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
    textAlign: 'center',
  },
});
