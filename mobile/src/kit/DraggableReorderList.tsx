/**
 * HAKI DraggableReorderRow — Gesture-First Vertical Reorder Handle (RNGH 3.3 + Reanimated v4)
 *
 * Architectural Law:
 * - Drag pan gesture is scoped strictly to the subtle left `≡` grip handle (`36×44dp`),
 *   so row taps and horizontal `SwipeableRow` swipe-to-delete never conflict.
 * - Zero `runOnJS` (uses `scheduleOnRN`), zero banned primitives.
 * - Live vertical 120 Hz translation with tactile pickup, slot-cross detent, and drop confirmation.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { useTheme } from '../theme';

export interface DraggableReorderRowProps {
  readonly index: number;
  readonly totalCount: number;
  readonly estimatedRowHeight?: number;
  readonly disabled?: boolean;
  readonly onReorder: (fromIndex: number, toIndex: number) => void;
  readonly children: (dragHandle: React.ReactNode, isDragging: boolean) => React.ReactNode;
}

export function DraggableReorderRow({
  index,
  totalCount,
  estimatedRowHeight = 68,
  disabled = false,
  onReorder,
  children,
}: DraggableReorderRowProps): React.ReactElement {
  const { palette } = useTheme();
  const [isDragging, setIsDragging] = useState(false);

  const rowHeightSV = useSharedValue(Math.max(44, estimatedRowHeight));
  const indexSV = useSharedValue(index);
  const totalCountSV = useSharedValue(totalCount);
  const translateYSV = useSharedValue(0);
  const activeSV = useSharedValue(0);
  const lastSlotSV = useSharedValue(index);

  indexSV.value = index;
  totalCountSV.value = totalCount;

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (h >= 36) {
        rowHeightSV.value = h + 6;
      }
    },
    [rowHeightSV]
  );

  const onPickupRN = useCallback(() => {
    setIsDragging(true);
    tactile.scrubDetent(0.55, 0, { silentAudio: true });
  }, []);

  const onSlotCrossRN = useCallback(() => {
    tactile.scrubDetent(0.38, 0, { silentAudio: true });
  }, []);

  const onCommitDropRN = useCallback((fromIdx: number, toIdx: number) => {
    setIsDragging(false);
    if (fromIdx !== toIdx) {
      tactile.magneticSnap();
      onReorderRef.current(fromIdx, toIdx);
    } else {
      tactile.navTap();
    }
  }, []);

  const onCancelDropRN = useCallback(() => {
    setIsDragging(false);
  }, []);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled && totalCount > 1)
        .activateAfterLongPress(90)
        .shouldCancelWhenOutside(false)
        .onStart(() => {
          'worklet';
          cancelAnimation(translateYSV);
          activeSV.value = withTiming(1, {
            duration: 90,
            reduceMotion: ReduceMotion.System,
          });
          lastSlotSV.value = indexSV.value;
          scheduleOnRN(onPickupRN);
        })
        .onUpdate((e) => {
          'worklet';
          const h = Math.max(44, rowHeightSV.value);
          const minOffset = -indexSV.value * h;
          const maxOffset = Math.max(0, totalCountSV.value - 1 - indexSV.value) * h;
          const clampedY = Math.max(minOffset - 12, Math.min(maxOffset + 12, e.translationY));
          translateYSV.value = clampedY;

          const deltaSlots = Math.round(clampedY / h);
          const nextSlot = Math.max(
            0,
            Math.min(totalCountSV.value - 1, indexSV.value + deltaSlots)
          );
          if (nextSlot !== lastSlotSV.value) {
            lastSlotSV.value = nextSlot;
            scheduleOnRN(onSlotCrossRN);
          }
        })
        .onEnd(() => {
          'worklet';
          const fromIdx = indexSV.value;
          const toIdx = lastSlotSV.value;
          translateYSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
          activeSV.value = withTiming(0, {
            duration: 120,
            reduceMotion: ReduceMotion.System,
          });
          scheduleOnRN(onCommitDropRN, fromIdx, toIdx);
        })
        .onFinalize((_e, success) => {
          'worklet';
          translateYSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
          activeSV.value = withTiming(0, {
            duration: 120,
            reduceMotion: ReduceMotion.System,
          });
          if (!success) {
            scheduleOnRN(onCancelDropRN);
          }
        }),
    [
      activeSV,
      disabled,
      indexSV,
      lastSlotSV,
      onCancelDropRN,
      onCommitDropRN,
      onPickupRN,
      onSlotCrossRN,
      rowHeightSV,
      totalCount,
      totalCountSV,
      translateYSV,
    ]
  );

  const animatedRowStyle = useAnimatedStyle(() => {
    const a = activeSV.value;
    return {
      transform: [
        { translateY: translateYSV.value },
        { scale: 1 + a * 0.016 },
      ],
      zIndex: a > 0.05 ? 40 : 0,
      opacity: 1,
    };
  });

  const dragHandle = (
    <GestureDetector gesture={panGesture}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Reorder item ${index + 1} of ${totalCount}`}
        accessibilityHint="Hold and drag vertically to reorder"
        style={[
          styles.handleTouchTarget,
          disabled || totalCount <= 1 ? styles.handleDisabled : null,
        ]}
      >
        <GripVertical
          size={16}
          strokeWidth={2}
          color={isDragging ? palette.copper : palette.textMuted}
        />
      </View>
    </GestureDetector>
  );

  return (
    <Animated.View
      onLayout={handleLayout}
      style={[
        styles.rowWrap,
        isDragging
          ? {
              borderRadius: 14,
              borderColor: palette.copper,
            }
          : null,
        animatedRowStyle,
      ]}
    >
      {children(dragHandle, isDragging)}
    </Animated.View>
  );
}

/**
 * Immutable helper to reorder any array from `fromIndex` to `toIndex`.
 */
export function moveArrayItem<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

const styles = StyleSheet.create({
  rowWrap: {
    width: '100%',
  },
  handleTouchTarget: {
    width: 34,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -4,
  },
  handleDisabled: {
    opacity: 0.28,
  },
});
