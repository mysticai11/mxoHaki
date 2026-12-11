/**
 * HAKI IconButton — Accessible >= 48dp Effective Touch-Target Icon Control
 *
 * Guarantees:
 * - Required `accessibilityLabel` + `accessibilityRole="button"`.
 * - Auto-computes `hitSlop` so effective touch area is always >= 48×48dp even for
 *   36×36dp compact visual buttons.
 * - Routes feedback strictly through `tactile` (zero raw `haptics`/`audio` imports).
 * - Zero `TouchableOpacity`, zero `android_ripple`.
 */

import React, { useCallback } from 'react';
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { tactile } from '../native/tactile';
import { useTheme } from '../theme';

export interface IconButtonProps {
  readonly icon: React.ReactNode;
  readonly accessibilityLabel: string;
  readonly accessibilityHint?: string;
  readonly onPress?: () => void;
  readonly size?: number;
  readonly radius?: number;
  readonly variant?: 'surface' | 'well' | 'ghost' | 'accent' | 'danger';
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly silent?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

const MIN_TOUCH_TARGET_DP = 48;

export function IconButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  size = 38,
  radius,
  variant = 'surface',
  selected = false,
  disabled = false,
  silent = false,
  style,
  testID,
}: IconButtonProps): React.ReactElement {
  const { palette } = useTheme();
  const pad = Math.max(0, Math.ceil((MIN_TOUCH_TARGET_DP - size) / 2));
  const resolvedRadius = radius ?? Math.round(size / 2);

  let backgroundColor: string = palette.surface;
  let borderColor: string = palette.border;
  let borderWidth = 1;

  if (variant === 'well') {
    backgroundColor = palette.well;
    borderColor = palette.border;
  } else if (variant === 'ghost') {
    backgroundColor = 'transparent';
    borderColor = 'transparent';
    borderWidth = 0;
  } else if (variant === 'accent' || selected) {
    backgroundColor = palette.accentSoft;
    borderColor = palette.accentBorder;
  } else if (variant === 'danger') {
    backgroundColor = palette.dangerSoft;
    borderColor = palette.danger;
  }

  const handlePress = useCallback(() => {
    if (disabled) return;
    if (!silent) {
      tactile.scrubDetent(0.45, 1);
    }
    onPress?.();
  }, [disabled, onPress, silent]);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      hitSlop={pad > 0 ? pad : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, selected }}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        {
          width: size,
          height: size,
          borderRadius: resolvedRadius,
          backgroundColor,
          borderColor,
          borderWidth,
          opacity: disabled ? 0.38 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
