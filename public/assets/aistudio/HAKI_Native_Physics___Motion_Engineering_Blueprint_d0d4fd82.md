# HAKI — Complete Native Physics & Motion Engineering Blueprint

> **Target Stack:** React Native (Expo / New Architecture), `react-native-reanimated` ($\ge 3.5$), `react-native-gesture-handler` ($\ge 2.14$), `@shopify/react-native-skia` ($\ge 1.0$), `expo-haptics`, `expo-keep-awake`  
> **Mandate:** Full-app signature liveliness powered by real mass-spring-damper physics on the UI thread (60–120 FPS), paired with calm stillness at rest, zero gesture clashes, and `0%` idle Android GPU/CPU drain.

---

## 0. Non-Negotiable Zero-Clash Engineering Rules

1. **Zero Legacy Pressables:** Strip every `TouchableOpacity`, `TouchableHighlight`, `activeOpacity`, `android_ripple`, and `LayoutAnimation` from migrated components. Native opacity fades fight spring squash.
2. **Strict Layout / Transform Split:** NEVER apply Reanimated `layout={...}`, `entering={...}`, or `exiting={...}` to the same `<Animated.View>` that owns a `useAnimatedStyle` transforming `transform` or `opacity`. Always nest:
   ```tsx
   {/* Outer view owns ONLY layout/entering/exiting */}
   <Animated.View layout={LinearTransition.springify().damping(30).stiffness(320)}>
     {/* Inner view owns ONLY transform/opacity */}
     <Animated.View style={transformStyle}>{children}</Animated.View>
   </Animated.View>
   ```
3. **Zero React State on the Hot Path:** Never call `setState` inside `onUpdate`, `onTouchesMove`, or `useFrameCallback`. Wrap tab/rail React state commits in `React.startTransition` so heavy renders never stall a 120 FPS spring.
4. **Hermes-Safe Timestamps:** Always use `Date.now()` or `frameInfo.timestamp` inside worklets—never assume browser `performance.now()`.
5. **Reanimated 3 vs. 4 Compatibility:** If Phase 1 Recon reports Reanimated 4+, replace `runOnJS` from `react-native-reanimated` with `scheduleOnRN` from `react-native-worklets`.
6. **Mandatory Thermal Sleep:** `AmbientWaveCanvas` and `SakugaFXCanvas` MUST pause `useFrameCallback` (`setActive(false)`) when kinetic energy settles and when `AppState !== 'active'`.
7. **Mandatory Android Layer Cake & VRAM Cleanup:**
   - Root stack order: **Layer 0** `AmbientWaveCanvas` (`zIndex: 0, elevation: 0`) $\rightarrow$ **Layer 10** Transparent-background Navigator (`zIndex: 10`) $\rightarrow$ **Layer 9998/9999** `PhysicsSheet`, `WavefrontThemeReveal`, `SakugaFXCanvas` (`elevation: 9999` so Android cards never poke through).
   - Always call `.dispose()` on `makeImageFromView` Skia snapshots after reveal or cancel to prevent `~10 MB` VRAM leaks.

---

## 1. Root App Layer Cake (`App.tsx`)

```tsx
// App.tsx — Deterministic Android Layer Cake
import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RootTouchObserver } from './src/motion/RootTouchObserver';
import { AmbientWaveCanvas } from './src/motion/skia/AmbientWaveCanvas';
import { SakugaFXCanvas } from './src/motion/skia/SakugaFXCanvas';
import { WavefrontThemeReveal, ThemeRevealHandle } from './src/motion/skia/WavefrontThemeReveal';

interface AppRootProps {
  children: React.ReactNode;
  isDark: boolean;
  canvasBg: string;
  inkColor: string;
  surfaceColor: string;
  positiveColor: string;
  themeRevealRef: React.RefObject<ThemeRevealHandle | null>;
}

export function AppRoot({
  children,
  isDark,
  canvasBg,
  inkColor,
  surfaceColor,
  positiveColor,
  themeRevealRef,
}: AppRootProps) {
  const rootCaptureRef = useRef<View>(null);

  return (
    <GestureHandlerRootView style={styles.flex}>
      <RootTouchObserver>
        <View
          ref={rootCaptureRef}
          collapsable={false}
          style={[styles.flex, { backgroundColor: canvasBg }]}
        >
          {/* Layer 0: Living acoustic ruled paper & carbon strings (sleeps at rest) */}
          <AmbientWaveCanvas isDark={isDark} />

          {/* Layer 10: Navigation (main tabs must use transparent card/content backgrounds) */}
          <View style={styles.navLayer}>{children}</View>
        </View>

        {/* Layer 9999: Root Portals above all Android elevated cards */}
        <WavefrontThemeReveal ref={themeRevealRef} rootRef={rootCaptureRef} />
        <SakugaFXCanvas
          inkColor={inkColor}
          paperColor={surfaceColor}
          positiveColor={positiveColor}
        />
      </RootTouchObserver>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  navLayer: { flex: 1, zIndex: 10 },
});
```

---

## 2. Physics Tokens & Throttled Haptics

### `src/motion/tokens.ts`
Every oscillator obeys $a(t) = \frac{k(x_{\text{target}} - x) - c v}{m}$ with damping ratio $\zeta = \frac{c}{2\sqrt{mk}}$:

```ts
// src/motion/tokens.ts
import { Easing, ReduceMotion } from 'react-native-reanimated';

const RM = ReduceMotion.System;

export const SPRING = {
  /** Small buttons, stepper keys, chips (zeta = 0.55) */
  press: { stiffness: 400, damping: 22, mass: 1.0, reduceMotion: RM },
  /** Segmented rails & bottom tab pill (zeta = 0.53) */
  thumb: { stiffness: 350, damping: 20, mass: 1.0, reduceMotion: RM },
  /** Static card 3D micro-tilt (zeta = 0.64) */
  tilt: { stiffness: 270, damping: 21, mass: 1.0, reduceMotion: RM },
  /** Per-digit mechanical odometer drum (zeta = 0.62) */
  drum: { stiffness: 380, damping: 24, mass: 1.0, reduceMotion: RM },
  /** Sympathetic neighbor micro-recoil (zeta = 0.62) */
  recoil: { stiffness: 340, damping: 23, mass: 1.0, reduceMotion: RM },
  /** Sheets, large cards, anatomy snap, page depth — zero wobble (zeta = 0.98) */
  settle: { stiffness: 300, damping: 35, mass: 1.0, overshootClamping: true, reduceMotion: RM },
  /** Anatomy callout pin & leader-line glide (zeta = 0.81) */
  callout: { stiffness: 220, damping: 24, mass: 1.0, reduceMotion: RM },
  /** Small confirmations <= 28dp: set check pop & PR stamp (zeta = 0.45) */
  pop: { stiffness: 460, damping: 18, mass: 0.85, reduceMotion: RM },
  /** Weighted progress arcs: plan build & rest ring (zeta = 0.96) */
  chronometer: { stiffness: 88, damping: 18, mass: 1.0, overshootClamping: true, reduceMotion: RM },
  /** Center H monogram heartbeat on milestone lock-in (zeta = 0.51) */
  heartbeat: { stiffness: 380, damping: 20, mass: 1.0, reduceMotion: RM },
} as const;

export const DUR = {
  tap: 90,
  fast: 160,
  base: 240,
  screen: 320,
  reveal: 580,
} as const;

export const EASE = {
  out: Easing.bezier(0.2, 0.8, 0.2, 1),
  inOut: Easing.bezier(0.4, 0, 0.2, 1),
  charge: Easing.out(Easing.quad),
} as const;

export const DEPTH = {
  button: 0.048,
  card: 0.028,
  listCard: 0.022,
  stepperKey: 0.06,
  cardTiltDeg: 3.2,
} as const;
```

### `src/motion/haptics.ts`
`70ms` global cooldown gate prevents muddy continuous motor buzz on Android ERM actuators.

