/**
 * HAKI RecessedWell — Level 3 Sunken Architectural Housing
 *
 * Renders the physical L3 recessed well (`palette.well`) with a subtle 4dp inner top
 * shadow gradient and a crisp 1dp bottom inner highlight lip so tracks, sliders, and
 * counters feel machined *into* the aluminum/carbon chassis.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { RADII, useTheme } from '../theme';

export interface RecessedWellProps {
  readonly children: React.ReactNode;
  readonly radius?: number;
  readonly padding?: number;
  readonly style?: StyleProp<ViewStyle>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function RecessedWell({
  children,
  radius = RADII.well,
  padding = 4,
  style,
  contentStyle,
  testID,
}: RecessedWellProps): React.ReactElement {
  const { palette } = useTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.well,
        {
          borderRadius: radius,
          backgroundColor: palette.well,
          borderColor: palette.hairline,
        },
        style,
      ]}
    >
      {/* 4dp inner top shadow creating physical recess depth */}
      <LinearGradient
        colors={palette.wellTopShadow}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.topInnerShadow}
        pointerEvents="none"
      />
      {/* 1dp bottom inner lip catching overhead light */}
      <View
        pointerEvents="none"
        style={[
          styles.bottomInnerLip,
          {
            backgroundColor: palette.wellBottomLip,
            left: Math.max(6, radius * 0.4),
            right: Math.max(6, radius * 0.4),
          },
        ]}
      />
      <View style={[{ padding }, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  well: {
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  topInnerShadow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    zIndex: 1,
  },
  bottomInnerLip: {
    position: 'absolute',
    bottom: 0,
    height: 1,
    zIndex: 1,
  },
});
