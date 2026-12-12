/**
 * HAKI Active Workout Screen — Flagship 3-Zone One-Thumb Logger (Round 3 — R3.3–R3.5)
 *
 * Architectural Guarantees:
 * - Zone 1 (Whisper Header ~12%): Minimize chevron, `flex: 1, minWidth: 0` exercise title &
 *   `EX X/Y · SWAP ▾` cluster, `flexShrink: 0` right cluster (leaf-isolated 1 Hz clock,
 *   OLED `#000000` Pocket Guard lock, quiet bordered `Finish` pill — zero `320dp` clip).
 * - Zone 2 (Frameless 2.5D Rig ~28%): `<KineticEquipmentRig frameless />` floated directly
 *   over `VolumetricDepthCanvas` with 1-tap engraved load breakdown pill + live `setLoadKg`.
 * - Zone 3 (Thumb Cockpit ~60%): `<DepthCard pressDepth={cardPress} tiltEnabled>` with 2dp
 *   top Vernier rest hairline (`useRestTimer`), Set chips + Warm-up (`W`) toggle + working-set
 *   Ghost Target (`isWorkingSet`) & Copper `PR PACE` detection, 1-line Setup Pin, 3-way hero
 *   weight input (`48×48` ± buttons, horizontal drag-scrub, tap-to-type decimal pad) with
 *   honest `—` default & 0-load shake + inline hint + screen-reader announcement, hairline
 *   Reps + honest RIR (`— · 0 · 1 · 2 · 3`), expandable persisted note, and `<SlideToLogBar>`
 *   commit (instant tap OR 74% slide) synchronized to DepthCard compression, VolumetricDepth
 *   bloom, and `tactile.setLatch`.
 * - Zero 3.2s auto-next yank (`UX-016`): stationary `Next: <Exercise> →` bar beneath card.
 * - Strict `WorkoutWakeLock` (`useKeepAwake`) mounted ONLY while an active session is expanded.
 * - Zero raw `audio`/`haptics` imports (routed 100% through `tactile`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import {
  ArrowRight,
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  List,
  Lock,
  Minus,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Share2,
  StickyNote,
  Unlock,
  X,
} from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import {
  computeE1RM,
  computeSessionElapsedSeconds,
  formatDuration,
  formatElapsedClock,
  formatLoadWithUnit,
  formatRest,
  formatTonnage,
  getExerciseById,
  isWarmupRampEligible,
  isWorkingSet,
  kgToUnit,
  resolveSplitDayGhostTarget,
  unitToKg,
} from '../../domain';
import { classifyExerciseRig } from '../../domain/equipmentRig';
import { KineticEquipmentRig } from '../../instruments';
import {
  DepthCard,
  OdometerNumber,
  RecessedWell,
  TactileButton,
  TactilePressable,
  WidgetErrorBoundary,
} from '../../kit';
import { computeMassFactor, useMotionDepth } from '../../motion';
import { MOTION_DURATIONS, MOTION_THRESHOLDS, SPRING_PRESETS } from '../../motion/tokens';
import { tactile } from '../../native/tactile';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import {
  useActiveSessionStore,
  type CompletedWorkoutSummary,
} from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useRestTimer } from '../../state/useRestTimer';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import { SlideToLogBar } from './SlideToLogBar';
import {
  clampCompletionTimestampMs,
  clampFinishDurationMinutes,
  computePeakEndReceiptStats,
  formatClockTime,
} from './workoutHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * Isolated Wake-Lock Leaf (Mounted ONLY While Active Session Is Expanded)
 * ─────────────────────────────────────────────────────────────────────────── */

