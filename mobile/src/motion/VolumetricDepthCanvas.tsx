/**
 * HAKI Native Layer 0 — VolumetricDepthCanvas (Pure Declarative Skia 2.14)
 *
 * Pure declarative Skia Layer-0 physics-reactive depth field:
 * - 100% declarative Skia (`<Canvas>`, `<Rect>`, `<Circle>`, `<RadialGradient>`, `<LinearGradient>`,
 *   `<Group>`) — ZERO `SkPicture`, `SkPathBuilder`, or `SkPaint` imperative allocations.
 * - Plane 1: Volumetric light field reacting to pager parallax, gravity tilt, scroll momentum,
 *   and subtle touch-point attraction.
 * - Plane 2: Concentric architectural cavity rings that breathe subtly with `impulseEnergy`
 *   and parallax smoothly on tilt & scroll.
 * - Plane 3: Subtle physics touch aura following `touchX/touchY` with `impulseEnergy` decay +
 *   kinetic anodized copper bloom & expanding hairline ring on set commits & PRs.
 */

import React, { useEffect } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  RadialGradient,
  Rect,
  vec,
} from '@shopify/react-native-skia';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { useTheme } from '../theme';
import { useMotionDepth } from './MotionDepthProvider';

const DARK_LIGHT_COLORS: string[] = ['rgba(52, 60, 80, 0.34)', 'rgba(11, 12, 15, 0.0)'];
const LIGHT_SKYLIGHT_COLORS: string[] = ['#FFFEFA', '#F4F2EC', '#D8D1C3'];
const DARK_RING_GRADIENT: string[] = [
  'rgba(255, 255, 255, 0.115)',
  'rgba(255, 255, 255, 0.02)',
  'rgba(212, 135, 84, 0.08)',
];
const DARK_TOUCH_AURA_COLORS: string[] = [
  'rgba(212, 135, 84, 0.20)',
  'rgba(120, 138, 175, 0.08)',
  'rgba(11, 12, 15, 0.0)',
];
const LIGHT_TOUCH_AURA_COLORS: string[] = [
  'rgba(184, 93, 42, 0.14)',
  'rgba(184, 93, 42, 0.04)',
  'rgba(244, 242, 236, 0.0)',
];
const DARK_BLOOM_COLORS: string[] = [
  'rgba(212, 135, 84, 1)',
  'rgba(212, 135, 84, 0.24)',
  'rgba(212, 135, 84, 0)',
];
const LIGHT_BLOOM_COLORS: string[] = [
  'rgba(184, 93, 42, 1)',
  'rgba(184, 93, 42, 0.22)',
  'rgba(184, 93, 42, 0)',
];

