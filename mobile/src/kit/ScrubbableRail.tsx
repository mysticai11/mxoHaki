/**
 * HAKI ScrubbableRail — Recessed Concentric Segmented Rail with Instant Tap & Velocity Snap
 *
 * Guarantees:
 * - Outer `RecessedWell` track (`radius: 16`, `padding: 4`) + concentric sliding thumb
 *   (`radius: concentricRadius(16, 4) = 12`).
 * - Equal-width no-clip segments (`flex: 1`, `minWidth: 0`, `numberOfLines={1}`,
 *   `adjustsFontSizeToFit`) so labels never clip.
 * - Uses `Gesture.Exclusive(pan, tap)` directly on the track so tapping ANY segment
 *   switches BOTH the thumb AND screen content immediately with zero Pressable/Pan fight
 *   and zero `startTransition` desync.
 * - Tactile thumb squash (`scaleY: 0.94`, `scaleX: 1.03`) while pressing/scrubbing.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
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
  readonly thumbIndexSV: SharedValue<number>;
  readonly activeColor: string;
  readonly inactiveColor: string;
  readonly onActivateIndex: (index: number) => void;
}

function SegmentLabel({
  label,
  index,
  selected,
  disabled,
  thumbIndexSV,
  activeColor,
  inactiveColor,
  onActivateIndex,
}: SegmentLabelProps): React.ReactElement {
  const animatedTextStyle = useAnimatedStyle(() => {
    const dist = Math.min(1, Math.abs(thumbIndexSV.value - index));
    return {
      color: interpolateColor(dist, [0, 1], [activeColor, inactiveColor]),
    };
  });

  const handleA11yAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (disabled) return;
      if (event.nativeEvent.actionName === 'activate') {
        onActivateIndex(index);
      }
    },
    [disabled, index, onActivateIndex]
  );

  const handleA11yTap = useCallback(() => {
    if (disabled) return;
    onActivateIndex(index);
  }, [disabled, index, onActivateIndex]);

  return (
    <View
      accessible
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected, disabled }}
      accessibilityActions={disabled ? undefined : [{ name: 'activate', label }]}
      onAccessibilityAction={disabled ? undefined : handleA11yAction}
      onAccessibilityTap={disabled ? undefined : handleA11yTap}
      style={styles.segmentCell}
    >
      <Animated.Text
        pointerEvents="none"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        style={[styles.segmentText, animatedTextStyle]}
      >
        {label}
      </Animated.Text>
    </View>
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
  const { palette, isDark } = useTheme();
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
  const thumbPressSV = useSharedValue(0);
  const smearSV = useSharedValue(0);
  const impactXSV = useSharedValue(0);
  const impactScaleSV = useSharedValue(0.35);
  const impactOpacitySV = useSharedValue(0);

  const segWidth = trackWidth > 0 ? trackWidth / count : 0;

  useEffect(() => {
    innerWidthSV.value = trackWidth;
    if (trackWidth <= 0) return;
    const sw = trackWidth / count;
    const targetX = selectedIndex * sw;
    const wasHiddenOrUnmeasured = prevTrackWidthRef.current <= 0;
    prevTrackWidthRef.current = trackWidth;

    if (wasHiddenOrUnmeasured) {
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
      onChange(option.value);
    },
    [onChange, options, value]
  );

  const composedGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!disabled && count > 1)
      .activeOffsetX([-10, 10])
      .failOffsetY([-12, 12])
      .onStart(() => {
        'worklet';
        cancelAnimation(thumbX);
        cancelAnimation(thumbIndexSV);
        startThumbX.value = thumbX.value;
        thumbPressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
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
        // Directional velocity smear proportional to horizontal scrub speed
        smearSV.value = clampNumber(Math.abs(event.velocityX) / 1400, 0, 1);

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
        smearSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
        if (targetIndex !== lastDetentSV.value) {
          const dir: 1 | -1 = targetIndex > lastDetentSV.value ? 1 : -1;
          lastDetentSV.value = targetIndex;
          scheduleOnRN(fireDetentFeedback, dir);
        }
        scheduleOnRN(commitSelectionIndex, targetIndex);
      })
      .onFinalize(() => {
        'worklet';
        thumbPressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
        smearSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
      });

    const tap = Gesture.Tap()
      .enabled(!disabled && count > 1)
      .maxDuration(450)
      .maxDistance(18)
      .onBegin(() => {
        'worklet';
        thumbPressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
      })
      .onEnd((event, success) => {
        'worklet';
        if (!success) return;
        const w = innerWidthSV.value;
        if (w <= 0) return;
        const sw = w / count;
        const targetIndex = clampNumber(Math.floor(event.x / sw), 0, count - 1);
        const jumpDist = Math.abs(targetIndex - lastDetentSV.value);
        // Low-luminance tap impact mark at tapped segment center
        impactXSV.value = targetIndex * sw + sw * 0.5;
        impactScaleSV.value = 0.3;
        impactScaleSV.value = withTiming(1.5, {
          duration: 210,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        });
        impactOpacitySV.value = withSequence(
          withTiming(1, { duration: 32, reduceMotion: ReduceMotion.System }),
          withTiming(0, {
            duration: 185,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          })
        );
        // Directional smear-stretch pulse when thumb jumps across segments
        if (jumpDist > 0) {
          smearSV.value = withSequence(
            withTiming(Math.min(1, 0.55 + jumpDist * 0.25), {
              duration: 68,
              easing: Easing.out(Easing.quad),
              reduceMotion: ReduceMotion.System,
            }),
            withSpring(0, SPRING_PRESETS.pressReleaseQuick)
          );
        }
        thumbX.value = withSpring(targetIndex * sw, SPRING_PRESETS.thumb);
        thumbIndexSV.value = withSpring(targetIndex, SPRING_PRESETS.thumb);
        if (targetIndex !== lastDetentSV.value) {
          const dir: 1 | -1 = targetIndex > lastDetentSV.value ? 1 : -1;
          lastDetentSV.value = targetIndex;
          scheduleOnRN(fireDetentFeedback, dir);
        }
        scheduleOnRN(commitSelectionIndex, targetIndex);
      })
      .onFinalize(() => {
        'worklet';
        thumbPressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    commitSelectionIndex,
    count,
    disabled,
    fireDetentFeedback,
    impactOpacitySV,
    impactScaleSV,
    impactXSV,
    innerWidthSV,
    lastDetentSV,
    smearSV,
    startThumbX,
    thumbIndexSV,
    thumbPressSV,
    thumbX,
  ]);

  const thumbAnimatedStyle = useAnimatedStyle(() => {
    const p = thumbPressSV.value;
    const smear = smearSV.value;
    return {
      transform: [
        { translateX: thumbX.value },
        { scaleX: 1 + p * 0.025 + smear * 0.13 },
        { scaleY: 1 - p * 0.05 - smear * 0.07 },
      ],
    };
  });

  const tapImpactStyle = useAnimatedStyle(() => ({
    opacity: impactOpacitySV.value,
    transform: [
      { translateX: impactXSV.value - 20 },
      { scale: impactScaleSV.value },
    ],
  }));

  const thumbHeight = Math.max(38, height - TRACK_PADDING * 2);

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

            {/* Low-luminance Sakuga tap impact mark inside rail track */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.tapImpactMark,
                {
                  borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(28,25,21,0.10)',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.055)' : 'rgba(28,25,21,0.04)',
                },
                tapImpactStyle,
              ]}
            />

            <View style={styles.labelsRow} pointerEvents="box-none">
              {options.map((option, idx) => (
                <SegmentLabel
                  key={option.value}
                  label={option.label}
                  index={idx}
                  selected={idx === selectedIndex}
                  disabled={disabled}
                  thumbIndexSV={thumbIndexSV}
                  activeColor={palette.textPrimary}
                  inactiveColor={palette.textMuted}
                  onActivateIndex={commitSelectionIndex}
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
    overflow: 'hidden',
  },
  tapImpactMark: {
    position: 'absolute',
    left: 0,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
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