```ts
// src/motion/haptics.ts
import * as Haptics from 'expo-haptics';

let lastMs = 0;
let enabled = true;

export function setHapticsEnabled(value: boolean) {
  enabled = value;
}

function allow(cooldownMs = 70): boolean {
  if (!enabled) return false;
  const now = Date.now();
  if (now - lastMs < cooldownMs) return false;
  lastMs = now;
  return true;
}

export const haptic = {
  /** Rail detent crossing, flywheel stepper click, tab switch, queue reorder */
  tick() {
    if (allow(70)) Haptics.selectionAsync().catch(() => {});
  },
  /** Button commit, plain set logged, card tap, sheet open */
  light() {
    if (allow(70)) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  },
  /** Theme switch, sheet dismiss threshold crossed, 180° flip lock */
  medium() {
    if (allow(90)) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  },
  /** Confirmed destructive action (Remove Lift / Reset Data) */
  heavy() {
    if (allow(120)) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  },
  /** New PR, Workout Finished, Plan Built, Rest 00:00 (bypasses short gate) */
  success() {
    if (enabled) {
      lastMs = Date.now();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  },
};
```

---

## 3. Lock-Free UI-Thread Physics Bus & Math (`src/motion/engine.ts`)

```ts
// src/motion/engine.ts
import { makeMutable, runOnUI } from 'react-native-reanimated';

export const IMPULSE = {
  SHOCK: 0,       // Acoustic string ripple only (no FX overlay)
  SEAL_RING: 1,   // Hairline expanding ring
  CELEBRATION: 2, // Monochrome Sakuga ink wedges + 2 puffs + ring (PR / Finish / Plan Built ONLY)
  WAVEFRONT: 3,   // Circular theme reveal edge-coupled string pluck
} as const;

export const TINT = {
  INK: 0,
  POSITIVE: 1,
} as const;

export function nowMs(): number {
  'worklet';
  return Date.now();
}

/** Passive touch & scroll telemetry read directly by Skia worklets (zero React re-renders) */
export const fieldState = {
  x: makeMutable(0),
  y: makeMutable(0),
  vx: makeMutable(0),
  vy: makeMutable(0),
  down: makeMutable(0),
  downAt: makeMutable(0),
  lastMoveAt: makeMutable(0),
  scrollVy: makeMutable(0),
  wakeSeq: makeMutable(0),
};

/**
 * Lock-free flat numeric ring buffer (4 slots x 6 numbers = 24 floats).
 * Slot layout: [seq, x, y, power, mode, tint] — zero JS object allocations.
 */
export const RING_SLOTS = 4;
export const RING_STRIDE = 6;
export const impulseHead = makeMutable(0);
export const impulseBuffer = makeMutable<number[]>(new Array(RING_SLOTS * RING_STRIDE).fill(0));

export function emitImpulseUI(
  x: number,
  y: number,
  power: number,
  mode: number,
  tint: number = TINT.INK
) {
  'worklet';
  const nextSeq = impulseHead.value + 1;
  const offset = (nextSeq % RING_SLOTS) * RING_STRIDE;
  impulseBuffer.modify((buf) => {
    'worklet';
    buf[offset] = nextSeq;
    buf[offset + 1] = x;
    buf[offset + 2] = y;
    buf[offset + 3] = power;
    buf[offset + 4] = mode;
    buf[offset + 5] = tint;
    return buf;
  });
  impulseHead.value = nextSeq;
  fieldState.wakeSeq.value += 1;
}

/** Safe JS-thread helper (always dispatches to UI thread so sequence numbers never race) */
export function emitImpulse(
  x: number,
  y: number,
  power: number,
  mode: number,
  tint: number = TINT.INK
) {
  runOnUI(emitImpulseUI)(x, y, power, mode, tint);
}

/** Smoothstep hold-charge [0..1] derived on demand with 80ms deadzone */
export function getHoldCharge(now: number): number {
  'worklet';
  if (fieldState.down.value === 0) return 0;
  const elapsed = now - fieldState.downAt.value;
  if (elapsed < 80) return 0;
  const t = Math.min(1, (elapsed - 80) / 560);
  return t * t * (3 - 2 * t);
}

/** Hyperbolic rubber-band resistance for overscrolling rails and sheets */
export function rubberBand(overshoot: number, resistance = 4.2): number {
  'worklet';
  return overshoot / (1 + Math.abs(overshoot) * resistance);
}

/** Volume-preserving press squash (conserves visual mass) */
export function squashX(scaleY: number): number {
  'worklet';
  return 1 + (1 - scaleY) * 0.45;
}
```

---

## 4. Passive Non-Interfering Touch & Scroll Observer (`src/motion/RootTouchObserver.tsx`)

```tsx
// src/motion/RootTouchObserver.tsx
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useAnimatedScrollHandler } from 'react-native-reanimated';
import {
  emitImpulseUI,
  fieldState,
  getHoldCharge,
  IMPULSE,
  nowMs,
} from './engine';

export function RootTouchObserver({ children }: { children: React.ReactNode }) {
  const observer = useMemo(
    () =>
      Gesture.Manual()
        .shouldCancelWhenOutside(false)
        .onTouchesDown((e) => {
          'worklet';
          const t = e.allTouches[0];
          if (!t) return;
          const now = nowMs();
          fieldState.down.value = 1;
          fieldState.downAt.value = now;
          fieldState.lastMoveAt.value = now;
          fieldState.x.value = t.absoluteX;
          fieldState.y.value = t.absoluteY;
          fieldState.vx.value = 0;
          fieldState.vy.value = 0;
          fieldState.wakeSeq.value += 1;
        })
        .onTouchesMove((e) => {
          'worklet';
          const t = e.allTouches[0];
          if (!t) return;
          const now = nowMs();
          const dt = Math.max(4, now - fieldState.lastMoveAt.value) / 1000;
          const instVx = (t.absoluteX - fieldState.x.value) / dt;
          const instVy = (t.absoluteY - fieldState.y.value) / dt;
          fieldState.vx.value = fieldState.vx.value * 0.6 + instVx * 0.4;
          fieldState.vy.value = fieldState.vy.value * 0.6 + instVy * 0.4;
          fieldState.x.value = t.absoluteX;
          fieldState.y.value = t.absoluteY;
          fieldState.lastMoveAt.value = now;
          fieldState.wakeSeq.value += 1;
        })
        .onTouchesUp(() => {
          'worklet';
          const now = nowMs();
          const heldMs = now - fieldState.downAt.value;
          if (heldMs > 170) {
            const power = Math.max(0.3, getHoldCharge(now));
            emitImpulseUI(fieldState.x.value, fieldState.y.value, power, IMPULSE.SHOCK);
          }
          fieldState.down.value = 0;
          fieldState.vx.value = 0;
          fieldState.vy.value = 0;
        })
        .onTouchesCancelled(() => {
          'worklet';
          fieldState.down.value = 0;
          fieldState.vx.value = 0;
          fieldState.vy.value = 0;
        }),
    []
  );

  return (
    <GestureDetector gesture={observer}>
      <View style={styles.fill}>{children}</View>
    </GestureDetector>
  );
}

/** Attach to Animated.ScrollView / Animated.FlatList to gently bow strings during scroll */
export function useScrollStringHandler(onExtraScroll?: (y: number) => void) {
  let prevY = 0;
  let prevT = 0;

  return useAnimatedScrollHandler({
    onBeginDrag: (e) => {
      prevY = e.contentOffset.y;
      prevT = nowMs();
    },
    onScroll: (e) => {
      const now = nowMs();
      const dt = Math.max(8, now - prevT) / 1000;
      const vy = (e.contentOffset.y - prevY) / dt;
      prevY = e.contentOffset.y;
      prevT = now;
      const clamped = Math.max(-900, Math.min(900, vy));
      if (Math.abs(clamped) > 40) {
        fieldState.scrollVy.value = clamped * 0.25;
        fieldState.wakeSeq.value += 1;
      }
      if (onExtraScroll) onExtraScroll(e.contentOffset.y);
    },
  });
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
```

---

