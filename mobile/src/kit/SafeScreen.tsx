/**
 * HAKI SafeScreen — Status-Bar Scrim & Bottom Dock Clearance Wrapper
 *
 * Guarantees (Catch #2):
 * - Root viewport behind Layer 0 paints the solid L0 canvas (`#0D0E10` / `#F1EDE4`).
 * - Active `SafeScreen` body stays `backgroundColor: 'transparent'` by default so Layer 0
 *   `VolumetricDepthCanvas` remains subtly visible behind cards while inactive tabs use
 *   `display: 'none'` (zero cross-tab bleed).
 * - Mandatory 100% opaque L0 top status-bar scrim (`height: insets.top`, `zIndex: 20`, `elevation: 0`)
 *   prevents scrolling content from clashing with OS status-bar icons/clocks without Material shadow seams.
 * - Computes exact bottom padding clearance for the floating dock + optional mini-bar.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SPACING, useTheme } from '../theme';

export function useBottomDockClearance(hasMiniBar = false): number {
  const insets = useSafeAreaInsets();
  const baseDock = SPACING.dockHeight + Math.max(insets.bottom, 10) + 18;
  return baseDock + (hasMiniBar ? SPACING.miniBarHeight + 10 : 0);
}

export interface SafeScreenProps {
  readonly children: React.ReactNode;
  /** Set true on non-shell modal/full-bleed screens that need an opaque L0 body fill. */
  readonly opaqueBody?: boolean;
  /** Add extra top inset padding below the opaque status-bar scrim (default true). */
  readonly padTop?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function SafeScreen({
  children,
  opaqueBody = false,
  padTop = true,
  style,
  testID,
}: SafeScreenProps): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: opaqueBody ? palette.bg : 'transparent',
          paddingTop: padTop ? insets.top : 0,
        },
        style,
      ]}
    >
      {/* Mandatory 100% opaque L0 top status-bar scrim (strictly elevation: 0) */}
      <View
        pointerEvents="none"
        style={[
          styles.topScrim,
          {
            height: insets.top,
            backgroundColor: palette.bg,
          },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    elevation: 0,
  },
});
