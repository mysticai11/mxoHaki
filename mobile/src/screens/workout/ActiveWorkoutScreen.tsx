/**
 * HAKI Active Workout Screen — Full-Screen Opaque Gym-Floor Logger (Native Phase 5)
 *
 * Guarantees:
 * - Calls `useKeepAwake('haki-active-workout')` strictly while mounted.
 * - 100% opaque single-line Top Bar (`insets.top` safe): Minimize (`v`), session title
 *   (`flex: 1, minWidth: 0`), leaf-isolated 1 Hz `<ActiveElapsedClock />`, compact
 *   `[🔒]` `[⏸]` `[Finish]` (`flexShrink: 0` so `Finish` never clips down to `320dp`).
 * - Active-only slim `36dp` rest countdown strip (`endAt` timestamp-based, `-15s` / `+30s` / `×`).
 * - Above-the-fold Focus Stage: exercise title, inline 1-line editable `Setup Pin` (`~24dp`,
 *   persisted via `saveExerciseSetupPin`), `Swap` / `Options` triggers, horizontal Set Chips
 *   (`S1`, `S2`, `+ Set` with sage fill + drawn check), Phase 4 `KineticEquipmentRig`
 *   (`WidgetErrorBoundary` wrapped), side-by-side Load & Reps `FlywheelStepper` cards,
 *   collapsible 1-line secondary drawer (`Reps Left · Set Type · Notes ›` expanding
 *   `ScrubbableRail` RIR `0..4` + Set Type `Warm-up / Normal / Drop / Failure`).
 * - Pinned opaque bottom dock (`insets.bottom` seamless): full-width Tier-1 `Log Set N` /
 *   `Update Set N` CTA (`±5dp` horizontal error shake + `haptics.error()` on empty weighted set)
 *   + concentric recessed Quick-Lift Queue Deck (`≡ 1/5` pill + horizontal exercise pills).
 * - Non-colliding overlays strictly above pinned dock (`Set X logged · Undo`, `3.2s`
 *   interruptible `Next: [Exercise] → Stay` banner, all-done banner) + ephemeral Pocket Guard
 *   slide-to-unlock rest lock screen.
 * - Clean, minimal full-screen Post-Workout Summary Card upon `Save & Finish` with inline
 *   `Edit Time` adjustment (`editCompletedWorkoutRecord`) before returning to `Train`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import {
  ArrowLeftRight,
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  List,
  Lock,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import {
  computeRestTimerSnapshot,
  computeSessionElapsedSeconds,
  computeWorkoutVolumeKg,
  formatDuration,
  formatElapsedClock,
  formatRest,
  formatTonnage,
  getExerciseById,
  getWorkingSetsCount,
  kgToUnit,
  unitToKg,
} from '../../domain';
import type { SetType } from '../../domain/types';
import { KineticEquipmentRig } from '../../instruments';
import {
  FlywheelStepper,
  MachinedCard,
  RecessedWell,
  ScrubbableRail,
  TactileButton,
  WidgetErrorBoundary,
} from '../../kit';
import { SPRING_PRESETS } from '../../motion/tokens';
import { audio } from '../../native/audio';
import { haptics } from '../../native/haptics';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import {
  useActiveSessionStore,
  type CompletedWorkoutSummary,
} from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  clampCompletionTimestampMs,
  clampFinishDurationMinutes,
  formatClockTime,
} from './workoutHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * Leaf-Isolated 1 Hz Session Elapsed Clock (Zero Parent Re-Renders)
 * ─────────────────────────────────────────────────────────────────────────── */