## 5. Tactile Micro-Interaction Primitives

### 5.1 `src/motion/components/TactilePress.tsx`
- Parallel `pressVal` and `chargeVal` (80ms deadzone — zero `withSequence` stall).
- `scrollSafe={true}` disables 3D tilt and applies a `35ms` delay so list cards never jitter when scrolling begins.

```tsx
// src/motion/components/TactilePress.tsx
import React, { useMemo } from 'react';
import { LayoutChangeEvent, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { DEPTH, EASE, SPRING } from '../tokens';
import { squashX } from '../engine';
import { haptic } from '../haptics';

interface TactilePressProps {
  children: React.ReactNode;
  onPress?: (absX: number, absY: number) => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  onCancel?: () => void;
  disabled?: boolean;
  depth?: number;
  tiltMax?: number;
  scrollSafe?: boolean;
  showHoldCharge?: boolean;
  chargeColor?: string;
  recoilY?: SharedValue<number>;
  hapticStyle?: 'light' | 'medium' | 'tick' | 'none';
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'radio' | 'tab';
  accessibilityState?: { checked?: boolean; selected?: boolean; disabled?: boolean };
}

export function TactilePress({
  children,
  onPress,
  onPressIn,
  onPressOut,
  onCancel,
  disabled = false,
  depth = DEPTH.button,
  tiltMax = 0,
  scrollSafe = false,
  showHoldCharge = false,
  chargeColor = 'rgba(255,255,255,0.14)',
  recoilY,
  hapticStyle = 'light',
  style,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
}: TactilePressProps) {
  const pressVal = useSharedValue(0);
  const chargeVal = useSharedValue(0);
  const rotX = useSharedValue(0);
  const rotY = useSharedValue(0);
  const width = useSharedValue(1);
  const height = useSharedValue(1);

  const effectiveTilt = scrollSafe ? 0 : tiltMax;

  const fireHaptic = () => {
    if (hapticStyle === 'light') haptic.light();
    else if (hapticStyle === 'medium') haptic.medium();
    else if (hapticStyle === 'tick') haptic.tick();
  };

  const tap = useMemo(
    () =>
      Gesture.Tap()
        .enabled(!disabled)
        .maxDuration(60000)
        .maxDistance(scrollSafe ? 10 : 28)
        .onBegin((e) => {
          'worklet';
          cancelAnimation(pressVal);
          cancelAnimation(chargeVal);
          if (effectiveTilt > 0) {
            rotY.value = (e.x / width.value - 0.5) * 2 * effectiveTilt;
            rotX.value = -(e.y / height.value - 0.5) * 2 * effectiveTilt;
          }
          pressVal.value = scrollSafe
            ? withDelay(35, withSpring(1, SPRING.press))
            : withSpring(1, SPRING.press);

          if (showHoldCharge) {
            chargeVal.value = withDelay(
              80,
              withTiming(1, { duration: 540, easing: EASE.charge })
            );
          }
          if (onPressIn) runOnJS(onPressIn)();
        })
        .onFinalize((e, success) => {
          'worklet';
          cancelAnimation(pressVal);
          cancelAnimation(chargeVal);
          pressVal.value = withSpring(0, SPRING.press);
          chargeVal.value = withTiming(0, { duration: 130 });
          rotX.value = withSpring(0, SPRING.tilt);
          rotY.value = withSpring(0, SPRING.tilt);
          if (onPressOut) runOnJS(onPressOut)();
          if (success && onPress) {
            runOnJS(fireHaptic)();
            runOnJS(onPress)(e.absoluteX, e.absoluteY);
          } else if (!success && onCancel) {
            runOnJS(onCancel)();
          }
        }),
    [disabled, scrollSafe, effectiveTilt, showHoldCharge, onPress, onPressIn, onPressOut, onCancel]
  );

  const onLayout = (e: LayoutChangeEvent) => {
    width.value = Math.max(1, e.nativeEvent.layout.width);
    height.value = Math.max(1, e.nativeEvent.layout.height);
  };

  const animatedStyle = useAnimatedStyle(() => {
    const sy = 1 - depth * pressVal.value;
    const sx = squashX(sy);
    const ty = recoilY ? recoilY.value : 0;
    return {
      opacity: disabled ? 0.42 : 1,
      transform: [
        { perspective: 840 },
        { translateY: ty },
        { rotateX: `${rotX.value}deg` },
        { rotateY: `${rotY.value}deg` },
        { scaleX: sx },
        { scaleY: sy },
      ],
    };
  });

  const chargeStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: chargeVal.value }],
    opacity: chargeVal.value > 0.01 ? 1 : 0,
  }));

  return (
    <GestureDetector gesture={tap}>
      <Animated.View
        onLayout={onLayout}
        accessible
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ ...accessibilityState, disabled }}
        onAccessibilityTap={() => {
          if (!disabled && onPress) onPress(0, 0);
        }}
        style={[style, styles.clip, animatedStyle]}
      >
        {showHoldCharge && (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFillObject,
              { backgroundColor: chargeColor, transformOrigin: 'left' },
              chargeStyle,
            ]}
          />
        )}
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
```

---

### 5.2 `src/motion/components/ScrubbableRail.tsx`
Use on **every** segmented control (`kg/lb`, `Timeline/Calendar/Stats/PRs`, `RIR 0..4`, `Set Type`, `Poster Studio` toggles) AND the 3-tab bottom bar.

