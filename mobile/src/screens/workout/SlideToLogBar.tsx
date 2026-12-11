/**
 * HAKI SlideToLogBar — Flagship One-Thumb Tap-or-Slide Commit Bar (Round B — B1.2)
 *
 * Guarantees:
 * - Instant tap OR right-thumb slide (`74%` magnetic snap) on unlogged sets.
 * - `500 ms` double-log lock (`commitLockUntilRef`) preventing accidental double commits.
 * - Single clean `withTiming(0, { duration: 150 })` reset in `onFinalize` (zero sticky thumb).
 * - In Update mode (`isCompleted === true`), sliding is disabled and the bar behaves as a
 *   clean 1-tap primary action with honest `"TAP TO SAVE CHANGES"` sublabel & check icon.
 * - Full VoiceOver & TalkBack support (`accessibilityRole="button"`, `accessibilityActions`,
 *   `onAccessibilityTap`) without duplicate touch `onPress` double-firing.
 * - Strict Split-Node Rule; zero `runOnJS`, zero `StyleSheet.absoluteFill*`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { tactile } from '../../native/tactile';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../../theme';

export interface SlideToLogBarProps {
  readonly label: string;
  readonly sublabel?: string;
  readonly isPR?: boolean;
  readonly isCompleted?: boolean;
  readonly disabled?: boolean;
  readonly onCommit: () => void;
  readonly testID?: string;
}

const TRACK_PADDING = 4;
const THUMB_SIZE = 46;
const SNAP_THRESHOLD = 0.74;
const COMMIT_LOCK_MS = 500;

export function SlideToLogBar({
  label,
  sublabel,
  isPR = false,
  isCompleted = false,
  disabled = false,
  onCommit,
  testID,
}: SlideToLogBarProps): React.ReactElement {
  const { palette } = useTheme();
  const [trackWidth, setTrackWidth] = useState<number>(300);

  const trackWidthSV = useSharedValue<number>(300);
  const dragXSV = useSharedValue<number>(0);
  const crossedSnapSV = useSharedValue<number>(0);
  const commitLockUntilRef = useRef<number>(0);

  const maxTravel = Math.max(1, trackWidth - TRACK_PADDING * 2 - THUMB_SIZE);
  const resolvedSublabel =
    sublabel ?? (isCompleted ? 'TAP TO SAVE CHANGES' : 'TAP OR SLIDE RIGHT');

  // Always snap thumb cleanly back to resting origin if mode changes to Update / disabled
  useEffect(() => {
    if (isCompleted || disabled) {
      dragXSV.value = withTiming(0, { duration: 150 });
      crossedSnapSV.value = 0;
    }
  }, [crossedSnapSV, disabled, dragXSV, isCompleted]);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const w = Math.round(e.nativeEvent.layout.width);
      if (w > 0) {
        setTrackWidth(w);
        trackWidthSV.value = w;
      }
    },
    [trackWidthSV]
  );

  const fireMagneticSnap = useCallback(() => {
    tactile.magneticSnap();
  }, []);

  const fireCommit = useCallback(() => {
    if (disabled) return;
    const now = Date.now();
    if (now < commitLockUntilRef.current) return;
    commitLockUntilRef.current = now + COMMIT_LOCK_MS;
    onCommit();
  }, [disabled, onCommit]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'activate') {
        fireCommit();
      }
    },
    [fireCommit]
  );

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!disabled && !isCompleted)
      .activeOffsetX([8, 999])
      .failOffsetY([-12, 12])
      .onBegin(() => {
        'worklet';
        crossedSnapSV.value = 0;
      })
      .onUpdate((e) => {
        'worklet';
        const maxX = Math.max(1, trackWidthSV.value - TRACK_PADDING * 2 - THUMB_SIZE);
        const clamped = Math.max(0, Math.min(maxX, e.translationX));
        dragXSV.value = clamped;
        const progress = clamped / maxX;
        if (progress >= SNAP_THRESHOLD && crossedSnapSV.value === 0) {
          crossedSnapSV.value = 1;
          scheduleOnRN(fireMagneticSnap);
        } else if (progress < SNAP_THRESHOLD - 0.06 && crossedSnapSV.value === 1) {
          crossedSnapSV.value = 0;
        }
      })
      .onEnd((e) => {
        'worklet';
        const maxX = Math.max(1, trackWidthSV.value - TRACK_PADDING * 2 - THUMB_SIZE);
        const progress = dragXSV.value / maxX;
        const fastFlick = e.velocityX > 650 && progress > 0.35;
        if (progress >= SNAP_THRESHOLD || fastFlick) {
          scheduleOnRN(fireCommit);
        }
      })
      .onFinalize(() => {
        'worklet';
        crossedSnapSV.value = 0;
        dragXSV.value = withTiming(0, { duration: 150 });
      });

    const tap = Gesture.Tap()
      .enabled(!disabled)
      .maxDuration(280)
      .maxDistance(12)
      .onEnd((_e, success) => {
        'worklet';
        if (success) {
          scheduleOnRN(fireCommit);
        }
      });

    return isCompleted ? tap : Gesture.Race(pan, tap);
  }, [
    crossedSnapSV,
    disabled,
    dragXSV,
    fireCommit,
    fireMagneticSnap,
    isCompleted,
    trackWidthSV,
  ]);

  const thumbAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragXSV.value }],
  }));

  const fillAnimatedStyle = useAnimatedStyle(() => {
    const maxX = Math.max(1, trackWidthSV.value - TRACK_PADDING * 2 - THUMB_SIZE);
    const pct = Math.min(1, dragXSV.value / maxX);
    return {
      width: TRACK_PADDING + THUMB_SIZE + dragXSV.value,
      opacity: interpolate(pct, [0, 0.12, 1], [0, 0.22, 0.38], 'clamp'),
    };
  });

  const labelAnimatedStyle = useAnimatedStyle(() => {
    const maxX = Math.max(1, trackWidthSV.value - TRACK_PADDING * 2 - THUMB_SIZE);
    const pct = Math.min(1, dragXSV.value / maxX);
    return {
      opacity: interpolate(pct, [0, 0.65, 1], [1, 0.45, 0.2], 'clamp'),
    };
  });

  const borderColor = isPR
    ? palette.copper
    : isCompleted
      ? palette.accentBorder
      : palette.ctaBg;

  const trackBg = isPR
    ? palette.copperSoft
    : isCompleted
      ? palette.accentSoft
      : palette.ctaBg;

  const primaryTextColor = isPR
    ? palette.copperText
    : isCompleted
      ? palette.accentBright
      : palette.ctaText;

  const thumbBg = isPR
    ? palette.copper
    : isCompleted
      ? palette.accentBright
      : palette.bg;

  const thumbIconColor = isPR
    ? '#FFFFFF'
    : isCompleted
      ? palette.accentInk
      : palette.textPrimary;

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        onLayout={handleLayout}
        accessibilityRole="button"
        accessibilityLabel={resolvedSublabel ? `${label}, ${resolvedSublabel}` : label}
        accessibilityHint={
          isCompleted ? 'Tap to save changes to this set' : 'Tap or slide right to log set'
        }
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: 'activate', label }]}
        onAccessibilityAction={handleAccessibilityAction}
        onAccessibilityTap={fireCommit}
        testID={testID}
        style={[
          styles.track,
          {
            backgroundColor: trackBg,
            borderColor,
            opacity: disabled ? 0.45 : 1,
          },
        ]}
      >
        {/* Sliding magnetic fill rail (unlogged sets only) */}
        {!isCompleted ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.slideFill,
              {
                backgroundColor: isPR ? palette.copper : palette.accentBright,
              },
              fillAnimatedStyle,
            ]}
          />
        ) : null}

        {/* Center text prompt */}
        <Animated.View pointerEvents="none" style={[styles.centerLabelWrap, labelAnimatedStyle]}>
          <View style={styles.labelLine}>
            {isPR ? (
              <View style={[styles.prDot, { backgroundColor: palette.copper }]} />
            ) : null}
            <Text
              numberOfLines={1}
              style={[styles.labelText, { color: primaryTextColor }]}
            >
              {label}
            </Text>
          </View>
          {resolvedSublabel ? (
            <Text
              numberOfLines={1}
              style={[
                styles.sublabelText,
                {
                  color: isPR
                    ? palette.copperText
                    : isCompleted
                      ? palette.textSecondary
                      : palette.ctaText,
                },
              ]}
            >
              {resolvedSublabel}
            </Text>
          ) : null}
        </Animated.View>

        {/* Left thumb puck (stationary check badge in Update mode, slides on unlogged sets) */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              backgroundColor: thumbBg,
            },
            thumbAnimatedStyle,
          ]}
        >
          {isCompleted ? (
            <Check size={18} strokeWidth={2.5} color={thumbIconColor} />
          ) : (
            <ChevronRight size={20} strokeWidth={2.4} color={thumbIconColor} />
          )}
        </Animated.View>

        {/* Subtle right chevron cue ONLY when sliding is enabled */}
        {!isCompleted && maxTravel > 80 ? (
          <View pointerEvents="none" style={styles.rightHint}>
            <ChevronRight
              size={15}
              strokeWidth={2}
              color={primaryTextColor}
              style={{ opacity: 0.48 }}
            />
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    minHeight: 54,
    borderRadius: RADII.button,
    borderWidth: 1,
    padding: TRACK_PADDING,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  slideFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.button - 1,
  },
  thumb: {
    borderRadius: RADII.button - 3,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  centerLabelWrap: {
    position: 'absolute',
    top: 0,
    right: 34,
    bottom: 0,
    left: THUMB_SIZE + 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  prDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  labelText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
    letterSpacing: -0.1,
  },
  sublabelText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    opacity: 0.78,
    marginTop: 1,
  },
  rightHint: {
    position: 'absolute',
    right: 14,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
});
