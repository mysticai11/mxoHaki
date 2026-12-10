/**
 * HAKI Native Root Touch Observer & Scroll String Handler
 *
 * Architectural Law:
 * - Uses `Gesture.Manual()` passively (`onTouchesDown`, `onTouchesMove`, `onTouchesUp`,
 *   `onTouchesCancelled`) WITHOUT ever calling `activate()`, `fail()`, or `end()` on the
 *   state manager. It NEVER competes with or blocks `ScrollView`, `FlatList`, `TextInput`,
 *   `TactileButton`, `ScrubbableRail`, or `SwipeableRow`.
 * - Writes only to flat numeric `SharedValue<number>`s on the UI thread (zero JS bridge hops
 *   and zero per-frame object allocations).
 */

import React, { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import {
  injectScrollImpulseWorklet,
  injectTouchImpulseWorklet,
  useMotionField,
} from './engine';

export interface RootTouchObserverProps {
  readonly children: React.ReactNode;
}

export function RootTouchObserver({
  children,
}: RootTouchObserverProps): React.ReactElement {
  const field = useMotionField();
  const prevX = useSharedValue(0);
  const prevY = useSharedValue(0);
  const prevTs = useSharedValue(0);

  const passiveGesture = useMemo(
    () =>
      Gesture.Manual()
        .onTouchesDown((event) => {
          'worklet';
          const touch = event.changedTouches[0];
          if (!touch) return;
          prevX.value = touch.absoluteX;
          prevY.value = touch.absoluteY;
          prevTs.value = Date.now();
          field.touchActive.value = 1;
          injectTouchImpulseWorklet(field, touch.absoluteX, touch.absoluteY, 0, 0, 0.52);
        })
        .onTouchesMove((event) => {
          'worklet';
          const touch = event.changedTouches[0];
          if (!touch) return;
          const now = Date.now();
          const dt = Math.max(8, now - prevTs.value);
          const dx = touch.absoluteX - prevX.value;
          const dy = touch.absoluteY - prevY.value;
          const vx = (dx / dt) * 1000;
          const vy = (dy / dt) * 1000;
          prevX.value = touch.absoluteX;
          prevY.value = touch.absoluteY;
          prevTs.value = now;
          const speed = Math.sqrt(vx * vx + vy * vy);
          const boost = Math.min(0.95, 0.28 + speed / 1800);
          injectTouchImpulseWorklet(field, touch.absoluteX, touch.absoluteY, vx, vy, boost);
        })
        .onTouchesUp(() => {
          'worklet';
          field.touchActive.value = 0;
        })
        .onTouchesCancelled(() => {
          'worklet';
          field.touchActive.value = 0;
        }),
    [field, prevTs, prevX, prevY]
  );

  return (
    <GestureDetector gesture={passiveGesture}>
      <View style={styles.root} collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
}

/**
 * Drop-in Reanimated scroll handler for `Animated.ScrollView` / `Animated.FlatList` that
 * gently plucks the background architectural string canvas without interfering with scroll physics.
 */
export function useScrollStringHandler() {
  const field = useMotionField();
  const { width, height } = useWindowDimensions();
  const lastScrollY = useSharedValue(0);
  const midX = width * 0.5;
  const midY = height * 0.45;

  return useAnimatedScrollHandler({
    onBeginDrag: (event) => {
      'worklet';
      lastScrollY.value = event.contentOffset.y;
    },
    onScroll: (event) => {
      'worklet';
      const y = event.contentOffset.y;
      const dy = y - lastScrollY.value;
      lastScrollY.value = y;
      injectScrollImpulseWorklet(field, dy, midX, midY);
    },
  });
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