```tsx
// src/motion/components/ScrubbableRail.tsx
import React, { startTransition, useEffect, useMemo } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolateColor,
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING } from '../tokens';
import { rubberBand } from '../engine';
import { haptic } from '../haptics';

interface ScrubbableRailProps {
  options: string[];
  selectedIndex: number;
  onChange: (index: number) => void;
  trackBg: string;
  trackBorder: string;
  thumbBg: string;
  textMuted: string;
  textActive: string;
  height?: number;
  padding?: number;
  radius?: number;
}

export function ScrubbableRail({
  options,
  selectedIndex,
  onChange,
  trackBg,
  trackBorder,
  thumbBg,
  textMuted,
  textActive,
  height = 48,
  padding = 4,
  radius = 16,
}: ScrubbableRailProps) {
  const count = options.length;
  const maxIdx = Math.max(0, count - 1);
  const innerRadius = Math.max(4, radius - padding);

  const pos = useSharedValue(selectedIndex);
  const prevPos = useSharedValue(selectedIndex);
  const vel = useSharedValue(0);
  const startPos = useSharedValue(selectedIndex);
  const slotW = useSharedValue(1);
  const isDragging = useSharedValue(0);
  const lastDetent = useSharedValue(selectedIndex);

  // Auto-sleeping real velocity sampler for kinetic smear
  const velSampler = useFrameCallback((info) => {
    'worklet';
    const dt = Math.max(4, info.timeSincePreviousFrame ?? 16.6) / 1000;
    const v = (pos.value - prevPos.value) / dt;
    vel.value = vel.value * 0.5 + v * 0.5;
    prevPos.value = pos.value;
    if (isDragging.value === 0 && Math.abs(v) < 0.02 && Math.abs(vel.value) < 0.02) {
      vel.value = 0;
      velSampler.setActive(false);
    }
  }, false);

  useEffect(() => {
    if (isDragging.value === 0 && Math.round(pos.value) !== selectedIndex) {
      velSampler.setActive(true);
      pos.value = withSpring(selectedIndex, SPRING.thumb);
      lastDetent.value = selectedIndex;
    }
  }, [selectedIndex, isDragging, pos, lastDetent, velSampler]);

  const commitIndex = (next: number) => {
    if (next === selectedIndex) return;
    startTransition(() => onChange(next));
  };

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-8, 8])
      .failOffsetY([-12, 12]) // Vertical scrolling ALWAYS wins
      .onBegin(() => {
        'worklet';
        isDragging.value = 1;
        startPos.value = pos.value;
        velSampler.setActive(true);
      })
      .onUpdate((e) => {
        'worklet';
        const raw = startPos.value + e.translationX / Math.max(1, slotW.value);
        let clamped = raw;
        if (raw < 0) clamped = rubberBand(raw, 4.2);
        else if (raw > maxIdx) clamped = maxIdx + rubberBand(raw - maxIdx, 4.2);
        pos.value = clamped;

        const det = Math.min(maxIdx, Math.max(0, Math.round(clamped)));
        if (det !== lastDetent.value) {
          lastDetent.value = det;
          runOnJS(haptic.tick)();
        }
      })
      .onEnd((e) => {
        'worklet';
        isDragging.value = 0;
        const vSlots = e.velocityX / Math.max(1, slotW.value);
        const target = Math.min(maxIdx, Math.max(0, Math.round(pos.value + vSlots * 0.085)));
        pos.value = withSpring(target, { ...SPRING.thumb, velocity: vSlots });
        lastDetent.value = target;
        runOnJS(haptic.tick)();
        runOnJS(commitIndex)(target);
      })
      .onFinalize(() => {
        'worklet';
        isDragging.value = 0;
      });

    const tap = Gesture.Tap().onEnd((e) => {
      'worklet';
      const idx = Math.min(maxIdx, Math.max(0, Math.floor((e.x - padding) / Math.max(1, slotW.value))));
      velSampler.setActive(true);
      pos.value = withSpring(idx, SPRING.thumb);
      lastDetent.value = idx;
      runOnJS(haptic.tick)();
      runOnJS(commitIndex)(idx);
    });

    return Gesture.Race(pan, tap);
  }, [maxIdx, padding, selectedIndex]);

  const onLayout = (e: LayoutChangeEvent) => {
    const innerW = Math.max(1, e.nativeEvent.layout.width - padding * 2);
    slotW.value = innerW / count;
  };

  const thumbStyle = useAnimatedStyle(() => {
    const stretch = Math.min(0.2, Math.abs(vel.value) * 0.055);
    return {
      width: slotW.value,
      transform: [
        { translateX: pos.value * slotW.value },
        { scaleX: 1 + stretch },
        { scaleY: 1 - stretch * 0.42 },
      ],
    };
  });

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={onLayout}
        accessibilityRole="radiogroup"
        style={[
          styles.track,
          { height, padding, borderRadius: radius, backgroundColor: trackBg, borderColor: trackBorder },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            { top: padding, bottom: padding, left: padding, borderRadius: innerRadius, backgroundColor: thumbBg },
            thumbStyle,
          ]}
        />
        {options.map((label, i) => (
          <RailLabel
            key={label}
            label={label}
            index={i}
            pos={pos}
            textMuted={textMuted}
            textActive={textActive}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

function RailLabel({
  label,
  index,
  pos,
  textMuted,
  textActive,
}: {
  label: string;
  index: number;
  pos: SharedValue<number>;
  textMuted: string;
  textActive: string;
}) {
  const textStyle = useAnimatedStyle(() => {
    const dist = Math.min(1, Math.abs(pos.value - index));
    return { color: interpolateColor(dist, [0, 0.7], [textActive, textMuted]) };
  });

  return (
    <View style={styles.slot} pointerEvents="none">
      <Animated.Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.86}
        style={[styles.label, textStyle]}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, position: 'relative' },
  thumb: { position: 'absolute' },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, zIndex: 1 },
  label: { fontSize: 13.5, fontWeight: '500', fontVariant: ['tabular-nums'] },
});
```

---

### 5.3 `src/motion/components/OdometerNumber.tsx` & `FlywheelStepper.tsx`
True per-digit mechanical roll (only changed digits move) + hold-to-spin acceleration + TalkBack `adjustable` support. **Always step in the active display unit's integer domain (`kg` or `lb`) so pounds never drift (`220 + 5 = 225`, never `226`).**

```tsx
// src/motion/components/OdometerNumber.tsx
import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, TextStyle, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SPRING } from '../tokens';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function DigitColumn({
  char,
  lineHeight,
  textStyle,
}: {
  char: string;
  lineHeight: number;
  textStyle?: StyleProp<TextStyle>;
}) {
  const num = parseInt(char, 10);
  const y = useSharedValue(isNaN(num) ? 0 : -num * lineHeight);

  useEffect(() => {
    if (!isNaN(num)) {
      y.value = withSpring(-num * lineHeight, SPRING.drum);
    }
  }, [num, lineHeight, y]);

  const rollStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));

  if (isNaN(num)) {
    return (
      <Animated.Text style={[textStyle, { height: lineHeight, lineHeight, fontVariant: ['tabular-nums'] }]}>
        {char}
      </Animated.Text>
    );
  }

  return (
    <View style={[styles.window, { height: lineHeight }]}>
      <Animated.View style={rollStyle}>
        {DIGITS.map((d) => (
          <Animated.Text
            key={d}
            style={[textStyle, { height: lineHeight, lineHeight, fontVariant: ['tabular-nums'] }]}
          >
            {d}
          </Animated.Text>
        ))}
      </Animated.View>
    </View>
  );
}

export function OdometerNumber({
  formattedValue,
  lineHeight = 42,
  textStyle,
}: {
  formattedValue: string;
  lineHeight?: number;
  textStyle?: StyleProp<TextStyle>;
}) {
  const chars = formattedValue.split('');
  return (
    <View style={[styles.row, { height: lineHeight }]}>
      {chars.map((ch, idx) => (
        <DigitColumn
          key={`col-${chars.length - idx}`}
          char={ch}
          lineHeight={lineHeight}
          textStyle={textStyle}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  window: { overflow: 'hidden', alignItems: 'center' },
});
```

```tsx
// src/motion/components/FlywheelStepper.tsx
import React, { useCallback, useEffect, useRef } from 'react';
import { AccessibilityActionEvent, StyleSheet, Text, View } from 'react-native';
import { SharedValue } from 'react-native-reanimated';
import { DEPTH } from '../tokens';
import { haptic } from '../haptics';
import { TactilePress } from './TactilePress';
import { OdometerNumber } from './OdometerNumber';

interface FlywheelStepperProps {
  label: string;
  formattedValue: string;
  onStep: (dir: 1 | -1) => void;
  onTapNumber?: () => void;
  recoilY?: SharedValue<number>;
  cardBg: string;
  cardBorder: string;
  keyBg: string;
  keyBorder: string;
  inkColor: string;
  mutedColor: string;
}

export function FlywheelStepper({
  label,
  formattedValue,
  onStep,
  onTapNumber,
  recoilY,
  cardBg,
  cardBorder,
  keyBg,
  keyBorder,
  inkColor,
  mutedColor,
}: FlywheelStepperProps) {
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);

  const stopHold = useCallback(() => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  }, []);

  useEffect(() => stopHold, [stopHold]);

  const startHold = useCallback(
    (dir: 1 | -1) => {
      stopHold();
      haptic.tick();
      onStep(dir);
      startedAt.current = Date.now();

      const repeat = () => {
        haptic.tick();
        onStep(dir);
        const held = Date.now() - startedAt.current;
        holdTimer.current = setTimeout(repeat, held > 1100 ? 55 : 120);
      };
      holdTimer.current = setTimeout(repeat, 380);
    },
    [onStep, stopHold]
  );

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') onStep(1);
    else if (e.nativeEvent.actionName === 'decrement') onStep(-1);
  };

  return (
    <TactilePress
      disabled
      recoilY={recoilY}
      style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}
    >
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: formattedValue }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}
        style={styles.row}
      >
        <TactilePress
          depth={DEPTH.stepperKey}
          hapticStyle="none"
          onPressIn={() => startHold(-1)}
          onPressOut={stopHold}
          accessibilityLabel={`Decrease ${label}`}
          style={[styles.key, { backgroundColor: keyBg, borderColor: keyBorder }]}
        >
          <Text style={[styles.keyTxt, { color: inkColor }]}>−</Text>
        </TactilePress>

        <TactilePress
          disabled={!onTapNumber}
          depth={0.02}
          hapticStyle="none"
          onPress={() => onTapNumber?.()}
          style={styles.center}
        >
          <Text style={[styles.lbl, { color: mutedColor }]}>{label}</Text>
          <OdometerNumber
            formattedValue={formattedValue}
            lineHeight={42}
            textStyle={[styles.num, { color: inkColor }]}
          />
        </TactilePress>

        <TactilePress
          depth={DEPTH.stepperKey}
          hapticStyle="none"
          onPressIn={() => startHold(1)}
          onPressOut={stopHold}
          accessibilityLabel={`Increase ${label}`}
          style={[styles.key, { backgroundColor: keyBg, borderColor: keyBorder }]}
        >
          <Text style={[styles.keyTxt, { color: inkColor }]}>+</Text>
        </TactilePress>
      </View>
    </TactilePress>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  key: { width: 52, height: 52, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  keyTxt: { fontSize: 22, fontWeight: '400' },
  center: { flex: 1, alignItems: 'center' },
  lbl: { fontSize: 11, letterSpacing: 0.7, marginBottom: 2 },
  num: { fontSize: 36, fontWeight: '500' },
});
```

