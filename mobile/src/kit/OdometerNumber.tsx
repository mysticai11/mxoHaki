/**
 * HAKI OdometerNumber — Per-Changed-Digit Vertical Rolling Tabular Counter
 *
 * Guarantees:
 * - Right-aligned per-digit columns so numeric magnitude changes never shift decimal/ones places.
 * - Uses `JetBrainsMono` + `fontVariant: ['tabular-nums']` for zero horizontal jitter.
 * - Rolls ONLY digits that changed via `SPRING_PRESETS.drum`; static punctuation (`.`, `,`, `-`)
 *   and unchanged digits stay rock-steady.
 * - Strict Split-Node Rule: outer clipped slot `<View>` holds dimensions; inner `<Animated.View>`
 *   exclusively runs `useAnimatedStyle` `translateY`.
 */

import React, { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING_PRESETS } from '../motion/tokens';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../theme';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export interface OdometerNumberProps {
  readonly value: number;
  readonly decimals?: number;
  readonly suffix?: string;
  readonly prefix?: string;
  readonly fontSize?: number;
  readonly lineHeight?: number;
  readonly color?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly textStyle?: StyleProp<TextStyle>;
  readonly testID?: string;
}

interface DigitDrumProps {
  readonly digit: number;
  readonly lineHeight: number;
  readonly textStyle: StyleProp<TextStyle>;
}

function DigitDrum({ digit, lineHeight, textStyle }: DigitDrumProps): React.ReactElement {
  const offsetY = useSharedValue(-digit * lineHeight);

  useEffect(() => {
    offsetY.value = withSpring(-digit * lineHeight, SPRING_PRESETS.drum);
  }, [digit, lineHeight, offsetY]);

  const drumAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offsetY.value }],
  }));

  return (
    <View style={[styles.digitViewport, { height: lineHeight }]}>
      <Animated.View style={drumAnimatedStyle}>
        {DIGITS.map((d) => (
          <View key={d} style={[styles.digitCell, { height: lineHeight }]}>
            <Text style={textStyle} allowFontScaling={false}>
              {d}
            </Text>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

export function formatOdometerString(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const safeDecimals = Math.max(0, Math.min(3, Math.round(decimals)));
  if (safeDecimals === 0) return String(Math.round(value));
  const fixed = value.toFixed(safeDecimals);
  // Trim trailing insignificant zeroes only when decimals is auto-compact? No: keep fixed for stable drum width
  return fixed;
}

export function OdometerNumber({
  value,
  decimals = 0,
  suffix,
  prefix,
  fontSize = 30,
  lineHeight = Math.round(fontSize * 1.18),
  color,
  style,
  textStyle,
  testID,
}: OdometerNumberProps): React.ReactElement {
  const { palette } = useTheme();
  const formatted = useMemo(() => formatOdometerString(value, decimals), [decimals, value]);
  const chars = useMemo(() => formatted.split(''), [formatted]);

  const resolvedTextStyle = useMemo<StyleProp<TextStyle>>(
    () => [
      styles.monoText,
      TABULAR_NUMS_STYLE,
      {
        fontSize,
        lineHeight,
        color: color ?? palette.textPrimary,
      },
      textStyle,
    ],
    [color, fontSize, lineHeight, palette.textPrimary, textStyle]
  );

  return (
    <View style={[styles.row, style]} testID={testID}>
      {prefix ? (
        <Text style={[resolvedTextStyle, styles.affix]} allowFontScaling={false}>
          {prefix}
        </Text>
      ) : null}

      {chars.map((char, idx) => {
        // Right-aligned key index keeps ones/tens/decimal slots stable as magnitude grows
        const rightSlotKey = `slot-${chars.length - 1 - idx}`;
        const parsed = char >= '0' && char <= '9' ? Number(char) : -1;
        if (parsed >= 0) {
          return (
            <DigitDrum
              key={rightSlotKey}
              digit={parsed}
              lineHeight={lineHeight}
              textStyle={resolvedTextStyle}
            />
          );
        }
        return (
          <View key={rightSlotKey} style={[styles.digitCell, { height: lineHeight }]}>
            <Text style={resolvedTextStyle} allowFontScaling={false}>
              {char}
            </Text>
          </View>
        );
      })}

      {suffix ? (
        <Text
          style={[
            styles.suffixText,
            {
              color: palette.textMuted,
              fontSize: Math.max(12, Math.round(fontSize * 0.44)),
              lineHeight,
            },
          ]}
          allowFontScaling={false}
        >
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  digitViewport: {
    overflow: 'hidden',
  },
  digitCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  monoText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    letterSpacing: -0.5,
  },
  affix: {
    marginRight: 2,
  },
  suffixText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    marginLeft: 5,
    paddingTop: 4,
  },
});