function WorkoutWakeLock(): null {
  useKeepAwake('haki-active-workout');
  return null;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Leaf-Isolated 1 Hz Session Elapsed Clock (Tap to Pause/Resume)
 * ─────────────────────────────────────────────────────────────────────────── */

const ActiveElapsedClock = React.memo(function ActiveElapsedClock(): React.ReactElement | null {
  const { palette } = useTheme();
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const pauseSession = useActiveSessionStore((s) => s.pauseSession);
  const resumeSession = useActiveSessionStore((s) => s.resumeSession);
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
    <Pressable
      onPress={() => {
        tactile.navTap();
        if (activeSession.isPaused) {
          void resumeSession(Date.now());
        } else {
          void pauseSession(Date.now());
        }
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={
        activeSession.isPaused
          ? `Session paused at ${formatElapsedClock(elapsedSec)}. Tap to resume`
          : `Session time ${formatElapsedClock(elapsedSec)}. Tap to pause`
      }
      style={styles.clockPill}
    >
      {activeSession.isPaused ? (
        <Play size={11} strokeWidth={2.4} color={palette.copperText} />
      ) : (
        <Pause size={11} strokeWidth={2.2} color={palette.textMuted} />
      )}
      <Text
        style={[
          styles.clockText,
          TABULAR_NUMS_STYLE,
          { color: activeSession.isPaused ? palette.copperText : palette.textSecondary },
        ]}
        numberOfLines={1}
      >
        {formatElapsedClock(elapsedSec)}
      </Text>
    </Pressable>
  );
});

/* ───────────────────────────────────────────────────────────────────────────
 * True-Black OLED Pocket Guard Overlay (R3.4 + UX-004 BackHandler Lock)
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
  const rest = useRestTimer();
  const thumbX = useSharedValue(0);
  const dragStartX = useSharedValue(0);

  const finishUnlock = useCallback(() => {
    tactile.magneticSnap();
    onUnlock();
  }, [onUnlock]);

  const slideGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          'worklet';
          cancelAnimation(thumbX);
          dragStartX.value = thumbX.value;
        })
        .onUpdate((e) => {
          'worklet';
          thumbX.value = Math.max(0, Math.min(SLIDE_MAX_X, dragStartX.value + e.translationX));
        })
        .onEnd((e) => {
          'worklet';
          const projected = thumbX.value + e.velocityX * 0.08;
          if (projected >= SLIDE_MAX_X * 0.72) {
            thumbX.value = withSpring(SLIDE_MAX_X, SPRING_PRESETS.settle);
            scheduleOnRN(finishUnlock);
          } else {
            thumbX.value = withSpring(0, SPRING_PRESETS.settle);
          }
        }),
    [dragStartX, finishUnlock, thumbX]
  );

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
  }));

  return (
    <View
      style={styles.pocketOverlay}
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
      <View style={styles.pocketCenter}>
        <View style={styles.pocketBadge}>
          <Lock size={14} strokeWidth={2} color="#D48754" />
          <Text style={styles.pocketBadgeText}>POCKET GUARD</Text>
        </View>

        <Text style={[styles.pocketRestClock, TABULAR_NUMS_STYLE]}>
          {rest.isActive
            ? formatRest(rest.remainingSeconds)
            : rest.isExpired
              ? 'Ready'
              : 'Locked'}
        </Text>

        <Text style={styles.pocketLiftText} numberOfLines={2}>
          {exerciseName} · Set {setNumber}
        </Text>

        <View
          style={[styles.slideTrack, { width: SLIDE_TRACK_WIDTH }]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Slide to unlock Pocket Guard"
          accessibilityHint="Swipe right across the track to unlock"
          accessibilityActions={[{ name: 'activate', label: 'Unlock Pocket Guard' }]}
          onAccessibilityAction={(ev) => {
            if (ev.nativeEvent.actionName === 'activate') finishUnlock();
          }}
          onAccessibilityTap={finishUnlock}
        >
          <Text style={styles.slidePrompt}>Slide to unlock</Text>
          <GestureDetector gesture={slideGesture}>
            <Animated.View style={[styles.slideThumb, thumbStyle]}>
              <Unlock size={18} strokeWidth={2.2} color="#090A0D" />
            </Animated.View>
          </GestureDetector>
        </View>

        <Text style={styles.pocketQuietCaption}>Swipe right across the bar to unlock</Text>
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * Post-Workout Peak-End Receipt (Single-Fire Weighted Latch + 3-Col Strip)
 * ─────────────────────────────────────────────────────────────────────────── */

interface PostWorkoutSummaryViewProps {
  readonly summary: CompletedWorkoutSummary;
  readonly onDone: () => void;
  readonly onSharePoster: () => void;
}

function PostWorkoutSummaryView({
  summary,
  onDone,
  onSharePoster,
}: PostWorkoutSummaryViewProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Guardrail 2: Single-fire weighted reveal latch per completed workout ID
  const latchedWorkoutIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (latchedWorkoutIdRef.current === summary.workout.id) return;
    latchedWorkoutIdRef.current = summary.workout.id;
    tactile.setLatch(1.0, summary.prCount > 0);
  }, [summary.workout.id, summary.prCount]);

  const receiptStats = useMemo(
    () => computePeakEndReceiptStats(summary.workout, profile?.workouts ?? [], unit),
    [summary.workout, profile?.workouts, unit]
  );
  const formattedVolume = useMemo(
    () => formatTonnage(receiptStats.totalVolumeKg, unit, { compactTonnes: true }),
    [receiptStats.totalVolumeKg, unit]
  );

  const handleSaveTimeEdit = async () => {
    if (savingTime) return;
    setSavingTime(true);
    setErrorMsg(null);
    try {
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
      tactile.setLatch(0.6, false);
      setEditingTime(false);
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not update session time. Please try again.');
    } finally {
      setSavingTime(false);
    }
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
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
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
            SESSION COMPLETE
          </Text>

          <Text style={[styles.summaryTitle, { color: palette.textPrimary }]}>
            {summary.workout.name}
          </Text>

          <Text style={[styles.summaryDurationLine, TABULAR_NUMS_STYLE, { color: palette.textSecondary }]}>
            {formatDuration(durationMin)} · Finished {formatClockTime(completedAtMs)}
          </Text>
        </View>

        {errorMsg ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        <DepthCard depthMultiplier={0.75} tiltEnabled padding={18} radius={20}>
          <View style={styles.summaryCardBody}>
            <RecessedWell radius={14} padding={14}>
              <View style={styles.summaryStatsRow}>
                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    Total Volume
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.summaryStatValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {formattedVolume.compact}
                  </Text>
                  {receiptStats.deltaLabel ? (
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.summaryStatDelta,
                        TABULAR_NUMS_STYLE,
                        {
                          color:
                            receiptStats.deltaTone === 'positive'
                              ? palette.accentBright
                              : palette.textMuted,
                        },
                      ]}
                    >
                      {receiptStats.deltaLabel}
                    </Text>
                  ) : null}
                </View>

                <View style={[styles.summaryStatSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    Working Sets
                  </Text>
                  <Text
                    style={[
                      styles.summaryStatValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {receiptStats.workingSetsCount}
                  </Text>
                </View>

                <View style={[styles.summaryStatSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.summaryStatCol}>
                  <Text style={[styles.summaryStatLabel, { color: palette.textMuted }]}>
                    New PRs
                  </Text>
                  <View style={styles.summaryPrValueRow}>
                    {summary.prCount > 0 ? (
                      <Award size={14} strokeWidth={2.2} color={palette.copperText} />
                    ) : null}
                    <Text
                      style={[
                        styles.summaryStatValue,
                        TABULAR_NUMS_STYLE,
                        {
                          color:
                            summary.prCount > 0 ? palette.copperText : palette.textMuted,
                        },
                      ]}
                    >
                      {summary.prCount > 0 ? summary.prCount : '—'}
                    </Text>
                  </View>
                </View>
              </View>
            </RecessedWell>

            <Pressable
              onPress={() => {
                tactile.navTap();
                setEditingTime((v) => !v);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit session time"
              style={styles.editTimeToggle}
            >
              <View style={styles.editTimeLeft}>
                <Clock size={14} strokeWidth={2} color={palette.textSecondary} />
                <Text style={[styles.editTimeLabel, { color: palette.textSecondary }]}>
                  Edit session time · {formatDuration(durationMin)}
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
                  label={savingTime ? 'Updating Time…' : 'Save Time'}
                  variant="secondary"
                  size="sm"
                  fullWidth
                  disabled={savingTime}
                  onPress={() => void handleSaveTimeEdit()}
                />
              </View>
            ) : null}
          </View>
        </DepthCard>
      </ScrollView>

      <View style={styles.summaryFooter}>
        <TactileButton
          label="Share Poster"
          variant="secondary"
          size="md"
          fullWidth
          leftIcon={<Share2 size={16} strokeWidth={2.1} color={palette.textPrimary} />}
          onPress={onSharePoster}
        />
        <TactileButton
          label="Done"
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
 * ActiveWorkoutScreen (Flagship 3-Zone One-Thumb Logger)
 * ─────────────────────────────────────────────────────────────────────────── */

const RIR_CHOICES: readonly { readonly value: number | null; readonly label: string }[] = [
  { value: null, label: '—' },
  { value: 0, label: '0' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
];

export function ActiveWorkoutScreen(): React.ReactElement | null {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const motionDepth = useMotionDepth();
  const rest = useRestTimer();
  const {
    openPhase5Sheet,
    minimizeWorkout,
    setPocketGuardLocked,
  } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const clearCompletedSummary = useActiveSessionStore((s) => s.clearCompletedSummary);
  const focusedExerciseIndex = useActiveSessionStore((s) => s.focusedExerciseIndex);
  const focusedSetIndex = useActiveSessionStore((s) => s.focusedSetIndex);
  const setActiveFocusCursor = useActiveSessionStore((s) => s.setActiveFocusCursor);
  const exerciseSetupPins = useActiveSessionStore((s) => s.exerciseSetupPins);
  const saveExerciseSetupPin = useActiveSessionStore((s) => s.saveExerciseSetupPin);
  const exerciseStickyNotes = useActiveSessionStore((s) => s.exerciseStickyNotes);
  const saveExerciseStickyNote = useActiveSessionStore((s) => s.saveExerciseStickyNote);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const logSet = useActiveSessionStore((s) => s.logSet);
  const updateSetValues = useActiveSessionStore((s) => s.updateSetValues);
  const updateSetType = useActiveSessionStore((s) => s.updateSetType);
  const addSetToExercise = useActiveSessionStore((s) => s.addSetToExercise);
  const insertWarmupRamp = useActiveSessionStore((s) => s.insertWarmupRamp);
  const lastLoggedSetCursor = useActiveSessionStore((s) => s.lastLoggedSetCursor);
  const unlogLastCompletedSet = useActiveSessionStore((s) => s.unlogLastCompletedSet);
  const clearUndoBanner = useActiveSessionStore((s) => s.clearUndoBanner);

  const unit = usePreferencesStore((s) => s.unit);
  const weightIncrementKg = usePreferencesStore((s) => s.weightIncrementKg);
  const weightIncrementLb = usePreferencesStore((s) => s.weightIncrementLb);

  const [pocketGuardOpen, setPocketGuardOpen] = useState<boolean>(false);
  const [editingPin, setEditingPin] = useState<boolean>(false);
  const [pinDraft, setPinDraft] = useState<string>('');
  const [noteOpen, setNoteOpen] = useState<boolean>(false);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [editingWeight, setEditingWeight] = useState<boolean>(false);
  const [weightDraft, setWeightDraft] = useState<string>('');
  const [editingReps, setEditingReps] = useState<boolean>(false);
  const [repsDraft, setRepsDraft] = useState<string>('');
  const [logPulseKey, setLogPulseKey] = useState<number>(0);
  const [undoVisible, setUndoVisible] = useState<boolean>(false);
  const [zeroLoadHint, setZeroLoadHint] = useState<string | null>(null);
  const [optimisticWeightDisplay, setOptimisticWeightDisplay] = useState<number | null>(null);
  const [optimisticReps, setOptimisticReps] = useState<number | null>(null);

  const undoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zeroHintTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loggingRef = useRef<boolean>(false);
  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastNudgeAudioMsRef = useRef<number>(0);
  const pendingWriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSetWriteRef = useRef<{
    exIdx: number;
    setIdx: number;
    patch: { weightKg?: number | null; reps?: number };
  } | null>(null);

  const cardPress = useSharedValue(0);
  const ctaShakeX = useSharedValue(0);
  const vernierProgressSV = useSharedValue(0);
  const vernierTrackWidthSV = useSharedValue(1);
  const knurlVernierPhaseSV = useSharedValue(0);

  // Drag-scrub tracking for Hero Weight Input (worklet-safe flat SharedValues)
  const scrubStartMsSV = useSharedValue(0);
  const scrubTravelSV = useSharedValue(0);
  const scrubDetentsSV = useSharedValue(0);
  const scrubAccumPxSV = useSharedValue(0);
  const scrubLastXSV = useSharedValue(0);

  const flushPendingSetWrite = useCallback(() => {
    if (pendingWriteTimerRef.current !== null) {
      clearTimeout(pendingWriteTimerRef.current);
      pendingWriteTimerRef.current = null;
    }
    const pending = pendingSetWriteRef.current;
    if (pending) {
      pendingSetWriteRef.current = null;
      void updateSetValues(pending.exIdx, pending.setIdx, pending.patch);
    }
  }, [updateSetValues]);

  const scheduleSetWrite = useCallback(
    (exIdx: number, setIdx: number, patch: { weightKg?: number | null; reps?: number }) => {
      const existing = pendingSetWriteRef.current;
      if (existing && (existing.exIdx !== exIdx || existing.setIdx !== setIdx)) {
        flushPendingSetWrite();
      }
      pendingSetWriteRef.current = {
        exIdx,
        setIdx,
        patch: {
          ...(pendingSetWriteRef.current?.patch ?? {}),
          ...patch,
        },
      };
      if (pendingWriteTimerRef.current !== null) {
        clearTimeout(pendingWriteTimerRef.current);
      }
      pendingWriteTimerRef.current = setTimeout(() => {
        flushPendingSetWrite();
      }, 70);
    },
    [flushPendingSetWrite]
  );

  const stopHoldRepeat = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimeoutRef.current !== null) clearTimeout(undoTimeoutRef.current);
      if (zeroHintTimeoutRef.current !== null) clearTimeout(zeroHintTimeoutRef.current);
      flushPendingSetWrite();
      stopHoldRepeat();
      setPocketGuardLocked(false);
    };
  }, [flushPendingSetWrite, setPocketGuardLocked, stopHoldRepeat]);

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

  // Sync setup pin & sticky note drafts when focused exercise changes
  const savedPin = activeExercise
    ? (exerciseSetupPins[activeExercise.exerciseId] ?? '')
    : '';
  const savedNote = activeExercise
    ? (exerciseStickyNotes[activeExercise.exerciseId] ?? '')
    : '';

  useEffect(() => {
    setPinDraft(savedPin);
    setEditingPin(false);
  }, [activeExercise?.exerciseId, savedPin]);

  useEffect(() => {
    setNoteDraft(savedNote);
    setNoteOpen(false);
  }, [activeExercise?.exerciseId, savedNote]);

  const prevExIdxRef = useRef<number>(safeExIdx);
  useEffect(() => {
    flushPendingSetWrite();
    setOptimisticWeightDisplay(null);
    setOptimisticReps(null);
    setEditingWeight(false);
    setEditingReps(false);
    setZeroLoadHint(null);
  }, [flushPendingSetWrite, safeExIdx, safeSetIdx, activeSet?.id]);

  // Clear stale cross-exercise Undo whisper & expired Rest Complete banner on manual switches,
  // while keeping the 6s Undo whisper visible when logSet auto-advanced to the next exercise.
  useEffect(() => {
    if (prevExIdxRef.current !== safeExIdx) {
      prevExIdxRef.current = safeExIdx;
      const isAutoAdvanceDestination =
        lastLoggedSetCursor?.autoAdvancedToExerciseIndex === safeExIdx;
      if (!isAutoAdvanceDestination) {
        setUndoVisible(false);
        clearUndoBanner();
      }
      if (rest.isExpired) {
        rest.dismissRest();
      }
    }
  }, [clearUndoBanner, lastLoggedSetCursor?.autoAdvancedToExerciseIndex, rest, safeExIdx]);

  useEffect(() => {
    const targetProgress = rest.hasTimer
      ? rest.isExpired
        ? 1
        : Math.max(0, Math.min(1, rest.progressFraction))
      : 0;
    vernierProgressSV.value = withTiming(targetProgress, { duration: 220 });
  }, [rest.hasTimer, rest.isExpired, rest.progressFraction, vernierProgressSV]);

  // Sync live lifted mass into VolumetricDepthProvider
  const effectiveWeightKg =
    optimisticWeightDisplay !== null
      ? optimisticWeightDisplay > 0
        ? Math.round(unitToKg(optimisticWeightDisplay, unit) * 100) / 100
        : null
      : (activeSet?.weightKg ?? null);
  const activeWeightKg = effectiveWeightKg ?? 0;
  useEffect(() => {
    motionDepth.setLoadKg(activeWeightKg > 0 ? activeWeightKg : 0);
  }, [activeWeightKg, motionDepth]);

  // Split-Day Precedence Ghost Target & Historical Best e1RM (STRICTLY filtering via isWorkingSet)
  const ghostModel = useMemo(() => {
    if (!activeExercise) {
      return {
        ghostLabel: null as string | null,
        ghostWeightKg: null as number | null,
        ghostReps: null as number | null,
        priorBestE1rmKg: 0,
      };
    }
    const workouts = profile?.workouts ?? [];
    const workingIndex =
      activeExercise.sets
        .slice(0, safeSetIdx + 1)
        .filter((s) => s.setType !== 'warmup').length - 1;

    const resolved = resolveSplitDayGhostTarget({
      workouts,
      exerciseId: activeExercise.exerciseId,
      programDayId: activeSession?.programDayId ?? null,
      baselines: exerciseBaselines,
      customExercises: profile?.customExercises ?? [],
      setIndex: Math.max(0, workingIndex),
    });

    let priorBestE1rmKg = 0;
    for (const w of workouts) {
      for (const ex of w.exercises) {
        if (ex.exerciseId !== activeExercise.exerciseId) continue;
        for (const s of ex.sets) {
          if (!isWorkingSet(s)) continue;
          const e = computeE1RM(s.weightKg, s.reps);
          if (e && e > priorBestE1rmKg) {
            priorBestE1rmKg = e;
          }
        }
      }
    }

    const prefix = resolved.source === 'baseline' ? 'TARGET' : 'LAST';
    const ghostLabel =
      resolved.weightKg !== null && resolved.weightKg > 0 && resolved.reps && resolved.reps > 0
        ? `${prefix}: ${formatLoadWithUnit(resolved.weightKg, unit)} × ${resolved.reps}`
        : resolved.reps && resolved.reps > 0
          ? `${prefix}: ${resolved.reps} reps`
          : null;

    return {
      ghostLabel,
      ghostWeightKg: resolved.weightKg,
      ghostReps: resolved.reps,
      priorBestE1rmKg,
    };
  }, [
    activeExercise,
    activeSession?.programDayId,
    exerciseBaselines,
    profile?.customExercises,
    profile?.workouts,
    safeSetIdx,
    unit,
  ]);

  const isBodyweight = Boolean(activeExercise?.bodyweight || exerciseDef?.bodyweight);
  const weightStep = unit === 'lb' ? weightIncrementLb : weightIncrementKg;
  const maxWeightDisplay = unit === 'lb' ? 1100 : 500;
  const hasExplicitWeight = activeSet !== null && activeSet.weightKg !== null && activeSet.weightKg > 0;
  const storeDisplayWeight = hasExplicitWeight
    ? unit === 'lb'
      ? Math.round(kgToUnit(activeSet.weightKg!, 'lb') * 2) / 2
      : Math.round(activeSet.weightKg! * 4) / 4
    : 0;
  const displayWeight =
    optimisticWeightDisplay !== null ? optimisticWeightDisplay : storeDisplayWeight;
  const repsValue =
    optimisticReps !== null ? optimisticReps : Math.max(1, Math.min(200, activeSet?.reps || 8));

  // Detect live PR pace strictly on working sets
  const currentSetE1rmKg =
    activeSet && activeSet.setType !== 'warmup' && activeWeightKg > 0
      ? computeE1RM(activeWeightKg, repsValue)
      : null;
  const isPRPace = Boolean(
    currentSetE1rmKg &&
      ghostModel.priorBestE1rmKg > 0 &&
      currentSetE1rmKg > ghostModel.priorBestE1rmKg
  );

  const smartFirstWeightDisplay = useMemo(() => {
    if (isBodyweight || !activeExercise) return null;
    const cls = classifyExerciseRig(
      exerciseDef ?? {
        id: activeExercise.exerciseId,
        name: activeExercise.name,
        equipment: activeExercise.equipment,
      }
    );
    if (cls.rigType === 'barbell') {
      if (cls.barVariant === 'ez_bar' || cls.barVariant === 'smith') {
        return unit === 'lb' ? 25 : 10;
      }
      if (cls.barVariant === 'trap_bar') {
        return unit === 'lb' ? 55 : 25;
      }
      return unit === 'lb' ? 45 : 20;
    }
    if (cls.rigType === 'plate_sled') {
      return unit === 'lb' ? 90 : 40;
    }
    return null;
  }, [activeExercise, exerciseDef, isBodyweight, unit]);

  // Refs for worklet-safe weight stepping
  const displayWeightRef = useRef(displayWeight);
  displayWeightRef.current = displayWeight;
  const smartFirstWeightRef = useRef<number | null>(smartFirstWeightDisplay);
  smartFirstWeightRef.current = smartFirstWeightDisplay;
  const safeExIdxRef = useRef(safeExIdx);
  safeExIdxRef.current = safeExIdx;
  const safeSetIdxRef = useRef(safeSetIdx);
  safeSetIdxRef.current = safeSetIdx;
  const restExpiredRef = useRef(rest.isExpired);
  restExpiredRef.current = rest.isExpired;
  const dismissRestRef = useRef(rest.dismissRest);
  dismissRestRef.current = rest.dismissRest;

  const applyWeightDisplay = useCallback(
    (nextDisplay: number, fireCue = true) => {
      const clamped = Math.max(0, Math.min(maxWeightDisplay, nextDisplay));
      const snapped = Math.round(clamped / weightStep) * weightStep;
      const clean = Number(snapped.toFixed(2));
      const prev = displayWeightRef.current;
      const nextKg = clean > 0 ? Math.round(unitToKg(clean, unit) * 100) / 100 : 0;
      displayWeightRef.current = clean;
      setOptimisticWeightDisplay(clean);
      if (restExpiredRef.current) {
        dismissRestRef.current();
      }
      if (fireCue && clean !== prev) {
        knurlVernierPhaseSV.value = withSpring(
          knurlVernierPhaseSV.value + (clean > prev ? -10 : 10),
          SPRING_PRESETS.pressReleaseQuick
        );
        const now = Date.now();
        const isRapidBurst = now - lastNudgeAudioMsRef.current < 110;
        if (!isRapidBurst) {
          lastNudgeAudioMsRef.current = now;
        }
        tactile.scrubDetent(computeMassFactor(nextKg), clean > prev ? 1 : -1, {
          silentAudio: isRapidBurst,
        });
      }
      setZeroLoadHint(null);
      scheduleSetWrite(safeExIdxRef.current, safeSetIdxRef.current, {
        weightKg: clean > 0 ? nextKg : null,
      });
    },
    [knurlVernierPhaseSV, maxWeightDisplay, scheduleSetWrite, unit, weightStep]
  );

  const stepWeightByDetents = useCallback(
    (detents: number) => {
      if (detents === 0) return;
      const current = displayWeightRef.current;
      if (current <= 0 && detents > 0 && smartFirstWeightRef.current !== null) {
        applyWeightDisplay(smartFirstWeightRef.current + (detents - 1) * weightStep, true);
        return;
      }
      applyWeightDisplay(current + detents * weightStep, true);
    },
    [applyWeightDisplay, weightStep]
  );

  const startWeightHold = useCallback(
    (dir: -1 | 1) => {
      stopHoldRepeat();
      stepWeightByDetents(dir);
      holdTimeoutRef.current = setTimeout(() => {
        holdIntervalRef.current = setInterval(() => {
          stepWeightByDetents(dir);
        }, 75);
      }, 320);
    },
    [stepWeightByDetents, stopHoldRepeat]
  );

  const openDirectWeightEdit = useCallback(() => {
    tactile.navTap();
    setWeightDraft(displayWeightRef.current > 0 ? String(displayWeightRef.current) : '');
    setEditingWeight(true);
  }, []);

  const commitDirectWeightEdit = useCallback(() => {
    const cleaned = weightDraft.replace(',', '.').trim();
    if (cleaned.length === 0) {
      applyWeightDisplay(0, false);
      flushPendingSetWrite();
    } else {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed) && parsed >= 0) {
        const clamped = Math.min(maxWeightDisplay, parsed);
        const nextKg = clamped > 0 ? Math.round(unitToKg(clamped, unit) * 100) / 100 : 0;
        tactile.magneticSnap();
        setZeroLoadHint(null);
        setOptimisticWeightDisplay(clamped);
        if (pendingWriteTimerRef.current !== null) {
          clearTimeout(pendingWriteTimerRef.current);
          pendingWriteTimerRef.current = null;
        }
        pendingSetWriteRef.current = null;
        void updateSetValues(safeExIdxRef.current, safeSetIdxRef.current, {
          weightKg: clamped > 0 ? nextKg : null,
        });
      }
    }
    setEditingWeight(false);
  }, [applyWeightDisplay, flushPendingSetWrite, maxWeightDisplay, unit, updateSetValues, weightDraft]);

  const weightScrubGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!editingWeight)
      .activeOffsetX([-6, 6])
      .failOffsetY([-14, 14])
      .onBegin(() => {
        'worklet';
        scrubStartMsSV.value = Date.now();
        scrubTravelSV.value = 0;
        scrubDetentsSV.value = 0;
        scrubAccumPxSV.value = 0;
        scrubLastXSV.value = 0;
      })
      .onUpdate((e) => {
        'worklet';
        const dx = e.translationX - scrubLastXSV.value;
        scrubLastXSV.value = e.translationX;
        scrubTravelSV.value = scrubTravelSV.value + Math.abs(dx);
        scrubAccumPxSV.value = scrubAccumPxSV.value + dx;
        knurlVernierPhaseSV.value = knurlVernierPhaseSV.value + dx * 0.72;
        const detents = Math.trunc(scrubAccumPxSV.value / 14);
        if (detents !== 0) {
          scrubAccumPxSV.value = scrubAccumPxSV.value - detents * 14;
          scrubDetentsSV.value = scrubDetentsSV.value + Math.abs(detents);
          scheduleOnRN(stepWeightByDetents, detents);
        }
      });

    const tap = Gesture.Tap()
      .enabled(!editingWeight)
      .maxDuration(260)
      .maxDistance(10)
      .onEnd((_e, success) => {
        'worklet';
        if (success) {
          scheduleOnRN(openDirectWeightEdit);
        }
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    editingWeight,
    knurlVernierPhaseSV,
    openDirectWeightEdit,
    scrubAccumPxSV,
    scrubDetentsSV,
    scrubLastXSV,
    scrubStartMsSV,
    scrubTravelSV,
    stepWeightByDetents,
  ]);

  const ctaShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ctaShakeX.value }],
  }));

  const vernierFillStyle = useAnimatedStyle(() => {
    const p = vernierProgressSV.value;
    const w = vernierTrackWidthSV.value;
    return {
      transform: [
        { translateX: -((1 - p) * w) / 2 },
        { scaleX: Math.max(0.0001, p) },
      ],
    };
  });

  // Infinite cyclic GPU translation (mod 50dp = 5 ticks × 10dp pitch) for machined knurled vernier strip
  const knurlVernierStripStyle = useAnimatedStyle(() => {
    const wrapped = ((knurlVernierPhaseSV.value % 50) + 50) % 50 - 25;
    return {
      transform: [{ translateX: wrapped }],
    };
  });

  const triggerZeroLoadRejection = useCallback(() => {
    tactile.validationReject();
    const message = 'Enter a weight greater than 0 to log this set';
    setZeroLoadHint(message);
    AccessibilityInfo.announceForAccessibility(message);
    if (zeroHintTimeoutRef.current !== null) clearTimeout(zeroHintTimeoutRef.current);
    zeroHintTimeoutRef.current = setTimeout(() => {
      setZeroLoadHint(null);
    }, 2200);
    ctaShakeX.value = withSequence(
      withTiming(-5, { duration: 48 }),
      withTiming(5, { duration: 54 }),
      withTiming(-4, { duration: 52 }),
      withTiming(4, { duration: 48 }),
      withSpring(0, SPRING_PRESETS.recoil)
    );
  }, [ctaShakeX]);

  // Post-Workout Summary Screen takes over cleanly once saved
  if (!activeSession && lastCompletedSummary) {
    return (
      <PostWorkoutSummaryView
        summary={lastCompletedSummary}
        onSharePoster={() =>
          openPhase5Sheet({
            id: 'poster_studio',
            target: { scope: 'day', workout: lastCompletedSummary.workout },
          })
        }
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
            paddingTop: Math.max(insets.top, 14),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <WorkoutWakeLock />
        <View style={[styles.whisperHeader, { borderBottomColor: palette.hairline }]}>
          <TactilePressable
            onPress={() => {
              tactile.navTap();
              minimizeWorkout();
            }}
            hitSlop={10}
            pressedScale={0.92}
            contentStyle={styles.headerIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Minimize workout"
          >
            <ChevronDown size={20} strokeWidth={2.2} color={palette.textPrimary} />
          </TactilePressable>
          <View style={styles.headerCenter}>
            <Text numberOfLines={1} style={[styles.headerExerciseTitle, { color: palette.textPrimary }]}>
              {activeSession.name}
            </Text>
          </View>
          <View style={styles.headerRightCluster}>
            <ActiveElapsedClock />
            <TactilePressable
              onPress={() => {
                tactile.navTap();
                openPhase5Sheet({ id: 'finish_workout' });
              }}
              hitSlop={8}
              pressedScale={0.95}
              accessibilityRole="button"
              accessibilityLabel="Finish workout"
              contentStyle={[
                styles.finishQuietPill,
                { borderColor: palette.borderStrong, backgroundColor: palette.surface },
              ]}
            >
              <Text style={[styles.finishQuietText, { color: palette.textPrimary }]}>Finish</Text>
            </TactilePressable>
          </View>
        </View>

        <View style={styles.emptySessionCenter}>
          <Text style={[styles.emptySessionTitle, { color: palette.textPrimary }]}>
            Ready to build this session
          </Text>
          <Text style={[styles.emptySessionSub, { color: palette.textMuted }]}>
            Add your first exercise to unlock live plate telemetry and one-thumb logging.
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

  const isWarmup = activeSet.setType === 'warmup';
  const currentRir: number | null = activeSet.effortSelected
    ? (activeSet.rir ?? null)
    : null;

  const allSetsDoneInCurrentExercise = activeExercise.sets.every((s) => s.isCompleted);
  const nextIncompleteExerciseIdx = activeSession.exercises.findIndex(
    (ex, idx) => idx !== safeExIdx && ex.sets.some((s) => !s.isCompleted)
  );
  const nextIncompleteExercise =
    nextIncompleteExerciseIdx >= 0
      ? activeSession.exercises[nextIncompleteExerciseIdx] ?? null
      : null;
  const allSetsDoneInWorkout = activeSession.exercises.every((ex) =>
    ex.sets.every((s) => s.isCompleted)
  );
  const hasLoggedAnySetInSession = activeSession.exercises.some((ex) =>
    ex.sets.some((s) => s.isCompleted)
  );

  const handleRepsStep = (delta: number) => {
    const next = Math.max(1, Math.min(200, repsValue + delta));
    if (next === repsValue) return;
    if (rest.isExpired) rest.dismissRest();
    setOptimisticReps(next);
    const now = Date.now();
    const isRapidBurst = now - lastNudgeAudioMsRef.current < 110;
    if (!isRapidBurst) {
      lastNudgeAudioMsRef.current = now;
    }
    tactile.scrubDetent(0.4, delta >= 0 ? 1 : -1, { silentAudio: isRapidBurst });
    scheduleSetWrite(safeExIdx, safeSetIdx, { reps: next });
  };

  const handleCommitRepsEdit = () => {
    const parsed = Number.parseInt(repsDraft.replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.max(1, Math.min(200, parsed));
      tactile.magneticSnap();
      setOptimisticReps(clamped);
      void updateSetValues(safeExIdx, safeSetIdx, { reps: clamped });
    }
    setEditingReps(false);
  };

  const handleRirSelect = (val: number | null) => {
    tactile.navTap();
    void updateSetValues(safeExIdx, safeSetIdx, { rir: val });
  };

  const handleToggleWarmup = () => {
    tactile.navTap();
    void updateSetType(safeExIdx, safeSetIdx, isWarmup ? 'working' : 'warmup');
  };

  const handleApplyGhostTarget = () => {
    if (ghostModel.ghostWeightKg === null && ghostModel.ghostReps === null) return;
    if (pendingWriteTimerRef.current !== null) {
      clearTimeout(pendingWriteTimerRef.current);
      pendingWriteTimerRef.current = null;
    }
    pendingSetWriteRef.current = null;
    const patch: { weightKg?: number | null; reps?: number } = {};
    if (ghostModel.ghostWeightKg !== null && ghostModel.ghostWeightKg > 0) {
      const displayVal =
        unit === 'lb'
          ? Math.round(kgToUnit(ghostModel.ghostWeightKg, 'lb') * 2) / 2
          : Math.round(ghostModel.ghostWeightKg * 4) / 4;
      setOptimisticWeightDisplay(displayVal);
      patch.weightKg = ghostModel.ghostWeightKg;
    }
    if (ghostModel.ghostReps !== null && ghostModel.ghostReps > 0) {
      const clampedReps = Math.max(1, Math.min(200, Math.round(ghostModel.ghostReps)));
      setOptimisticReps(clampedReps);
      patch.reps = clampedReps;
    }
    setZeroLoadHint(null);
    tactile.magneticSnap();
    void updateSetValues(safeExIdx, safeSetIdx, patch);
  };

  const warmupReferenceKg =
    activeWeightKg > 0
      ? activeWeightKg
      : ghostModel.ghostWeightKg !== null && ghostModel.ghostWeightKg > 0
        ? ghostModel.ghostWeightKg
        : null;
  const hasLoggedAnyInExercise = activeExercise.sets.some((s) => s.isCompleted);
  const canShowInlineWarmupChip =
    !isWarmup &&
    !hasLoggedAnyInExercise &&
    isWarmupRampEligible(activeExercise, warmupReferenceKg);

  const handleQuickInsertWarmup = () => {
    if (warmupReferenceKg === null) return;
    tactile.magneticSnap();
    void insertWarmupRamp(safeExIdx, warmupReferenceKg);
  };

  const handleCommitSetupPin = () => {
    setEditingPin(false);
    Keyboard.dismiss();
    void saveExerciseSetupPin(activeExercise.exerciseId, pinDraft.trim());
  };

  const handleCommitNote = () => {
    Keyboard.dismiss();
    void saveExerciseStickyNote(activeExercise.exerciseId, noteDraft.trim());
  };

  const handleLogCurrentSet = async () => {
    if (loggingRef.current) return;

    // Reject empty 0 load on weighted exercises with ±5dp shake + inline hint + a11y announce
    if (!isBodyweight && (effectiveWeightKg === null || effectiveWeightKg <= 0)) {
      triggerZeroLoadRejection();
      return;
    }

    if (pendingWriteTimerRef.current !== null) {
      clearTimeout(pendingWriteTimerRef.current);
      pendingWriteTimerRef.current = null;
    }
    pendingSetWriteRef.current = null;

    loggingRef.current = true;
    Keyboard.dismiss();
    setZeroLoadHint(null);

    try {
      const wasCompleted = activeSet.isCompleted;
      const massFactor = computeMassFactor(activeWeightKg);

      await logSet({
        exerciseIndex: safeExIdx,
        setIndex: safeSetIdx,
        weightKg: isBodyweight ? (effectiveWeightKg ?? 0) : effectiveWeightKg,
        reps: repsValue,
        rir: currentRir,
        setType: activeSet.setType,
        nowMs: Date.now(),
        autoStartRest: !wasCompleted,
      });
      setOptimisticWeightDisplay(null);
      setOptimisticReps(null);

      // Synchronized sensory peak: DepthCard compression + VolumetricDepth bloom + Tactile latch
      cardPress.value = withSequence(
        withSpring(1, SPRING_PRESETS.pressDown),
        withSpring(0, SPRING_PRESETS.pressReleaseHeavy)
      );
      motionDepth.triggerBloom(0.5, 0.78, isPRPace ? 1.25 : 0.95);
      tactile.setLatch(massFactor, isPRPace);
      setLogPulseKey((k) => k + 1);

      // 6-second calm Undo whisper pill (floating above pinned Queue dock — zero card jump)
      if (undoTimeoutRef.current !== null) clearTimeout(undoTimeoutRef.current);
      setUndoVisible(true);
      undoTimeoutRef.current = setTimeout(() => {
        setUndoVisible(false);
      }, 6000);
    } finally {
      loggingRef.current = false;
    }
  };

  const openPocketGuard = () => {
    tactile.magneticSnap();
    setPocketGuardLocked(true);
    setPocketGuardOpen(true);
  };

  const closePocketGuard = () => {
    setPocketGuardLocked(false);
    setPocketGuardOpen(false);
  };

  const vernierBarColor = rest.isExpired
    ? palette.accentBright
    : rest.isPreWarning
      ? palette.copper
      : palette.accentBright;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <WorkoutWakeLock />

      {/* ═══════════════════════════════════════════════════════════════════
          ZONE 1 — WHISPER HEADER (~40dp compact chrome + full-width exercise title)
         ═══════════════════════════════════════════════════════════════════ */}
      <View
        style={[
          styles.whisperHeader,
          {
            paddingTop: Math.max(insets.top, 10) + 4,
            borderBottomColor: palette.hairline,
          },
        ]}
      >
        <TactilePressable
          onPress={() => {
            tactile.navTap();
            minimizeWorkout();
          }}
          hitSlop={10}
          pressedScale={0.92}
          accessibilityRole="button"
          accessibilityLabel="Minimize workout"
          contentStyle={styles.headerIconBtn}
        >
          <ChevronDown size={20} strokeWidth={2.2} color={palette.textPrimary} />
        </TactilePressable>

        {/* Compact center session index & live 1 Hz clock */}
        <View style={styles.headerMetaCenter}>
          <Text
            numberOfLines={1}
            style={[styles.headerExerciseSub, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}
          >
            EX {safeExIdx + 1}/{activeSession.exercises.length}
          </Text>
          <View style={[styles.headerMetaDot, { backgroundColor: palette.borderStrong }]} />
          <ActiveElapsedClock />
        </View>

        {/* flexShrink: 0 so Lock and Finish NEVER clip on 320dp screens */}
        <View style={styles.headerRightCluster}>
          <TactilePressable
            onPress={openPocketGuard}
            hitSlop={8}
            pressedScale={0.92}
            accessibilityRole="button"
            accessibilityLabel="Lock screen with Pocket Guard"
            contentStyle={[
              styles.headerLockBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Lock size={14} strokeWidth={2} color={palette.textSecondary} />
          </TactilePressable>

          <TactilePressable
            onPress={() => {
              tactile.navTap();
              openPhase5Sheet({ id: 'finish_workout' });
            }}
            hitSlop={8}
            pressedScale={0.95}
            accessibilityRole="button"
            accessibilityLabel="Finish workout"
            contentStyle={[
              styles.finishQuietPill,
              { backgroundColor: palette.surface, borderColor: palette.borderStrong },
            ]}
          >
            <Text style={[styles.finishQuietText, { color: palette.textPrimary }]}>
              Finish
            </Text>
          </TactilePressable>
        </View>
      </View>

      {/* Main Scrollable Canvas: Full-Width Exercise Title + Frameless Rig + DepthCard Cockpit */}
      <ScrollView
        style={styles.flexOne}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.bodyScrollContent,
          { paddingBottom: 24 },
        ]}
      >
        {/* Full-Width Untruncated Exercise Title Row (Tap to Swap) */}
        <TactilePressable
          onPress={() => {
            tactile.navTap();
            openPhase5Sheet({ id: 'workout_swap', exerciseIndex: safeExIdx });
          }}
          hitSlop={6}
          pressedScale={0.985}
          accessibilityRole="button"
          accessibilityLabel={`${activeExercise.name}. Tap to swap exercise`}
          contentStyle={styles.exerciseTitleRow}
        >
          <Text
            numberOfLines={2}
            style={[styles.exerciseHeroTitle, { color: palette.textPrimary }]}
          >
            {activeExercise.name}
          </Text>
          <ChevronDown size={16} strokeWidth={2.2} color={palette.textMuted} />
        </TactilePressable>

        {/* ═══════════════════════════════════════════════════════════════════
            ZONE 2 — FRAMELESS 2.5D COUPLED-PHYSICS EQUIPMENT RIG (~28%)
           ═══════════════════════════════════════════════════════════════════ */}
        <View style={styles.rigZone}>
          <WidgetErrorBoundary title="Equipment Rig Paused">
            <KineticEquipmentRig
              frameless
              muteSensory
              exercise={exerciseDef ?? undefined}
              weightDisplay={displayWeight}
              unit={unit}
              logPulseKey={logPulseKey}
            />
          </WidgetErrorBoundary>
        </View>

        {/* ═══════════════════════════════════════════════════════════════════
            ZONE 3 — ONE-THUMB PRECISION COCKPIT (`DepthCard` ~60%)
           ═══════════════════════════════════════════════════════════════════ */}
        <DepthCard
          tiltEnabled
          pressDepth={cardPress}
          depthMultiplier={0.9}
          radius={22}
          padding={0}
        >
          {/* 2dp Top Vernier Rest Hairline (Strict GPU scaleX — zero layout reflow) */}
          {rest.hasTimer ? (
            <View
              onLayout={(e) => {
                vernierTrackWidthSV.value = Math.max(1, e.nativeEvent.layout.width);
              }}
              style={[styles.vernierTrack, { backgroundColor: palette.hairline }]}
            >
              <Animated.View
                style={[
                  styles.vernierFill,
                  { backgroundColor: vernierBarColor },
                  vernierFillStyle,
                ]}
              />
            </View>
          ) : null}

          <View style={styles.cockpitInner}>
            {/* Inline Rest Timer Pill Strip (appears ONLY when rest timer is active/expired) */}
            {rest.hasTimer ? (
              <Animated.View
                entering={FadeIn.duration(160)}
                exiting={FadeOut.duration(120)}
                style={[
                  styles.inlineRestBar,
                  {
                    backgroundColor: rest.isExpired
                      ? palette.accentSoft
                      : rest.isPreWarning
                        ? palette.copperSoft
                        : palette.well,
                    borderColor: rest.isExpired
                      ? palette.accentBorder
                      : rest.isPreWarning
                        ? palette.copper
                        : palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.inlineRestText,
                    TABULAR_NUMS_STYLE,
                    {
                      color: rest.isExpired
                        ? palette.accentBright
                        : rest.isPreWarning
                          ? palette.copperText
                          : palette.textPrimary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {rest.isExpired ? 'Rest Complete' : `Rest ${formatRest(rest.remainingSeconds)}`}
                </Text>

                <View style={styles.inlineRestBtns}>
                  {!rest.isExpired ? (
                    <>
                      <TactilePressable
                        onPress={() => rest.adjustRest(-15)}
                        hitSlop={8}
                        pressedScale={0.93}
                        accessibilityRole="button"
                        accessibilityLabel="Subtract 15 seconds rest"
                        contentStyle={[styles.restStepBtn, { borderColor: palette.border }]}
                      >
                        <Text style={[styles.restStepText, TABULAR_NUMS_STYLE, { color: palette.textSecondary }]}>
                          −15s
                        </Text>
                      </TactilePressable>
                      <TactilePressable
                        onPress={() => rest.adjustRest(30)}
                        hitSlop={8}
                        pressedScale={0.93}
                        accessibilityRole="button"
                        accessibilityLabel="Add 30 seconds rest"
                        contentStyle={[styles.restStepBtn, { borderColor: palette.border }]}
                      >
                        <Text style={[styles.restStepText, TABULAR_NUMS_STYLE, { color: palette.textSecondary }]}>
                          +30s
                        </Text>
                      </TactilePressable>
                    </>
                  ) : null}
                  <TactilePressable
                    onPress={rest.dismissRest}
                    hitSlop={10}
                    pressedScale={0.9}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss rest timer"
                    contentStyle={styles.restDismissBtn}
                  >
                    <X size={14} strokeWidth={2.2} color={palette.textMuted} />
                  </TactilePressable>
                </View>
              </Animated.View>
            ) : null}

            {/* Set Chips + Warm-up (W) Toggle + Options */}
            <View style={styles.setHeaderRow}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.setChipsRow}
                style={styles.flexOne}
              >
                {activeExercise.sets.map((s, idx) => {
                  const isSelected = idx === safeSetIdx;
                  const isDone = s.isCompleted;
                  const prefix = s.setType === 'warmup' ? 'W' : 'S';
                  return (
                    <TactilePressable
                      key={s.id}
                      onPress={() => {
                        tactile.navTap();
                        setActiveFocusCursor(safeExIdx, idx);
                      }}
                      hitSlop={4}
                      pressedScale={0.94}
                      accessibilityRole="radio"
                      accessibilityLabel={`${s.setType === 'warmup' ? 'Warm-up' : 'Set'} ${idx + 1}${isDone ? ', completed' : ''}`}
                      accessibilityState={{ selected: isSelected, checked: isSelected }}
                      contentStyle={[
                        styles.setChip,
                        {
                          backgroundColor: isDone
                            ? palette.accentSoft
                            : isSelected
                              ? palette.elevated
                              : palette.well,
                          borderColor: isSelected
                            ? palette.accentBright
                            : isDone
                              ? palette.accent
                              : palette.border,
                        },
                      ]}
                    >
                      {isDone ? (
                        <Check size={11} strokeWidth={2.6} color={palette.accentBright} />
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
                    </TactilePressable>
                  );
                })}

                <TactilePressable
                  onPress={() => {
                    tactile.navTap();
                    void addSetToExercise(safeExIdx);
                  }}
                  hitSlop={6}
                  pressedScale={0.94}
                  accessibilityRole="button"
                  accessibilityLabel="Add set"
                  contentStyle={[
                    styles.setChip,
                    { backgroundColor: palette.well, borderColor: palette.border },
                  ]}
                >
                  <Plus size={12} strokeWidth={2.2} color={palette.textSecondary} />
                  <Text style={[styles.setChipText, { color: palette.textSecondary }]}>Set</Text>
                </TactilePressable>
              </ScrollView>

              {/* Warm-up (W) Tag Toggle + Exercise Options */}
              <View style={styles.setRightActions}>
                <TactilePressable
                  onPress={handleToggleWarmup}
                  hitSlop={8}
                  pressedScale={0.93}
                  accessibilityRole="checkbox"
                  accessibilityLabel="Mark set as warm-up"
                  accessibilityState={{ checked: isWarmup, selected: isWarmup }}
                  contentStyle={[
                    styles.warmupTagBtn,
                    {
                      backgroundColor: isWarmup ? palette.warningSoft : palette.well,
                      borderColor: isWarmup ? palette.warning : palette.border,
                    },
                  ]}
                >
                  <Flame
                    size={12}
                    strokeWidth={2.2}
                    color={isWarmup ? palette.warningText : palette.textMuted}
                  />
                  <Text
                    style={[
                      styles.warmupTagText,
                      { color: isWarmup ? palette.warningText : palette.textMuted },
                    ]}
                  >
                    W
                  </Text>
                </TactilePressable>

                <TactilePressable
                  onPress={() => {
                    tactile.navTap();
                    openPhase5Sheet({
                      id: 'workout_lift_options',
                      exerciseIndex: safeExIdx,
                      setIndex: safeSetIdx,
                    });
                  }}
                  hitSlop={8}
                  pressedScale={0.93}
                  accessibilityRole="button"
                  accessibilityLabel="Exercise options"
                  contentStyle={[
                    styles.moreOptionsBtn,
                    { backgroundColor: palette.well, borderColor: palette.border },
                  ]}
                >
                  <MoreHorizontal size={15} strokeWidth={2} color={palette.textSecondary} />
                </TactilePressable>
              </View>
            </View>

            {/* Ghost Target (1-Tap Immediate Load) & PR Pace + Gated Quiet Warm-Up Chip */}
            <View style={styles.contextStrip}>
              <View style={styles.ghostRow}>
                {isPRPace ? (
                  <View
                    style={[
                      styles.prPaceBadge,
                      { backgroundColor: palette.copperSoft, borderColor: palette.copper },
                    ]}
                  >
                    <View style={[styles.prSmallDot, { backgroundColor: palette.copper }]} />
                    <Text style={[styles.prPaceText, { color: palette.copperText }]}>
                      PR PACE
                    </Text>
                  </View>
                ) : isWarmup ? (
                  <Text style={[styles.ghostText, { color: palette.warningText }]}>
                    WARM-UP SET · EXCLUDED FROM PRS & VOLUME
                  </Text>
                ) : ghostModel.ghostLabel ? (
                  <TactilePressable
                    onPress={handleApplyGhostTarget}
                    hitSlop={6}
                    pressedScale={0.96}
                    accessibilityRole="button"
                    accessibilityLabel={`${ghostModel.ghostLabel}. Tap to load weight and reps`}
                    contentStyle={[
                      styles.ghostTapChip,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Text
                      style={[
                        styles.ghostText,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {ghostModel.ghostLabel}
                    </Text>
                  </TactilePressable>
                ) : (
                  <Text style={[styles.ghostText, { color: palette.textMuted }]}>
                    FIRST LOGGED BASELINE
                  </Text>
                )}

                {canShowInlineWarmupChip ? (
                  <TactilePressable
                    onPress={handleQuickInsertWarmup}
                    hitSlop={6}
                    pressedScale={0.95}
                    accessibilityRole="button"
                    accessibilityLabel="Insert 3-step warm-up ramp"
                    contentStyle={[
                      styles.inlineWarmupChip,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Flame size={11} strokeWidth={2.1} color={palette.textMuted} />
                    <Text style={[styles.inlineWarmupText, { color: palette.textSecondary }]}>
                      Warm-up
                    </Text>
                  </TactilePressable>
                ) : null}
              </View>

              {editingPin ? (
                <View style={styles.pinEditRow}>
                  <Pin size={12} strokeWidth={2} color={palette.accentBright} />
                  <TextInput
                    autoFocus
                    value={pinDraft}
                    onChangeText={setPinDraft}
                    onBlur={handleCommitSetupPin}
                    onSubmitEditing={handleCommitSetupPin}
                    placeholder="Seat height, cable notch, grip width..."
                    placeholderTextColor={palette.textMuted}
                    returnKeyType="done"
                    maxLength={72}
                    accessibilityLabel="Setup pin note"
                    style={[
                      styles.pinInput,
                      { color: palette.textPrimary, borderBottomColor: palette.accent },
                    ]}
                  />
                </View>
              ) : savedPin ? (
                <Pressable
                  onPress={() => {
                    tactile.navTap();
                    setEditingPin(true);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Setup pin: ${savedPin}`}
                  style={styles.pinDisplayRow}
                >
                  <Pin size={12} strokeWidth={2} color={palette.accentBright} />
                  <Text
                    numberOfLines={1}
                    style={[styles.pinDisplayText, { color: palette.textSecondary }]}
                  >
                    {savedPin}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* 3-Way Hero Weight Input (`48×48` ± buttons, horizontal drag-scrub + knurled vernier, tap-to-type) */}
            <View style={[styles.weightHeroWell, { backgroundColor: palette.well, borderColor: palette.border }]}>
              <TactilePressable
                onPressIn={() => startWeightHold(-1)}
                onPressOut={stopHoldRepeat}
                pressedScale={0.91}
                accessibilityRole="button"
                accessibilityLabel={`Decrease load by ${weightStep} ${unit}`}
                contentStyle={[
                  styles.heroStepBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.borderStrong,
                  },
                ]}
              >
                <Minus size={20} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>

              <GestureDetector gesture={weightScrubGesture}>
                <View
                  style={styles.heroWeightCenter}
                  accessible={!editingWeight}
                  accessibilityRole={editingWeight ? undefined : 'adjustable'}
                  accessibilityLabel={
                    editingWeight
                      ? undefined
                      : isBodyweight
                        ? `Added load: ${displayWeight > 0 ? `${displayWeight} ${unit}` : 'Bodyweight'}`
                        : `Load: ${displayWeight > 0 ? `${displayWeight} ${unit}` : 'not set'}`
                  }
                  accessibilityHint={editingWeight ? undefined : 'Tap to type load, or drag left and right to adjust'}
                  accessibilityActions={
                    editingWeight ? undefined : [{ name: 'increment' }, { name: 'decrement' }]
                  }
                  onAccessibilityAction={
                    editingWeight
                      ? undefined
                      : (ev) => {
                          if (ev.nativeEvent.actionName === 'increment') stepWeightByDetents(1);
                          if (ev.nativeEvent.actionName === 'decrement') stepWeightByDetents(-1);
                        }
                  }
                >
                  {editingWeight ? (
                    <TextInput
                      autoFocus
                      keyboardType="decimal-pad"
                      returnKeyType="done"
                      selectTextOnFocus
                      value={weightDraft}
                      onChangeText={setWeightDraft}
                      onBlur={commitDirectWeightEdit}
                      onSubmitEditing={commitDirectWeightEdit}
                      accessibilityLabel={`Type load in ${unit}`}
                      style={[
                        styles.heroWeightInput,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    />
                  ) : (
                    <>
                      <View style={styles.heroValueRow}>
                        {displayWeight > 0 ? (
                          <OdometerNumber
                            value={displayWeight}
                            decimals={
                              unit === 'lb' || displayWeight % 1 === 0
                                ? 0
                                : Math.abs((displayWeight * 10) % 1) > 0.01
                                  ? 2
                                  : 1
                            }
                            suffix={unit}
                            fontSize={36}
                            lineHeight={40}
                            color={palette.textPrimary}
                            textStyle={styles.heroWeightOdometerText}
                          />
                        ) : (
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.75}
                            style={[
                              styles.heroWeightNum,
                              TABULAR_NUMS_STYLE,
                              {
                                color: isBodyweight ? palette.textPrimary : palette.textMuted,
                              },
                            ]}
                          >
                            {isBodyweight ? 'BW' : '—'}
                          </Text>
                        )}
                      </View>

                      {/* Machined Knurled Vernier Scrub Strip (pure GPU translateX) */}
                      <View style={styles.knurlVernierViewport} pointerEvents="none">
                        <Animated.View style={[styles.knurlVernierTicksRow, knurlVernierStripStyle]}>
                          {Array.from({ length: 25 }, (_, i) => {
                            const isMajor = i % 5 === 0;
                            return (
                              <View
                                key={i}
                                style={[
                                  styles.knurlVernierTick,
                                  {
                                    height: isMajor ? 8 : 4,
                                    backgroundColor: isMajor ? palette.textMuted : palette.borderStrong,
                                    opacity: isMajor ? 0.55 : 0.35,
                                  },
                                ]}
                              />
                            );
                          })}
                        </Animated.View>
                        <View
                          style={[
                            styles.knurlVernierReticle,
                            { backgroundColor: isPRPace ? palette.copper : palette.accentBright },
                          ]}
                        />
                      </View>

                      {!hasLoggedAnySetInSession ? (
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.82}
                          style={[styles.heroWeightSub, { color: palette.textMuted }]}
                        >
                          {isBodyweight ? 'DRAG OR TAP TO ADD LOAD' : 'DRAG TO SCRUB · TAP TO TYPE'}
                        </Text>
                      ) : null}
                    </>
                  )}
                </View>
              </GestureDetector>

              <TactilePressable
                onPressIn={() => startWeightHold(1)}
                onPressOut={stopHoldRepeat}
                pressedScale={0.91}
                accessibilityRole="button"
                accessibilityLabel={`Increase load by ${weightStep} ${unit}`}
                contentStyle={[
                  styles.heroStepBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.borderStrong,
                  },
                ]}
              >
                <Plus size={20} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>
            </View>

            {/* Hairline-Divided Reps & Honest RIR (`— · 0 · 1 · 2 · 3`) Row */}
            <View style={[styles.repsRirRow, { borderTopColor: palette.hairline, borderBottomColor: palette.hairline }]}>
              {/* Reps Inline Stepper */}
              <View style={styles.repsCol}>
                <Text style={[styles.microEyebrow, { color: palette.textMuted }]}>REPS</Text>
                <View style={styles.repsStepper}>
                  <TactilePressable
                    onPress={() => handleRepsStep(-1)}
                    hitSlop={8}
                    pressedScale={0.92}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease reps"
                    contentStyle={[
                      styles.miniStepBtn,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Minus size={14} strokeWidth={2.2} color={palette.textPrimary} />
                  </TactilePressable>

                  {editingReps ? (
                    <TextInput
                      autoFocus
                      keyboardType="number-pad"
                      returnKeyType="done"
                      selectTextOnFocus
                      value={repsDraft}
                      onChangeText={setRepsDraft}
                      onBlur={handleCommitRepsEdit}
                      onSubmitEditing={handleCommitRepsEdit}
                      accessibilityLabel="Type reps"
                      style={[styles.repsInput, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                    />
                  ) : (
                    <TactilePressable
                      onPress={() => {
                        tactile.navTap();
                        setRepsDraft(String(repsValue));
                        setEditingReps(true);
                      }}
                      hitSlop={8}
                      pressedScale={0.94}
                      accessibilityRole="button"
                      accessibilityLabel={`${repsValue} reps. Tap to type`}
                      contentStyle={styles.repsReadoutBtn}
                    >
                      <OdometerNumber
                        value={repsValue}
                        decimals={0}
                        fontSize={19}
                        lineHeight={24}
                        color={palette.textPrimary}
                        textStyle={styles.repsOdometerText}
                      />
                    </TactilePressable>
                  )}

                  <TactilePressable
                    onPress={() => handleRepsStep(1)}
                    hitSlop={8}
                    pressedScale={0.92}
                    accessibilityRole="button"
                    accessibilityLabel="Increase reps"
                    contentStyle={[
                      styles.miniStepBtn,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Plus size={14} strokeWidth={2.2} color={palette.textPrimary} />
                  </TactilePressable>
                </View>
              </View>

              <View style={[styles.verticalHairline, { backgroundColor: palette.hairline }]} />

              {/* Honest RIR Row (`— · 0 · 1 · 2 · 3`, defaults to `—`) */}
              <View style={styles.rirCol}>
                <Text style={[styles.microEyebrow, { color: palette.textMuted }]}>RIR</Text>
                <View style={styles.rirChipsRow} accessibilityRole="radiogroup" accessibilityLabel="Reps in reserve">
                  {RIR_CHOICES.map((opt) => {
                    const active = currentRir === opt.value;
                    return (
                      <TactilePressable
                        key={opt.label}
                        onPress={() => handleRirSelect(opt.value)}
                        hitSlop={4}
                        pressedScale={0.92}
                        accessibilityRole="radio"
                        accessibilityLabel={opt.value === null ? 'No RIR' : `${opt.value} reps in reserve`}
                        accessibilityState={{ selected: active, checked: active }}
                        contentStyle={[
                          styles.rirChip,
                          {
                            backgroundColor: active ? palette.accentSoft : palette.well,
                            borderColor: active ? palette.accentBorder : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.rirChipText,
                            TABULAR_NUMS_STYLE,
                            { color: active ? palette.accentBright : palette.textSecondary },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TactilePressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* Quiet Combined `Pin setup · Add note` Row (expands cleanly when populated or active) */}
            <View style={styles.noteRowWrap}>
              {!savedPin && !savedNote && !editingPin && !noteOpen ? (
                <View style={styles.combinedQuietLinksRow}>
                  <Pressable
                    onPress={() => {
                      tactile.navTap();
                      setEditingPin(true);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Pin setup"
                    style={styles.quietLinkItem}
                  >
                    <Pin size={11.5} strokeWidth={2} color={palette.textMuted} />
                    <Text style={[styles.quietLinkText, { color: palette.textMuted }]}>
                      Pin setup
                    </Text>
                  </Pressable>
                  <Text style={[styles.quietLinkDot, { color: palette.textMuted }]}>·</Text>
                  <Pressable
                    onPress={() => {
                      tactile.navTap();
                      setNoteOpen(true);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Add set note"
                    style={styles.quietLinkItem}
                  >
                    <StickyNote size={11.5} strokeWidth={2} color={palette.textMuted} />
                    <Text style={[styles.quietLinkText, { color: palette.textMuted }]}>
                      Add note
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.populatedLinksRow}>
                  {!savedPin && !editingPin ? (
                    <Pressable
                      onPress={() => {
                        tactile.navTap();
                        setEditingPin(true);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Pin setup"
                      style={styles.quietLinkItem}
                    >
                      <Pin size={11.5} strokeWidth={2} color={palette.textMuted} />
                      <Text style={[styles.quietLinkText, { color: palette.textMuted }]}>
                        Pin setup
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => {
                      tactile.navTap();
                      setNoteOpen((v) => !v);
                    }}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={savedNote ? `Exercise note: ${savedNote}` : 'Add exercise note'}
                    style={styles.noteToggleBtn}
                  >
                    <StickyNote
                      size={12}
                      strokeWidth={2}
                      color={savedNote ? palette.accentBright : palette.textMuted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.noteToggleText,
                        { color: savedNote ? palette.textSecondary : palette.textMuted },
                      ]}
                    >
                      {savedNote ? savedNote : 'Add note'}
                    </Text>
                  </Pressable>
                </View>
              )}

              {noteOpen ? (
                <TextInput
                  autoFocus
                  value={noteDraft}
                  onChangeText={setNoteDraft}
                  onBlur={handleCommitNote}
                  onSubmitEditing={handleCommitNote}
                  placeholder="Cue, tempo, pain check, or grip reminder…"
                  placeholderTextColor={palette.textMuted}
                  returnKeyType="done"
                  accessibilityLabel="Set note"
                  style={[
                    styles.noteInput,
                    {
                      color: palette.textPrimary,
                      backgroundColor: palette.well,
                      borderColor: palette.border,
                    },
                  ]}
                />
              ) : null}
            </View>

            {/* Inline 2s Zero-Load Rejection Hint */}
            {zeroLoadHint ? (
              <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)}>
                <Text
                  accessibilityRole="alert"
                  style={[styles.zeroLoadHintText, { color: palette.dangerText }]}
                >
                  {zeroLoadHint}
                </Text>
              </Animated.View>
            ) : null}

            {/* Synchronized Tap-or-Slide Commit Bar (`SlideToLogBar`) */}
            <Animated.View style={ctaShakeStyle}>
              <SlideToLogBar
                label={
                  activeSet.isCompleted
                    ? `Update Set ${safeSetIdx + 1}`
                    : isPRPace
                      ? `Log PR Set ${safeSetIdx + 1}`
                      : `Log Set ${safeSetIdx + 1}`
                }
                sublabel={activeSet.isCompleted ? 'TAP TO SAVE CHANGES' : 'TAP OR SLIDE RIGHT'}
                isPR={isPRPace}
                isCompleted={activeSet.isCompleted}
                onCommit={() => void handleLogCurrentSet()}
              />
            </Animated.View>
          </View>
        </DepthCard>

        {/* Stationary Next-Exercise Bar (Zero 3.2s Auto-Next Yank — UX-016) */}
        {allSetsDoneInCurrentExercise && nextIncompleteExercise ? (
          <TactilePressable
            onPress={() => {
              tactile.magneticSnap();
              setUndoVisible(false);
              clearUndoBanner();
              if (rest.isExpired) rest.dismissRest();
              const firstUnlogged = nextIncompleteExercise.sets.findIndex((s) => !s.isCompleted);
              setActiveFocusCursor(
                nextIncompleteExerciseIdx,
                firstUnlogged >= 0 ? firstUnlogged : 0
              );
            }}
            pressedScale={0.98}
            accessibilityRole="button"
            accessibilityLabel={`Move to next exercise: ${nextIncompleteExercise.name}`}
            contentStyle={[
              styles.nextExBar,
              {
                backgroundColor: rest.isExpired ? palette.copperSoft : palette.surface,
                borderColor: rest.isExpired ? palette.copper : palette.borderStrong,
              },
            ]}
          >
            <View style={styles.flexMin}>
              <Text
                style={[
                  styles.nextExEyebrow,
                  { color: rest.isExpired ? palette.copperText : palette.textMuted },
                ]}
              >
                {rest.isExpired ? 'REST COMPLETE · NEXT UP' : 'ALL SETS LOGGED · NEXT UP'}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.nextExTitle, { color: palette.textPrimary }]}
              >
                Next: {nextIncompleteExercise.name}
              </Text>
            </View>
            <ArrowRight
              size={18}
              strokeWidth={2.2}
              color={rest.isExpired ? palette.copperText : palette.accentBright}
            />
          </TactilePressable>
        ) : null}

        {/* All Sets Done Bar */}
        {allSetsDoneInWorkout ? (
          <TactilePressable
            onPress={() => {
              tactile.magneticSnap();
              openPhase5Sheet({ id: 'finish_workout' });
            }}
            pressedScale={0.98}
            accessibilityRole="button"
            accessibilityLabel="All sets complete. Finish workout"
            contentStyle={[
              styles.nextExBar,
              { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder },
            ]}
          >
            <View style={styles.flexMin}>
              <Text style={[styles.nextExEyebrow, { color: palette.accentBright }]}>
                SESSION COMPLETE
              </Text>
              <Text style={[styles.nextExTitle, { color: palette.textPrimary }]}>
                Review & Save Workout
              </Text>
            </View>
            <Check size={18} strokeWidth={2.5} color={palette.accentBright} />
          </TactilePressable>
        ) : null}
      </ScrollView>

      {/* Floating 6-Second Calm Undo Whisper Pill (persists across auto-advance; Undo jumps back) */}
      {undoVisible &&
      lastLoggedSetCursor &&
      (lastLoggedSetCursor.exerciseIndex === safeExIdx ||
        lastLoggedSetCursor.autoAdvancedToExerciseIndex === safeExIdx) ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.floatingUndoWrap,
            { top: Math.max(insets.top, 12) + 46, bottom: undefined },
          ]}
        >
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(120)}
            style={[
              styles.floatingUndoPill,
              {
                backgroundColor: palette.elevated,
                borderColor: palette.borderStrong,
              },
            ]}
          >
            <Text style={[styles.whisperText, { color: palette.textPrimary }]} numberOfLines={1}>
              {lastLoggedSetCursor.autoAdvancedToExerciseIndex === safeExIdx
                ? `Logged ${lastLoggedSetCursor.exerciseName} · S${lastLoggedSetCursor.setIndex + 1}`
                : `Set ${lastLoggedSetCursor.setIndex + 1} logged`}
            </Text>
            <TactilePressable
              onPress={() => {
                tactile.hydraulicRelease();
                setUndoVisible(false);
                void unlogLastCompletedSet();
              }}
              hitSlop={10}
              pressedScale={0.93}
              accessibilityRole="button"
              accessibilityLabel="Undo last logged set"
              contentStyle={styles.whisperUndoBtn}
            >
              <RotateCcw size={13} strokeWidth={2.2} color={palette.copperText} />
              <Text style={[styles.whisperUndoText, { color: palette.copperText }]}>
                Undo
              </Text>
            </TactilePressable>
          </Animated.View>
        </View>
      ) : null}

      {/* Pinned Bottom Quick-Lift Queue Dock (`flexShrink: 0` — NEVER pushed off-screen!) */}
      <View
        style={[
          styles.pinnedQueueDock,
          {
            backgroundColor: palette.bg,
            borderTopColor: palette.hairline,
            paddingBottom: Math.max(insets.bottom, 10) + 2,
          },
        ]}
      >
        <View style={styles.queueDockRow}>
          <TactilePressable
            onPress={() => {
              tactile.navTap();
              openPhase5Sheet({ id: 'workout_queue' });
            }}
            hitSlop={6}
            pressedScale={0.94}
            accessibilityRole="button"
            accessibilityLabel={`Open session queue, exercise ${safeExIdx + 1} of ${activeSession.exercises.length}`}
            contentStyle={[
              styles.queueBadgeBtn,
              { backgroundColor: palette.surface, borderColor: palette.borderStrong },
            ]}
          >
            <List size={14} strokeWidth={2.2} color={palette.textPrimary} />
            <Text style={[styles.queueBadgeText, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}>
              {safeExIdx + 1}/{activeSession.exercises.length}
            </Text>
          </TactilePressable>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.queuePillsRow}
          >
            {activeSession.exercises.map((ex, idx) => {
              const isCur = idx === safeExIdx;
              const isDone = ex.sets.length > 0 && ex.sets.every((s) => s.isCompleted);
              return (
                <TactilePressable
                  key={ex.id}
                  onPress={() => {
                    tactile.navTap();
                    if (idx !== safeExIdx) {
                      setUndoVisible(false);
                      clearUndoBanner();
                      if (rest.isExpired) rest.dismissRest();
                    }
                    const firstOpen = ex.sets.findIndex((s) => !s.isCompleted);
                    setActiveFocusCursor(idx, firstOpen >= 0 ? firstOpen : 0);
                  }}
                  pressedScale={0.95}
                  accessibilityRole="button"
                  accessibilityLabel={`Switch to ${ex.name}${isDone ? ', completed' : ''}`}
                  accessibilityState={{ selected: isCur }}
                  contentStyle={[
                    styles.queueExPill,
                    {
                      backgroundColor: isCur ? palette.textPrimary : palette.surface,
                      borderColor: isCur
                        ? palette.textPrimary
                        : isDone
                          ? palette.accentBorder
                          : palette.border,
                    },
                  ]}
                >
                  {isDone ? (
                    <Check
                      size={11}
                      strokeWidth={2.5}
                      color={isCur ? palette.bg : palette.accentBright}
                    />
                  ) : null}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.queueExPillText,
                      {
                        color: isCur
                          ? palette.bg
                          : isDone
                            ? palette.textPrimary
                            : palette.textSecondary,
                      },
                    ]}
                  >
                    {ex.name}
                  </Text>
                </TactilePressable>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* True-Black OLED Pocket Guard Overlay */}
      {pocketGuardOpen ? (
        <PocketGuardOverlay
          exerciseName={activeExercise.name}
          setNumber={safeSetIdx + 1}
          onUnlock={closePocketGuard}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  flexOne: {
    flex: 1,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  whisperHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  headerMetaCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  headerMetaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  headerExerciseTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 16.5,
    lineHeight: 20,
    letterSpacing: -0.25,
  },
  headerExerciseSub: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  exerciseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 0,
  },
  exerciseHeroTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: -0.35,
    textAlign: 'center',
    flexShrink: 1,
  },
  headerRightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  clockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  clockText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
  },
  headerLockBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishQuietPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishQuietText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  bodyScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 2,
    gap: 8,
  },
  rigZone: {
    width: '100%',
  },
  vernierTrack: {
    width: '100%',
    height: 2,
    overflow: 'hidden',
  },
  vernierFill: {
    width: '100%',
    height: '100%',
  },
  cockpitInner: {
    padding: 13,
    gap: 9,
  },
  inlineRestBar: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  inlineRestText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
    flexShrink: 1,
  },
  inlineRestBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  restStepBtn: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  restStepText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
  },
  restDismissBtn: {
    padding: 3,
  },
  setHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  setChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 6,
  },
  setChip: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  setChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
  setRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  warmupTagBtn: {
    height: 34,
    paddingHorizontal: 9,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  warmupTagText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11.5,
  },
  moreOptionsBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contextStrip: {
    gap: 6,
  },
  ghostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ghostTapChip: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
    borderWidth: 1,
    flexShrink: 1,
  },
  inlineWarmupChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
    borderWidth: 1,
    flexShrink: 0,
  },
  inlineWarmupText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  ghostText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  prPaceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  prSmallDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  prPaceText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
  },
  pinDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pinDisplayText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  pinEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pinInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    paddingVertical: 2,
    borderBottomWidth: 1,
  },
  weightHeroWell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    borderWidth: 1,
    padding: 6,
    gap: 8,
  },
  heroStepBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroWeightCenter: {
    flex: 1,
    minHeight: 62,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  heroValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  heroWeightNum: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -1,
  },
  heroWeightOdometerText: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    letterSpacing: -1,
  },
  knurlVernierViewport: {
    width: 148,
    height: 11,
    marginTop: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  knurlVernierTicksRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 9,
  },
  knurlVernierTick: {
    width: 1,
    borderRadius: 0.5,
  },
  knurlVernierReticle: {
    position: 'absolute',
    bottom: 0,
    width: 2,
    height: 10,
    borderRadius: 1,
  },
  heroWeightUnit: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 14,
  },
  heroWeightSub: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10,
    letterSpacing: 0.45,
    marginTop: 3,
    opacity: 0.45,
  },
  heroWeightInput: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 34,
    textAlign: 'center',
    minWidth: 96,
    paddingVertical: 2,
  },
  repsOdometerText: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    letterSpacing: -0.4,
  },
  repsRirRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    gap: 10,
  },
  repsCol: {
    gap: 6,
    flexShrink: 0,
  },
  microEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  repsStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repsReadoutBtn: {
    minWidth: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repsValueText: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 19,
  },
  repsInput: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 19,
    textAlign: 'center',
    minWidth: 40,
    paddingVertical: 0,
  },
  verticalHairline: {
    width: 1,
    alignSelf: 'stretch',
  },
  rirCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  rirChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rirChip: {
    flex: 1,
    minWidth: 26,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rirChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
  noteRowWrap: {
    gap: 8,
  },
  combinedQuietLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  populatedLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  quietLinkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  quietLinkText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  quietLinkDot: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
    opacity: 0.55,
  },
  noteToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noteToggleText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  noteInput: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
  },
  zeroLoadHintText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
    textAlign: 'center',
  },
  floatingUndoWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 25,
  },
  floatingUndoPill: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  whisperText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  whisperUndoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  whisperUndoText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  nextExBar: {
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  nextExEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10,
    letterSpacing: 0.7,
  },
  nextExTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 15,
    marginTop: 2,
  },
  pinnedQueueDock: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  queueDockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queueBadgeBtn: {
    height: 36,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  queueBadgeText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
  queuePillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 8,
  },
  queueExPill: {
    height: 36,
    maxWidth: 150,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  queueExPillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  emptySessionCenter: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
    backgroundColor: '#000000',
    zIndex: 50,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  pocketCenter: {
    alignItems: 'center',
    gap: 16,
  },
  pocketBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#242731',
    backgroundColor: '#0D0E12',
  },
  pocketBadgeText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11,
    letterSpacing: 0.9,
    color: '#A1A6B3',
  },
  pocketRestClock: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 52,
    color: '#F3F4F6',
    letterSpacing: -1,
  },
  pocketLiftText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 15,
    color: '#9CA3AF',
    textAlign: 'center',
  },
  slideTrack: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#262A35',
    backgroundColor: '#111319',
    padding: 4,
    justifyContent: 'center',
    position: 'relative',
    marginTop: 12,
  },
  slidePrompt: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13.5,
    color: '#8E94A3',
  },
  slideThumb: {
    width: SLIDE_THUMB_SIZE,
    height: SLIDE_THUMB_SIZE,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pocketQuietCaption: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    color: '#6B7280',
    marginTop: 4,
  },
  summaryScreen: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  summaryScrollContent: {
    gap: 18,
    paddingBottom: 20,
  },
  summaryTopBlock: {
    alignItems: 'center',
    gap: 8,
  },
  summaryCheckCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11,
    letterSpacing: 1.1,
    marginTop: 4,
  },
  summaryTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 26,
    lineHeight: 31,
    textAlign: 'center',
  },
  summaryDurationLine: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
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
    gap: 4,
    paddingHorizontal: 4,
  },
  summaryStatSep: {
    width: 1,
    height: 36,
  },
  summaryStatLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
    textAlign: 'center',
  },
  summaryStatValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 17.5,
  },
  summaryStatDelta: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11,
    lineHeight: 14,
  },
  summaryPrValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
    gap: 12,
    paddingTop: 6,
  },
  inlineTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineTimeCaption: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  inlineTimeBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  summaryFooter: {
    paddingTop: 12,
    gap: 10,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  errorBannerText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
});
