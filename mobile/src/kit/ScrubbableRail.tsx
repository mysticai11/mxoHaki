/**
 * HAKI ScrubbableRail — Recessed Concentric Segmented Rail with Velocity-Projected Snap (Round B — B2.2)
 *
 * Guarantees:
 * - Outer `RecessedWell` track (`radius: 16`, `padding: 4`) + concentric sliding thumb
 *   (`radius: concentricRadius(16, 4) = 12`).
 * - Equal-width no-clip segments (`flex: 1`, `minWidth: 0`, `numberOfLines={1}`,
 *   `adjustsFontSizeToFit`) so labels like `Weekly Split` never clip.
 * - Re-syncs `thumbX` & `thumbIndexSV` cleanly on BOTH `selectedIndex` AND `trackWidth`
 *   transitions (including hidden-tab `display: 'none'` `0 -> W` mounts).
 * - `Gesture.Pan().activeOffsetX([-8, 8]).failOffsetY([-12, 12])` so horizontal scrubbing
 *   locks cleanly while vertical ScrollView scrolling is never stolen.
 * - Commits final value inside `React.startTransition` with zero trailing flick streaks.
 */

import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { clampNumber, projectVelocity, rubberBand } from '../motion/engine';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import {
  concentricRadius,
  NATIVE_FONT_FAMILY,
  RADII,
  useTheme,
} from '../theme';
import { RecessedWell } from './RecessedWell';

export interface ScrubbableRailOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface ScrubbableRailProps<T extends string> {
  readonly options: readonly ScrubbableRailOption<T>[];
  readonly value: T;
  readonly onChange: (nextValue: T) => void;
  readonly height?: number;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

const TRACK_RADIUS = RADII.well; // 16
const TRACK_PADDING = 4;
const THUMB_RADIUS = concentricRadius(TRACK_RADIUS, TRACK_PADDING); // 12

interface SegmentLabelProps {
  readonly label: string;
  readonly index: number;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelectIndex: (idx: number) => void;
  readonly thumbIndexSV: SharedValue<number>;
  readonly activeColor: string;
  readonly inactiveColor: string;
}

function SegmentLabel({
  label,
  index,
  selected,
  disabled,
  onSelectIndex,
  thumbIndexSV,
  activeColor,
  inactiveColor,
}: SegmentLabelProps): React.ReactElement {
  const animatedTextStyle = useAnimatedStyle(() => {
    const dist = Math.min(1, Math.abs(thumbIndexSV.value - index));
    return {
      color: interpolateColor(dist, [0, 1], [activeColor, inactiveColor]),
    };
  });

  return (
    <Pressable
      disabled={disabled}
      onPress={() => onSelectIndex(index)}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected, disabled }}
      style={styles.segmentCell}
    >
      <Animated.Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        style={[styles.segmentText, animatedTextStyle]}
      >
        {label}
      </Animated.Text>
    </Pressable>
  );
}

