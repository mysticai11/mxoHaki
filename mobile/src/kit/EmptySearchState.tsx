/**
 * HAKI EmptySearchState — Reusable Zero-Result Search & Filter Feedback (UX-022)
 */

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, useTheme } from '../theme';
import { TactilePressable } from './TactilePressable';

export interface EmptySearchStateProps {
  readonly query?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly clearLabel?: string;
  readonly onClear?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}

export function EmptySearchState({
  query,
  title,
  subtitle = 'Try a different muscle group, equipment type, or clear your filter.',
  clearLabel = 'Clear search',
  onClear,
  style,
}: EmptySearchStateProps): React.ReactElement {
  const { palette } = useTheme();
  const trimmed = query?.trim() ?? '';
  const heading =
    title ?? (trimmed.length > 0 ? `No matches for "${trimmed}"` : 'No matching exercises');

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.well, borderColor: palette.border },
        style,
      ]}
    >
      <Text style={[styles.title, { color: palette.textPrimary }]}>{heading}</Text>
      <Text style={[styles.subtitle, { color: palette.textMuted }]}>{subtitle}</Text>
      {onClear ? (
        <TactilePressable
          onPress={() => {
            tactile.navTap();
            onClear();
          }}
          hitSlop={8}
          pressedScale={0.95}
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          contentStyle={[
            styles.clearBtn,
            { backgroundColor: palette.surface, borderColor: palette.borderStrong },
          ]}
        >
          <Text style={[styles.clearText, { color: palette.textPrimary }]}>
            {clearLabel}
          </Text>
        </TactilePressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 7,
  },
  title: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  clearBtn: {
    marginTop: 4,
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
});