function ActiveElapsedClock(): React.ReactElement | null {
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
  const elapsedSec = computeSessionElapsedSeconds(activeSession, nowMs);

  return (
    <Text
      style={[
        styles.clockText,
        TABULAR_NUMS_STYLE,
        { color: activeSession.isPaused ? palette.textMuted : palette.accentBright },
      ]}
      numberOfLines={1}
    >
      {formatElapsedClock(elapsedSec)}
    </Text>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * Active-Only Slim 36dp Timestamp-Based Rest Strip
 * ─────────────────────────────────────────────────────────────────────────── */

function ActiveRestStrip(): React.ReactElement | null {
  const { palette } = useTheme();
  const restTimer = useActiveSessionStore((s) => s.restTimer);
  const adjustRest = useActiveSessionStore((s) => s.adjustRest);
  const dismissRest = useActiveSessionStore((s) => s.dismissRest);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const firedExpiryRef = useRef<number | null>(null);

  const hasTimer = restTimer.endsAtMs !== null && !restTimer.acknowledged;

  useEffect(() => {
    if (!hasTimer) {
      firedExpiryRef.current = null;
      return;
    }
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [hasTimer, restTimer.endsAtMs]);

  const snap = computeRestTimerSnapshot(restTimer, nowMs);

  useEffect(() => {
    if (snap.isExpired && restTimer.endsAtMs && firedExpiryRef.current !== restTimer.endsAtMs) {
      firedExpiryRef.current = restTimer.endsAtMs;
      haptics.success();
      void audio.playCue('success');
    }
  }, [snap.isExpired, restTimer.endsAtMs]);

  if (!hasTimer || snap.status === 'idle') {
    return null;
  }

  return (
    <View
      style={[
        styles.restStrip,
        {
          backgroundColor: snap.isExpired ? palette.accentSoft : palette.surface,
          borderBottomColor: palette.border,
        },
      ]}
    >
      <View style={styles.restLeft}>
        <View
          style={[
            styles.restPulseDot,
            { backgroundColor: snap.isExpired ? palette.accentBright : palette.textSecondary },
          ]}
        />
        <Text
          style={[
            styles.restLabel,
            TABULAR_NUMS_STYLE,
            { color: snap.isExpired ? palette.accentBright : palette.textPrimary },
          ]}
          numberOfLines={1}
        >
          {snap.isExpired ? 'Rest Complete' : `Rest ${formatRest(snap.remainingSeconds)}`}
        </Text>
      </View>

      <View style={styles.restActions}>
        <Pressable
          onPress={() => {
            haptics.tick();
            void adjustRest(-15, Date.now());
          }}
          hitSlop={8}
          style={[styles.restAdjustBtn, { borderColor: palette.border }]}
        >
          <Text style={[styles.restAdjustText, TABULAR_NUMS_STYLE, { color: palette.textSecondary }]}>
            −15s
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            haptics.tick();
            void adjustRest(30, Date.now());
          }}
          hitSlop={8}
          style={[styles.restAdjustBtn, { borderColor: palette.border }]}
        >
          <Text style={[styles.restAdjustText, TABULAR_NUMS_STYLE, { color: palette.textSecondary }]}>
            +30s
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            haptics.light();
            void dismissRest();
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Dismiss rest timer"
          style={styles.restDismissBtn}
        >
          <X size={15} strokeWidth={2.2} color={palette.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * Ephemeral Pocket Guard Slide-to-Unlock Overlay
 * ─────────────────────────────────────────────────────────────────────────── */

interface PocketGuardOverlayProps {
  readonly exerciseName: string;
  readonly setNumber: number;
  readonly onUnlock: () => void;
}

const SLIDE_TRACK_WIDTH = 256;
const SLIDE_THUMB_SIZE = 48;
const SLIDE_MAX_X = SLIDE_TRACK_WIDTH - SLIDE_THUMB_SIZE - 8;

function PocketGuardOverlay({
  exerciseName,
  setNumber,
  onUnlock,
}: PocketGuardOverlayProps): React.ReactElement {
  const { palette } = useTheme();
  const restTimer = useActiveSessionStore((s) => s.restTimer);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const thumbX = useSharedValue(0);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const restSnap = computeRestTimerSnapshot(restTimer, nowMs);

  const finishUnlock = useCallback(() => {
    haptics.medium();
    void audio.playCue('medium');
    onUnlock();
  }, [onUnlock]);

  const slideGesture = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((e) => {
          'worklet';
          thumbX.value = Math.max(0, Math.min(SLIDE_MAX_X, e.translationX));
        })
        .onEnd(() => {
          'worklet';
          if (thumbX.value >= SLIDE_MAX_X * 0.72) {
            thumbX.value = withSpring(SLIDE_MAX_X, SPRING_PRESETS.settle);
            scheduleOnRN(finishUnlock);
          } else {
            thumbX.value = withSpring(0, SPRING_PRESETS.settle);
          }
        }),
    [finishUnlock, thumbX]
  );

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
  }));

  return (
    <View style={[styles.pocketOverlay, { backgroundColor: palette.bg }]}>
      <View style={styles.pocketCenter}>
        <View
          style={[
            styles.pocketBadge,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Lock size={14} strokeWidth={2} color={palette.accentBright} />
          <Text style={[styles.pocketBadgeText, { color: palette.textSecondary }]}>
            POCKET GUARD ACTIVE
          </Text>
        </View>

        <Text style={[styles.pocketRestClock, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}>
          {restSnap.isActive ? formatRest(restSnap.remainingSeconds) : 'Resting'}
        </Text>

        <Text style={[styles.pocketLiftText, { color: palette.textSecondary }]} numberOfLines={2}>
          {exerciseName} · Set {setNumber}
        </Text>

        {/* Slide-to-unlock machined track */}
        <View
          style={[
            styles.slideTrack,
            {
              width: SLIDE_TRACK_WIDTH,
              backgroundColor: palette.well,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.slidePrompt, { color: palette.textMuted }]}>
            Slide to unlock
          </Text>
          <GestureDetector gesture={slideGesture}>
            <Animated.View
              style={[
                styles.slideThumb,
                {
                  backgroundColor: palette.ctaBg,
                },
                thumbStyle,
              ]}
            >
              <Unlock size={18} strokeWidth={2.2} color={palette.ctaText} />
            </Animated.View>
          </GestureDetector>
        </View>

        {/* Accessible tap fallback for TalkBack / VoiceOver */}
        <Pressable
          onPress={finishUnlock}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Unlock Pocket Guard"
          style={styles.pocketFallbackBtn}
        >
          <Text style={[styles.pocketFallbackText, { color: palette.textMuted }]}>
            Tap here to unlock
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * Clean, Minimal Full-Screen Post-Workout Summary Card (with Inline Edit Time)
 * ─────────────────────────────────────────────────────────────────────────── */

interface PostWorkoutSummaryViewProps {
  readonly summary: CompletedWorkoutSummary;
  readonly onDone: () => void;
}

function PostWorkoutSummaryView({
  summary,
  onDone,
}: PostWorkoutSummaryViewProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const unit = usePreferencesStore((s) => s.unit);
  const editCompletedWorkoutRecord = useActiveSessionStore(
    (s) => s.editCompletedWorkoutRecord
  );

  const [editingTime, setEditingTime] = useState<boolean>(false);
  const [durationMin, setDurationMin] = useState<number>(
    clampFinishDurationMinutes(summary.workout.durationMinutes || 30)
  );
  const [completedAtMs, setCompletedAtMs] = useState<number>(() => {
    const parsed = summary.workout.endTime ? Date.parse(summary.workout.endTime) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  });
  const [savingTime, setSavingTime] = useState<boolean>(false);

  const workingSets = useMemo(
    () => getWorkingSetsCount(summary.workout),
    [summary.workout]
  );
  const volumeKg = useMemo(
    () => computeWorkoutVolumeKg(summary.workout),
    [summary.workout]
  );
  const formattedVolume = useMemo(
    () => formatTonnage(volumeKg, unit, { compactTonnes: true }),
    [volumeKg, unit]
  );

  const handleSaveTimeEdit = async () => {
    setSavingTime(true);
    const now = Date.now();
    const safeCompleted = clampCompletionTimestampMs(completedAtMs, now);
    const safeDuration = clampFinishDurationMinutes(durationMin);
    const safeStart = safeCompleted - safeDuration * 60_000;
    await editCompletedWorkoutRecord({
      ...summary.workout,
      durationMinutes: safeDuration,
      startTime: new Date(safeStart).toISOString(),
      endTime: new Date(safeCompleted).toISOString(),
    });
    haptics.success();
    setSavingTime(false);
    setEditingTime(false);
  };

  return (
    <View
      style={[
        styles.summaryScreen,
        {
          backgroundColor: palette.bg,
          paddingTop: Math.max(insets.top, 20) + 24,
          paddingBottom: Math.max(insets.bottom, 20) + 12,
        },
      ]}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.summaryScrollContent}
      >
        <View style={styles.summaryTopBlock}>
          <View
            style={[
              styles.summaryCheckCircle,
              { backgroundColor: palette.accentSoft, borderColor: palette.accent },
            ]}
          >
            <Check size={24} strokeWidth={2.5} color={palette.accentBright} />
          </View>

          <Text style={[styles.summaryEyebrow, { color: palette.textMuted }]}>
            WORKOUT SAVED
          </Text>

          <Text style={[styles.summaryTitle, { color: palette.textPrimary }]}>
            {summary.workout.name}
          </Text>

          {summary.prCount > 0 ? (
            <View
              style={[
                styles.prPill,
                { backgroundColor: palette.accentSoft, borderColor: palette.accent },
              ]}
            >
              <Award size={14} strokeWidth={2.2} color={palette.accentBright} />
              <Text style={[styles.prPillText, { color: palette.accentBright }]}>
                {summary.prCount} New {summary.prCount === 1 ? 'PR' : 'PRs'}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Minimal 3-Metric Recessed Summary */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.summaryCardBody}>
            <RecessedWell radius={14} padding={14}>
              <View style={styles.summaryStatsRow}>
                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    Duration
                  </Text>
                  <Text
                    style={[
                      styles.summaryStatValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {formatDuration(durationMin)}
                  </Text>
                </View>

                <View style={[styles.summaryStatSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    Sets
                  </Text>
                  <Text
                    style={[
                      styles.summaryStatValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {workingSets}
                  </Text>
                </View>

                <View style={[styles.summaryStatSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    Volume
                  </Text>
                  <Text
                    style={[
                      styles.summaryStatValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {formattedVolume.compact}
                  </Text>
                </View>
              </View>
            </RecessedWell>

            {/* Clean Inline Edit Session Time Toggle */}
            <Pressable
              onPress={() => {
                haptics.tick();
                setEditingTime((v) => !v);
              }}
              hitSlop={8}
              style={styles.editTimeToggle}
            >
              <View style={styles.editTimeLeft}>
                <Clock size={14} strokeWidth={2} color={palette.textSecondary} />
                <Text style={[styles.editTimeLabel, { color: palette.textSecondary }]}>
                  Edit session time · {formatClockTime(completedAtMs)}
                </Text>
              </View>
              <ChevronRight
                size={15}
                strokeWidth={2}
                color={palette.textMuted}
                style={editingTime ? { transform: [{ rotate: '90deg' }] } : undefined}
              />
            </Pressable>

            {editingTime ? (
              <View style={styles.inlineTimeEditor}>
                <View style={styles.inlineTimeRow}>
                  <Text style={[styles.inlineTimeCaption, { color: palette.textMuted }]}>
                    Duration
                  </Text>
                  <View style={styles.inlineTimeBtns}>
                    <TactileButton
                      label="−15m"
                      variant="chip"
                      size="sm"
                      onPress={() =>
                        setDurationMin((d) => clampFinishDurationMinutes(d - 15))
                      }
                    />
                    <TactileButton
                      label="−5m"
                      variant="chip"
                      size="sm"
                      onPress={() =>
                        setDurationMin((d) => clampFinishDurationMinutes(d - 5))
                      }
                    />
                    <TactileButton
                      label="+5m"
                      variant="chip"
                      size="sm"
                      onPress={() =>
                        setDurationMin((d) => clampFinishDurationMinutes(d + 5))
                      }
                    />
                  </View>
                </View>

                <View style={styles.inlineTimeRow}>
                  <Text style={[styles.inlineTimeCaption, { color: palette.textMuted }]}>
                    Finished
                  </Text>
                  <View style={styles.inlineTimeBtns}>
                    <TactileButton
                      label="−15m"
                      variant="chip"
                      size="sm"
                      onPress={() =>
                        setCompletedAtMs((ms) =>
                          clampCompletionTimestampMs(ms - 15 * 60_000, Date.now())
                        )
                      }
                    />
                    <TactileButton
                      label="Now"
                      variant="chip"
                      size="sm"
                      onPress={() => setCompletedAtMs(Date.now())}
                    />
                  </View>
                </View>

                <TactileButton
                  label={savingTime ? 'Updating Time...' : 'Save Time'}
                  variant="secondary"
                  size="sm"
                  fullWidth
                  disabled={savingTime}
                  onPress={handleSaveTimeEdit}
                />
              </View>
            ) : null}
          </View>
        </MachinedCard>
      </ScrollView>

      <View style={styles.summaryFooter}>
        <TactileButton
          label="Back to Train"
          variant="primary"
          size="lg"
          fullWidth
          onPress={onDone}
        />
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * ActiveWorkoutScreen (Main Gym-Floor Logger)
 * ─────────────────────────────────────────────────────────────────────────── */

export function ActiveWorkoutScreen(): React.ReactElement | null {
  useKeepAwake('haki-active-workout');

  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { openPhase5Sheet, minimizeWorkout } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const clearCompletedSummary = useActiveSessionStore((s) => s.clearCompletedSummary);
  const focusedExerciseIndex = useActiveSessionStore((s) => s.focusedExerciseIndex);
  const focusedSetIndex = useActiveSessionStore((s) => s.focusedSetIndex);
  const setActiveFocusCursor = useActiveSessionStore((s) => s.setActiveFocusCursor);
  const exerciseSetupPins = useActiveSessionStore((s) => s.exerciseSetupPins);
  const saveExerciseSetupPin = useActiveSessionStore((s) => s.saveExerciseSetupPin);
  const logSet = useActiveSessionStore((s) => s.logSet);
  const updateSetValues = useActiveSessionStore((s) => s.updateSetValues);
  const updateSetType = useActiveSessionStore((s) => s.updateSetType);
  const addSetToExercise = useActiveSessionStore((s) => s.addSetToExercise);
  const pauseSession = useActiveSessionStore((s) => s.pauseSession);
  const resumeSession = useActiveSessionStore((s) => s.resumeSession);
  const lastLoggedSetCursor = useActiveSessionStore((s) => s.lastLoggedSetCursor);
  const unlogLastCompletedSet = useActiveSessionStore((s) => s.unlogLastCompletedSet);
  const clearUndoBanner = useActiveSessionStore((s) => s.clearUndoBanner);

  const unit = usePreferencesStore((s) => s.unit);
  const weightIncrementKg = usePreferencesStore((s) => s.weightIncrementKg);
  const weightIncrementLb = usePreferencesStore((s) => s.weightIncrementLb);
  const autoAdvanceExercise = usePreferencesStore((s) => s.autoAdvanceExercise);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [pocketGuardOpen, setPocketGuardOpen] = useState<boolean>(false);
  const [editingPin, setEditingPin] = useState<boolean>(false);
  const [pinDraft, setPinDraft] = useState<string>('');
  const [logPulseKey, setLogPulseKey] = useState<number>(0);
  const [undoVisible, setUndoVisible] = useState<boolean>(false);
  const [autoNextPrompt, setAutoNextPrompt] = useState<{
    readonly targetIndex: number;
    readonly targetName: string;
  } | null>(null);

  const undoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoNextTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctaShakeX = useSharedValue(0);

  useEffect(() => {
    return () => {
      if (undoTimeoutRef.current !== null) clearTimeout(undoTimeoutRef.current);
      if (autoNextTimeoutRef.current !== null) clearTimeout(autoNextTimeoutRef.current);
    };
  }, []);

  // Clamp focus indices safely
  const safeExIdx = activeSession
    ? Math.max(0, Math.min(activeSession.exercises.length - 1, focusedExerciseIndex))
    : 0;
  const activeExercise = activeSession?.exercises[safeExIdx] ?? null;
  const safeSetIdx = activeExercise
    ? Math.max(0, Math.min(activeExercise.sets.length - 1, focusedSetIndex))
    : 0;
  const activeSet = activeExercise?.sets[safeSetIdx] ?? null;

  const exerciseDef = useMemo(
    () =>
      activeExercise
        ? getExerciseById(
            activeExercise.exerciseId || activeExercise.name,
            profile?.customExercises ?? []
          ) ?? null
        : null,
    [activeExercise, profile?.customExercises]
  );

  // Sync setup pin draft whenever focused exercise changes
  const savedPin = activeExercise
    ? (exerciseSetupPins[activeExercise.exerciseId] ?? '')
    : '';
  useEffect(() => {
    setPinDraft(savedPin);
    setEditingPin(false);
  }, [activeExercise?.exerciseId, savedPin]);

  const ctaShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ctaShakeX.value }],
  }));

  const triggerErrorShake = () => {
    haptics.error();
    ctaShakeX.value = withSequence(
      withTiming(-5, { duration: 48 }),
      withTiming(5, { duration: 54 }),
      withTiming(-4, { duration: 52 }),
      withTiming(4, { duration: 48 }),
      withSpring(0, SPRING_PRESETS.recoil)
    );
  };

  // Post-Workout Summary Screen takes over cleanly once saved
  if (!activeSession && lastCompletedSummary) {
    return (
      <PostWorkoutSummaryView
        summary={lastCompletedSummary}
        onDone={() => {
          clearCompletedSummary();
          minimizeWorkout();
        }}
      />
    );
  }

  if (!activeSession) {
    return null;
  }

  // Empty Workout state -> prompt to add first exercise cleanly
  if (!activeExercise || !activeSet) {
    return (
      <View
        style={[
          styles.root,
          {
            backgroundColor: palette.bg,
            paddingTop: Math.max(insets.top, 14),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={[styles.topBar, { borderBottomColor: palette.hairline }]}>
          <Pressable
            onPress={minimizeWorkout}
            hitSlop={10}
            style={styles.topIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Minimize workout"
          >
            <ChevronDown size={20} strokeWidth={2.2} color={palette.textPrimary} />
          </Pressable>
          <Text numberOfLines={1} style={[styles.topTitle, { color: palette.textPrimary }]}>
            {activeSession.name}
          </Text>
          <ActiveElapsedClock />
          <TactileButton
            label="Finish"
            variant="secondary"
            size="sm"
            onPress={() => openPhase5Sheet({ id: 'finish_workout' })}
          />
        </View>

        <View style={styles.emptySessionCenter}>
          <Text style={[styles.emptySessionTitle, { color: palette.textPrimary }]}>
            Ready to build this session
          </Text>
          <Text style={[styles.emptySessionSub, { color: palette.textMuted }]}>
            Add your first exercise to unlock live plate telemetry and set logging.
          </Text>
          <TactileButton
            label="Add First Exercise"
            variant="primary"
            size="lg"
            leftIcon={<Plus size={16} strokeWidth={2.3} color={palette.ctaText} />}
            onPress={() => openPhase5Sheet({ id: 'workout_add_exercise' })}
          />
        </View>
      </View>
    );
  }

  const isBodyweight = Boolean(activeExercise.bodyweight || exerciseDef?.bodyweight);
  const weightKg = activeSet.weightKg ?? 0;
  const displayWeight =
    unit === 'lb'
      ? Math.round(kgToUnit(weightKg, 'lb') * 2) / 2
      : Math.round(weightKg * 4) / 4;
  const weightStep = unit === 'lb' ? weightIncrementLb : weightIncrementKg;
  const maxWeightDisplay = unit === 'lb' ? 1100 : 500;
  const repsValue = Math.max(1, Math.min(200, activeSet.reps || 8));
  const currentRir = activeSet.rir ?? 2;

  const allSetsDoneInWorkout = activeSession.exercises.every((ex) =>
    ex.sets.every((s) => s.isCompleted)
  );

  const handleWeightChange = (nextDisplay: number) => {
    const nextKg = Math.round(unitToKg(nextDisplay, unit) * 100) / 100;
    void updateSetValues(safeExIdx, safeSetIdx, { weightKg: nextKg });
  };

  const handleRepsChange = (nextReps: number) => {
    const clamped = Math.max(1, Math.min(200, Math.round(nextReps)));
    void updateSetValues(safeExIdx, safeSetIdx, { reps: clamped });
  };

  const handleRirChange = (nextStr: string) => {
    const val = Number(nextStr);
    if (Number.isFinite(val)) {
      void updateSetValues(safeExIdx, safeSetIdx, { rir: val });
    }
  };

  const handleSetTypeChange = (nextType: SetType) => {
    void updateSetType(safeExIdx, safeSetIdx, nextType);
  };

  const handleCommitSetupPin = () => {
    setEditingPin(false);
    Keyboard.dismiss();
    void saveExerciseSetupPin(activeExercise.exerciseId, pinDraft.trim());
  };

  const handleLogCurrentSet = async () => {
    // Reject empty 0 load on weighted exercises with ±5dp horizontal shake + haptics.error()
    if (!isBodyweight && (activeSet.weightKg === null || activeSet.weightKg <= 0)) {
      triggerErrorShake();
      return;
    }

    Keyboard.dismiss();
    const wasCompleted = activeSet.isCompleted;
    await logSet({
      exerciseIndex: safeExIdx,
      setIndex: safeSetIdx,
      weightKg: isBodyweight ? (activeSet.weightKg ?? 0) : activeSet.weightKg,
      reps: repsValue,
      rir: activeSet.effortSelected ? activeSet.rir : null,
      setType: activeSet.setType,
      nowMs: Date.now(),
      autoStartRest: !wasCompleted,
    });

    setLogPulseKey((k) => k + 1);
    haptics.success();
    void audio.playCue('heavy');

    // Show non-colliding Undo toast for 4s
    if (undoTimeoutRef.current !== null) clearTimeout(undoTimeoutRef.current);
    setUndoVisible(true);
    undoTimeoutRef.current = setTimeout(() => {
      setUndoVisible(false);
    }, 4000);

    // Advance focus cleanly to next unlogged set in this exercise, or show 3.2s Auto-Next banner
    const latestSession = useActiveSessionStore.getState().activeSession;
    const latestEx = latestSession?.exercises[safeExIdx];
    if (!latestSession || !latestEx) return;

    const nextSetInEx = latestEx.sets.findIndex(
      (s, idx) => idx > safeSetIdx && !s.isCompleted
    );
    if (nextSetInEx >= 0) {
      setActiveFocusCursor(safeExIdx, nextSetInEx);
      return;
    }

    // Check if another exercise has unlogged sets
    const nextExIdx = latestSession.exercises.findIndex(
      (ex, idx) => idx !== safeExIdx && ex.sets.some((s) => !s.isCompleted)
    );
    if (autoAdvanceExercise && nextExIdx >= 0 && !wasCompleted) {
      const targetEx = latestSession.exercises[nextExIdx]!;
      if (autoNextTimeoutRef.current !== null) clearTimeout(autoNextTimeoutRef.current);
      setAutoNextPrompt({ targetIndex: nextExIdx, targetName: targetEx.name });
      autoNextTimeoutRef.current = setTimeout(() => {
        const s = useActiveSessionStore.getState().activeSession;
        const t = s?.exercises[nextExIdx];
        if (t) {
          const firstUnlogged = t.sets.findIndex((row) => !row.isCompleted);
          setActiveFocusCursor(nextExIdx, firstUnlogged >= 0 ? firstUnlogged : 0);
        }
        setAutoNextPrompt(null);
      }, 3200);
    }
  };

  const setTypeLabel =
    activeSet.setType === 'warmup'
      ? 'Warm-up'
      : activeSet.setType === 'drop'
        ? 'Drop Set'
        : activeSet.setType === 'failure'
          ? 'To Failure'
          : 'Normal Set';

  return (
    <View style={[styles.root, { backgroundColor: palette.bg }]}>
      {/* 100% Opaque Single-Line Top Bar (insets.top safe, zero Finish clip down to 320dp) */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: Math.max(insets.top, 12) + 4,
            backgroundColor: palette.bg,
            borderBottomColor: palette.hairline,
          },
        ]}
      >
        <Pressable
          onPress={() => {
            haptics.light();
            minimizeWorkout();
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Minimize workout"
          style={styles.topIconBtn}
        >
          <ChevronDown size={20} strokeWidth={2.2} color={palette.textPrimary} />
        </Pressable>

        <View style={styles.topTitleGroup}>
          <Text
            numberOfLines={1}
            style={[styles.topTitle, { color: palette.textPrimary }]}
          >
            {activeSession.name}
          </Text>
        </View>

        <View style={styles.topRightControls}>
          <ActiveElapsedClock />

          <Pressable
            onPress={() => {
              haptics.light();
              setPocketGuardOpen(true);
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Enable Pocket Guard screen lock"
            style={[
              styles.compactTopBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Lock size={14} strokeWidth={2} color={palette.textSecondary} />
          </Pressable>

          <Pressable
            onPress={() => {
              haptics.light();
              if (activeSession.isPaused) {
                void resumeSession(Date.now());
              } else {
                void pauseSession(Date.now());
              }
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={activeSession.isPaused ? 'Resume timer' : 'Pause timer'}
            style={[
              styles.compactTopBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {activeSession.isPaused ? (
              <Play size={14} strokeWidth={2.2} color={palette.accentBright} />
            ) : (
              <Pause size={14} strokeWidth={2.2} color={palette.textSecondary} />
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              haptics.light();
              openPhase5Sheet({ id: 'finish_workout' });
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Finish workout"
            style={[
              styles.finishTopBtn,
              { backgroundColor: palette.ctaBg },
            ]}
          >
            <Text style={[styles.finishTopText, { color: palette.ctaText }]}>Finish</Text>
          </Pressable>
        </View>
      </View>

      {/* Active-Only Slim 36dp Rest Countdown Strip */}
      <ActiveRestStrip />

      {/* Above-the-Fold Focus Stage */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.stageScroll}
      >
        {/* Exercise Title + Swap / Options + Inline Editable Setup Pin */}
        <View style={styles.exerciseHeaderBlock}>
          <View style={styles.exerciseTitleRow}>
            <Text
              numberOfLines={2}
              style={[styles.exerciseTitle, { color: palette.textPrimary }]}
            >
              {activeExercise.name}
            </Text>

            <View style={styles.exerciseTitleBtns}>
              <Pressable
                onPress={() => {
                  haptics.light();
                  openPhase5Sheet({ id: 'workout_swap', exerciseIndex: safeExIdx });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Swap exercise"
                style={[
                  styles.smallActionBtn,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <ArrowLeftRight size={15} strokeWidth={2} color={palette.textSecondary} />
              </Pressable>

              <Pressable
                onPress={() => {
                  haptics.light();
                  openPhase5Sheet({
                    id: 'workout_lift_options',
                    exerciseIndex: safeExIdx,
                    setIndex: safeSetIdx,
                  });
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Exercise options"
                style={[
                  styles.smallActionBtn,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <MoreHorizontal size={16} strokeWidth={2} color={palette.textSecondary} />
              </Pressable>
            </View>
          </View>

          {/* Inline 1-Line Editable Setup Pin (~24dp) */}
          {editingPin ? (
            <View style={styles.pinEditRow}>
              <Pin size={12} strokeWidth={2} color={palette.accentBright} />
              <TextInput
                autoFocus
                value={pinDraft}
                onChangeText={setPinDraft}
                onBlur={handleCommitSetupPin}
                onSubmitEditing={handleCommitSetupPin}
                placeholder="Pin seat height, notch, grip width..."
                placeholderTextColor={palette.textMuted}
                returnKeyType="done"
                maxLength={72}
                style={[
                  styles.pinInput,
                  {
                    color: palette.textPrimary,
                    borderBottomColor: palette.accent,
                  },
                ]}
              />
            </View>
          ) : (
            <Pressable
              onPress={() => {
                haptics.tick();
                setEditingPin(true);
              }}
              hitSlop={6}
              style={styles.pinDisplayRow}
            >
              <Pin
                size={12}
                strokeWidth={2}
                color={savedPin ? palette.accentBright : palette.textMuted}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.pinDisplayText,
                  { color: savedPin ? palette.textSecondary : palette.textMuted },
                ]}
              >
                {savedPin || 'Add setup pin (seat, grip, cable notch)...'}
              </Text>
            </Pressable>
          )}
        </View>

        {/* Horizontal Set Chips (`S1`, `S2`, ..., `+ Set`) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.setChipsRow}
        >
          {activeExercise.sets.map((s, idx) => {
            const isSelected = idx === safeSetIdx;
            const isDone = s.isCompleted;
            const prefix = s.setType === 'warmup' ? 'W' : 'S';
            return (
              <Pressable
                key={s.id}
                onPress={() => {
                  haptics.tick();
                  setActiveFocusCursor(safeExIdx, idx);
                }}
                style={[
                  styles.setChip,
                  {
                    backgroundColor: isDone
                      ? palette.accentSoft
                      : isSelected
                        ? palette.elevated
                        : palette.surface,
                    borderColor: isSelected
                      ? palette.accentBright
                      : isDone
                        ? palette.accent
                        : palette.border,
                  },
                ]}
              >
                {isDone ? (
                  <Check size={12} strokeWidth={2.6} color={palette.accentBright} />
                ) : null}
                <Text
                  style={[
                    styles.setChipText,
                    TABULAR_NUMS_STYLE,
                    {
                      color: isDone
                        ? palette.accentBright
                        : isSelected
                          ? palette.textPrimary
                          : palette.textSecondary,
                    },
                  ]}
                >
                  {prefix}
                  {idx + 1}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            onPress={() => {
              haptics.light();
              void addSetToExercise(safeExIdx);
            }}
            hitSlop={6}
            style={[
              styles.addSetChip,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
              },
            ]}
          >
            <Plus size={13} strokeWidth={2.2} color={palette.textSecondary} />
            <Text style={[styles.setChipText, { color: palette.textSecondary }]}>Set</Text>
          </Pressable>
        </ScrollView>

        {/* Phase 4 Coupled-Physics KineticEquipmentRig Stage */}
        <WidgetErrorBoundary title="Equipment Rig Paused">
          <KineticEquipmentRig
            exercise={exerciseDef ?? undefined}
            weightDisplay={displayWeight}
            unit={unit}
            logPulseKey={logPulseKey}
          />
        </WidgetErrorBoundary>

        {/* Load & Reps FlywheelStepper Controls */}
        <View style={styles.steppersGrid}>
          <MachinedCard variant="static" elevation="L1" padding={12} radius={18}>
            <FlywheelStepper
              label={isBodyweight ? `Added Load (${unit})` : `Load (${unit})`}
              value={displayWeight}
              onChange={handleWeightChange}
              step={weightStep}
              min={0}
              max={maxWeightDisplay}
              decimals={unit === 'lb' ? 0 : 1}
              unit={unit}
              massReference={unit === 'lb' ? 485 : 220}
            />
          </MachinedCard>

          <MachinedCard variant="static" elevation="L1" padding={12} radius={18}>
            <FlywheelStepper
              label="Reps"
              value={repsValue}
              onChange={handleRepsChange}
              step={1}
              min={1}
              max={200}
              decimals={0}
              unit="reps"
              massReference={40}
            />
          </MachinedCard>
        </View>

        {/* Collapsible 1-Line Secondary Effort & Set-Type Drawer */}
        <MachinedCard variant="static" elevation="L1" padding={14} radius={16}>
          <Pressable
            onPress={() => {
              haptics.tick();
              setDrawerOpen((v) => !v);
            }}
            style={styles.drawerHeaderRow}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.drawerSummary,
                TABULAR_NUMS_STYLE,
                { color: palette.textSecondary },
              ]}
            >
              Reps Left: {currentRir} · {setTypeLabel} · Notes
            </Text>
            <ChevronRight
              size={15}
              strokeWidth={2}
              color={palette.textMuted}
              style={drawerOpen ? { transform: [{ rotate: '90deg' }] } : undefined}
            />
          </Pressable>

          {drawerOpen ? (
            <View style={styles.drawerExpanded}>
              <View style={styles.drawerField}>
                <Text style={[styles.drawerEyebrow, { color: palette.textMuted }]}>
                  REPS IN RESERVE (RIR)
                </Text>
                <ScrubbableRail
                  accessibilityLabel="Reps in reserve"
                  height={40}
                  value={String(currentRir)}
                  onChange={handleRirChange}
                  options={[
                    { value: '0', label: '0' },
                    { value: '1', label: '1' },
                    { value: '2', label: '2' },
                    { value: '3', label: '3' },
                    { value: '4', label: '4+' },
                  ]}
                />
              </View>

              <View style={styles.drawerField}>
                <Text style={[styles.drawerEyebrow, { color: palette.textMuted }]}>
                  SET TYPE
                </Text>
                <ScrubbableRail<SetType>
                  accessibilityLabel="Set type"
                  height={40}
                  value={activeSet.setType}
                  onChange={handleSetTypeChange}
                  options={[
                    { value: 'warmup', label: 'Warm-up' },
                    { value: 'working', label: 'Normal' },
                    { value: 'drop', label: 'Drop' },
                    { value: 'failure', label: 'Failure' },
                  ]}
                />
              </View>
            </View>
          ) : null}
        </MachinedCard>
      </ScrollView>

      {/* Non-Colliding Floating Overlays Strictly Above Pinned Dock */}
      {autoNextPrompt ? (
        <View
          style={[
            styles.floatingBanner,
            { backgroundColor: palette.elevated, borderColor: palette.accent },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[styles.floatingBannerText, { color: palette.textPrimary }]}
          >
            Next: {autoNextPrompt.targetName}
          </Text>
          <Pressable
            onPress={() => {
              if (autoNextTimeoutRef.current !== null) clearTimeout(autoNextTimeoutRef.current);
              setAutoNextPrompt(null);
              haptics.tick();
            }}
            hitSlop={10}
          >
            <Text style={[styles.floatingBannerAction, { color: palette.accentBright }]}>
              Stay
            </Text>
          </Pressable>
        </View>
      ) : undoVisible && lastLoggedSetCursor ? (
        <View
          style={[
            styles.floatingBanner,
            { backgroundColor: palette.elevated, borderColor: palette.borderStrong },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[styles.floatingBannerText, { color: palette.textSecondary }]}
          >
            Set {lastLoggedSetCursor.setIndex + 1} logged
          </Text>
          <Pressable
            onPress={() => {
              if (undoTimeoutRef.current !== null) clearTimeout(undoTimeoutRef.current);
              setUndoVisible(false);
              haptics.light();
              void unlogLastCompletedSet();
              clearUndoBanner();
            }}
            hitSlop={10}
            style={styles.undoActionBtn}
          >
            <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
            <Text style={[styles.floatingBannerAction, { color: palette.accentBright }]}>
              Undo
            </Text>
          </Pressable>
        </View>
      ) : allSetsDoneInWorkout ? (
        <Pressable
          onPress={() => {
            haptics.light();
            openPhase5Sheet({ id: 'finish_workout' });
          }}
          style={[
            styles.floatingBanner,
            { backgroundColor: palette.accentSoft, borderColor: palette.accent },
          ]}
        >
          <Text style={[styles.floatingBannerText, { color: palette.accentBright }]}>
            All sets complete
          </Text>
          <Text style={[styles.floatingBannerAction, { color: palette.textPrimary }]}>
            Finish →
          </Text>
        </Pressable>
      ) : null}

      {/* Pinned Opaque Bottom Dock (`insets.bottom` seamless) */}
      <View
        style={[
          styles.bottomDock,
          {
            backgroundColor: palette.surface,
            borderTopColor: palette.borderStrong,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <Animated.View style={ctaShakeStyle}>
          <TactileButton
            label={
              activeSet.isCompleted
                ? `Update Set ${safeSetIdx + 1}`
                : `Log Set ${safeSetIdx + 1}`
            }
            variant="primary"
            size="lg"
            fullWidth
            leftIcon={<Check size={16} strokeWidth={2.5} color={palette.ctaText} />}
            onPress={handleLogCurrentSet}
          />
        </Animated.View>

        {/* Concentric Recessed Quick-Lift Queue Deck */}
        <RecessedWell radius={14} padding={5}>
          <View style={styles.queueDeckRow}>
            <Pressable
              onPress={() => {
                haptics.light();
                openPhase5Sheet({ id: 'workout_queue' });
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Open exercise queue"
              style={[
                styles.queueCounterPill,
                { backgroundColor: palette.elevated, borderColor: palette.border },
              ]}
            >
              <List size={13} strokeWidth={2.2} color={palette.textPrimary} />
              <Text
                style={[
                  styles.queueCounterText,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textPrimary },
                ]}
              >
                {safeExIdx + 1}/{activeSession.exercises.length}
              </Text>
            </Pressable>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.queuePillsScroll}
            >
              {activeSession.exercises.map((ex, idx) => {
                const isSelected = idx === safeExIdx;
                const isDone = ex.sets.length > 0 && ex.sets.every((s) => s.isCompleted);
                return (
                  <Pressable
                    key={ex.id}
                    onPress={() => {
                      haptics.tick();
                      const firstUnlogged = ex.sets.findIndex((s) => !s.isCompleted);
                      setActiveFocusCursor(
                        idx,
                        firstUnlogged >= 0 ? firstUnlogged : Math.max(0, ex.sets.length - 1)
                      );
                    }}
                    style={[
                      styles.queueLiftPill,
                      {
                        backgroundColor: isSelected
                          ? palette.elevated
                          : 'transparent',
                        borderColor: isSelected ? palette.borderStrong : 'transparent',
                      },
                    ]}
                  >
                    {isDone ? (
                      <Check size={11} strokeWidth={2.6} color={palette.accentBright} />
                    ) : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.queueLiftLabel,
                        {
                          color: isSelected
                            ? palette.textPrimary
                            : isDone
                              ? palette.accentBright
                              : palette.textMuted,
                        },
                      ]}
                    >
                      {ex.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </RecessedWell>
      </View>

      {/* Ephemeral Pocket Guard Full-Screen Rest Lock */}
      {pocketGuardOpen ? (
        <PocketGuardOverlay
          exerciseName={activeExercise.name}
          setNumber={safeSetIdx + 1}
          onUnlock={() => setPocketGuardOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    elevation: 20,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  topIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  topTitleGroup: {
    flex: 1,
    minWidth: 0,
  },
  topTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  topRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  clockText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
    marginRight: 2,
  },
  compactTopBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishTopBtn: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishTopText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  restStrip: {
    height: 36,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  restLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  restPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  restLabel: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
  },
  restActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  restAdjustBtn: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restAdjustText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  restDismissBtn: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageScroll: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 12,
  },
  exerciseHeaderBlock: {
    gap: 6,
  },
  exerciseTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  exerciseTitle: {
    flex: 1,
    minWidth: 0,
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.35,
  },
  exerciseTitleBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  smallActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 24,
  },
  pinDisplayText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  pinEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 28,
  },
  pinInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    borderBottomWidth: 1,
    paddingVertical: 2,
  },
  setChipsRow: {
    gap: 8,
    paddingVertical: 2,
    alignItems: 'center',
  },
  setChip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  addSetChip: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  setChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
  },
  steppersGrid: {
    gap: 10,
  },
  drawerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  drawerSummary: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  drawerExpanded: {
    marginTop: 12,
    gap: 12,
  },
  drawerField: {
    gap: 6,
  },
  drawerEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  floatingBanner: {
    marginHorizontal: 18,
    marginBottom: 8,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  floatingBannerText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  floatingBannerAction: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  undoActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bottomDock: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  queueDeckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  queueCounterPill: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  queueCounterText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
  queuePillsScroll: {
    gap: 4,
    alignItems: 'center',
  },
  queueLiftPill: {
    height: 34,
    maxWidth: 156,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  queueLiftLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  emptySessionCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
  },
  emptySessionTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    textAlign: 'center',
  },
  emptySessionSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 8,
  },
  pocketOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    elevation: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  pocketCenter: {
    alignItems: 'center',
    gap: 18,
  },
  pocketBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
  },
  pocketBadgeText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 1,
  },
  pocketRestClock: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 48,
    lineHeight: 54,
  },
  pocketLiftText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 15,
    textAlign: 'center',
  },
  slideTrack: {
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    padding: 4,
    justifyContent: 'center',
    marginTop: 12,
  },
  slidePrompt: {
    position: 'absolute',
    alignSelf: 'center',
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  slideThumb: {
    width: SLIDE_THUMB_SIZE,
    height: SLIDE_THUMB_SIZE,
    borderRadius: SLIDE_THUMB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pocketFallbackBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  pocketFallbackText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  summaryScreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 25,
    elevation: 25,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  summaryScrollContent: {
    gap: 22,
    paddingBottom: 24,
  },
  summaryTopBlock: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
  },
  summaryCheckCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  summaryTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
  },
  prPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  prPillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  summaryCardBody: {
    gap: 14,
  },
  summaryStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryStatCol: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  summaryStatSep: {
    width: 1,
    height: 32,
  },
  summaryStatLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11.5,
  },
  summaryStatValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 16,
  },
  editTimeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  editTimeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  editTimeLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  inlineTimeEditor: {
    gap: 10,
    paddingTop: 4,
  },
  inlineTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineTimeCaption: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  inlineTimeBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  summaryFooter: {
    paddingTop: 10,
  },
});
