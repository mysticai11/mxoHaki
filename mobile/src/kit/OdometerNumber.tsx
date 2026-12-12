/**
 * HAKI OdometerNumber — Per-Changed-Digit Vertical Rolling Tabular Counter (Round B — B2.1)
 *
 * Guarantees:
 * - Right-aligned per-digit columns so numeric magnitude changes never shift decimal/ones places.
 * - Uses `JetBrainsMono` + `fontVariant: ['tabular-nums']` + `includeFontPadding: false` on Android.
 * - Strict integer `cellHeight === lineHeight` with `overflow: 'hidden'` so adjacent digits
 *   NEVER bleed or clip vertically on real Android devices.
 * - Cancels prior animations and snaps cleanly during rapid stepping bursts (`< 130 ms`) so
 *   half-digits NEVER overlap or garble.
 * - Strict Split-Node Rule: outer clipped slot `<View>` holds dimensions; inner `<Animated.View>`
 *   exclusively runs `useAnimatedStyle` `translateY`.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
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
  readonly cellHeight: number;
  readonly textStyle: StyleProp<TextStyle>;
}

const DigitDrum = React.memo(function DigitDrum({
  digit,
  cellHeight,
  textStyle,
}: DigitDrumProps): React.ReactElement {
  const offsetY = useSharedValue(-digit * cellHeight);
  const smearSV = useSharedValue(0);
  const lastChangeMsRef = useRef<number>(0);
  const prevDigitRef = useRef<number>(digit);

  useEffect(() => {
    const targetY = -digit * cellHeight;
    if (prevDigitRef.current === digit) {
      cancelAnimation(offsetY);
      cancelAnimation(smearSV);
      offsetY.value = targetY;
      smearSV.value = 0;
      return;
    }
    const delta = Math.abs(digit - prevDigitRef.current);
    prevDigitRef.current = digit;
    const now = Date.now();
    const isRapidBurst = now - lastChangeMsRef.current < 130;
    lastChangeMsRef.current = now;

    cancelAnimation(offsetY);
    cancelAnimation(smearSV);
    const smearPeak = isRapidBurst ? 0.45 : Math.min(1, 0.58 + delta * 0.08);
    if (isRapidBurst) {
      // Crisp snap with tight vertical smear on rapid stepping bursts (zero half-digit garble)
      offsetY.value = withTiming(targetY, {
        duration: 55,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      });
      smearSV.value = withSequence(
        withTiming(smearPeak, {
          duration: 28,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withTiming(0, {
          duration: 50,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        })
      );
    } else {
      offsetY.value = withTiming(targetY, {
        duration: 145,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      });
      // Sakuga vertical directional smear-snap (stretch on launch, crisp micro-recoil settle)
      smearSV.value = withSequence(
        withTiming(smearPeak, {
          duration: 52,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        withSpring(0, {
          stiffness: 440,
          damping: 26,
          mass: 0.6,
          reduceMotion: ReduceMotion.System,
        })
      );
    }
  }, [digit, cellHeight, offsetY, smearSV]);

  const drumAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offsetY.value }],
  }));

  const viewportSmearStyle = useAnimatedStyle(() => {
    const s = smearSV.value;
    return {
      transform: [
        { scaleY: 1 + s * 0.11 },
        { scaleX: 1 - s * 0.045 },
      ],
    };
  });

  return (
    <Animated.View style={[styles.digitViewport, { height: cellHeight }, viewportSmearStyle]}>
      <Animated.View style={drumAnimatedStyle}>
        {DIGITS.map((d) => (
          <View key={d} style={[styles.digitCell, { height: cellHeight }]}>
            <Text style={textStyle} allowFontScaling={false} numberOfLines={1}>
              {d}
            </Text>
          </View>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

export function formatOdometerString(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const safeDecimals = Math.max(0, Math.min(3, Math.round(decimals)));
  if (safeDecimals === 0) return String(Math.round(value));
  return value.toFixed(safeDecimals);
}

export function OdometerNumber({
  value,
  decimals = 0,
  suffix,
  prefix,
  fontSize = 30,
  lineHeight,
  color,
  style,
  textStyle,
  testID,
}: OdometerNumberProps): React.ReactElement {
  const { palette } = useTheme();
  const minSafeCellHeight = Math.ceil(fontSize * 1.3);
  const cellHeight = Math.round(Math.max(lineHeight ?? 0, minSafeCellHeight));
  const formatted = useMemo(() => formatOdometerString(value, decimals), [decimals, value]);
  const chars = useMemo(() => formatted.split(''), [formatted]);

  const resolvedTextStyle = useMemo<StyleProp<TextStyle>>(
    () => [
      styles.monoText,
      TABULAR_NUMS_STYLE,
      {
        fontSize,
        lineHeight: cellHeight,
        color: color ?? palette.textPrimary,
      },
      textStyle,
    ],
    [cellHeight, color, fontSize, palette.textPrimary, textStyle]
  );

  return (
    <View style={[styles.row, style]} testID={testID}>
      {prefix ? (
        <View style={[styles.digitCell, { height: cellHeight }]}>
          <Text style={[resolvedTextStyle, styles.affix]} allowFontScaling={false} numberOfLines={1}>
            {prefix}
          </Text>
        </View>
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
              cellHeight={cellHeight}
              textStyle={resolvedTextStyle}
            />
          );
        }
        return (
          <View key={rightSlotKey} style={[styles.digitCell, { height: cellHeight }]}>
            <Text style={resolvedTextStyle} allowFontScaling={false} numberOfLines={1}>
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
              lineHeight: cellHeight,
            },
          ]}
          allowFontScaling={false}
          numberOfLines={1}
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
    overflow: 'hidden',
  },
  monoText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    letterSpacing: -0.5,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  affix: {
    marginRight: 2,
  },
  suffixText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    marginLeft: 5,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
