/**
 * HAKI Native Zero-Flash 3-Tab Shell, Concentric Gliding Dock & Active Workout Host (Layer 10)
 *
 * Guarantees:
 * - Mounted 3-tab shell (`Train`, `Programs`, `History`) using `display: isActive ? 'flex' : 'none'`
 *   so inactive tabs NEVER ghost-bleed behind the active tab while Layer 0 `VolumetricDepthCanvas`
 *   remains subtly visible behind the transparent active `SafeScreen` body.
 * - Concentric gliding indicator pill behind active icon + label (`SPRING_PRESETS.thumb`,
 *   `concentricRadius`), 1.75dp `lucide-react-native` icons, and opaque dock + `insets.bottom` fill.
 * - Drives `motionDepth.pagerProgress` (`0 -> 0.5 -> 1.0`) for Layer 0 volumetric parallax +
 *   `tactile.glide()` on tab switch.
 * - Registers tab BackHandler priority (Programs/History -> Train) with `Phase5OverlayProvider`.
 * - Keeps first-boot `<OnboardingScreen />` mounted (`display: activeOverlay ? 'none' : 'flex'`)
 *   so returning from `"Import now"` preserves typed user fields (`UX-004`).
 * - Layer 0 viewport recession driven by `motionDepth.sheetProgress`:
 *   `scale: 1 -> 0.935`, `translateY: 0 -> 12`, `borderRadius: 0 -> 26`.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronRight, Dumbbell, History, LayoutGrid } from 'lucide-react-native';
import Animated, {
  Easing,
  FadeInDown,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  computeSessionElapsedSeconds,
  formatElapsedClock,
} from '../domain';
import { TactilePressable } from '../kit/TactilePressable';
import { useMotionDepth } from '../motion/MotionDepthProvider';
import { SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import { HistoryScreen } from '../screens/history/HistoryScreen';
import { WorkoutDetailScreen } from '../screens/history/WorkoutDetailScreen';
import { SmartTextImportScreen } from '../screens/import/SmartTextImportScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { ProgramsScreen } from '../screens/programs/ProgramsScreen';
import { SettingsVaultScreen } from '../screens/settings/SettingsVaultScreen';
import { TrainScreen } from '../screens/train/TrainScreen';
import { ActiveWorkoutScreen } from '../screens/workout/ActiveWorkoutScreen';
import { useActiveSessionStore } from '../state/activeSessionStore';
import { usePreferencesStore } from '../state/preferencesStore';
import {
  concentricRadius,
  NATIVE_FONT_FAMILY,
  RADII,
  SPACING,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../theme';
import { usePhase5Overlay } from './Phase5OverlayHost';

export type MainTabId = 'train' | 'programs' | 'history';

const TABS: readonly {
  readonly id: MainTabId;
  readonly label: string;
}[] = [
  { id: 'train', label: 'Train' },
  { id: 'programs', label: 'Programs' },
  { id: 'history', label: 'History' },
] as const;

const DOCK_OUTER_RADIUS = 29;
const DOCK_INNER_PAD = 4;
const PILL_RADIUS = concentricRadius(DOCK_OUTER_RADIUS, DOCK_INNER_PAD); // 25
const LIGHT_DOCK_SHADOW =
  '0px 8px 24px -6px rgba(38, 32, 24, 0.12), 0px 2px 6px -1px rgba(38, 32, 24, 0.06)';

/** Leaf-isolated 1 Hz Mini-Bar subtitle so live clock ticks never re-render AppNavigator. */
function MiniBarLiveSubtitle(): React.ReactElement | null {
  const { palette } = useTheme();
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!activeSession || activeSession.isPaused) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeSession?.id, activeSession?.isPaused]);

  if (!activeSession) return null;

  const elapsed = computeSessionElapsedSeconds(activeSession, nowMs);
  const completedSets = activeSession.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.isCompleted).length,
    0
  );
  const totalSets = activeSession.exercises.reduce(
    (acc, ex) => acc + ex.sets.length,
    0
  );

  return (
    <Text
      style={[
        styles.miniBarSub,
        TABULAR_NUMS_STYLE,
        { color: palette.accentBright },
      ]}
      numberOfLines={1}
      maxFontSizeMultiplier={1.35}
    >
      {formatElapsedClock(elapsed)} · {completedSets}/{totalSets} sets
      {activeSession.isPaused ? ' · Paused' : ''}
    </Text>
  );
}