export function ScrubbableRail<T extends string>({
  options,
  value,
  onChange,
  height = 46,
  disabled = false,
  style,
  accessibilityLabel,
  testID,
}: ScrubbableRailProps<T>): React.ReactElement {
  const { palette } = useTheme();
  const count = Math.max(1, options.length);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const [trackWidth, setTrackWidth] = useState(0);
  const prevTrackWidthRef = useRef<number>(0);
  const innerWidthSV = useSharedValue(0);
  const thumbX = useSharedValue(0);
  const startThumbX = useSharedValue(0);
  const thumbIndexSV = useSharedValue(selectedIndex);
  const lastDetentSV = useSharedValue(selectedIndex);

  const segWidth = trackWidth > 0 ? trackWidth / count : 0;

  useEffect(() => {
    innerWidthSV.value = trackWidth;
    if (trackWidth <= 0) return;
    const sw = trackWidth / count;
    const targetX = selectedIndex * sw;
    const wasHiddenOrUnmeasured = prevTrackWidthRef.current <= 0;
    prevTrackWidthRef.current = trackWidth;

    if (wasHiddenOrUnmeasured) {
      // Snap synchronously when emerging from display:'none' / 0 width so thumb never desyncs
      thumbX.value = targetX;
      thumbIndexSV.value = selectedIndex;
    } else {
      thumbX.value = withSpring(targetX, SPRING_PRESETS.thumb);
      thumbIndexSV.value = withSpring(selectedIndex, SPRING_PRESETS.thumb);
    }
    lastDetentSV.value = selectedIndex;
  }, [count, innerWidthSV, lastDetentSV, selectedIndex, thumbIndexSV, thumbX, trackWidth]);

  const handleInnerLayout = useCallback((event: LayoutChangeEvent) => {
    const w = Math.round(event.nativeEvent.layout.width);
    if (w > 0) {
      setTrackWidth((prev) => (prev === w ? prev : w));
    }
  }, []);

  const fireDetentFeedback = useCallback((direction: 1 | -1 = 1) => {
    tactile.scrubDetent(0.5, direction, { silentAudio: true });
  }, []);

  const commitSelectionIndex = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(options.length - 1, index));
      const option = options[clamped];
      if (!option || option.value === value) return;
      startTransition(() => {
        onChange(option.value);
      });
    },
    [onChange, options, value]
  );

  const handleSelectSegmentPress = useCallback(
    (index: number) => {
      if (disabled) return;
      const clamped = Math.max(0, Math.min(options.length - 1, index));
      if (trackWidth > 0) {
        const sw = trackWidth / count;
        thumbX.value = withSpring(clamped * sw, SPRING_PRESETS.thumb);
        thumbIndexSV.value = withSpring(clamped, SPRING_PRESETS.thumb);
        lastDetentSV.value = clamped;
      }
      if (clamped !== selectedIndex) {
        const dir: 1 | -1 = clamped > selectedIndex ? 1 : -1;
        fireDetentFeedback(dir);
        commitSelectionIndex(clamped);
      }
    },
    [
      commitSelectionIndex,
      count,
      disabled,
      fireDetentFeedback,
      lastDetentSV,
      options.length,
      selectedIndex,
      thumbIndexSV,
      thumbX,
      trackWidth,
    ]
  );

  const composedGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!disabled && count > 1)
      .activeOffsetX([-8, 8])
      .failOffsetY([-12, 12])
      .onStart(() => {
        'worklet';
        startThumbX.value = thumbX.value;
      })
      .onUpdate((event) => {
        'worklet';
        const w = innerWidthSV.value;
        if (w <= 0) return;
        const sw = w / count;
        const maxTrackX = (count - 1) * sw;
        const rawX = startThumbX.value + event.translationX;

        let boundedX = rawX;
        if (rawX < 0) {
          boundedX = rubberBand(rawX, Math.min(22, sw * 0.25), 0.52);
        } else if (rawX > maxTrackX) {
          boundedX =
            maxTrackX + rubberBand(rawX - maxTrackX, Math.min(22, sw * 0.25), 0.52);
        }

        thumbX.value = boundedX;
        const floatIndex = clampNumber(boundedX / sw, 0, count - 1);
        thumbIndexSV.value = floatIndex;

        const nearest = Math.round(floatIndex);
        if (nearest !== lastDetentSV.value) {
          const dir: 1 | -1 = nearest > lastDetentSV.value ? 1 : -1;
          lastDetentSV.value = nearest;
          scheduleOnRN(fireDetentFeedback, dir);
        }
      })
      .onEnd((event) => {
        'worklet';
        const w = innerWidthSV.value;
        if (w <= 0) return;
        const sw = w / count;
        const projectedX = projectVelocity(
          thumbX.value,
          event.velocityX,
          MOTION_THRESHOLDS.railVelocityProjectionSec
        );
        const targetIndex = clampNumber(Math.round(projectedX / sw), 0, count - 1);
        thumbX.value = withSpring(targetIndex * sw, SPRING_PRESETS.thumb);
        thumbIndexSV.value = withSpring(targetIndex, SPRING_PRESETS.thumb);
        if (targetIndex !== lastDetentSV.value) {
          const dir: 1 | -1 = targetIndex > lastDetentSV.value ? 1 : -1;
          lastDetentSV.value = targetIndex;
          scheduleOnRN(fireDetentFeedback, dir);
        }
        scheduleOnRN(commitSelectionIndex, targetIndex);
      });

    return pan;
  }, [
    commitSelectionIndex,
    count,
    disabled,
    fireDetentFeedback,
    innerWidthSV,
    lastDetentSV,
    startThumbX,
    thumbIndexSV,
    thumbX,
  ]);

  const thumbAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
  }));

  const thumbHeight = Math.max(36, height - TRACK_PADDING * 2);

  return (
    <View
      style={style}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <RecessedWell radius={TRACK_RADIUS} padding={TRACK_PADDING}>
        <GestureDetector gesture={composedGesture}>
          <View
            onLayout={handleInnerLayout}
            style={[styles.trackInner, { minHeight: thumbHeight, opacity: disabled ? 0.45 : 1 }]}
          >
            {segWidth > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.thumb,
                  {
                    width: segWidth,
                    height: thumbHeight,
                    borderRadius: THUMB_RADIUS,
                    borderColor: palette.borderStrong,
                    backgroundColor: palette.elevated,
                  },
                  thumbAnimatedStyle,
                ]}
              >
                <LinearGradient
                  colors={palette.elevatedGradient}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fullFill}
                />
                <View
                  style={[
                    styles.thumbTopLip,
                    { backgroundColor: palette.topSpecularLip },
                  ]}
                />
              </Animated.View>
            ) : null}

            <View style={styles.labelsRow}>
              {options.map((option, idx) => (
                <SegmentLabel
                  key={option.value}
                  label={option.label}
                  index={idx}
                  selected={idx === selectedIndex}
                  disabled={disabled}
                  onSelectIndex={handleSelectSegmentPress}
                  thumbIndexSV={thumbIndexSV}
                  activeColor={palette.textPrimary}
                  inactiveColor={palette.textMuted}
                />
              ))}
            </View>
          </View>
        </GestureDetector>
      </RecessedWell>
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
  trackInner: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
  },
  thumb: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderWidth: 1,
    overflow: 'hidden',
  },
  thumbTopLip: {
    position: 'absolute',
    top: 0,
    left: 8,
    right: 8,
    height: 1,
  },
  labelsRow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  segmentCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segmentText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
    letterSpacing: -0.1,
    textAlign: 'center',
  },
});
