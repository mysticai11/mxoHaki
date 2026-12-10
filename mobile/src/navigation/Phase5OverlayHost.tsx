/**
 * HAKI Navigation-Scoped Root-Portal Overlay Coordinator (Layer 9998 + Layer 20)
 *
 * Keeps `./mobile/src/state/sheetStore.ts` 100% untouched while mounting every
 * Phase 5 & Phase 6 bottom sheet directly inside `<GestureHandlerRootView>`
 * at Layer 9998 AND every full-screen context overlay (Settings & Vault,
 * Smart Text Import, Workout Detail / Edit Session, Onboarding Setup Studio)
 * cleanly above the 3-tab dock with ZERO React Native `<Modal>`.
 *
 * Enforces strict LIFO Android BackHandler hierarchy:
 * 1. If a root-portal bottom sheet (`activeSheet`) is open -> close top sheet first.
 * 2. Else if `useSheetStore` has an open sheet -> let `PhysicsSheetPortal` close it.
 * 3. Else if a fullscreen context overlay (`activeOverlay`) is open -> close it
 *    (except forced first-boot Onboarding, which stays guarded).
 * 4. Else if `ActiveWorkoutScreen` is expanded -> minimize cleanly to Mini-Bar.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { X } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import type { ImportMode } from '../domain/textImport';
import type { ProgramDay, TrainingProgram, WorkoutRecord } from '../domain/types';
import type { AnatomyRegionId } from '../graphics/anatomy/anatomyVectors';
import { projectVelocity, rubberBand, useMotionField } from '../motion/engine';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { audio } from '../native/audio';
import { haptics } from '../native/haptics';
import type { PosterExportTarget } from '../screens/shared/phase6Helpers';
import { useActiveSessionStore } from '../state/activeSessionStore';
import { useSheetStore } from '../state/sheetStore';
import { NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';

export type Phase5SheetEntry =
  | { readonly id: 'pre_workout_preview'; readonly day: ProgramDay }
  | { readonly id: 'muscle_detail'; readonly regionId: AnatomyRegionId }
  | { readonly id: 'quick_profile' }
  | { readonly id: 'finish_workout' }
  | { readonly id: 'workout_queue' }
  | { readonly id: 'workout_swap'; readonly exerciseIndex: number }
  | { readonly id: 'workout_add_exercise' }
  | {
      readonly id: 'workout_lift_options';
      readonly exerciseIndex: number;
      readonly setIndex: number;
    }
  | {
      readonly id: 'overwrite_active_confirm';
      readonly title: string;
      readonly message: string;
      readonly confirmLabel: string;
      readonly onConfirm: () => void | Promise<void>;
    }
  // Phase 6 Root-Portal Sheets
  | {
      readonly id: 'split_balance_diff';
      readonly program: TrainingProgram;
      readonly onApprove: (
        updatedProgram: TrainingProgram,
        summaryLabel: string
      ) => Promise<void>;
    }
  | { readonly id: 'poster_studio'; readonly target: PosterExportTarget }
  | { readonly id: 'weight_trend' }
  | { readonly id: 'strength_records' }
  | { readonly id: 'change_split' }
  | { readonly id: 'add_program_exercise'; readonly dayId: string }
  | { readonly id: 'lift_dossier'; readonly exerciseId: string };

export type Phase6FullscreenOverlay =
  | { readonly id: 'settings_vault' }
  | { readonly id: 'smart_import'; readonly initialMode?: ImportMode }
  | {
      readonly id: 'workout_detail';
      readonly workout: WorkoutRecord;
      readonly startInEditMode?: boolean;
    }
  | { readonly id: 'onboarding'; readonly allowDismiss?: boolean };

export interface Phase5OverlayContextValue {
  readonly activeSheet: Phase5SheetEntry | null;
  readonly activeOverlay: Phase6FullscreenOverlay | null;
  readonly isWorkoutExpanded: boolean;
  readonly openPhase5Sheet: (entry: Phase5SheetEntry) => void;
  readonly closePhase5Sheet: () => void;
  readonly openFullscreenOverlay: (overlay: Phase6FullscreenOverlay) => void;
  readonly closeFullscreenOverlay: () => void;
  readonly expandWorkout: () => void;
  readonly minimizeWorkout: () => void;
}

const Phase5OverlayContext = createContext<Phase5OverlayContextValue | null>(null);

export function usePhase5Overlay(): Phase5OverlayContextValue {
  const ctx = useContext(Phase5OverlayContext);
  if (!ctx) {
    throw new Error('usePhase5Overlay must be used inside <Phase5OverlayProvider>.');
  }
  return ctx;
}

export interface Phase5OverlayProviderProps {
  readonly children: React.ReactNode;
}

export function Phase5OverlayProvider({
  children,
}: Phase5OverlayProviderProps): React.ReactElement {
  const [activeSheet, setActiveSheet] = useState<Phase5SheetEntry | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<Phase6FullscreenOverlay | null>(null);
  const [isWorkoutExpanded, setIsWorkoutExpanded] = useState<boolean>(false);

  const openPhase5Sheet = useCallback((entry: Phase5SheetEntry) => {
    setActiveSheet(entry);
  }, []);

  const closePhase5Sheet = useCallback(() => {
    setActiveSheet(null);
  }, []);

  const openFullscreenOverlay = useCallback((overlay: Phase6FullscreenOverlay) => {
    setActiveOverlay(overlay);
  }, []);

  const closeFullscreenOverlay = useCallback(() => {
    setActiveOverlay(null);
  }, []);

  const expandWorkout = useCallback(() => {
    setActiveOverlay(null);
    setIsWorkoutExpanded(true);
  }, []);

  const minimizeWorkout = useCallback(() => {
    setIsWorkoutExpanded(false);
  }, []);

  // Automatically collapse workout view when neither active session nor completed summary exists
  const hasSessionOrSummary = useActiveSessionStore(
    (s) => s.activeSession !== null || s.lastCompletedSummary !== null
  );
  useEffect(() => {
    if (!hasSessionOrSummary && isWorkoutExpanded) {
      setIsWorkoutExpanded(false);
    }
  }, [hasSessionOrSummary, isWorkoutExpanded]);

  // Strict LIFO Android BackHandler Hierarchy:
  // 1) Close Phase 5/6 root-portal bottom sheet if open
  // 2) Let PhysicsSheetPortal handle `useSheetStore` sheets if open
  // 3) Close fullscreen context overlay (Settings / Import / Workout Detail) if open
  // 4) Minimize expanded ActiveWorkoutScreen cleanly instead of exiting app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeSheet !== null) {
        haptics.light();
        setActiveSheet(null);
        return true;
      }
      if (useSheetStore.getState().activeSheet !== null) {
        return false;
      }
      if (activeOverlay !== null) {
        if (activeOverlay.id === 'onboarding' && !activeOverlay.allowDismiss) {
          return true;
        }
        haptics.light();
        setActiveOverlay(null);
        return true;
      }
      if (isWorkoutExpanded) {
        const store = useActiveSessionStore.getState();
        if (store.lastCompletedSummary && !store.activeSession) {
          store.clearCompletedSummary();
        }
        haptics.light();
        setIsWorkoutExpanded(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeSheet, activeOverlay, isWorkoutExpanded]);

  const value = useMemo<Phase5OverlayContextValue>(
    () => ({
      activeSheet,
      activeOverlay,
      isWorkoutExpanded,
      openPhase5Sheet,
      closePhase5Sheet,
      openFullscreenOverlay,
      closeFullscreenOverlay,
      expandWorkout,
      minimizeWorkout,
    }),
    [
      activeSheet,
      activeOverlay,
      closeFullscreenOverlay,
      closePhase5Sheet,
      expandWorkout,
      isWorkoutExpanded,
      minimizeWorkout,
      openFullscreenOverlay,
      openPhase5Sheet,
    ]
  );

  return (
    <Phase5OverlayContext.Provider value={value}>
      {children}
    </Phase5OverlayContext.Provider>
  );
}

export interface Phase5SheetDescriptor {
  readonly title: string;
  readonly subtitle?: string;
  readonly fillHeight?: boolean;
  readonly content: React.ReactNode;
}

export interface Phase5OverlayHostProps {
  readonly resolveSheet: (entry: Phase5SheetEntry) => Phase5SheetDescriptor;
}

export function Phase5OverlayHost({
  resolveSheet,
}: Phase5OverlayHostProps): React.ReactElement | null {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const motionField = useMotionField();
  const { activeSheet, closePhase5Sheet } = usePhase5Overlay();

  const [renderedSheet, setRenderedSheet] = useState<Phase5SheetEntry | null>(activeSheet);
  const [isVisible, setIsVisible] = useState<boolean>(activeSheet !== null);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);

  const sheetHeightSV = useSharedValue(Math.round(windowHeight * 0.72));
  const translateYSV = useSharedValue(windowHeight);
  const backdropSV = useSharedValue(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleCloseComplete = useCallback(() => {
    setIsVisible(false);
    setRenderedSheet(null);
  }, []);

  const dismissNow = useCallback(() => {
    Keyboard.dismiss();
    haptics.light();
    void audio.playCue('tick');
    closePhase5Sheet();
  }, [closePhase5Sheet]);

  useEffect(() => {
    if (activeSheet) {
      setRenderedSheet(activeSheet);
      setIsVisible(true);
      translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
      backdropSV.value = withTiming(1, { duration: 210 });
      motionField.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
    } else if (isVisible) {
      Keyboard.dismiss();
      translateYSV.value = withSpring(
        Math.max(sheetHeightSV.value + 80, windowHeight * 0.8),
        SPRING_PRESETS.settle,
        (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(handleCloseComplete);
          }
        }
      );
      backdropSV.value = withTiming(0, { duration: 170 });
      motionField.sheetProgress.value = withSpring(0, SPRING_PRESETS.settle);
    }
  }, [
    activeSheet,
    backdropSV,
    handleCloseComplete,
    isVisible,
    motionField,
    sheetHeightSV,
    translateYSV,
    windowHeight,
  ]);

  const handleSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const h = event.nativeEvent.layout.height;
      if (h > 0) sheetHeightSV.value = h;
    },
    [sheetHeightSV]
  );

  const dragGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([8, 999])
        .failOffsetX([-20, 20])
        .onUpdate((event) => {
          'worklet';
          const dy = event.translationY;
          if (dy < 0) {
            translateYSV.value = -rubberBand(-dy, 26, 0.3);
          } else {
            translateYSV.value = dy;
            const h = Math.max(220, sheetHeightSV.value);
            const prog = Math.max(0, Math.min(1, 1 - dy / h));
            backdropSV.value = prog;
            motionField.sheetProgress.value = prog;
          }
        })
        .onEnd((event) => {
          'worklet';
          const projected = projectVelocity(
            translateYSV.value,
            event.velocityY,
            MOTION_THRESHOLDS.sheetVelocityProjectionSec
          );
          const shouldDismiss =
            event.velocityY > 1100 ||
            projected >
              Math.max(
                96,
                sheetHeightSV.value * MOTION_THRESHOLDS.sheetDismissHeightRatio
              );

          if (shouldDismiss) {
            scheduleOnRN(dismissNow);
          } else {
            translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
            backdropSV.value = withTiming(1, { duration: 160 });
            motionField.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
          }
        }),
    [backdropSV, dismissNow, motionField, sheetHeightSV, translateYSV]
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropSV.value,
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateYSV.value }],
  }));

  const specularStyle = useAnimatedStyle(() => ({
    opacity: interpolate(backdropSV.value, [0, 1], [0.4, 1]),
  }));

  if (!isVisible || !renderedSheet) {
    return null;
  }

  const descriptor = resolveSheet(renderedSheet);
  const maxSheetHeight = Math.max(
    320,
    Math.round(windowHeight - Math.max(insets.top, 20) - 18 - keyboardHeight * 0.88)
  );
  const targetHeight = descriptor.fillHeight
    ? Math.min(maxSheetHeight, Math.round(windowHeight * 0.88))
    : undefined;

  return (
    <View style={styles.portalOverlay} pointerEvents="box-none">
      {/* Backdrop Scrim */}
      <Animated.View
        style={[
          styles.backdrop,
          { backgroundColor: palette.scrim },
          backdropStyle,
        ]}
      >
        <Pressable
          style={styles.flexOne}
          onPress={dismissNow}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
        />
      </Animated.View>

      {/* Bottom Sheet Panel — Split-Node: Outer Animated translateY, Inner L2 Surface */}
      <Animated.View
        style={[
          styles.sheetPositioner,
          { bottom: keyboardHeight > 0 ? Math.max(0, keyboardHeight - insets.bottom) : 0 },
          sheetAnimatedStyle,
        ]}
        pointerEvents="box-none"
      >
        <View
          onLayout={handleSheetLayout}
          style={[
            styles.sheetSurface,
            {
              maxHeight: maxSheetHeight,
              height: targetHeight,
              borderTopLeftRadius: RADII.sheet,
              borderTopRightRadius: RADII.sheet,
              backgroundColor: palette.elevated,
              borderColor: palette.borderStrong,
              paddingBottom:
                keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 16) + 4,
              shadowColor: palette.shadowColor,
              shadowOpacity: palette.elevatedShadowOpacity,
            },
          ]}
        >
          {/* Machined L2 Vertical Sheen */}
          <LinearGradient
            colors={palette.elevatedGradient}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          {/* 1dp Top Inner Specular Lip */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.topLip,
              { backgroundColor: palette.topSpecularLip },
              specularStyle,
            ]}
          />

          {/* Drag Handle + Sheet Header */}
          <GestureDetector gesture={dragGesture}>
            <View style={styles.headerGestureZone}>
              <View style={styles.grabHandleRow}>
                <View
                  style={[styles.grabHandle, { backgroundColor: palette.grabHandle }]}
                />
              </View>

              <View
                style={[styles.headerRow, { borderBottomColor: palette.hairline }]}
              >
                <View style={styles.titleBlock}>
                  <Text
                    style={[styles.title, { color: palette.textPrimary }]}
                    numberOfLines={1}
                  >
                    {descriptor.title}
                  </Text>
                  {descriptor.subtitle ? (
                    <Text
                      style={[styles.subtitle, { color: palette.textMuted }]}
                      numberOfLines={1}
                    >
                      {descriptor.subtitle}
                    </Text>
                  ) : null}
                </View>

                <Pressable
                  onPress={dismissNow}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={[
                    styles.headerIconBtn,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <X size={16} strokeWidth={2.1} color={palette.textSecondary} />
                </Pressable>
              </View>
            </View>
          </GestureDetector>

          {/* Sheet Body */}
          <View style={descriptor.fillHeight ? styles.bodyFill : styles.bodyAuto}>
            {descriptor.content}
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  portalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9998,
    elevation: 9998,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheetPositioner: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  sheetSurface: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: -8 },
    shadowRadius: 20,
    elevation: 20,
  },
  topLip: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    zIndex: 3,
  },
  headerGestureZone: {
    width: '100%',
  },
  grabHandleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 19,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyAuto: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  bodyFill: {
    flex: 1,
    minHeight: 0,
  },
});