---

## 6. Macro Components: Sheet, Anatomy Figure, Rest Timer & Navigation

### 6.1 `src/motion/components/PhysicsSheet.tsx`
One unified velocity sheet for every HAKI sheet—dedicated non-overlapping drag handle, Android `BackHandler`, `elevation: 9998`, and viewport Z-recession hook.

```tsx
// src/motion/components/PhysicsSheet.tsx
import React, { useEffect, useMemo } from 'react';
import { BackHandler, Dimensions, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING } from '../tokens';
import { rubberBand } from '../engine';
import { haptic } from '../haptics';

const SCREEN_H = Dimensions.get('window').height;

interface PhysicsSheetProps {
  visible: boolean;
  onClose: () => void;
  surfaceBg: string;
  borderColor: string;
  handleColor: string;
  scrimColor: string;
  progressOut?: SharedValue<number>;
  children: React.ReactNode;
}

export function PhysicsSheet({
  visible,
  onClose,
  surfaceBg,
  borderColor,
  handleColor,
  scrimColor,
  progressOut,
  children,
}: PhysicsSheetProps) {
  const sheetH = useSharedValue(SCREEN_H * 0.65);
  const translateY = useSharedValue(SCREEN_H);
  const crossedDismiss = useSharedValue(0);

  useEffect(() => {
    translateY.value = withSpring(visible ? 0 : SCREEN_H, SPRING.settle);
    if (progressOut) progressOut.value = withSpring(visible ? 1 : 0, SPRING.settle);
  }, [visible, translateY, progressOut]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((e) => {
          'worklet';
          const raw = e.translationY;
          translateY.value = raw < 0 ? rubberBand(raw, 0.025) : raw;
          if (progressOut) {
            progressOut.value = Math.max(0, Math.min(1, 1 - translateY.value / sheetH.value));
          }
          const over = translateY.value > sheetH.value * 0.32 ? 1 : 0;
          if (over !== crossedDismiss.value) {
            crossedDismiss.value = over;
            if (over === 1) runOnJS(haptic.medium)();
          }
        })
        .onEnd((e) => {
          'worklet';
          crossedDismiss.value = 0;
          const projected = translateY.value + e.velocityY * 0.12;
          if (projected > sheetH.value * 0.34) {
            translateY.value = withSpring(SCREEN_H, { ...SPRING.settle, velocity: e.velocityY });
            if (progressOut) progressOut.value = withSpring(0, SPRING.settle);
            runOnJS(onClose)();
          } else {
            translateY.value = withSpring(0, SPRING.settle);
            if (progressOut) progressOut.value = withSpring(1, SPRING.settle);
          }
        }),
    [onClose, progressOut, sheetH, translateY, crossedDismiss]
  );

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.value, [0, sheetH.value], [1, 0], 'clamp'),
  }));

  return (
    <View style={styles.portal} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[styles.scrim, { backgroundColor: scrimColor }, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View
        onLayout={(e) => {
          sheetH.value = Math.max(240, e.nativeEvent.layout.height);
        }}
        style={[styles.sheet, { backgroundColor: surfaceBg, borderColor }, sheetStyle]}
      >
        <GestureDetector gesture={pan}>
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: handleColor }]} />
          </View>
        </GestureDetector>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  portal: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', zIndex: 9998, elevation: 9998 },
  scrim: { ...StyleSheet.absoluteFillObject },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingBottom: 24,
    maxHeight: '84%',
  },
  handleRow: { alignItems: 'center', paddingTop: 10, paddingBottom: 14 },
  handle: { width: 38, height: 4, borderRadius: 2 },
});
```

---

### 6.2 `src/motion/components/AnatomyFigureMotion.tsx`
Preserves HAKI's **real illustrated front/back muscle figure** (no wireframe replacement), adding scroll-safe inertial horizontal drag (`0° ↔ 180°`).

```tsx
// src/motion/components/AnatomyFigureMotion.tsx
import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SPRING } from '../tokens';
import { haptic } from '../haptics';

interface AnatomyFigureMotionProps {
  side: 'front' | 'back';
  onSideChange: (side: 'front' | 'back') => void;
  frontFigure: React.ReactNode;
  backFigure: React.ReactNode;
}

export function AnatomyFigureMotion({
  side,
  onSideChange,
  frontFigure,
  backFigure,
}: AnatomyFigureMotionProps) {
  const angleDeg = useSharedValue(side === 'back' ? 180 : 0);
  const startDeg = useSharedValue(0);
  const crossedMid = useSharedValue(side === 'back' ? 1 : 0);

  useEffect(() => {
    angleDeg.value = withSpring(side === 'back' ? 180 : 0, SPRING.settle);
    crossedMid.value = side === 'back' ? 1 : 0;
  }, [side, angleDeg, crossedMid]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-8, 8])
        .failOffsetY([-12, 12])
        .onBegin(() => {
          'worklet';
          startDeg.value = angleDeg.value;
        })
        .onUpdate((e) => {
          'worklet';
          const next = Math.max(-24, Math.min(204, startDeg.value + e.translationX * 0.85));
          angleDeg.value = next;
          const isBack = next >= 90 ? 1 : 0;
          if (isBack !== crossedMid.value) {
            crossedMid.value = isBack;
            runOnJS(haptic.medium)();
          }
        })
        .onEnd((e) => {
          'worklet';
          const proj = angleDeg.value + e.velocityX * 0.085;
          const nextSide = proj >= 90 ? 'back' : 'front';
          angleDeg.value = withSpring(nextSide === 'back' ? 180 : 0, {
            ...SPRING.settle,
            velocity: e.velocityX * 0.5,
          });
          runOnJS(onSideChange)(nextSide);
        }),
    [onSideChange, angleDeg, startDeg, crossedMid]
  );

  const cosScale = useDerivedValue(() => {
    'worklet';
    return Math.max(0.06, Math.abs(Math.cos((angleDeg.value * Math.PI) / 180)));
  });

  const frontStyle = useAnimatedStyle(() => ({
    opacity: angleDeg.value < 90 ? 1 : 0,
    transform: [{ scaleX: cosScale.value }],
  }));

  const backStyle = useAnimatedStyle(() => ({
    opacity: angleDeg.value >= 90 ? 1 : 0,
    transform: [{ scaleX: cosScale.value }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.stage}>
        <Animated.View
          style={[styles.layer, frontStyle]}
          pointerEvents={side === 'front' ? 'auto' : 'none'}
        >
          {frontFigure}
        </Animated.View>
        <Animated.View
          style={[styles.layer, backStyle]}
          pointerEvents={side === 'back' ? 'auto' : 'none'}
        >
          {backFigure}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', justifyContent: 'center' },
  layer: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
```

---

### 6.3 `src/motion/useRestTimer.ts` & `src/motion/navigation.ts`

