/**
 * HAKI Native Layer 0 — VolumetricDepthCanvas (120 Hz GPU Skia SKSL Knurl-Grid + Seismic Force Field)
 *
 * Pure GPU Skia 2.14 RuntimeEffect Layer-0 architectural field:
 * - Replaces legacy concentric rings with a 120 Hz GPU SKSL calibrated machined knurl-grid
 *   (26dp Swiss pitch + major registration crosshairs) driven by pager parallax, gravity tilt,
 *   and scroll momentum.
 * - Live seismic force field: touch point subtly deflects nearby knurl intersections with
 *   ~65% reduced low-luminance touch glow (tight ~54dp micro-field, peak alpha 0.05 dark / 0.035 light).
 * - Kinetic anodized copper seismic wave crest radiates from `(bloomX, bloomY)` on set commits & PRs,
 *   radially displacing and highlighting knurl ticks along the expanding wavefront.
 */

import React, { useEffect } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {
  Canvas,
  Circle,
  Fill,
  Group,
  RadialGradient,
  Rect,
  Shader,
  Skia,
  vec,
} from '@shopify/react-native-skia';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { useTheme } from '../theme';
import { useMotionDepth } from './MotionDepthProvider';

const KNURL_GRID_SEISMIC_SKSL = `
uniform float2 uRes;
uniform float uIsDark;
uniform float uPager;
uniform float2 uTilt;
uniform float uScroll;
uniform float2 uTouch;
uniform float uEnergy;
uniform float2 uBloomPos;
uniform float uBloomProg;
uniform float uBloomInt;

half4 main(float2 fragCoord) {
  float2 res = max(uRes, float2(1.0, 1.0));
  float minDim = min(res.x, res.y);
  float maxDim = max(res.x, res.y);

  // 1. Calibrated Swiss gallery skylight background (Dark Carbon vs Daylight Paper)
  float2 lightCenter = float2(
    res.x * 0.52 - (uPager - 0.5) * res.x * 0.34 - uTilt.x * 42.0,
    res.y * 0.14 - uTilt.y * 28.0 + uScroll * 20.0
  );
  float lightDist = length(fragCoord - lightCenter) / (maxDim * 0.84);
  float skyFalloff = clamp(1.0 - lightDist, 0.0, 1.0);
  float skyCurve = skyFalloff * skyFalloff;

  float3 darkBg = mix(float3(0.043, 0.047, 0.059), float3(0.118, 0.133, 0.173), skyCurve * 0.44);
  float3 lightBg = mix(float3(0.894, 0.875, 0.835), float3(0.996, 0.992, 0.976), clamp(0.32 + skyFalloff * 0.68, 0.0, 1.0));
  float3 col = mix(lightBg, darkBg, uIsDark);

  // 2. Seismic displacement field (touch gravity well + expanding commit wavefront)
  // Short-circuit exp() work when energy/bloom are asleep at rest (Android mid-tier GPU boost)
  float2 disp = float2(0.0, 0.0);
  float touchWell = 0.0;
  float distTouch = 9999.0;
  if (uEnergy > 0.004) {
    float2 toTouch = fragCoord - uTouch;
    distTouch = length(toTouch);
    float2 touchDir = toTouch / max(distTouch, 0.001);
    touchWell = exp(-(distTouch * distTouch) / 14500.0) * uEnergy;
    disp += touchDir * (touchWell * 5.2);
  }

  float bloomR = 24.0 + uBloomProg * maxDim * 0.56;
  float distBloom = 9999.0;
  float waveBand = 0.0;
  float waveFade = 0.0;
  float seismicCrest = 0.0;
  if (uBloomInt > 0.004) {
    float2 toBloom = fragCoord - uBloomPos;
    distBloom = length(toBloom);
    float2 bloomDir = toBloom / max(distBloom, 0.001);
    float bloomDelta = (distBloom - bloomR) / 28.0;
    waveBand = exp(-(bloomDelta * bloomDelta));
    waveFade = (1.0 - uBloomProg * 0.82) * uBloomInt;
    seismicCrest = waveBand * waveFade;
    disp += bloomDir * (seismicCrest * 7.5);
  }

  // 3. Calibrated 26dp machined knurl-grid with parallax & seismic deflection
  float pitch = 26.0;
  float2 gridShift = float2(
    (uPager - 0.5) * res.x * 0.16 - uTilt.x * 16.0,
    -uTilt.y * 12.0 - uScroll * 18.0
  );
  float2 p = fragCoord + gridShift - disp;
  float2 cellId = floor(p / pitch);
  float2 cellLocal = fract(p / pitch) * pitch - (pitch * 0.5);

  float isMajorX = step(abs(mod(cellId.x, 4.0)), 0.1);
  float isMajorY = step(abs(mod(cellId.y, 4.0)), 0.1);
  float isMajor = isMajorX * isMajorY;

  // Fine knurl micro-dot at every 26dp node + precision 3.6dp hairline cross at major 4x4 nodes
  float dDot = length(cellLocal);
  float minorDot = 1.0 - smoothstep(0.55, 1.35, dDot);
  float crossH = (1.0 - smoothstep(0.38, 0.95, abs(cellLocal.y))) * (1.0 - smoothstep(3.0, 3.9, abs(cellLocal.x)));
  float crossV = (1.0 - smoothstep(0.38, 0.95, abs(cellLocal.x))) * (1.0 - smoothstep(3.0, 3.9, abs(cellLocal.y)));
  float majorCross = clamp(crossH + crossV, 0.0, 1.0) * isMajor;

  // Subtle edge vignette so grid feels architectural rather than noisy wallpaper
  float2 uvNorm = (fragCoord / res) * 2.0 - 1.0;
  float edgeFade = clamp(1.0 - dot(uvNorm, uvNorm) * 0.28, 0.35, 1.0);
  float knurlMask = max(minorDot * 0.65, majorCross) * edgeFade;

  // Daylight Paper blind-debossed highlight offset on major knurl marks
  float2 pHi = p - float2(1.0, 1.0);
  float2 hiLocal = fract(pHi / pitch) * pitch - (pitch * 0.5);
  float hiDot = (1.0 - smoothstep(0.55, 1.35, length(hiLocal))) * (1.0 - uIsDark) * edgeFade;

  float3 darkKnurlInk = float3(0.84, 0.87, 0.94);
  float3 lightKnurlInk = float3(0.18, 0.16, 0.13);
  float3 knurlInk = mix(lightKnurlInk, darkKnurlInk, uIsDark);
  float baseKnurlAlpha = mix(0.095, 0.082, uIsDark) + (isMajor * 0.045);

  // Local knurl illumination strictly along touch field and seismic crest
  float copperBoost = clamp(touchWell * 0.42 + seismicCrest * 0.92, 0.0, 1.0);
  float3 copperInk = mix(float3(0.722, 0.365, 0.165), float3(0.831, 0.529, 0.329), uIsDark);
  float3 finalKnurlInk = mix(knurlInk, copperInk, copperBoost);
  float finalKnurlAlpha = knurlMask * (baseKnurlAlpha + copperBoost * 0.24);

  col = mix(col, float3(1.0, 0.996, 0.988), hiDot * 0.24);
  col = mix(col, finalKnurlInk, clamp(finalKnurlAlpha, 0.0, 0.48));

  // 4. Low-luminance touch micro-glow (~65% reduced vs legacy 187dp aura)
  if (uEnergy > 0.004) {
    float microGlow = exp(-(distTouch * distTouch) / 2900.0) * uEnergy;
    float microGlowAlpha = microGlow * mix(0.034, 0.050, uIsDark);
    col = mix(col, copperInk, microGlowAlpha);
  }

  // 5. Expanding hairline seismic crest ring on set commit / PR
  if (uBloomInt > 0.004) {
    float crestHairline = (1.0 - smoothstep(0.4, 1.8, abs(distBloom - bloomR))) * waveFade;
    float crestFill = waveBand * waveFade * mix(0.045, 0.068, uIsDark);
    col = mix(col, copperInk, clamp(crestFill + crestHairline * mix(0.32, 0.42, uIsDark), 0.0, 0.48));
  }

  // Keep slight ambient frame stability for subtle corner depth
  float cornerVignette = clamp(length(fragCoord - res * 0.5) / (minDim * 1.15), 0.0, 1.0);
  col *= mix(1.0, 0.985, cornerVignette * 0.35);

  return half4(col, 1.0);
}
`;

