/**
 * HAKI Native Layer 0 — VolumetricDepthCanvas (Pure Declarative Skia 2.14)
 *
 * Pure declarative Skia Layer-0 depth field (eliminates ENG-010 S0 JSI crash).
 *
 * Architectural Guarantees:
 * - 100% declarative Skia (`<Canvas>`, `<Rect>`, `<Circle>`, `<RadialGradient>`, `<LinearGradient>`,
 *   `<Group>`) — ZERO `SkPicture`, `SkPathBuilder`, or `SkPaint` imperative allocations.
 * - ALL `useDerivedValue` hooks declared unconditionally at the top BEFORE any early return or
 *   conditional render; theme state mirrored via `isDarkSV` SharedValue so 20x rapid theme toggles
 *   never violate React Rules-of-Hooks or capture stale JS closures.
 * - Explicit `FULL_FILL` positioning (ZERO `StyleSheet.absoluteFill*`).
 * - Plane 1: Volumetric light field (`0.35x` `pagerProgress` parallax + inverse gravity tilt).
 * - Plane 2: Concentric cavity rings — Dark Carbon specular gradient ring / Daylight Paper clean
 *   hybrid dual-pass blind-debossed cotton-paper cavity rings (`-1.1px` warm umber shadow wall
 *   `rgba(38,32,24,0.13)` + `+1.1px` crisp white highlight wall `rgba(255,255,255,0.94)`).
 * - Plane 3: Kinetic anodized copper bloom + expanding hairline ring on set commits & PRs.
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

const DARK_LIGHT_COLORS: string[] = ['rgba(44, 50, 66, 0.28)', 'rgba(11, 12, 15, 0.0)'];
const LIGHT_SKYLIGHT_COLORS: string[] = ['#FFFEFA', '#F4F2EC', '#D8D1C3'];
const DARK_RING_GRADIENT: string[] = [
  'rgba(255, 255, 255, 0.095)',
  'rgba(255, 255, 255, 0.015)',
  'rgba(212, 135, 84, 0.06)',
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

  // Plane 1: Volumetric light center (0.35x pager parallax + inverse gravity tilt)
  const lightCenter = useDerivedValue(() => {
    'worklet';
    const pagerOffset = (depth.pagerProgress.value - 0.5) * safeW * 0.35;
    const tx = -depth.tiltX.value * 36;
    const ty = -depth.tiltY.value * 24;
    return vec(safeW * 0.52 - pagerOffset + tx, safeH * 0.16 + ty);
  }, [safeW, safeH]);

  const lightRadius = useDerivedValue(() => {
    'worklet';
    return Math.max(safeW, safeH) * 0.78;
  }, [safeW, safeH]);

  const darkPlaneOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? 1 : 0;
  });

  const lightPlaneOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? 0 : 1;
  });

  // Plane 2: Concentric architectural cavity rings reacting subtly to gravity tilt & pager
  const ringCx = useDerivedValue(() => {
    'worklet';
    const pagerShift = (depth.pagerProgress.value - 0.5) * safeW * 0.16;
    return safeW * 0.5 - pagerShift + depth.tiltX.value * 14;
  }, [safeW]);

  const ringCy = useDerivedValue(() => {
    'worklet';
    return safeH * 0.41 + depth.tiltY.value * 10;
  }, [safeH]);

  const outerRingRadius = Math.min(safeW, safeH) * 0.44;
  const innerRingRadius = Math.min(safeW, safeH) * 0.27;

  // Daylight Paper dual-pass blind-debossed cotton-paper cavity wall offsets
  const debossShadowCx = useDerivedValue(() => {
    'worklet';
    return ringCx.value - 1.1 - depth.tiltX.value * 0.85;
  });

  const debossShadowCy = useDerivedValue(() => {
    'worklet';
    return ringCy.value - 1.1 - depth.tiltY.value * 0.85;
  });

  const debossHighlightCx = useDerivedValue(() => {
    'worklet';
    return ringCx.value + 1.1 + depth.tiltX.value * 0.85;
  });

  const debossHighlightCy = useDerivedValue(() => {
    'worklet';
    return ringCy.value + 1.1 + depth.tiltY.value * 0.85;
  });

  const darkRingStart = useDerivedValue(() => {
    'worklet';
    return vec(ringCx.value - outerRingRadius, ringCy.value - outerRingRadius);
  }, [outerRingRadius]);

  const darkRingEnd = useDerivedValue(() => {
    'worklet';
    return vec(ringCx.value + outerRingRadius, ringCy.value + outerRingRadius);
  }, [outerRingRadius]);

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
    const scale = isDarkSV.value === 1 ? 0.24 : 0.17;
    return Math.max(0, Math.min(0.42, depth.bloomIntensity.value * scale));
  });

  const bloomHairlineOpacity = useDerivedValue(() => {
    'worklet';
    const fade = 1 - depth.bloomProgress.value * 0.85;
    const scale = isDarkSV.value === 1 ? 0.52 : 0.42;
    return Math.max(0, Math.min(0.65, depth.bloomIntensity.value * fade * scale));
  });

  const bloomDarkOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? bloomGlowOpacity.value : 0;
  });

  const bloomLightOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? 0 : bloomGlowOpacity.value;
  });

  const bloomDarkRingOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? bloomHairlineOpacity.value : 0;
  });

  const bloomLightRingOpacity = useDerivedValue(() => {
    'worklet';
    return isDarkSV.value === 1 ? 0 : bloomHairlineOpacity.value;
  });

  // Guard strictly AFTER all hook declarations
  if (w <= 0 || h <= 0) {
    return null;
  }

  return (
    <Canvas style={styles.fullFill} pointerEvents="none">
      {/* PLANE 1 — Volumetric Light Field */}
      <Group opacity={darkPlaneOpacity}>
        <Rect x={0} y={0} width={w} height={h}>
          <RadialGradient c={lightCenter} r={lightRadius} colors={DARK_LIGHT_COLORS} />
        </Rect>
      </Group>

      <Group opacity={lightPlaneOpacity}>
        <Rect x={0} y={0} width={w} height={h}>
          <RadialGradient c={lightCenter} r={lightRadius} colors={LIGHT_SKYLIGHT_COLORS} />
        </Rect>
      </Group>

      {/* PLANE 2 — Architectural Concentric Cavity Rings */}
      <Group opacity={darkPlaneOpacity}>
        <Circle
          cx={ringCx}
          cy={ringCy}
          r={outerRingRadius}
          style="stroke"
          strokeWidth={1.1}
        >
          <LinearGradient start={darkRingStart} end={darkRingEnd} colors={DARK_RING_GRADIENT} />
        </Circle>
        <Circle
          cx={ringCx}
          cy={ringCy}
          r={innerRingRadius}
          style="stroke"
          strokeWidth={0.9}
          color="rgba(255, 255, 255, 0.045)"
        />
      </Group>

      {/* Daylight Paper Dual-Pass Blind-Debossed Cotton-Paper Cavity Rings */}
      <Group opacity={lightPlaneOpacity}>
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

      {/* PLANE 3 — Kinetic Anodized Copper Bloom + Expanding Hairline Ring */}
      <Group opacity={bloomDarkOpacity}>
        <Circle cx={bloomCx} cy={bloomCy} r={bloomRadius}>
          <RadialGradient
            c={bloomCenter}
            r={bloomRadius}
            colors={['rgba(212, 135, 84, 1)', 'rgba(212, 135, 84, 0.22)', 'rgba(212, 135, 84, 0)']}
          />
        </Circle>
      </Group>
      <Group opacity={bloomDarkRingOpacity}>
        <Circle
          cx={bloomCx}
          cy={bloomCy}
          r={bloomRadius}
          style="stroke"
          strokeWidth={1.2}
          color="rgba(212, 135, 84, 1)"
        />
      </Group>

      <Group opacity={bloomLightOpacity}>
        <Circle cx={bloomCx} cy={bloomCy} r={bloomRadius}>
          <RadialGradient
            c={bloomCenter}
            r={bloomRadius}
            colors={['rgba(184, 93, 42, 1)', 'rgba(184, 93, 42, 0.2)', 'rgba(184, 93, 42, 0)']}
          />
        </Circle>
      </Group>
      <Group opacity={bloomLightRingOpacity}>
        <Circle
          cx={bloomCx}
          cy={bloomCy}
          r={bloomRadius}
          style="stroke"
          strokeWidth={1.2}
          color="rgba(184, 93, 42, 1)"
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