```ts
// src/motion/useRestTimer.ts
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { haptic } from './haptics';

export function useRestTimer(sessionActive: boolean) {
  useEffect(() => {
    if (sessionActive) activateKeepAwakeAsync('haki-session').catch(() => {});
    else deactivateKeepAwake('haki-session');
    return () => {
      deactivateKeepAwake('haki-session');
    };
  }, [sessionActive]);

  const [endAt, setEndAt] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState(150_000);
  const [remMs, setRemMs] = useState(0);

  const start = useCallback((durationMs: number) => {
    setTotalMs(durationMs);
    setEndAt(Date.now() + durationMs);
    setRemMs(durationMs);
  }, []);

  const add = useCallback((deltaMs: number) => {
    haptic.tick();
    setEndAt((prev) => {
      if (!prev) return null;
      const next = prev + deltaMs;
      setTotalMs((t) => Math.max(t, next - Date.now()));
      return next;
    });
  }, []);

  const stop = useCallback(() => {
    haptic.tick();
    setEndAt(null);
    setRemMs(0);
  }, []);

  useEffect(() => {
    if (!endAt) return;
    const sync = () => {
      const left = endAt - Date.now();
      if (left <= 0) {
        setEndAt(null);
        setRemMs(0);
        haptic.success();
      } else {
        setRemMs(left);
      }
    };
    sync();
    const id = setInterval(sync, 250);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') sync();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [endAt]);

  return {
    running: endAt !== null,
    remainingSec: Math.ceil(remMs / 1000),
    progress: totalMs > 0 ? Math.max(0, Math.min(1, remMs / totalMs)) : 0,
    start,
    add,
    stop,
  };
}
```

```ts
// src/motion/navigation.ts
import { Easing } from 'react-native';

/**
 * Use on React Navigation Stack.Navigator screenOptions.
 * Gives deliberate 320ms spatial depth slide + subtle underlying scale recession (0.974)
 * with transparent backgrounds so AmbientWaveCanvas flows uninterrupted.
 */
export const hakiStackScreenOptions = {
  headerShown: false,
  cardStyle: { backgroundColor: 'transparent' },
  gestureEnabled: true,
  gestureDirection: 'horizontal' as const,
  transitionSpec: {
    open: { animation: 'timing' as const, config: { duration: 320, easing: Easing.bezier(0.2, 0.8, 0.2, 1) } },
    close: { animation: 'timing' as const, config: { duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1) } },
  },
  cardStyleInterpolator: ({ current, next, layouts }: any) => ({
    cardStyle: {
      transform: [
        {
          translateX: current.progress.interpolate({
            inputRange: [0, 1],
            outputRange: [layouts.screen.width * 0.22, 0],
          }),
        },
        {
          scale: next
            ? next.progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.974] })
            : 1,
        },
      ],
      opacity: current.progress.interpolate({
        inputRange: [0, 0.7, 1],
        outputRange: [0, 0.96, 1],
      }),
    },
  }),
};
```

---

## 7. Skia Physics Layers (Zero-Allocation + Thermal Sleep)

### 7.1 `src/motion/skia/AmbientWaveCanvas.tsx`
- Dark Carbon architectural depth: `0.028` rest alpha rising to `0.11` on contact/wavefront.
- Daylight Paper: `0.06` rest alpha rising to `0.14`.
- Reuses ONE `Skia.Path` via `.rewind()`. Pauses automatically once settled (`0%` idle GPU/CPU).

```tsx
// src/motion/skia/AmbientWaveCanvas.tsx
import React, { useEffect, useMemo } from 'react';
import { AppState, StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import {
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import {
  fieldState,
  getHoldCharge,
  IMPULSE,
  impulseBuffer,
  impulseHead,
  nowMs,
  RING_SLOTS,
  RING_STRIDE,
} from '../engine';

const SPACING = 58;
const NODES = 20;

export function AmbientWaveCanvas({ isDark }: { isDark: boolean }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const lineCount = Math.max(8, Math.ceil(height / SPACING) + 1);
  const totalNodes = lineCount * NODES;

  const yDisp = useSharedValue<number[]>(new Array(totalNodes).fill(0));
  const yVel = useSharedValue<number[]>(new Array(totalNodes).fill(0));
  const energy = useSharedValue(0);
  const lastSeq = useSharedValue(0);
  const tick = useSharedValue(0);

  const wfActive = useSharedValue(0);
  const wfX = useSharedValue(0);
  const wfY = useSharedValue(0);
  const wfR = useSharedValue(0);
  const wfPrevR = useSharedValue(0);

  const reusablePath = useMemo(() => Skia.Path.Make(), []);

  const frame = useFrameCallback((info) => {
    'worklet';
    if (reduceMotion) {
      frame.setActive(false);
      return;
    }
    const rawDt = Math.min(0.033, Math.max(0.004, (info.timeSincePreviousFrame ?? 16.6) / 1000));
    const dx = width / (NODES - 1);
    const now = nowMs();
    const down = fieldState.down.value === 1;
    const charge = getHoldCharge(now);
    const px = fieldState.x.value;
    const py = fieldState.y.value;
    const pvy = fieldState.vy.value + fieldState.scrollVy.value * 0.35;

    // 1. Drain flat numeric impulse buffer
    const head = impulseHead.value;
    if (head > lastSeq.value) {
      const buf = impulseBuffer.value;
      const start = Math.max(lastSeq.value + 1, head - (RING_SLOTS - 1));
      for (let seq = start; seq <= head; seq++) {
        const off = (seq % RING_SLOTS) * RING_STRIDE;
        if (buf[off] !== seq) continue;
        const ix = buf[off + 1];
        const iy = buf[off + 2];
        const pwr = Math.min(1.0, buf[off + 3]);
        const mode = buf[off + 4];

        if (mode === IMPULSE.WAVEFRONT) {
          wfActive.value = 1;
          wfX.value = ix;
          wfY.value = iy;
          wfR.value = 0;
          wfPrevR.value = 0;
        } else {
          yVel.modify((v) => {
            'worklet';
            for (let l = 0; l < lineCount; l++) {
              const ly = (l + 1) * SPACING;
              const sgn = ly >= iy ? 1 : -1;
              for (let i = 1; i < NODES - 1; i++) {
                const ddx = i * dx - ix;
                const ddy = ly - iy;
                v[l * NODES + i] += sgn * pwr * 280 * Math.exp(-(ddx * ddx + ddy * ddy) / 38000);
              }
            }
            return v;
          });
        }
      }
      lastSeq.value = head;
    }

    // 2. Advance circular theme wavefront
    let wActive = wfActive.value === 1;
    if (wActive) {
      wfPrevR.value = wfR.value;
      wfR.value += rawDt * 1850;
      if (wfR.value > Math.hypot(width, height) + 80) {
        wfActive.value = 0;
        wActive = false;
      }
    }

    // 3. Fixed ~1/120s damped string sub-steps (K=1800, S=30, D=3.2, clamp +-14dp)
    const steps = rawDt > 0.012 ? 2 : 1;
    const dt = rawDt / steps;
    let totalE = 0;

    for (let s = 0; s < steps; s++) {
      yVel.modify((v) => {
        'worklet';
        const y = yDisp.value;
        for (let l = 0; l < lineCount; l++) {
          const ly = (l + 1) * SPACING;
          const row = l * NODES;
          const nearPtr = down && Math.abs(ly - py) < 100;
          const vw = nearPtr ? Math.pow(1 - Math.abs(ly - py) / 100, 2) : 0;
          const sgn = ly >= py ? 1 : -1;

          for (let i = 1; i < NODES - 1; i++) {
            const idx = row + i;
            let a = 1800 * (y[idx - 1] + y[idx + 1] - 2 * y[idx]) - 30 * y[idx] - 3.2 * v[idx];
            if (nearPtr) {
              const ax = Math.abs(i * dx - px);
              if (ax < 90) {
                const w = Math.pow(1 - ax / 90, 2) * vw;
                a += (pvy - v[idx]) * 10 * w + sgn * 380 * (0.25 + charge) * w;
              }
            }
            if (wActive) {
              const r = Math.hypot(i * dx - wfX.value, ly - wfY.value);
              if (r >= wfPrevR.value && r <= wfR.value) {
                a += (ly >= wfY.value ? 1 : -1) * 4200;
              }
            }
            v[idx] += a * dt;
          }
        }
        return v;
      });

      yDisp.modify((y) => {
        'worklet';
        const v = yVel.value;
        totalE = 0;
        for (let l = 0; l < lineCount; l++) {
          const row = l * NODES;
          for (let i = 1; i < NODES - 1; i++) {
            const idx = row + i;
            let ny = y[idx] + v[idx] * dt;
            if (ny > 14) ny = 14;
            else if (ny < -14) ny = -14;
            y[idx] = ny;
            totalE += Math.abs(ny) + Math.abs(v[idx]) * 0.02;
          }
        }
        return y;
      });
    }

    fieldState.scrollVy.value *= Math.exp(-10 * rawDt);
    energy.value = energy.value * 0.9 + Math.min(1, totalE / (totalNodes * 1.6)) * 0.1;
    tick.value += 1;

    // 4. Mandatory Thermal Sleep
    if (!down && !wActive && totalE < 0.04 && Math.abs(fieldState.scrollVy.value) < 2) {
      energy.value = 0;
      frame.setActive(false);
    }
  }, false);

  useAnimatedReaction(
    () => fieldState.wakeSeq.value,
    (cur, prev) => {
      if (prev !== null && cur !== prev && !reduceMotion) {
        frame.setActive(true);
      }
    }
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') frame.setActive(false);
    });
    return () => sub.remove();
  }, [frame]);

  const skPath = useDerivedValue(() => {
    'worklet';
    const _t = tick.value;
    const y = yDisp.value;
    const dx = width / (NODES - 1);
    reusablePath.rewind();
    for (let l = 0; l < lineCount; l++) {
      const ly = (l + 1) * SPACING;
      const row = l * NODES;
      reusablePath.moveTo(0, ly);
      for (let i = 1; i < NODES - 1; i++) {
        const cx = i * dx;
        const cy = ly + (y[row + i] ?? 0);
        const nx = (i + 1) * dx;
        const ny = ly + (y[row + i + 1] ?? 0);
        reusablePath.quadTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
      }
      reusablePath.lineTo(width, ly);
    }
    return reusablePath;
  });

  const strokeColor = useDerivedValue(() => {
    'worklet';
    const base = isDark ? 0.028 : 0.06;
    const boost = isDark ? 0.082 : 0.08;
    const a = (base + energy.value * boost).toFixed(3);
    return isDark ? `rgba(243,241,234,${a})` : `rgba(20,21,24,${a})`;
  });

  return (
    <Canvas pointerEvents="none" style={styles.canvas}>
      <Path color={strokeColor} path={skPath} strokeWidth={1} style="stroke" />
    </Canvas>
  );
}

const styles = StyleSheet.create({
  canvas: { ...StyleSheet.absoluteFillObject, zIndex: 0, elevation: 0 },
});
```

