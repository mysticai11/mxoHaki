/**
 * HAKI Navigation-Scoped Unified 3-Layer Depth Portal & Centralized Root BackHandler
 *
 * Guarantees:
 * - Single centralized Android `BackHandler` across the entire app (zero competing sheet handlers)
 *   enforcing exact 8-tier priority:
 *   1. Keyboard visible -> Keyboard.dismiss()
 *   2. PocketGuardOverlay locked -> CONSUME + tactile feedback (NEVER unlocks on Back!)
 *   3. Active root-portal sheet (Phase5OverlayHost or sheetStore) -> pop horizontal sub-view -> dismiss
 *   4. Active Layer-20 sub-step handler (Onboarding step N->N-1 / WorkoutDetail dirty guard / SmartImport preview->input)
 *   5. Active Layer-20 overlay -> close cleanly (first-boot Onboarding stays guarded)
 *   6. Expanded ActiveWorkoutScreen -> minimizeWorkout()
 *   7. Non-Train tab (Programs / History) -> return to Train tab
 *   8. Train root -> return false (OS exits cleanly)
 * - Strict mutual exclusion with `useSheetStore` so two scrims NEVER stack and `sheetProgress`
 *   only returns to 0 when BOTH portals are closed.
 * - Layer 2 horizontal in-sheet sub-flows (`pushPhase5Sheet` / `popPhase5Sheet`) slide cleanly
 *   inside the SAME sheet frame with a top-left back chevron and zero nested scrims.
 * - Explicit `fullFill` positioning (ZERO `StyleSheet.absoluteFill*`).
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
import { ChevronLeft, X } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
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
import { TactilePressable } from '../kit/TactilePressable';
import { projectVelocity, rubberBand } from '../motion/math';
import { useMotionDepth } from '../motion/MotionDepthProvider';
import { MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import type { PosterExportTarget } from '../screens/shared/phase6Helpers';
import {
  registerOverlayResetHandler,
  useActiveSessionStore,
} from '../state/activeSessionStore';
import { usePreferencesStore } from '../state/preferencesStore';
import { registerExternalSheetCloser, useSheetStore } from '../state/sheetStore';
import { NATIVE_FONT_FAMILY, RADII, SPACING, useTheme } from '../theme';

// Shared synchronous flag so PhysicsSheetPortal never races sheetProgress during handoff
let phase5SheetOpenFlag = false;
export function isPhase5SheetCurrentlyOpen(): boolean {
  return phase5SheetOpenFlag;
}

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
  | {
      readonly id: 'change_split';
      readonly onApplied?: (prevProgram: TrainingProgram, nextLabel: string) => void;
    }
  | { readonly id: 'add_program_exercise'; readonly dayId: string }
  | { readonly id: 'lift_dossier'; readonly exerciseId: string };

export type Phase6FullscreenOverlay =
  | { readonly id: 'settings_vault' }
  | { readonly id: 'exercise_baselines' }
  | { readonly id: 'smart_import'; readonly initialMode?: ImportMode }
  | {
      readonly id: 'workout_detail';
      readonly workout: WorkoutRecord;
      readonly startInEditMode?: boolean;
    }
  | { readonly id: 'onboarding'; readonly allowDismiss?: boolean };

export interface Phase5OverlayContextValue {
  readonly activeSheet: Phase5SheetEntry | null;
  readonly sheetStackDepth: number;
  readonly activeOverlay: Phase6FullscreenOverlay | null;
  readonly isWorkoutExpanded: boolean;
  readonly isPocketGuardLocked: boolean;
  readonly openPhase5Sheet: (entry: Phase5SheetEntry) => void;
  readonly pushPhase5Sheet: (entry: Phase5SheetEntry) => void;
  readonly popPhase5Sheet: () => void;
  readonly closePhase5Sheet: () => void;
  readonly closePhase5SheetImmediate: () => void;
  readonly immediateCloseNonce: number;
  readonly openFullscreenOverlay: (overlay: Phase6FullscreenOverlay) => void;
  readonly closeFullscreenOverlay: () => void;
  readonly expandWorkout: () => void;
  readonly minimizeWorkout: () => void;
  readonly setPocketGuardLocked: (locked: boolean) => void;
  readonly registerOverlayBackHandler: (handler: (() => boolean) | null) => void;
  readonly registerTabBackHandler: (handler: (() => boolean) | null) => void;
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
  const [sheetStack, setSheetStack] = useState<readonly Phase5SheetEntry[]>([]);
  const [immediateCloseNonce, setImmediateCloseNonce] = useState<number>(0);
  const [overlayStack, setOverlayStack] = useState<readonly Phase6FullscreenOverlay[]>([]);
  const [isWorkoutExpanded, setIsWorkoutExpanded] = useState<boolean>(false);
  const [isPocketGuardLocked, setIsPocketGuardLocked] = useState<boolean>(false);

  const activeOverlay =
    overlayStack.length > 0 ? overlayStack[overlayStack.length - 1]! : null;

  const keyboardVisibleRef = useRef<boolean>(false);
  const overlayBackHandlerRef = useRef<(() => boolean) | null>(null);
  const tabBackHandlerRef = useRef<(() => boolean) | null>(null);

  const activeSheetRef = useRef<Phase5SheetEntry | null>(null);
  const sheetStackRef = useRef<readonly Phase5SheetEntry[]>([]);
  const activeOverlayRef = useRef<Phase6FullscreenOverlay | null>(null);
  const isWorkoutExpandedRef = useRef<boolean>(false);
  const isPocketGuardLockedRef = useRef<boolean>(false);

  activeSheetRef.current = activeSheet;
  sheetStackRef.current = sheetStack;
  activeOverlayRef.current = activeOverlay;
  isWorkoutExpandedRef.current = isWorkoutExpanded;
  isPocketGuardLockedRef.current = isPocketGuardLocked;
  phase5SheetOpenFlag = activeSheet !== null;

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      keyboardVisibleRef.current = true;
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      keyboardVisibleRef.current = false;
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const clearPhase5SheetsSilently = useCallback(() => {
    phase5SheetOpenFlag = false;
    setSheetStack([]);
    setActiveSheet(null);
  }, []);

  // Mutual exclusion: if sheetStore opens a sheet, close Phase5OverlayHost synchronously
  useEffect(() => {
    return registerExternalSheetCloser(clearPhase5SheetsSilently);
  }, [clearPhase5SheetsSilently]);

  const openPhase5Sheet = useCallback((entry: Phase5SheetEntry) => {
    useSheetStore.getState().closeAllSheets();
    phase5SheetOpenFlag = true;
    setSheetStack([]);
    setActiveSheet(entry);
    tactile.glide(true);
  }, []);

  const pushPhase5Sheet = useCallback((entry: Phase5SheetEntry) => {
    useSheetStore.getState().closeAllSheets();
    phase5SheetOpenFlag = true;
    const prev = activeSheetRef.current;
    if (prev) {
      setSheetStack((curr) => [...curr, prev]);
    }
    setActiveSheet(entry);
    tactile.glide(true);
  }, []);

  const popPhase5Sheet = useCallback(() => {
    const stack = sheetStackRef.current;
    if (stack.length === 0) {
      phase5SheetOpenFlag = false;
      setActiveSheet(null);
      tactile.glide(false);
      return;
    }
    const previous = stack[stack.length - 1]!;
    setSheetStack(stack.slice(0, -1));
    setActiveSheet(previous);
    tactile.glide(false);
  }, []);

  const closePhase5Sheet = useCallback(() => {
    phase5SheetOpenFlag = false;
    setSheetStack([]);
    setActiveSheet(null);
  }, []);

  const closePhase5SheetImmediate = useCallback(() => {
    phase5SheetOpenFlag = false;
    setSheetStack([]);
    setImmediateCloseNonce((n) => n + 1);
    setActiveSheet(null);
  }, []);

  const openFullscreenOverlay = useCallback((overlay: Phase6FullscreenOverlay) => {
    setOverlayStack((curr) => {
      const top = curr[curr.length - 1];
      if (top && top.id === overlay.id) {
        return [...curr.slice(0, -1), overlay];
      }
      return [...curr, overlay];
    });
  }, []);

  const closeFullscreenOverlay = useCallback(() => {
    setOverlayStack((curr) => (curr.length > 0 ? curr.slice(0, -1) : curr));
  }, []);

  const expandWorkout = useCallback(() => {
    setOverlayStack([]);
    setIsWorkoutExpanded(true);
  }, []);

  const minimizeWorkout = useCallback(() => {
    setIsPocketGuardLocked(false);
    setIsWorkoutExpanded(false);
  }, []);

  const registerOverlayBackHandler = useCallback((handler: (() => boolean) | null) => {
    overlayBackHandlerRef.current = handler;
  }, []);

  const registerTabBackHandler = useCallback((handler: (() => boolean) | null) => {
    tabBackHandlerRef.current = handler;
  }, []);

  // Automatically collapse workout view when neither active session nor completed summary exists
  const hasSessionOrSummary = useActiveSessionStore(
    (s) => s.activeSession !== null || s.lastCompletedSummary !== null
  );
  useEffect(() => {
    if (!hasSessionOrSummary && isWorkoutExpanded) {
      setIsPocketGuardLocked(false);
      setIsWorkoutExpanded(false);
    }
  }, [hasSessionOrSummary, isWorkoutExpanded]);

  useEffect(() => {
    return registerOverlayResetHandler(() => {
      phase5SheetOpenFlag = false;
      useSheetStore.getState().closeAllSheets();
      setSheetStack([]);
      setActiveSheet(null);
      setOverlayStack([]);
      setIsPocketGuardLocked(false);
      setIsWorkoutExpanded(false);
    });
  }, []);

  // SINGLE Centralized Root Android BackHandler (Exact 8-Tier Priority)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // 1. Keyboard visible -> dismiss keyboard first
      if (keyboardVisibleRef.current) {
        Keyboard.dismiss();
        return true;
      }

      // 2. PocketGuardOverlay locked -> CONSUME & haptic (NEVER unlock Pocket Guard on Back!)
      if (isPocketGuardLockedRef.current && isWorkoutExpandedRef.current) {
        tactile.scrubDetent(0.9, 0, { silentAudio: true });
        return true;
      }

      // 3. Active root-portal sheet (Phase5OverlayHost OR sheetStore) -> pop sub-view -> dismiss
      if (activeSheetRef.current !== null) {
        if (sheetStackRef.current.length > 0) {
          popPhase5Sheet();
        } else {
          tactile.glide(false);
          closePhase5Sheet();
        }
        return true;
      }
      const sheetState = useSheetStore.getState();
      if (sheetState.activeSheet !== null) {
        tactile.glide(false);
        if (sheetState.stack.length > 0) {
          sheetState.goBackSheet();
        } else {
          sheetState.closeSheet();
        }
        return true;
      }

      // 4. Active Layer-20 sub-step handler (Onboarding step N->N-1, WorkoutDetail dirty guard, SmartImport preview->input, Settings name flush)
      if (overlayBackHandlerRef.current && overlayBackHandlerRef.current()) {
        return true;
      }

      // 5. Active Layer-20 overlay (pop stack cleanly so Settings -> Smart Import returns to Settings)
      const currentOverlay = activeOverlayRef.current;
      if (currentOverlay !== null) {
        if (currentOverlay.id === 'onboarding' && !currentOverlay.allowDismiss) {
          return true;
        }
        tactile.navTap();
        setOverlayStack((curr) => (curr.length > 0 ? curr.slice(0, -1) : curr));
        return true;
      }

      // Guard first-boot Onboarding even when activeOverlay is null
      const sessionStatus = useActiveSessionStore.getState().status;
      const onboarded = usePreferencesStore.getState().onboardingCompleted;
      if (sessionStatus === 'ready' && !onboarded) {
        return true;
      }

      // 6. Expanded ActiveWorkoutScreen -> minimize cleanly
      if (isWorkoutExpandedRef.current) {
        const store = useActiveSessionStore.getState();
        if (store.lastCompletedSummary && !store.activeSession) {
          store.clearCompletedSummary();
        }
        tactile.glide(false);
        setIsWorkoutExpanded(false);
        return true;
      }

      // 7. Non-Train tab (Programs / History) -> return to Train tab
      if (tabBackHandlerRef.current && tabBackHandlerRef.current()) {
        return true;
      }

      // 8. Train root -> allow OS exit cleanly
      return false;
    });
    return () => sub.remove();
  }, [closePhase5Sheet, popPhase5Sheet]);

  const value = useMemo<Phase5OverlayContextValue>(
    () => ({
      activeSheet,
      sheetStackDepth: sheetStack.length,
      activeOverlay,
      isWorkoutExpanded,
      isPocketGuardLocked,
      openPhase5Sheet,
      pushPhase5Sheet,
      popPhase5Sheet,
      closePhase5Sheet,
      closePhase5SheetImmediate,
      immediateCloseNonce,
      openFullscreenOverlay,
      closeFullscreenOverlay,
      expandWorkout,
      minimizeWorkout,
      setPocketGuardLocked: setIsPocketGuardLocked,
      registerOverlayBackHandler,
      registerTabBackHandler,
    }),
    [
      activeSheet,
      sheetStack.length,
      activeOverlay,
      isWorkoutExpanded,
      isPocketGuardLocked,
      openPhase5Sheet,
      pushPhase5Sheet,
      popPhase5Sheet,
      closePhase5Sheet,
      closePhase5SheetImmediate,
      immediateCloseNonce,
      openFullscreenOverlay,
      closeFullscreenOverlay,
      expandWorkout,
      minimizeWorkout,
      registerOverlayBackHandler,
      registerTabBackHandler,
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
  const motionDepth = useMotionDepth();
  const {
    activeSheet,
    sheetStackDepth,
    popPhase5Sheet,
    closePhase5Sheet,
    immediateCloseNonce,
  } = usePhase5Overlay();

  const [renderedSheet, setRenderedSheet] = useState<Phase5SheetEntry | null>(activeSheet);
  const [isVisible, setIsVisible] = useState<boolean>(activeSheet !== null);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);

  const sheetHeightSV = useSharedValue(Math.round(windowHeight * 0.72));
  const translateYSV = useSharedValue(windowHeight);
  const dragStartYSV = useSharedValue(0);
  const keyboardLiftSV = useSharedValue(0);
  const backdropSV = useSharedValue(0);
  const subSlideXSV = useSharedValue(0);
  const prevSheetIdRef = useRef<string | null>(null);
  const prevDepthRef = useRef<number>(0);

  // Single-source keyboard ownership: Android uses softwareKeyboardLayoutMode="resize"
  // so windowHeight already resizes natively; only iOS needs explicit translateY lift.
  useEffect(() => {
    const isIOS = Platform.OS === 'ios';
    const showEvent = isIOS ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = isIOS ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(h);
      if (isIOS) {
        const lift = h > 0 ? Math.max(0, h - insets.bottom) : 0;
        keyboardLiftSV.value = withTiming(lift, { duration: 220 });
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      if (isIOS) {
        keyboardLiftSV.value = withTiming(0, { duration: 220 });
      }
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [insets.bottom, keyboardLiftSV]);

  // Subtle horizontal slide when pushing/popping Layer 2 sub-sheets inside the same container
  useEffect(() => {
    const nextId = activeSheet?.id ?? null;
    if (nextId && prevSheetIdRef.current && nextId !== prevSheetIdRef.current) {
      const direction = sheetStackDepth >= prevDepthRef.current ? 1 : -1;
      subSlideXSV.value = direction * 28;
      subSlideXSV.value = withSpring(0, SPRING_PRESETS.settle);
    }
    prevSheetIdRef.current = nextId;
    prevDepthRef.current = sheetStackDepth;
  }, [activeSheet?.id, sheetStackDepth, subSlideXSV]);

  const handleCloseComplete = useCallback(() => {
    setIsVisible(false);
    setRenderedSheet(null);
    if (!useSheetStore.getState().activeSheet && !isPhase5SheetCurrentlyOpen()) {
      motionDepth.sheetProgress.value = 0;
    }
  }, [motionDepth.sheetProgress]);

  const dismissNow = useCallback(() => {
    if (!activeSheet) return;
    Keyboard.dismiss();
    tactile.glide(false);
    closePhase5Sheet();
  }, [activeSheet, closePhase5Sheet]);

  const dismissKeyboardFromWorklet = useCallback(() => {
    Keyboard.dismiss();
  }, []);

  const lastImmediateNonceRef = useRef<number>(immediateCloseNonce);

  useEffect(() => {
    if (activeSheet) {
      if (!isVisible) {
        translateYSV.value = windowHeight;
      }
      setRenderedSheet(activeSheet);
      setIsVisible(true);
      translateYSV.value = withSpring(0, SPRING_PRESETS.settle);
      backdropSV.value = withTiming(1, { duration: 190 });
      motionDepth.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
    } else if (isVisible) {
      Keyboard.dismiss();
      const shouldCloseImmediate = immediateCloseNonce !== lastImmediateNonceRef.current;
      lastImmediateNonceRef.current = immediateCloseNonce;
      if (shouldCloseImmediate) {
        translateYSV.value = windowHeight;
        backdropSV.value = 0;
        if (!useSheetStore.getState().activeSheet) {
          motionDepth.sheetProgress.value = 0;
        }
        handleCloseComplete();
        return;
      }
      translateYSV.value = withTiming(
        Math.max(sheetHeightSV.value + 80, windowHeight * 0.8),
        { duration: 220 },
        (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(handleCloseComplete);
          }
        }
      );
      backdropSV.value = withTiming(0, { duration: 180 });
      // Only reset shared Layer 0 recession when BOTH portals are closed
      if (!useSheetStore.getState().activeSheet) {
        motionDepth.sheetProgress.value = withTiming(0, { duration: 210 });
      }
    }
  }, [
    activeSheet,
    backdropSV,
    handleCloseComplete,
    immediateCloseNonce,
    isVisible,
    motionDepth.sheetProgress,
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
        .onStart(() => {
          'worklet';
          cancelAnimation(translateYSV);
          cancelAnimation(backdropSV);
          cancelAnimation(motionDepth.sheetProgress);
          dragStartYSV.value = translateYSV.value;
          scheduleOnRN(dismissKeyboardFromWorklet);
        })
        .onUpdate((event) => {
          'worklet';
          const dy = dragStartYSV.value + event.translationY;
          if (dy < 0) {
            translateYSV.value = -rubberBand(-dy, 26, 0.3);
          } else {
            translateYSV.value = dy;
            const h = Math.max(220, sheetHeightSV.value);
            const prog = Math.max(0, Math.min(1, 1 - dy / h));
            backdropSV.value = prog;
            motionDepth.sheetProgress.value = prog;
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
            motionDepth.sheetProgress.value = withSpring(1, SPRING_PRESETS.settle);
          }
        }),
    [
      backdropSV,
      dismissKeyboardFromWorklet,
      dismissNow,
      dragStartYSV,
      motionDepth.sheetProgress,
      sheetHeightSV,
      translateYSV,
    ]
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropSV.value,
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateYSV.value - keyboardLiftSV.value }],
  }));

  const subSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: subSlideXSV.value }],
  }));

  const specularStyle = useAnimatedStyle(() => ({
    opacity: interpolate(backdropSV.value, [0, 1], [0.4, 1]),
  }));

  if (!isVisible || !renderedSheet) {
    return null;
  }

  const descriptor = resolveSheet(renderedSheet);
  const iosKeyboardReserve = Platform.OS === 'ios' ? keyboardHeight * 0.88 : 0;
  const maxSheetHeight = Math.max(
    280,
    Math.round(windowHeight - Math.max(insets.top, 20) - 18 - iosKeyboardReserve)
  );
  const targetHeight = descriptor.fillHeight
    ? Math.min(maxSheetHeight, Math.round(windowHeight * 0.88))
    : undefined;

  return (
    <View
      style={styles.portalOverlay}
      pointerEvents={activeSheet ? 'auto' : 'none'}
      accessibilityViewIsModal={Boolean(activeSheet)}
    >
      {/* Single Clean Backdrop Scrim */}
      <Animated.View
        style={[
          styles.fullFill,
          { backgroundColor: palette.scrim },
          backdropStyle,
        ]}
      >
        <Pressable
          style={styles.flexOne}
          disabled={!activeSheet}
          onPress={dismissNow}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
        />
      </Animated.View>

      {/* Layer 1 Machined Sheet Panel — Split-Node: Outer Animated translateY, Inner L2 Surface */}
      <Animated.View
        style={[styles.sheetPositioner, sheetAnimatedStyle]}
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
            style={styles.fullFill}
            pointerEvents="none"
          />

          {/* 1px Top Specular Hairline */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.topLip,
              { backgroundColor: palette.topSpecularLip },
              specularStyle,
            ]}
          />

          {/* Drag Handle + Sheet Header (Back & Close buttons live OUTSIDE GestureDetector) */}
          <View style={styles.headerGestureZone}>
            <GestureDetector gesture={dragGesture}>
              <View style={styles.grabHandleRow}>
                <View
                  style={[styles.grabHandle, { backgroundColor: palette.grabHandle }]}
                />
              </View>
            </GestureDetector>

            <View
              style={[styles.headerRow, { borderBottomColor: palette.hairline }]}
            >
              {sheetStackDepth > 0 ? (
                <TactilePressable
                  onPress={popPhase5Sheet}
                  hitSlop={6}
                  pressedScale={0.92}
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                  style={styles.headerActionSlot}
                  contentStyle={[
                    styles.circleBtn,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <ChevronLeft size={18} strokeWidth={2.1} color={palette.textPrimary} />
                </TactilePressable>
              ) : null}

              <GestureDetector gesture={dragGesture}>
                <View style={styles.titleBlock}>
                  <Text
                    style={[styles.title, { color: palette.textPrimary }]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.35}
                  >
                    {descriptor.title}
                  </Text>
                  {descriptor.subtitle ? (
                    <Text
                      style={[styles.subtitle, { color: palette.textMuted }]}
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.35}
                    >
                      {descriptor.subtitle}
                    </Text>
                  ) : null}
                </View>
              </GestureDetector>

              <TactilePressable
                onPress={dismissNow}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={styles.headerActionSlot}
                contentStyle={[
                  styles.circleBtn,
                  {
                    backgroundColor: palette.well,
                    borderColor: palette.border,
                  },
                ]}
              >
                <X size={17} strokeWidth={2.1} color={palette.textSecondary} />
              </TactilePressable>
            </View>
          </View>

          {/* Sheet Body (Layer 2 horizontal transition for stacked sub-flows) */}
          <Animated.View
            style={[
              descriptor.fillHeight ? styles.bodyFill : styles.bodyAuto,
              subSlideStyle,
            ]}
          >
            {descriptor.content}
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  fullFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
    elevation: 0,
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
    paddingBottom: 8,
  },
  grabHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  headerActionSlot: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: -4,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingVertical: 4,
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
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyAuto: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 14,
  },
  bodyFill: {
    flex: 1,
    minHeight: 0,
  },
});