export function VolumetricDepthCanvas(): React.ReactElement | null {
  const { width, height } = useWindowDimensions();
  const { isDark } = useTheme();
  const depth = useMotionDepth();

  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);

  // Mirror theme into a SharedValue so all Skia derivations stay hook-stable across rapid toggles
  const isDarkSV = useSharedValue(isDark ? 1 : 0);
  useEffect(() => {
    isDarkSV.value = isDark ? 1 : 0;
  }, [isDark, isDarkSV]);

  // Plane 1: Volumetric light center (pager parallax + gravity tilt + touch/scroll physics)
  const lightCenter = useDerivedValue(() => {
    'worklet';
    const pagerOffset = (depth.pagerProgress.value - 0.5) * safeW * 0.36;
    const tx = -depth.tiltX.value * 44;
    const ty = -depth.tiltY.value * 30;
    const touchDriftX = ((depth.touchX.value / safeW) - 0.5) * 26 * depth.impulseEnergy.value;
    const scrollDriftY = depth.scrollImpulse.value * 22;
    return vec(
      safeW * 0.52 - pagerOffset + tx + touchDriftX,
      safeH * 0.16 + ty + scrollDriftY
    );
  }, [safeW, safeH]);

  const lightRadius = useDerivedValue(() => {
    'worklet';
    return Math.max(safeW, safeH) * (0.78 + depth.impulseEnergy.value * 0.04);
  }, [safeW, safeH]);

  // Plane 2: Concentric architectural cavity rings reacting to gravity tilt, pager & touch energy
  const ringCx = useDerivedValue(() => {
    'worklet';
    const pagerShift = (depth.pagerProgress.value - 0.5) * safeW * 0.18;
    const touchPullX = ((depth.touchX.value / safeW) - 0.5) * 14 * depth.impulseEnergy.value;
    return safeW * 0.5 - pagerShift + depth.tiltX.value * 18 + touchPullX;
  }, [safeW]);

  const ringCy = useDerivedValue(() => {
    'worklet';
    const scrollShift = depth.scrollImpulse.value * 16;
    return safeH * 0.41 + depth.tiltY.value * 14 + scrollShift;
  }, [safeH]);

  const baseOuterR = Math.min(safeW, safeH) * 0.44;
  const baseInnerR = Math.min(safeW, safeH) * 0.27;

  const outerRingRadius = useDerivedValue(() => {
    'worklet';
    return baseOuterR * (1 + depth.impulseEnergy.value * 0.028);
  }, [baseOuterR]);

  const innerRingRadius = useDerivedValue(() => {
    'worklet';
    return baseInnerR * (1 - depth.impulseEnergy.value * 0.018);
  }, [baseInnerR]);

  // Daylight Paper dual-pass blind-debossed cotton-paper cavity wall offsets
  const debossShadowCx = useDerivedValue(() => {
    'worklet';
    return ringCx.value - 1.15 - depth.tiltX.value * 1.1;
  });

  const debossShadowCy = useDerivedValue(() => {
    'worklet';
    return ringCy.value - 1.15 - depth.tiltY.value * 1.1;
  });

  const debossHighlightCx = useDerivedValue(() => {
    'worklet';
    return ringCx.value + 1.15 + depth.tiltX.value * 1.1;
  });

  const debossHighlightCy = useDerivedValue(() => {
    'worklet';
    return ringCy.value + 1.15 + depth.tiltY.value * 1.1;
  });

  const darkRingStart = useDerivedValue(() => {
    'worklet';
    return vec(ringCx.value - baseOuterR, ringCy.value - baseOuterR);
  }, [baseOuterR]);

  const darkRingEnd = useDerivedValue(() => {
    'worklet';
    return vec(ringCx.value + baseOuterR, ringCy.value + baseOuterR);
  }, [baseOuterR]);

  // Plane 2.5: Subtle live touch aura responding to finger contact & gesture velocity
  const touchAuraCenter = useDerivedValue(() => {
    'worklet';
    return vec(depth.touchX.value, depth.touchY.value);
  });

  const touchAuraRadius = useDerivedValue(() => {
    'worklet';
    return 72 + depth.impulseEnergy.value * 115;
  });

  const touchAuraOpacity = useDerivedValue(() => {
    'worklet';
    return Math.max(0, Math.min(0.85, depth.impulseEnergy.value * 0.72));
  });

  // Plane 3: Kinetic anodized copper bloom + expanding hairline ring
  const bloomCx = useDerivedValue(() => {
    'worklet';
    return depth.bloomX.value * safeW;
  }, [safeW]);

  const bloomCy = useDerivedValue(() => {
    'worklet';
    return depth.bloomY.value * safeH;
  }, [safeH]);

  const bloomCenter = useDerivedValue(() => {
    'worklet';
    return vec(bloomCx.value, bloomCy.value);
  });

  const bloomRadius = useDerivedValue(() => {
    'worklet';
    const maxR = Math.max(safeW, safeH) * 0.56;
    return Math.max(8, 28 + depth.bloomProgress.value * maxR);
  }, [safeW, safeH]);

  const bloomGlowOpacity = useDerivedValue(() => {
    'worklet';
    const scale = isDarkSV.value === 1 ? 0.26 : 0.19;
    return Math.max(0, Math.min(0.45, depth.bloomIntensity.value * scale));
  });

  const bloomHairlineOpacity = useDerivedValue(() => {
    'worklet';
    const fade = 1 - depth.bloomProgress.value * 0.85;
    const scale = isDarkSV.value === 1 ? 0.55 : 0.45;
    return Math.max(0, Math.min(0.68, depth.bloomIntensity.value * fade * scale));
  });

  // Guard strictly AFTER all hook declarations
  if (w <= 0 || h <= 0) {
    return null;
  }

  return (
    <Canvas style={styles.fullFill} pointerEvents="none">
      {/* PLANE 1 — Single Active-Theme Volumetric Light Field */}
      <Rect x={0} y={0} width={w} height={h}>
        <RadialGradient
          c={lightCenter}
          r={lightRadius}
          colors={isDark ? DARK_LIGHT_COLORS : LIGHT_SKYLIGHT_COLORS}
        />
      </Rect>

      {/* PLANE 2 — Single Active-Theme Architectural Concentric Cavity Rings */}
      {isDark ? (
        <Group>
          <Circle
            cx={ringCx}
            cy={ringCy}
            r={outerRingRadius}
            style="stroke"
            strokeWidth={1.15}
          >
            <LinearGradient start={darkRingStart} end={darkRingEnd} colors={DARK_RING_GRADIENT} />
          </Circle>
          <Circle
            cx={ringCx}
            cy={ringCy}
            r={innerRingRadius}
            style="stroke"
            strokeWidth={0.95}
            color="rgba(255, 255, 255, 0.055)"
          />
        </Group>
      ) : (
        /* Preserved Daylight Paper Dual-Pass Blind-Debossed Cotton-Paper Cavity Rings */
        <Group>
          <Circle
            cx={debossShadowCx}
            cy={debossShadowCy}
            r={outerRingRadius}
            style="stroke"
            strokeWidth={1.25}
            color="rgba(38, 32, 24, 0.13)"
          />
          <Circle
            cx={debossHighlightCx}
            cy={debossHighlightCy}
            r={outerRingRadius}
            style="stroke"
            strokeWidth={1.25}
            color="rgba(255, 255, 255, 0.94)"
          />
          <Circle
            cx={debossShadowCx}
            cy={debossShadowCy}
            r={innerRingRadius}
            style="stroke"
            strokeWidth={1.0}
            color="rgba(38, 32, 24, 0.095)"
          />
          <Circle
            cx={debossHighlightCx}
            cy={debossHighlightCy}
            r={innerRingRadius}
            style="stroke"
            strokeWidth={1.0}
            color="rgba(255, 255, 255, 0.88)"
          />
        </Group>
      )}

      {/* PLANE 2.5 — Subtle Physics Touch Aura */}
      <Group opacity={touchAuraOpacity}>
        <Circle cx={depth.touchX} cy={depth.touchY} r={touchAuraRadius}>
          <RadialGradient
            c={touchAuraCenter}
            r={touchAuraRadius}
            colors={isDark ? DARK_TOUCH_AURA_COLORS : LIGHT_TOUCH_AURA_COLORS}
          />
        </Circle>
      </Group>

      {/* PLANE 3 — Single Active-Theme Kinetic Anodized Copper Bloom + Expanding Ring */}
      <Group opacity={bloomGlowOpacity}>
        <Circle cx={bloomCx} cy={bloomCy} r={bloomRadius}>
          <RadialGradient
            c={bloomCenter}
            r={bloomRadius}
            colors={isDark ? DARK_BLOOM_COLORS : LIGHT_BLOOM_COLORS}
          />
        </Circle>
      </Group>
      <Group opacity={bloomHairlineOpacity}>
        <Circle
          cx={bloomCx}
          cy={bloomCy}
          r={bloomRadius}
          style="stroke"
          strokeWidth={1.2}
          color={isDark ? 'rgba(212, 135, 84, 1)' : 'rgba(184, 93, 42, 1)'}
        />
      </Group>
    </Canvas>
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
});