---

### 7.2 `src/motion/skia/SakugaFXCanvas.tsx` (Celebrations Only: PR / Finish / Plan Built)

```tsx
// src/motion/skia/SakugaFXCanvas.tsx
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, Picture, Skia, createPicture } from '@shopify/react-native-skia';
import {
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { IMPULSE, impulseBuffer, impulseHead, RING_SLOTS, RING_STRIDE, TINT } from '../engine';

const POOL_SIZE = 24;
const P_STRIDE = 10;
// [active, kind(0=wedge,1=puff,2=ring), x, y, a/vx, dist/vy, len/r, t, life, tint]

interface SakugaFXCanvasProps {
  inkColor: string;
  paperColor: string;
  positiveColor: string;
}

export function SakugaFXCanvas({ inkColor, paperColor, positiveColor }: SakugaFXCanvasProps) {
  const reducedMotion = useReducedMotion();
  const pool = useSharedValue<number[]>(new Array(POOL_SIZE * P_STRIDE).fill(0));
  const lastSeq = useSharedValue(0);
  const activeCount = useSharedValue(0);
  const frameTick = useSharedValue(0);

  const path = useMemo(() => Skia.Path.Make(), []);
  const fillPaint = useMemo(() => {
    const p = Skia.Paint();
    p.setStyle(0);
    p.setAntiAlias(true);
    return p;
  }, []);
  const strokePaint = useMemo(() => {
    const p = Skia.Paint();
    p.setStyle(1);
    p.setAntiAlias(true);
    return p;
  }, []);

  const frameCallback = useFrameCallback((info) => {
    'worklet';
    if (reducedMotion) {
      frameCallback.setActive(false);
      return;
    }

    const dt = Math.min(0.05, Math.max(0.004, (info.timeSincePreviousFrame ?? 16.6) / 1000));
    const arr = pool.value;

    const head = impulseHead.value;
    if (head > lastSeq.value) {
      const buf = impulseBuffer.value;
      const start = Math.max(lastSeq.value + 1, head - (RING_SLOTS - 1));
      const findSlot = () => {
        for (let i = 0; i < POOL_SIZE; i++) {
          if (arr[i * P_STRIDE] === 0) return i * P_STRIDE;
        }
        return -1;
      };

      for (let seq = start; seq <= head; seq++) {
        const off = (seq % RING_SLOTS) * RING_STRIDE;
        if (buf[off] !== seq) continue;
        const x = buf[off + 1];
        const y = buf[off + 2];
        const pw = Math.min(1.2, Math.max(0.35, buf[off + 3]));
        const mode = buf[off + 4];
        const tint = buf[off + 5];

        if (mode !== IMPULSE.SEAL_RING && mode !== IMPULSE.CELEBRATION) continue;

        const rs = findSlot();
        if (rs !== -1) {
          arr[rs] = 1; arr[rs + 1] = 2; arr[rs + 2] = x; arr[rs + 3] = y;
          arr[rs + 6] = 44 * pw; arr[rs + 7] = 0; arr[rs + 8] = 0.46; arr[rs + 9] = tint;
        }

        if (mode === IMPULSE.CELEBRATION) {
          const baseA = (seq * 1.618) % 6.283;
          for (let w = 0; w < 9; w++) {
            const ws = findSlot();
            if (ws === -1) break;
            arr[ws] = 1; arr[ws + 1] = 0; arr[ws + 2] = x; arr[ws + 3] = y;
            arr[ws + 4] = baseA + (w / 9) * 6.283;
            arr[ws + 5] = (26 + (w % 3) * 7) * pw;
            arr[ws + 6] = (10 + (w % 2) * 5) * pw;
            arr[ws + 7] = 0; arr[ws + 8] = 0.48; arr[ws + 9] = tint;
          }
          for (let p = 0; p < 2; p++) {
            const ps = findSlot();
            if (ps === -1) break;
            const ang = baseA + p * 3.1 + 0.5;
            arr[ps] = 1; arr[ps + 1] = 1;
            arr[ps + 2] = x + Math.cos(ang) * 6; arr[ps + 3] = y + Math.sin(ang) * 6;
            arr[ps + 4] = Math.cos(ang) * 48 * pw; arr[ps + 5] = Math.sin(ang) * 48 * pw - 14;
            arr[ps + 6] = 6.5 * pw; arr[ps + 7] = 0; arr[ps + 8] = 0.54; arr[ps + 9] = tint;
          }
        }
      }
      lastSeq.value = head;
    }

    let alive = 0;
    const drag = Math.exp(-3.2 * dt);
    for (let i = 0; i < POOL_SIZE; i++) {
      const o = i * P_STRIDE;
      if (arr[o] === 0) continue;
      arr[o + 7] += dt;
      if (arr[o + 7] >= arr[o + 8]) {
        arr[o] = 0;
        continue;
      }
      if (arr[o + 1] === 1) {
        arr[o + 4] *= drag;
        arr[o + 5] *= drag;
        arr[o + 2] += arr[o + 4] * dt;
        arr[o + 3] += arr[o + 5] * dt;
      }
      alive++;
    }

    activeCount.value = alive;
    frameTick.value += 1;
    if (alive === 0) frameCallback.setActive(false);
  }, false);

  useAnimatedReaction(
    () => impulseHead.value,
    (head, prev) => {
      if (!reducedMotion && prev !== null && head !== prev) frameCallback.setActive(true);
    }
  );

  const picture = useDerivedValue(() => {
    'worklet';
    const _t = frameTick.value;
    const arr = pool.value;

    return createPicture((canvas) => {
      if (activeCount.value === 0) return;
      for (let i = 0; i < POOL_SIZE; i++) {
        const o = i * P_STRIDE;
        if (arr[o] === 0) continue;
        const kind = arr[o + 1];
        const x = arr[o + 2];
        const y = arr[o + 3];
        const t = arr[o + 7];
        const life = arr[o + 8];
        const u = t / life;
        const col = arr[o + 9] === TINT.POSITIVE ? positiveColor : inkColor;
        const shrink = u < 0.34 ? 1 : 1 - Math.pow((u - 0.34) / 0.66, 2);

        if (kind === 0) {
          const a = arr[o + 4];
          const s = arr[o + 5] * (1 - Math.exp(-t * 12));
          const len = arr[o + 6] * shrink;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const cx = x + ca * s;
          const cy = y + sa * s;
          const w = len * 0.15;
          path.rewind();
          path.moveTo(cx - sa * w, cy + ca * w);
          path.lineTo(cx + ca * len, cy + sa * len);
          path.lineTo(cx + sa * w, cy - ca * w);
          path.close();
          fillPaint.setColor(Skia.Color(col));
          canvas.drawPath(path, fillPaint);
        } else if (kind === 1) {
          const rad = Math.max(0.2, arr[o + 6] * (1 - Math.exp(-t * 15)) * shrink);
          fillPaint.setColor(Skia.Color(paperColor));
          strokePaint.setColor(Skia.Color(col));
          strokePaint.setStrokeWidth(1.35);
          strokePaint.setAlphaf(1);
          canvas.drawCircle(x, y, rad, fillPaint);
          canvas.drawCircle(x, y, rad, strokePaint);
        } else {
          const rad = arr[o + 6] * (1 - Math.exp(-t * 10));
          strokePaint.setColor(Skia.Color(col));
          strokePaint.setStrokeWidth(1.6 * (1 - u * 0.55));
          strokePaint.setAlphaf(Math.max(0, 1 - u) * 0.52);
          canvas.drawCircle(x, y, rad, strokePaint);
        }
      }
    });
  }, [inkColor, paperColor, positiveColor]);

  return (
    <Canvas style={styles.overlay} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999 },
});
```

