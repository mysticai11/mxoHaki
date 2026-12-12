/**
 * HAKI DepthCard — Flagship Architectural Depth Surface (Zero Material Elevation Mud)
 *
 * Design & Engineering Guarantees:
 * - Strictly `elevation: 0` in BOTH Dark Carbon and Daylight Paper (zero Android grey elevation fog).
 * - Explicit `FULL_FILL` positioning (ZERO `StyleSheet.absoluteFill*`).
 * - Dark Carbon: crisp `LinearGradient` chamfer sheen + `1dp` border `rgba(255,255,255,0.075)` +
 *   `1dp` top inner specular lip.
 * - Daylight Paper: clean architectural gallery card with soft diffused RN 0.88.2 native
 *   `boxShadow` (`elevation: 0` strictly in both themes — zero Android grey elevation fog).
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
const LIGHT_PAPER_BOX_SHADOW_PRIMARY =
  '0px 10px 26px -6px rgba(38, 32, 24, 0.11), 0px 2px 6px -1px rgba(38, 32, 24, 0.06)';
const LIGHT_PAPER_BOX_SHADOW_SECONDARY =
  '0px 6px 16px -4px rgba(38, 32, 24, 0.08), 0px 1px 4px -1px rgba(38, 32, 24, 0.05)';

interface AnimatedDepthSurfaceProps {
  readonly radius: number;
  readonly borderColor: string;
  readonly backgroundColor: string;
  readonly boxShadow: string | undefined;
  readonly depthMultiplier: number;
  readonly tiltEnabled: boolean;
  readonly pressDepth?: SharedValue<number>;
  readonly children: React.ReactNode;
}

function AnimatedDepthSurface({
  radius,
  borderColor,
  backgroundColor,
  boxShadow,
  depthMultiplier,
  tiltEnabled,
  pressDepth,
  children,
}: AnimatedDepthSurfaceProps): React.ReactElement {
  const depth = useMotionDepth();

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

  return (
    <Animated.View style={cardTransformStyle}>
      <View
        style={[
          styles.surface,
          {
            borderRadius: radius,
            borderColor,
            backgroundColor,
            boxShadow,
          },
        ]}
      >
        {children}
      </View>
    </Animated.View>
  );
}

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

  const borderColor = isDark ? 'rgba(255, 255, 255, 0.075)' : palette.border;
  const lightBoxShadow =
    depthMultiplier >= 0.85
      ? LIGHT_PAPER_BOX_SHADOW_PRIMARY
      : LIGHT_PAPER_BOX_SHADOW_SECONDARY;
  const boxShadow = isDark ? undefined : lightBoxShadow;
  const specularInset = Math.max(10, Math.round(radius * 0.48));

  const interior = (
    <>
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
    </>
  );

  return (
    <View testID={testID} style={[styles.outerHost, { borderRadius: radius }, style]}>
      {tiltEnabled || pressDepth ? (
        <AnimatedDepthSurface
          radius={radius}
          borderColor={borderColor}
          backgroundColor={palette.surface}
          boxShadow={boxShadow}
          depthMultiplier={depthMultiplier}
          tiltEnabled={tiltEnabled}
          pressDepth={pressDepth}
        >
          {interior}
        </AnimatedDepthSurface>
      ) : (
        <View
          style={[
            styles.surface,
            {
              borderRadius: radius,
              borderColor,
              backgroundColor: palette.surface,
              boxShadow,
            },
          ]}
        >
          {interior}
        </View>
      )}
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