const KNURL_FIELD_EFFECT = Skia.RuntimeEffect.Make(KNURL_GRID_SEISMIC_SKSL);

const FALLBACK_DARK_LIGHT_COLORS: string[] = ['rgba(52, 60, 80, 0.28)', 'rgba(11, 12, 15, 0.0)'];
const FALLBACK_LIGHT_SKYLIGHT_COLORS: string[] = ['#FFFEFA', '#F4F2EC', '#E5DFD4'];

export function VolumetricDepthCanvas(): React.ReactElement | null {
  const { width, height } = useWindowDimensions();
  const { isDark } = useTheme();
  const depth = useMotionDepth();

  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);

  // Mirror theme into a SharedValue so shader uniforms stay hook-stable across rapid toggles
  const isDarkSV = useSharedValue(isDark ? 1 : 0);
  useEffect(() => {
    isDarkSV.value = isDark ? 1 : 0;
  }, [isDark, isDarkSV]);

  const shaderUniforms = useDerivedValue(() => {
    'worklet';
    const rawEnergy = depth.impulseEnergy.value;
    const rawBloom = depth.bloomIntensity.value;
    const rawScroll = depth.scrollImpulse.value;
    const rawTiltX = depth.tiltX.value;
    const rawTiltY = depth.tiltY.value;
    const energy = rawEnergy < 0.005 ? 0 : rawEnergy;
    const bloomInt = rawBloom < 0.005 ? 0 : rawBloom;
    const scroll = Math.abs(rawScroll) < 0.003 ? 0 : rawScroll;
    const tiltX = Math.abs(rawTiltX) < 0.002 ? 0 : rawTiltX;
    const tiltY = Math.abs(rawTiltY) < 0.002 ? 0 : rawTiltY;
    return {
      uRes: [safeW, safeH],
      uIsDark: isDarkSV.value,
      uPager: depth.pagerProgress.value,
      uTilt: [tiltX, tiltY],
      uScroll: scroll,
      uTouch: [depth.touchX.value, depth.touchY.value],
      uEnergy: energy,
      uBloomPos: [depth.bloomX.value * safeW, depth.bloomY.value * safeH],
      uBloomProg: bloomInt === 0 ? 0 : depth.bloomProgress.value,
      uBloomInt: bloomInt,
    };
  }, [safeW, safeH]);

  // Fallback derived values strictly if RuntimeEffect is unavailable
  const fallbackCenter = useDerivedValue(() => {
    'worklet';
    return vec(safeW * 0.52, safeH * 0.16);
  }, [safeW, safeH]);
  const fallbackRadius = Math.max(safeW, safeH) * 0.8;
  const fallbackBloomCx = useDerivedValue(() => {
    'worklet';
    return depth.bloomX.value * safeW;
  }, [safeW]);
  const fallbackBloomCy = useDerivedValue(() => {
    'worklet';
    return depth.bloomY.value * safeH;
  }, [safeH]);
  const fallbackBloomR = useDerivedValue(() => {
    'worklet';
    return Math.max(8, 24 + depth.bloomProgress.value * Math.max(safeW, safeH) * 0.56);
  }, [safeW, safeH]);
  const fallbackBloomOpacity = useDerivedValue(() => {
    'worklet';
    const fade = 1 - depth.bloomProgress.value * 0.85;
    return Math.max(0, Math.min(0.45, depth.bloomIntensity.value * fade * 0.42));
  });

  // Guard strictly AFTER all hook declarations
  if (w <= 0 || h <= 0) {
    return null;
  }

  return (
    <Canvas style={styles.fullFill} pointerEvents="none">
      {KNURL_FIELD_EFFECT ? (
        <Fill>
          <Shader source={KNURL_FIELD_EFFECT} uniforms={shaderUniforms} />
        </Fill>
      ) : (
        <Group>
          <Rect x={0} y={0} width={w} height={h}>
            <RadialGradient
              c={fallbackCenter}
              r={fallbackRadius}
              colors={isDark ? FALLBACK_DARK_LIGHT_COLORS : FALLBACK_LIGHT_SKYLIGHT_COLORS}
            />
          </Rect>
          <Group opacity={fallbackBloomOpacity}>
            <Circle
              cx={fallbackBloomCx}
              cy={fallbackBloomCy}
              r={fallbackBloomR}
              style="stroke"
              strokeWidth={1.1}
              color={isDark ? 'rgba(212, 135, 84, 1)' : 'rgba(184, 93, 42, 1)'}
            />
          </Group>
        </Group>
      )}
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