---

### 7.3 `src/motion/skia/WavefrontThemeReveal.tsx` (Pre-Captured + VRAM Safe)

```tsx
// src/motion/skia/WavefrontThemeReveal.tsx
import React, { useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Group, Image, makeImageFromView, SkImage, Skia } from '@shopify/react-native-skia';
import { runOnJS, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { DUR, EASE } from '../tokens';
import { emitImpulse, IMPULSE } from '../engine';
import { haptic } from '../haptics';

export interface ThemeRevealHandle {
  prepareSnapshot: () => void;
  cancelSnapshot: () => void;
  revealFrom: (x: number, y: number, commitTheme: () => void) => void;
}

export const WavefrontThemeReveal = React.forwardRef<
  ThemeRevealHandle,
  { rootRef: React.RefObject<View | null> }
>(({ rootRef }, ref) => {
  const { width, height } = useWindowDimensions();
  const pendingSnap = useRef<SkImage | null>(null);
  const capturing = useRef(false);
  const [activeSnap, setActiveSnap] = useState<SkImage | null>(null);
  const cx = useSharedValue(0);
  const cy = useSharedValue(0);
  const radius = useSharedValue(0);

  const disposeSafe = (img: SkImage | null) => {
    try {
      (img as unknown as { dispose?: () => void })?.dispose?.();
    } catch {}
  };

  const cleanup = () => {
    setActiveSnap((prev) => {
      disposeSafe(prev);
      return null;
    });
  };

  useImperativeHandle(ref, () => ({
    prepareSnapshot: () => {
      if (capturing.current || pendingSnap.current || !rootRef.current) return;
      capturing.current = true;
      makeImageFromView(rootRef as React.RefObject<View>)
        .then((img) => {
          pendingSnap.current = img;
        })
        .catch(() => {
          pendingSnap.current = null;
        })
        .finally(() => {
          capturing.current = false;
        });
    },
    cancelSnapshot: () => {
      disposeSafe(pendingSnap.current);
      pendingSnap.current = null;
    },
    revealFrom: (x, y, commitTheme) => {
      haptic.medium();
      emitImpulse(x, y, 0.78, IMPULSE.WAVEFRONT);

      const snap = pendingSnap.current;
      pendingSnap.current = null;
      if (!snap) {
        commitTheme();
        return;
      }

      cx.value = x;
      cy.value = y;
      radius.value = 0;
      setActiveSnap(snap);

      requestAnimationFrame(() => {
        commitTheme();
        const maxR = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 24;
        radius.value = withTiming(maxR, { duration: DUR.reveal, easing: EASE.inOut }, (done) => {
          if (done) runOnJS(cleanup)();
        });
      });
    },
  }));

  const clipPath = useDerivedValue(() => {
    'worklet';
    const p = Skia.Path.Make();
    p.addCircle(cx.value, cy.value, radius.value);
    return p;
  });

  if (!activeSnap) return null;

  return (
    <Canvas pointerEvents="none" style={styles.overlay}>
      <Group clip={clipPath} invertClip>
        <Image fit="fill" height={height} image={activeSnap} width={width} x={0} y={0} />
      </Group>
    </Canvas>
  );
});

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999 },
});
```

---

## 8. Interaction Budget & Hardware QA Gate

### Strict Interaction Budget (No Over-Stacking)
| Action | Exact Allowed Motion |
| :--- | :--- |
| Routine button / chip | `TactilePress` squash (`SPRING.press`) + `haptic.light()`. No ink burst. |
| Card inside `ScrollView` | `TactilePress` (`scrollSafe`, `depth: 0.022`, `tiltMax: 0`). |
| Segmented rail / Tab bar | `ScrubbableRail` glide + live label recolor + `haptic.tick()`. |
| Stepper `− / +` | `TactilePress` + `OdometerNumber` per-digit roll + flywheel repeat + `haptic.tick()`. |
| Plain `Log Set` | `TactilePress` squash -> check draw (`240ms`) -> set pill left-to-right fill + `SPRING.pop` -> smooth `useRestTimer` swap + `haptic.light()`. |
| Theme toggle | `WavefrontThemeReveal` (`580ms`) + acoustic string wavefront + `haptic.medium()`. |
| **New PR / Finish Workout / Plan Built** | The **ONLY** 3 places allowed to fire `SakugaFXCanvas` (`IMPULSE.CELEBRATION`) + `haptic.success()`. |

### Physical Android Verification Gate
1. Run `adb shell dumpsys gfxinfo <package> reset`, scrub rails, long-press steppers, drag sheets, and log sets, then run `adb shell dumpsys gfxinfo <package>` — confirm **95th percentile frame time `< 8.3ms` (120Hz) / `< 16.6ms` (60Hz)** and **janky frames `< 1%`**.
2. Leave phone idle for 2 seconds — confirm `AmbientWaveCanvas` and `SakugaFXCanvas` pause completely (`0%` idle GPU drain).
3. Flick-scroll vertically starting directly over `ScrubbableRail` and `AnatomyFigureMotion` — vertical scroll must always win cleanly.
4. Tap every `TextInput` under `RootTouchObserver` — focus and keyboard dismissal must remain completely unaffected.
5. Enable Android *Remove animations* — springs gracefully degrade via `ReduceMotion.System` and Skia loops stay off while every state change remains crisp.