/**
 * HAKI DepthCard — Flagship Architectural Depth Surface (Zero Material Elevation Mud)
 *
 * Design & Engineering Guarantees:
 * - Strictly `elevation: 0` in BOTH Dark Carbon and Daylight Paper (zero Android grey elevation fog).
 * - Explicit `FULL_FILL` positioning (ZERO `StyleSheet.absoluteFill*`).
 * - Dark Carbon: crisp `LinearGradient` chamfer sheen + `1dp` border `rgba(255,255,255,0.075)` +
 *   `1dp` top inner specular lip.
 * - Daylight Paper: clean architectural gallery card with a lightweight pointer-events-none animated
 *   sibling shadow layer behind the card driven smoothly by `tiltX` / `tiltY` / `pressDepth` at 120 Hz
 *   (Reanimated 4.7.1 type-safe on Fabric + iOS + Android).
 * - `tiltEnabled` defaults to `false` and MUST stay `false` inside scrolling lists.
 * - Strict Split-Node Rule: outer wrapper holds layout margins; inner `<Animated.View>` handles
 *   `transform`/`opacity` exclusively.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { useMotionDepth } from '../motion/MotionDepthProvider';
import { RADII, useTheme } from '../theme';

export interface DepthCardProps {
  readonly children: React.ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly padding?: number;
  readonly radius?: number;
  /** Depth strength multiplier (e.g. 1.0 Hero / Cockpit, 0.65 Secondary Card). */
  readonly depthMultiplier?: number;
  /** Enable subtle gravity-driven directional relief ONLY on static hero/cockpit cards. */
  readonly tiltEnabled?: boolean;
  /** Optional external press compression [0..1] (e.g., synchronized Set Log impact). */
  readonly pressDepth?: SharedValue<number>;
  readonly testID?: string;
}

const DARK_CHAMFER_GRADIENT = ['#181B22', '#14161C', '#111318'] as const;
const LIGHT_PAPER_GRADIENT = ['#FDFCF9', '#FAF9F5', '#F5F2EB'] as const;

export function DepthCard({
  children,
  style,
  contentStyle,
  padding = 16,
  radius = RADII.card,
  depthMultiplier = 1.0,
  tiltEnabled = false,
  pressDepth,
  testID,
}: DepthCardProps): React.ReactElement {
  const { palette, isDark } = useTheme();
  const depth = useMotionDepth();

  // Inner card surface motion: subtle mass-weighted press compression & optional micro-parallax
  const cardTransformStyle = useAnimatedStyle(() => {
    const p = pressDepth ? pressDepth.value : 0;
    const tx = tiltEnabled ? depth.tiltX.value * 2.2 * depthMultiplier : 0;
    const ty = tiltEnabled ? depth.tiltY.value * 1.6 * depthMultiplier : 0;
    return {
      transform: [
        { translateX: tx },
        { translateY: ty + p * 2.4 },
        { scale: 1 - p * 0.014 },
      ],
    };
  }, [depthMultiplier, pressDepth, tiltEnabled]);

  // Daylight Paper directional architectural sibling shadow (clean hybrid — zero elevation mud)
  const lightFarShadowStyle = useAnimatedStyle(() => {
    if (isDark) {
      return { opacity: 0 };
    }
    const p = pressDepth ? pressDepth.value : 0;
    const lift = Math.max(0.25, 1 - p * 0.65) * depthMultiplier;
    const dx = tiltEnabled ? -depth.tiltX.value * 5.2 * lift : 0;
    const dy = (5.5 + (tiltEnabled ? -depth.tiltY.value * 3.2 : 0)) * lift;
    return {
      opacity: 0.068 * lift,
      transform: [
        { translateX: dx },
        { translateY: dy },
        { scaleX: 0.985 },
        { scaleY: 0.992 },
      ],
    };
  }, [depthMultiplier, isDark, pressDepth, tiltEnabled]);

  const lightContactShadowStyle = useAnimatedStyle(() => {
    if (isDark) {
      return { opacity: 0 };
    }
    const p = pressDepth ? pressDepth.value : 0;
    const lift = Math.max(0.35, 1 - p * 0.5) * depthMultiplier;
    const dx = tiltEnabled ? -depth.tiltX.value * 1.8 * lift : 0;
    const dy = 2.0 * lift;
    return {
      opacity: 0.085 * lift,
      transform: [{ translateX: dx }, { translateY: dy }],
    };
  }, [depthMultiplier, isDark, pressDepth, tiltEnabled]);

  const borderColor = isDark ? 'rgba(255, 255, 255, 0.075)' : 'rgba(20, 21, 24, 0.095)';
  const specularInset = Math.max(10, Math.round(radius * 0.48));

  return (
    <View testID={testID} style={[styles.outerHost, { borderRadius: radius }, style]}>
      {/* Daylight Paper dual-pass architectural directional shadow (elevation: 0 strictly!) */}
      {!isDark ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.fullFill,
              styles.shadowLayer,
              {
                borderRadius: radius + 1,
                backgroundColor: '#262018',
              },
              lightFarShadowStyle,
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              styles.fullFill,
              styles.shadowLayer,
              {
                borderRadius: radius,
                backgroundColor: '#1C1812',
              },
              lightContactShadowStyle,
            ]}
          />
        </>
      ) : null}

      <Animated.View
        style={[
          styles.surface,
          {
            borderRadius: radius,
            borderColor,
            backgroundColor: palette.surface,
          },
          cardTransformStyle,
        ]}
      >
        <LinearGradient
          colors={isDark ? DARK_CHAMFER_GRADIENT : LIGHT_PAPER_GRADIENT}
          start={{ x: 0.25, y: 0 }}
          end={{ x: 0.75, y: 1 }}
          style={styles.fullFill}
          pointerEvents="none"
        />

        {/* 1dp top inner specular hairline bevel */}
        <View
          pointerEvents="none"
          style={[
            styles.topBevel,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.94)',
              left: specularInset,
              right: specularInset,
            },
          ]}
        />

        <View style={[{ padding }, contentStyle]}>{children}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerHost: {
    position: 'relative',
    elevation: 0,
  },
  fullFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  shadowLayer: {
    elevation: 0,
  },
  surface: {
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 0,
  },
  topBevel: {
    position: 'absolute',
    top: 0,
    height: 1,
    zIndex: 2,
  },
});
