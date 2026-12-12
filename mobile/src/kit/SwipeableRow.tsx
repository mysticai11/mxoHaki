/**
 * HAKI SwipeableRow — Zero-Bleed Destructive Swipe Action Container
 *
 * Guarantees:
 * - `Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-12, 12])` so vertical scrolling
 *   is never stolen and horizontal swipes activate cleanly.
 * - Crimson `Delete` tray is STRICTLY `opacity: 0` and `pointerEvents="none"` until the row
 *   is swiped past `-12dp`, eliminating any crimson edge bleed at rest.
 * - Strict Split-Node Rule; zero `TouchableOpacity`, zero `android_ripple`.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { rubberBand } from '../motion/engine';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';

export interface SwipeableRowProps {
  readonly children: React.ReactNode;
  readonly onDelete: () => void;
  readonly deleteLabel?: string;
  readonly radius?: number;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

const TRAY_WIDTH = 92;
const REVEAL_THRESHOLD_DP = MOTION_THRESHOLDS.swipeRevealMinDp; // 12dp

export function SwipeableRow({
  children,
  onDelete,
  deleteLabel = 'Delete',
  radius = RADII.cardCompact,
  disabled = false,
  style,
  testID,
}: SwipeableRowProps): React.ReactElement {
  const { palette } = useTheme();
  const translateXSV = useSharedValue(0);
  const startXSV = useSharedValue(0);
  const trayInteractiveSV = useSharedValue(0);
  const [isTrayInteractive, setIsTrayInteractive] = useState(false);

  const syncTrayInteractive = useCallback((interactive: boolean) => {
    setIsTrayInteractive(interactive);
  }, []);

  const closeRow = useCallback(() => {
    translateXSV.value = withSpring(0, SPRING_PRESETS.settle);
    trayInteractiveSV.value = 0;
    setIsTrayInteractive(false);
  }, [translateXSV, trayInteractiveSV]);

  const handleDeletePress = useCallback(() => {
    tactile.hydraulicRelease();
    closeRow();
    onDelete();
  }, [closeRow, onDelete]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (disabled) return;
      if (event.nativeEvent.actionName === 'delete') {
        handleDeletePress();
      }
    },
    [disabled, handleDeletePress]
  );

  const fireSnapHaptic = useCallback(() => {
    tactile.navTap();
  }, []);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .activeOffsetX([-12, 12])
        .failOffsetY([-12, 12])
        .onStart(() => {
          'worklet';
          cancelAnimation(translateXSV);
          startXSV.value = translateXSV.value;
        })
        .onUpdate((event) => {
          'worklet';
          const rawX = startXSV.value + event.translationX;
          let boundedX = rawX;
          if (rawX > 0) {
            boundedX = rubberBand(rawX, 18, 0.35);
          } else if (rawX < -TRAY_WIDTH) {
            boundedX = -TRAY_WIDTH + rubberBand(rawX + TRAY_WIDTH, 26, 0.45);
          }
          translateXSV.value = boundedX;

          const shouldEnable = boundedX < -REVEAL_THRESHOLD_DP ? 1 : 0;
          if (shouldEnable !== trayInteractiveSV.value) {
            trayInteractiveSV.value = shouldEnable;
            scheduleOnRN(syncTrayInteractive, shouldEnable === 1);
          }
        })
        .onEnd((event) => {
          'worklet';
          const projected = translateXSV.value + event.velocityX * 0.08;
          if (projected < -(TRAY_WIDTH * 0.48)) {
            translateXSV.value = withSpring(-TRAY_WIDTH, SPRING_PRESETS.settle);
            if (trayInteractiveSV.value !== 1) {
              trayInteractiveSV.value = 1;
              scheduleOnRN(syncTrayInteractive, true);
            }
            scheduleOnRN(fireSnapHaptic);
          } else {
            translateXSV.value = withSpring(0, SPRING_PRESETS.settle);
            if (trayInteractiveSV.value !== 0) {
              trayInteractiveSV.value = 0;
              scheduleOnRN(syncTrayInteractive, false);
            }
          }
        }),
    [disabled, fireSnapHaptic, startXSV, syncTrayInteractive, translateXSV, trayInteractiveSV]
  );

  const rowAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateXSV.value }],
  }));

  // Strictly opacity 0 until dragged past -12dp
  const trayAnimatedStyle = useAnimatedStyle(() => {
    const absDrag = -translateXSV.value;
    if (absDrag <= REVEAL_THRESHOLD_DP) {
      return { opacity: 0 };
    }
    const opacity = interpolate(
      absDrag,
      [REVEAL_THRESHOLD_DP, TRAY_WIDTH * 0.72],
      [0, 1],
      'clamp'
    );
    return { opacity };
  });

  return (
    <View
      style={[styles.outer, { borderRadius: radius }, style]}
      testID={testID}
      accessibilityActions={disabled ? undefined : [{ name: 'delete', label: deleteLabel }]}
      onAccessibilityAction={disabled ? undefined : handleAccessibilityAction}
    >
      {/* Crimson Delete Tray — hidden & pointerEvents="none" until dragged past -12dp */}
      <Animated.View
        pointerEvents={isTrayInteractive ? 'auto' : 'none'}
        accessibilityElementsHidden={!isTrayInteractive}
        importantForAccessibility={isTrayInteractive ? 'yes' : 'no-hide-descendants'}
        style={[
          styles.trayContainer,
          {
            borderRadius: radius,
            backgroundColor: palette.danger,
          },
          trayAnimatedStyle,
        ]}
      >
        <Pressable
          onPress={handleDeletePress}
          style={styles.deleteButton}
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
        >
          <Trash2 size={17} strokeWidth={2} color={palette.dangerInk} />
          <Text style={[styles.deleteLabel, { color: palette.dangerInk }]} numberOfLines={1}>
            {deleteLabel}
          </Text>
        </Pressable>
      </Animated.View>

      {/* Foreground Sliding Row */}
      <GestureDetector gesture={panGesture}>
        <Animated.View style={rowAnimatedStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'relative',
    overflow: 'hidden',
  },
  trayContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
  },
  deleteButton: {
    width: TRAY_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  deleteLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
});