interface AnimatedDockTabButtonProps {
  readonly label: string;
  readonly isSelected: boolean;
  readonly tint: string;
  readonly IconComponent: typeof Dumbbell;
  readonly onPress: () => void;
}

function AnimatedDockTabButton({
  label,
  isSelected,
  tint,
  IconComponent,
  onPress,
}: AnimatedDockTabButtonProps): React.ReactElement {
  const { isDark } = useTheme();
  const pressSV = useSharedValue(0);
  const popSV = useSharedValue(1);
  const impactScaleSV = useSharedValue(0.35);
  const impactOpacitySV = useSharedValue(0);

  useEffect(() => {
    if (isSelected) {
      popSV.value = withSequence(
        withSpring(1.12, SPRING_PRESETS.pressDown),
        withSpring(1, SPRING_PRESETS.pressReleaseQuick)
      );
    }
  }, [isSelected, popSV]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { scaleX: (1 - pressSV.value * 0.06) * popSV.value },
      { scaleY: (1 - pressSV.value * 0.11) * popSV.value },
      { translateY: pressSV.value * 1.2 },
    ],
  }));

  const impactStyle = useAnimatedStyle(() => ({
    opacity: impactOpacitySV.value,
    transform: [{ scale: impactScaleSV.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        pressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
        impactScaleSV.value = 0.35;
        impactScaleSV.value = withTiming(1.38, {
          duration: 200,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        });
        impactOpacitySV.value = withSequence(
          withTiming(1, { duration: 32, reduceMotion: ReduceMotion.System }),
          withTiming(0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          })
        );
      }}
      onPressOut={() => {
        pressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
      }}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="tab"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={label}
      style={styles.tabButton}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dockTapImpact,
          {
            borderColor: isDark ? 'rgba(255,255,255,0.13)' : 'rgba(28,25,21,0.09)',
            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(28,25,21,0.04)',
          },
          impactStyle,
        ]}
      />
      <Animated.View style={[styles.tabButtonInner, animStyle]}>
        <IconComponent size={20} strokeWidth={isSelected ? 2.1 : 1.75} color={tint} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.35}
          style={[
            styles.tabLabel,
            {
              color: tint,
              fontFamily: isSelected
                ? NATIVE_FONT_FAMILY.sansSemiBold
                : NATIVE_FONT_FAMILY.sansMedium,
            },
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export function AppNavigator(): React.ReactElement {
  const { palette, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const motionDepth = useMotionDepth();
  const {
    activeOverlay,
    openFullscreenOverlay,
    closeFullscreenOverlay,
    isWorkoutExpanded,
    expandWorkout,
    registerTabBackHandler,
  } = usePhase5Overlay();

  const storeStatus = useActiveSessionStore((s) => s.status);
  const liveActiveSession = useActiveSessionStore((s) => s.activeSession);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const onboardingCompleted = usePreferencesStore((s) => s.onboardingCompleted);
  const [activeTab, setActiveTab] = useState<MainTabId>('train');
  const [dockTrackWidth, setDockTrackWidth] = useState<number>(0);

  const activeIndex = TABS.findIndex((t) => t.id === activeTab);
  const prevTabIndexRef = React.useRef<number>(activeIndex);
  const prevDockWidthRef = React.useRef<number>(0);
  const pillXSV = useSharedValue(0);
  const pillSmearSV = useSharedValue(0);
  const tabFadeSV = useSharedValue(1);
  const tabShiftSV = useSharedValue(0);

  const isFirstBootPending = storeStatus === 'ready' && !onboardingCompleted;
  const showFirstBootOnboarding =
    isFirstBootPending && activeOverlay?.id !== 'smart_import';
  const showFullWorkout =
    isWorkoutExpanded && (liveActiveSession !== null || lastCompletedSummary !== null);
  const showMiniBar =
    liveActiveSession !== null &&
    !showFullWorkout &&
    !activeOverlay &&
    !isFirstBootPending &&
    activeTab !== 'train';
  const dockHidden = showFullWorkout || Boolean(activeOverlay) || showFirstBootOnboarding;
  const dockVisibleSV = useSharedValue(dockHidden ? 0 : 1);

  useEffect(() => {
    dockVisibleSV.value = withTiming(dockHidden ? 0 : 1, {
      duration: 180,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [dockHidden, dockVisibleSV]);

  // Drive concentric dock indicator with Sakuga directional smear-stretch, Layer 0 parallax & tab glide
  useEffect(() => {
    const targetPager = activeIndex / Math.max(1, TABS.length - 1);
    motionDepth.pagerProgress.value = withSpring(targetPager, SPRING_PRESETS.settle);

    const prevIdx = prevTabIndexRef.current;
    const travelSteps = Math.abs(activeIndex - prevIdx);
    const dir = activeIndex >= prevIdx ? 1 : -1;
    if (prevIdx !== activeIndex) {
      prevTabIndexRef.current = activeIndex;
      tabFadeSV.value = 0.72;
      tabShiftSV.value = dir * 12;
      tabFadeSV.value = withTiming(1, { duration: 190, easing: Easing.out(Easing.cubic) });
      tabShiftSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
    }

    if (dockTrackWidth <= 0) return;
    const segW = dockTrackWidth / TABS.length;
    const wasUnmeasured = prevDockWidthRef.current <= 0;
    prevDockWidthRef.current = dockTrackWidth;
    if (wasUnmeasured) {
      pillXSV.value = activeIndex * segW;
      pillSmearSV.value = 0;
    } else {
      pillXSV.value = withSpring(activeIndex * segW, SPRING_PRESETS.thumb);
      if (travelSteps > 0) {
        const peak = travelSteps > 1 ? 1.0 : 0.72;
        pillSmearSV.value = withSequence(
          withTiming(peak, {
            duration: 72,
            easing: Easing.out(Easing.quad),
            reduceMotion: ReduceMotion.System,
          }),
          withSpring(0, SPRING_PRESETS.pressReleaseQuick)
        );
      }
    }
  }, [activeIndex, dockTrackWidth, motionDepth.pagerProgress, pillSmearSV, pillXSV, tabFadeSV, tabShiftSV]);

  // Register Tier-7 centralized Back priority: non-train tab -> switch back to train
  useEffect(() => {
    registerTabBackHandler(() => {
      if (activeTab !== 'train') {
        tactile.navTap();
        setActiveTab('train');
        return true;
      }
      return false;
    });
    return () => registerTabBackHandler(null);
  }, [activeTab, registerTabBackHandler]);

  const handleTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setDockTrackWidth(w);
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: MainTabId) => {
      if (nextTab === activeTab) return;
      tactile.navTap();
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  // Layer 0 Spatial Depth Portal Viewport Recession (pure GPU transform — zero animated borderRadius clip flash)
  const viewportRecedeStyle = useAnimatedStyle(() => {
    const p = motionDepth.sheetProgress.value;
    const scale = interpolate(p, [0, 1], [1, 0.948]);
    const translateY = interpolate(p, [0, 1], [0, 10]);
    return {
      transform: [{ translateY }, { scale }],
    };
  });

  const dockVisibilityStyle = useAnimatedStyle(() => ({
    opacity: dockVisibleSV.value,
    transform: [{ translateY: interpolate(dockVisibleSV.value, [0, 1], [24, 0]) }],
  }));

  const pillAnimatedStyle = useAnimatedStyle(() => {
    const smear = pillSmearSV.value;
    return {
      transform: [
        { translateX: pillXSV.value },
        { scaleX: 1 + smear * 0.14 },
        { scaleY: 1 - smear * 0.08 },
      ],
    };
  });

  const tabMotionStyle = useAnimatedStyle(() => ({
    opacity: tabFadeSV.value,
    transform: [{ translateX: tabShiftSV.value }],
  }));

  const segWidth = dockTrackWidth > 0 ? dockTrackWidth / TABS.length : 0;

  return (
    <Animated.View style={[styles.viewportLayer, viewportRecedeStyle]}>
      {/* Zero-Flash, Zero-Bleed Mounted 3-Tab Stack with Smooth Directional Glide */}
      <Animated.View style={[styles.tabsHost, tabMotionStyle]}>
        <View
          style={[
            styles.tabSlot,
            activeTab === 'train' ? styles.tabVisible : styles.tabHidden,
          ]}
        >
          <TrainScreen />
        </View>

        <View
          style={[
            styles.tabSlot,
            activeTab === 'programs' ? styles.tabVisible : styles.tabHidden,
          ]}
        >
          <ProgramsScreen hasMiniBar={showMiniBar} isActive={activeTab === 'programs'} />
        </View>

        <View
          style={[
            styles.tabSlot,
            activeTab === 'history' ? styles.tabVisible : styles.tabHidden,
          ]}
        >
          <HistoryScreen hasMiniBar={showMiniBar} isActive={activeTab === 'history'} />
        </View>
      </Animated.View>

      {/* Bottom Dock Assembly — Persistently Mounted (Zero Re-Mount Pop) + Flush Mini-Bar Slot */}
      <Animated.View
        pointerEvents={dockHidden ? 'none' : 'box-none'}
        accessibilityElementsHidden={dockHidden}
        importantForAccessibility={dockHidden ? 'no-hide-descendants' : 'yes'}
        style={[
          styles.dockAnchor,
          {
            backgroundColor: palette.bg,
            paddingBottom: Math.max(insets.bottom, 10),
          },
          dockVisibilityStyle,
        ]}
      >
        {/* Flush Active-Session Mini-Bar Slot (strictly hidden on Train, shown on Programs/History) */}
        {showMiniBar && liveActiveSession ? (
          <TactilePressable
            onPress={() => {
              tactile.navTap();
              expandWorkout();
            }}
            pressedScale={0.98}
            accessibilityRole="button"
            accessibilityLabel={`Resume ${liveActiveSession.name}`}
            contentStyle={[
              styles.miniBar,
              {
                backgroundColor: palette.elevated,
                borderColor: palette.accentBorder,
              },
            ]}
          >
            <View
              style={[styles.miniBarAccentRail, { backgroundColor: palette.accentBright }]}
            />
            <View style={styles.miniBarTextCol}>
              <Text
                style={[styles.miniBarTitle, { color: palette.textPrimary }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.35}
              >
                {liveActiveSession.name}
              </Text>
              <MiniBarLiveSubtitle />
            </View>
            <ChevronRight size={17} strokeWidth={2} color={palette.textSecondary} />
          </TactilePressable>
        ) : null}

          {/* Sleek 58dp Capsule 3-Tab Dock with Concentric Gliding Indicator */}
          <View
            style={[
              styles.dockHousing,
              {
                borderRadius: DOCK_OUTER_RADIUS,
                backgroundColor: palette.surface,
                borderColor: palette.border,
                padding: DOCK_INNER_PAD,
                boxShadow: isDark ? undefined : LIGHT_DOCK_SHADOW,
              },
            ]}
          >
            <LinearGradient
              colors={palette.surfaceGradient}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.fullFill}
              pointerEvents="none"
            />
            <View
              pointerEvents="none"
              style={[styles.dockTopLip, { backgroundColor: palette.topSpecularLip }]}
            />

            <View style={styles.dockTrack} onLayout={handleTrackLayout}>
              {/* Concentric Gliding Active Pill (zero heavy double border) */}
              {segWidth > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.activePill,
                    {
                      width: segWidth,
                      borderRadius: PILL_RADIUS,
                      backgroundColor: palette.elevated,
                    },
                    pillAnimatedStyle,
                  ]}
                >
                  <LinearGradient
                    colors={palette.elevatedGradient}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.fullFill}
                  />
                  <View
                    style={[styles.pillTopLip, { backgroundColor: palette.topSpecularLip }]}
                  />
                </Animated.View>
              ) : null}

              {/* 3 Evenly Distributed Tabs with 1.75dp Lucide Icons */}
              {TABS.map((tab) => {
                const isSelected = tab.id === activeTab;
                const tint = isSelected ? palette.textPrimary : palette.textMuted;
                const IconComponent =
                  tab.id === 'train'
                    ? Dumbbell
                    : tab.id === 'programs'
                      ? LayoutGrid
                      : History;

                return (
                  <AnimatedDockTabButton
                    key={tab.id}
                    label={tab.label}
                    isSelected={isSelected}
                    tint={tint}
                    IconComponent={IconComponent}
                    onPress={() => handleSelectTab(tab.id)}
                  />
                );
              })}
            </View>
          </View>
      </Animated.View>

      {/* Full-Screen Opaque Active Workout Screen (Layer 20) */}
      {showFullWorkout && !activeOverlay && !isFirstBootPending ? (
        <Animated.View
          entering={FadeInDown.duration(210).withInitialValues({ transform: [{ translateY: 20 }] }).reduceMotion(ReduceMotion.System)}
          style={[styles.workoutFullscreenLayer, { backgroundColor: palette.bg }]}
        >
          <ActiveWorkoutScreen />
        </Animated.View>
      ) : null}

      {/* First-boot Onboarding stays mounted behind Smart Import so typed fields survive (UX-004) */}
      {isFirstBootPending ? (
        <View
          style={[
            styles.contextOverlayLayer,
            { backgroundColor: palette.bg },
            activeOverlay ? styles.tabHidden : styles.tabVisible,
          ]}
        >
          <OnboardingScreen
            allowDismiss={false}
            onComplete={() => {
              closeFullscreenOverlay();
            }}
            onOpenSmartImport={() =>
              openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' })
            }
          />
        </View>
      ) : null}

      {/* Layer 20 Fullscreen Context Overlays */}
      {activeOverlay ? (
        <Animated.View
          key={activeOverlay.id}
          entering={FadeInDown.duration(200).withInitialValues({ transform: [{ translateY: 18 }] }).reduceMotion(ReduceMotion.System)}
          style={[styles.contextOverlayLayer, { backgroundColor: palette.bg }]}
        >
          {activeOverlay.id === 'settings_vault' ? (
            <SettingsVaultScreen
              onBack={closeFullscreenOverlay}
              onOpenSmartImport={() =>
                openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' })
              }
            />
          ) : activeOverlay.id === 'smart_import' ? (
            <SmartTextImportScreen
              initialMode={activeOverlay.initialMode}
              onBack={closeFullscreenOverlay}
            />
          ) : activeOverlay.id === 'workout_detail' ? (
            <WorkoutDetailScreen
              workout={activeOverlay.workout}
              startInEditMode={activeOverlay.startInEditMode}
              onClose={closeFullscreenOverlay}
            />
          ) : (
            <OnboardingScreen
              allowDismiss={Boolean(activeOverlay.allowDismiss)}
              onCancel={activeOverlay.allowDismiss ? closeFullscreenOverlay : undefined}
              onComplete={closeFullscreenOverlay}
              onOpenSmartImport={() =>
                openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' })
              }
            />
          )}
        </Animated.View>
      ) : null}
    </Animated.View>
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
  viewportLayer: {
    flex: 1,
    zIndex: 10,
  },
  tabsHost: {
    flex: 1,
  },
  tabSlot: {
    flex: 1,
  },
  tabVisible: {
    display: 'flex',
  },
  tabHidden: {
    display: 'none',
  },
  workoutFullscreenLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    elevation: 40,
  },
  contextOverlayLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 50,
  },
  dockAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
    elevation: 0,
    paddingTop: 6,
    paddingHorizontal: SPACING.screenHorizontal,
    gap: 8,
  },
  miniBar: {
    height: SPACING.miniBarHeight,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12,
    overflow: 'hidden',
  },
  miniBarAccentRail: {
    width: 3,
    height: 24,
    borderRadius: 2,
  },
  miniBarTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  miniBarTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  miniBarSub: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  dockHousing: {
    height: SPACING.dockHeight,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    elevation: 0,
  },
  dockTopLip: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1,
    zIndex: 2,
  },
  dockTrack: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  pillTopLip: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: PILL_RADIUS,
    overflow: 'hidden',
  },
  dockTapImpact: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
  },
  tabButtonInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
