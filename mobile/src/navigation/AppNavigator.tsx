/**
 * HAKI Native Zero-Flash 3-Tab Shell, Concentric Gliding Dock & Active Workout Host (Layer 10)
 *
 * Guarantees:
 * - Mounted 3-tab shell (`Train`, `Programs`, `History`) using `display: isActive ? 'flex' : 'none'`
 *   so inactive tabs NEVER ghost-bleed behind the active tab while Layer 0 `AmbientWaveCanvas`
 *   remains cleanly visible behind the transparent active `SafeScreen` body.
 * - `Train` renders the real Phase 5 `TrainScreen` (Serene Home); `Programs` & `History` remain
 *   wired to their Phase 3/4 showcase views until Phase 6.
 * - Concentric gliding indicator pill behind active icon + label (`SPRING_PRESETS.thumb`,
 *   `concentricRadius`), 1.75dp `lucide-react-native` icons, and opaque dock + `insets.bottom` fill.
 * - Flush Active-Session Mini-Bar slot strictly hidden on `Train` and cleanly shown on
 *   `Programs` / `History` whenever a live workout is active & minimized; tapping expands
 *   `ActiveWorkoutScreen` directly.
 * - Full-screen opaque `<ActiveWorkoutScreen />` mounts cleanly above the 3-tab dock at Layer 20
 *   whenever `isWorkoutExpanded` is true and an active session or completion summary exists.
 * - Smooth `0.976` viewport Z-recession driven by `motionField.sheetProgress` when any
 *   Layer 9998 root-portal sheet opens.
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
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  computeSessionElapsedSeconds,
  formatElapsedClock,
} from '../domain';
import { useMotionField } from '../motion/engine';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { audio } from '../native/audio';
import { haptics } from '../native/haptics';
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

const DOCK_OUTER_RADIUS = RADII.dock; // 22
const DOCK_INNER_PAD = 5;
const PILL_RADIUS = concentricRadius(DOCK_OUTER_RADIUS, DOCK_INNER_PAD); // 17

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
    >
      {formatElapsedClock(elapsed)} · {completedSets}/{totalSets} sets
      {activeSession.isPaused ? ' · Paused' : ''}
    </Text>
  );
}

export function AppNavigator(): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const motionField = useMotionField();
  const {
    activeOverlay,
    openFullscreenOverlay,
    closeFullscreenOverlay,
    isWorkoutExpanded,
    expandWorkout,
  } = usePhase5Overlay();

  const storeStatus = useActiveSessionStore((s) => s.status);
  const liveActiveSession = useActiveSessionStore((s) => s.activeSession);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const onboardingCompleted = usePreferencesStore((s) => s.onboardingCompleted);
  const [activeTab, setActiveTab] = useState<MainTabId>('train');
  const [dockTrackWidth, setDockTrackWidth] = useState<number>(0);

  const activeIndex = TABS.findIndex((t) => t.id === activeTab);
  const pillXSV = useSharedValue(0);

  const showFirstBootOnboarding =
    storeStatus === 'ready' && !onboardingCompleted && activeOverlay?.id !== 'smart_import';
  const showFullWorkout =
    isWorkoutExpanded && (liveActiveSession !== null || lastCompletedSummary !== null);
  const showMiniBar =
    liveActiveSession !== null &&
    !showFullWorkout &&
    !activeOverlay &&
    !showFirstBootOnboarding &&
    activeTab !== 'train';

  useEffect(() => {
    if (dockTrackWidth <= 0) return;
    const segW = dockTrackWidth / TABS.length;
    pillXSV.value = withSpring(activeIndex * segW, SPRING_PRESETS.thumb);
  }, [activeIndex, dockTrackWidth, pillXSV]);

  const handleTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setDockTrackWidth(w);
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: MainTabId) => {
      if (nextTab === activeTab) return;
      haptics.tick();
      void audio.playCue('tick');
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  // Subtle 0.976 Z-recession when Layer 9998 root-portal sheet opens
  const viewportRecedeStyle = useAnimatedStyle(() => {
    const p = motionField.sheetProgress.value;
    const scale = interpolate(p, [0, 1], [1, MOTION_THRESHOLDS.viewportRecedeScale]);
    const borderRadius = interpolate(p, [0, 1], [0, MOTION_THRESHOLDS.viewportRecedeRadius]);
    return {
      transform: [{ scale }],
      borderRadius,
      overflow: p > 0.01 ? 'hidden' : 'visible',
    };
  });

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillXSV.value }],
  }));

  const segWidth = dockTrackWidth > 0 ? dockTrackWidth / TABS.length : 0;

  return (
    <Animated.View style={[styles.viewportLayer, viewportRecedeStyle]}>
      {/* Zero-Flash, Zero-Bleed Mounted 3-Tab Stack */}
      <View style={styles.tabsHost}>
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
          <ProgramsScreen hasMiniBar={showMiniBar} />
        </View>

        <View
          style={[
            styles.tabSlot,
            activeTab === 'history' ? styles.tabVisible : styles.tabHidden,
          ]}
        >
          <HistoryScreen hasMiniBar={showMiniBar} />
        </View>
      </View>

      {/* Bottom Dock Assembly — Opaque L0/L1 Backing + Flush Mini-Bar Slot */}
      {!showFullWorkout && !activeOverlay && !showFirstBootOnboarding ? (
        <View
          style={[
            styles.dockAnchor,
            {
              backgroundColor: palette.bg,
              borderTopColor: palette.hairline,
              paddingBottom: Math.max(insets.bottom, 10),
            },
          ]}
        >
          {/* Flush Active-Session Mini-Bar Slot (strictly hidden on Train, shown on Programs/History) */}
          {showMiniBar && liveActiveSession ? (
            <Pressable
              onPress={() => {
                haptics.light();
                expandWorkout();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Resume ${liveActiveSession.name}`}
              style={[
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
                >
                  {liveActiveSession.name}
                </Text>
                <MiniBarLiveSubtitle />
              </View>
              <ChevronRight size={17} strokeWidth={2} color={palette.textSecondary} />
            </Pressable>
          ) : null}

          {/* Machined 3-Tab Dock with Concentric Gliding Indicator Pill */}
          <View
            style={[
              styles.dockHousing,
              {
                borderRadius: DOCK_OUTER_RADIUS,
                backgroundColor: palette.surface,
                borderColor: palette.border,
                padding: DOCK_INNER_PAD,
              },
            ]}
          >
            <LinearGradient
              colors={palette.surfaceGradient}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View
              pointerEvents="none"
              style={[styles.dockTopLip, { backgroundColor: palette.topSpecularLip }]}
            />

            <View style={styles.dockTrack} onLayout={handleTrackLayout}>
              {/* Concentric Gliding Active Pill */}
              {segWidth > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.activePill,
                    {
                      width: segWidth,
                      borderRadius: PILL_RADIUS,
                      backgroundColor: palette.elevated,
                      borderColor: palette.borderStrong,
                    },
                    pillAnimatedStyle,
                  ]}
                >
                  <LinearGradient
                    colors={palette.elevatedGradient}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={StyleSheet.absoluteFill}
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
                  <Pressable
                    key={tab.id}
                    onPress={() => handleSelectTab(tab.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={tab.label}
                    style={styles.tabButton}
                  >
                    <IconComponent size={19} strokeWidth={1.75} color={tint} />
                    <Text
                      numberOfLines={1}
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
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      ) : null}

      {/* Full-Screen Opaque Active Workout Screen (Layer 20) */}
      {showFullWorkout && !activeOverlay && !showFirstBootOnboarding ? (
        <View style={[styles.workoutFullscreenLayer, { backgroundColor: palette.bg }]}>
          <ActiveWorkoutScreen />
        </View>
      ) : null}

      {/* Phase 6 Layer 20 Fullscreen Context Overlays */}
      {showFirstBootOnboarding ? (
        <View style={[styles.contextOverlayLayer, { backgroundColor: palette.bg }]}>
          <OnboardingScreen
            onComplete={() => {
              closeFullscreenOverlay();
            }}
            onOpenSmartImport={() =>
              openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' })
            }
          />
        </View>
      ) : activeOverlay ? (
        <View style={[styles.contextOverlayLayer, { backgroundColor: palette.bg }]}>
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
              onComplete={closeFullscreenOverlay}
              onOpenSmartImport={() =>
                openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' })
              }
            />
          )}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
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
    elevation: 30,
    borderTopWidth: 1,
    paddingTop: 8,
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
  },
  dockTopLip: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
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
    borderWidth: 1,
    overflow: 'hidden',
  },
  pillTopLip: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
});
