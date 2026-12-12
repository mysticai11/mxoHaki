/**
 * HAKI Train Screen — Serene Home (Phase 7 Round 3)
 *
 * Architectural Blueprint:
 * - Clean Top Bar (`paddingHorizontal: 20`): Left `HAKI` wordmark + quiet `Week N`;
 *   Right canonical single-source bodyweight pill (`72.0 kg` -> opens `weight_log`) +
 *   `36×36` circular machined Avatar badge (44dp+ touch target via hitSlop -> Settings & Backup).
 * - Two Volumetric `<DepthCard>` surfaces ONLY:
 *   1. Hero Today's Session `<DepthCard depthMultiplier={1.0} tiltEnabled>` (with quiet `+ Empty Workout` row).
 *   2. Weekly Cadence `<DepthCard depthMultiplier={0.65} tiltEnabled>` (7-day weekday tray + active-week copy).
 * - `20dp` below the two cards: Signature 3-State Skia `SculptedAnatomyStage` floated cleanly
 *   with `hideInspectorBar={true}` (ZERO floating popover/callout overlays — tapping any muscle
 *   opens `MuscleDetailSheet` directly; invisible per-muscle VoiceOver/TalkBack buttons included).
 * - Driven by `useForegroundClock()` so today's date, schedule, and recovery decay refresh
 *   automatically on app resume and local midnight rollover (UX-033).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { ChevronRight, Play, Plus, Scale } from 'lucide-react-native';
import Animated from 'react-native-reanimated';
import {
  computeAnatomy14Recovery,
  computeSessionElapsedSeconds,
  computeWeeklySplitStreak,
  formatBodyweight,
  formatElapsedClock,
  getBlockWeekInfo,
  getExerciseById,
  getLocalDateKey,
  getProgramTrainingDaysCount,
  getScheduledProgramDay,
  getSystemicReadiness,
  hasCompletedWorkingSets,
  parseDateKeyParts,
  resolveBodyweightKgAt,
  WEEKDAY_LABELS,
} from '../../domain';
import type { AnatomyRegionId } from '../../graphics/anatomy/anatomyVectors';
import { SculptedAnatomyStage } from '../../instruments';
import {
  DepthCard,
  RecessedWell,
  SafeScreen,
  TactileButton,
  TactilePressable,
  useBottomDockClearance,
  WidgetErrorBoundary,
} from '../../kit';
import { useScrollStringHandler } from '../../motion';
import { tactile } from '../../native/tactile';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { useForegroundClock } from '../../state/useForegroundClock';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useSheetStore } from '../../state/sheetStore';
import { NATIVE_FONT_FAMILY, SPACING, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  formatExercisePreviewLine,
  formatWeeklyProgressCopy,
  getProfileMonogram,
  resolveReadinessBadge,
} from '../workout/workoutHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * Leaf-Isolated 1 Hz Live Telemetry Pill (Zero Parent Re-Renders)
 * ─────────────────────────────────────────────────────────────────────────── */

function LiveResumeTelemetry(): React.ReactElement | null {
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
  let completedSets = 0;
  let totalSets = 0;
  for (const ex of activeSession.exercises) {
    for (const setRow of ex.sets) {
      totalSets += 1;
      if (setRow.isCompleted) completedSets += 1;
    }
  }

  return (
    <View
      style={[
        styles.liveTelemetryPill,
        {
          backgroundColor: palette.accentSoft,
          borderColor: palette.borderStrong,
        },
      ]}
    >
      <View style={[styles.liveDot, { backgroundColor: palette.accentBright }]} />
      <Text
        style={[
          styles.liveTelemetryText,
          TABULAR_NUMS_STYLE,
          { color: palette.textPrimary },
        ]}
        numberOfLines={1}
      >
        {formatElapsedClock(elapsedSec)} · {completedSets}/{totalSets}
      </Text>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * TrainScreen
 * ─────────────────────────────────────────────────────────────────────────── */

export interface TrainScreenProps {
  readonly isActive?: boolean;
}

export function TrainScreen({ isActive = true }: TrainScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const scrollHandler = useScrollStringHandler();
  // Train NEVER renders a floating Active-Session Mini-Bar (resume lives inside Hero card)
  const bottomPad = useBottomDockClearance(false);
  const { nowMs, todayKey } = useForegroundClock();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const startEmptySession = useActiveSessionStore((s) => s.startEmptySession);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);

  const unit = usePreferencesStore((s) => s.unit);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const displayName = usePreferencesStore((s) => s.profileDisplayName);
  const avatarUri = usePreferencesStore((s) => s.profileAvatarUri);

  const openSheet = useSheetStore((s) => s.openSheet);
  const { openPhase5Sheet, openFullscreenOverlay, expandWorkout } = usePhase5Overlay();

  const [selectedMuscle, setSelectedMuscle] = useState<AnatomyRegionId | null>(null);
  const scrollRef = React.useRef<any>(null);

  React.useEffect(() => {
    if (isActive) {
      scrollRef.current?.scrollTo?.({ y: 0, animated: false });
    }
  }, [isActive]);

  const program = profile?.program ?? null;
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  // Top Bar: Block Week + Canonical Single-Source Bodyweight + Monogram
  const blockWeek = useMemo(
    () => getBlockWeekInfo(program, todayKey),
    [program, todayKey]
  );
  const latestBodyweightKg = useMemo(
    () => resolveBodyweightKgAt(profile?.weights, todayKey),
    [profile?.weights, todayKey]
  );
  const bodyweightLabel = latestBodyweightKg
    ? formatBodyweight(latestBodyweightKg, unit)
    : 'Log Weight';
  const monogram = useMemo(() => getProfileMonogram(displayName), [displayName]);

  // Scheduled Today's Session (fallback to first program day on rest days for easy preview)
  const scheduledToday = useMemo(
    () => getScheduledProgramDay(program, todayKey),
    [program, todayKey]
  );
  const targetDay = useMemo(
    () => scheduledToday ?? program?.days[0] ?? null,
    [scheduledToday, program]
  );
  const isScheduledRestDay = Boolean(program && !scheduledToday);

  // 14-region recovery + Systemic Readiness (re-evaluated on resume / midnight)
  const recoveryMap = useMemo(
    () => computeAnatomy14Recovery({ workouts, nowMs, customExercises }),
    [workouts, customExercises, nowMs]
  );
  const systemicReadiness = useMemo(
    () =>
      getSystemicReadiness(
        workouts,
        nowMs,
        volumeLandmarkPreset,
        customExercises
      ),
    [workouts, volumeLandmarkPreset, customExercises, nowMs]
  );
  const readinessBadge = useMemo(
    () => resolveReadinessBadge(systemicReadiness.percentage),
    [systemicReadiness.percentage]
  );

  const readinessTint =
    readinessBadge.tier === 'rested'
      ? palette.accentBright
      : readinessBadge.tier === 'ready'
        ? palette.warning
        : palette.danger;

  // Exercise preview line for Hero Card
  const heroExerciseNames = useMemo(() => {
    if (activeSession) {
      return activeSession.exercises.map((e) => e.name);
    }
    if (!targetDay) return [];
    return targetDay.lifts.map(
      (lift) => getExerciseById(lift.exerciseId, customExercises)?.name ?? lift.exerciseId
    );
  }, [activeSession, targetDay, customExercises]);

  const heroTitle = activeSession
    ? activeSession.name
    : targetDay
      ? targetDay.title
      : 'Open Session';

  const heroPreviewLine = useMemo(
    () => formatExercisePreviewLine(heroExerciseNames, 3),
    [heroExerciseNames]
  );

  // Weekly Progress Dot Tray (Mon..Sun)
  const weekDateKeys = useMemo((): string[] => {
    const parts = parseDateKeyParts(todayKey);
    const anchor = parts
      ? new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0)
      : new Date();
    const dow = anchor.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const keys: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(
        anchor.getFullYear(),
        anchor.getMonth(),
        anchor.getDate() + mondayOffset + i,
        12,
        0,
        0
      );
      keys.push(getLocalDateKey(d.getTime()));
    }
    return keys;
  }, [todayKey]);

  const completedDateKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const w of workouts) {
      if (hasCompletedWorkingSets(w)) {
        set.add(w.dateKey);
      }
    }
    return set;
  }, [workouts]);

  const targetDaysPerWeek = useMemo(
    () => getProgramTrainingDaysCount(program),
    [program]
  );

  const completedThisWeek = useMemo(
    () => weekDateKeys.filter((dk: string) => completedDateKeySet.has(dk)).length,
    [weekDateKeys, completedDateKeySet]
  );

  const totalCompletedWorkouts = useMemo(
    () => workouts.filter(hasCompletedWorkingSets).length,
    [workouts]
  );

  const streakResult = useMemo(
    () => computeWeeklySplitStreak(workouts, targetDaysPerWeek, todayKey),
    [workouts, targetDaysPerWeek, todayKey]
  );

  const weeklyCopy = useMemo(
    () =>
      formatWeeklyProgressCopy({
        completedThisWeek,
        targetDaysPerWeek,
        consecutiveWeeksStreak: streakResult.currentStreakWeeks,
        totalWorkoutsAllTime: totalCompletedWorkouts,
      }),
    [
      completedThisWeek,
      targetDaysPerWeek,
      streakResult.currentStreakWeeks,
      totalCompletedWorkouts,
    ]
  );

  // Handlers
  const handleHeroPrimaryPress = () => {
    tactile.glide(true);
    if (activeSession) {
      expandWorkout();
      return;
    }
    if (targetDay) {
      openPhase5Sheet({ id: 'pre_workout_preview', day: targetDay });
      return;
    }
    void handleLaunchEmptyWorkout();
  };

  const handleLaunchEmptyWorkout = async () => {
    await startEmptySession('Custom Session', todayKey, Date.now());
    expandWorkout();
  };

  const handleEmptyWorkoutPress = () => {
    tactile.navTap();
    if (activeSession) {
      openPhase5Sheet({
        id: 'overwrite_active_confirm',
        title: 'Replace Active Workout?',
        message: `You have "${activeSession.name}" in progress. Starting an empty session will discard your current active workout.`,
        confirmLabel: 'Start Empty Session',
        onConfirm: async () => {
          await discardWorkout();
          await startEmptySession('Custom Session', todayKey, Date.now());
          expandWorkout();
        },
      });
      return;
    }
    void handleLaunchEmptyWorkout();
  };

  const handleSelectMuscle = (regionId: AnatomyRegionId | null) => {
    setSelectedMuscle(regionId);
    if (regionId) {
      openPhase5Sheet({ id: 'muscle_detail', regionId });
    }
  };

  const handleInspectMuscle = (regionId: AnatomyRegionId) => {
    setSelectedMuscle(regionId);
    openPhase5Sheet({ id: 'muscle_detail', regionId });
  };

  return (
    <SafeScreen>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomPad },
        ]}
      >
        {/* Clean Serene Top Bar */}
        <View style={styles.topBar}>
          <View style={styles.brandGroup}>
            <Text style={[styles.wordmark, { color: palette.textPrimary }]}>HAKI</Text>
            <Text style={[styles.weekLabel, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
              Week {blockWeek?.weekNumber ?? 1}
            </Text>
          </View>

          <View style={styles.topRightActions}>
            {/* Canonical Single-Source Bodyweight Pill */}
            <TactilePressable
              onPress={() => {
                tactile.glide(true);
                openSheet('weight_log', {});
              }}
              hitSlop={6}
              pressedScale={0.94}
              accessibilityRole="button"
              accessibilityLabel={`Bodyweight ${bodyweightLabel}. Tap to log weight`}
              contentStyle={[
                styles.weightPill,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Scale size={13} strokeWidth={2} color={palette.textSecondary} />
              <Text
                style={[
                  styles.weightPillText,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textPrimary },
                ]}
                numberOfLines={1}
              >
                {bodyweightLabel}
              </Text>
            </TactilePressable>

            {/* 36×36 Circular Machined Avatar Badge (>= 44×44 with hitSlop) */}
            <TactilePressable
              onPress={() => {
                tactile.glide(true);
                openFullscreenOverlay({ id: 'settings_vault' });
              }}
              hitSlop={6}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Open settings and backup"
              contentStyle={[
                styles.avatarCircle,
                {
                  backgroundColor: palette.elevated,
                  borderColor: palette.borderStrong,
                },
              ]}
            >
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
              ) : (
                <Text style={[styles.avatarMonogram, { color: palette.textPrimary }]}>
                  {monogram}
                </Text>
              )}
            </TactilePressable>
          </View>
        </View>

        {/* Card 1 — Hero Today's Session DepthCard */}
        <View style={styles.heroBlock}>
          <DepthCard
            depthMultiplier={1.0}
            tiltEnabled
            radius={22}
            padding={20}
          >
            <View style={styles.heroInner}>
              {/* Eyebrow + Honest Readiness / Live Telemetry */}
              <View style={styles.heroMetaRow}>
                <Text style={[styles.heroEyebrow, { color: palette.textMuted }]}>
                  {activeSession
                    ? 'IN PROGRESS'
                    : isScheduledRestDay
                      ? 'REST DAY · NEXT UP'
                      : "TODAY'S SESSION"}
                </Text>

                {activeSession ? (
                  <LiveResumeTelemetry />
                ) : (
                  <View
                    style={[
                      styles.readinessBadge,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <View style={[styles.readinessDot, { backgroundColor: readinessTint }]} />
                    <Text
                      style={[
                        styles.readinessText,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {readinessBadge.label}
                    </Text>
                  </View>
                )}
              </View>

              {/* Fraunces Display Session Title */}
              <Text
                style={[styles.heroTitle, { color: palette.textPrimary }]}
                numberOfLines={2}
              >
                {heroTitle}
              </Text>

              {/* ·-Delimited Exercise Preview */}
              <Text
                style={[styles.heroPreview, { color: palette.textSecondary }]}
                numberOfLines={2}
              >
                {heroPreviewLine}
              </Text>

              {/* Single Tier-1 Primary CTA */}
              <View style={styles.heroCtaWrap}>
                <TactileButton
                  label={activeSession ? 'Resume Workout' : 'Preview & Start'}
                  variant="primary"
                  size="lg"
                  fullWidth
                  leftIcon={
                    activeSession ? (
                      <Play size={15} strokeWidth={2.3} color={palette.ctaText} />
                    ) : undefined
                  }
                  onPress={handleHeroPrimaryPress}
                />
              </View>
            </View>
          </DepthCard>

          {/* Quiet + Empty Workout Row */}
          <TactilePressable
            onPress={handleEmptyWorkoutPress}
            hitSlop={6}
            pressedScale={0.98}
            accessibilityRole="button"
            accessibilityLabel="Start an empty workout"
            contentStyle={styles.emptyWorkoutRow}
          >
            <View style={styles.emptyWorkoutLeft}>
              <Plus size={15} strokeWidth={2} color={palette.textSecondary} />
              <Text style={[styles.emptyWorkoutLabel, { color: palette.textSecondary }]}>
                Empty Workout
              </Text>
            </View>
            <ChevronRight size={15} strokeWidth={2} color={palette.textMuted} />
          </TactilePressable>
        </View>

        {/* Card 2 — Weekly Cadence DepthCard */}
        <DepthCard depthMultiplier={0.65} tiltEnabled radius={20} padding={16}>
          <View style={styles.cardSection}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
                Weekly Cadence
              </Text>
              <Text style={[styles.sectionMeta, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
                {completedThisWeek}/{targetDaysPerWeek}
              </Text>
            </View>

            {/* Recessed M T W T F S S Weekday Dot Tray */}
            <RecessedWell radius={14} padding={10}>
              <View style={styles.weekDotRow}>
                {WEEKDAY_LABELS.map((wd, idx) => {
                  const dateKey = weekDateKeys[idx] ?? '';
                  const isDone = completedDateKeySet.has(dateKey);
                  const isToday = dateKey === todayKey;
                  const slot = program?.weekSchedule?.[String(wd.day)];
                  const isScheduled = Boolean(slot && !slot.rest && slot.dayId);
                  return (
                    <View
                      key={wd.day}
                      style={styles.dayCell}
                      accessible
                      accessibilityLabel={`${wd.label}: ${
                        isDone
                          ? 'completed'
                          : isToday
                            ? 'today'
                            : isScheduled
                              ? 'scheduled'
                              : 'rest'
                      }`}
                    >
                      <Text
                        style={[
                          styles.dayLetter,
                          {
                            color: isToday ? palette.textPrimary : palette.textMuted,
                          },
                        ]}
                      >
                        {wd.short[0]}
                      </Text>
                      <View
                        style={[
                          styles.dayDot,
                          isDone
                            ? {
                                backgroundColor: palette.accentBright,
                                borderColor: palette.accentBright,
                              }
                            : isToday
                              ? {
                                  backgroundColor: 'transparent',
                                  borderColor: palette.textPrimary,
                                  borderWidth: 1.8,
                                }
                              : isScheduled
                                ? {
                                    backgroundColor: 'transparent',
                                    borderColor: palette.borderStrong,
                                    borderWidth: 1.4,
                                  }
                                : {
                                    backgroundColor: palette.hairline,
                                    borderColor: 'transparent',
                                  },
                        ]}
                      />
                    </View>
                  );
                })}
              </View>
            </RecessedWell>

            <View style={styles.weekCopyStack}>
              <Text style={[styles.weekHeadline, { color: palette.textPrimary }]}>
                {weeklyCopy.headline}
              </Text>
              <Text style={[styles.weekDetail, { color: palette.textMuted }]}>
                {weeklyCopy.detail}
              </Text>
            </View>
          </View>
        </DepthCard>

        {/* 20dp Below the Two Cards: Signature 3-State Skia SculptedAnatomyStage (Zero Callout Overlays) */}
        <View style={styles.anatomySection}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Body Recovery
            </Text>
            <Text style={[styles.sectionMeta, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
              {readinessBadge.pct}% · {readinessBadge.label}
            </Text>
          </View>

          <WidgetErrorBoundary title="Recovery Figure Paused">
            <SculptedAnatomyStage
              recoveryMap={recoveryMap}
              selectedMuscle={selectedMuscle}
              hideInspectorBar
              onSelectMuscle={handleSelectMuscle}
              onInspectMuscle={handleInspectMuscle}
            />
          </WidgetErrorBoundary>
        </View>
      </Animated.ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 10,
    gap: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 44,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    minWidth: 0,
  },
  wordmark: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    letterSpacing: 1.4,
  },
  weekLabel: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  weightPill: {
    height: 36,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weightPillText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12.5,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  avatarMonogram: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
    letterSpacing: 0.4,
  },
  heroBlock: {
    gap: 6,
  },
  heroInner: {
    gap: 10,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 1.1,
    flexShrink: 1,
  },
  readinessBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    flexShrink: 0,
  },
  readinessDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  readinessText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
  },
  liveTelemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    flexShrink: 0,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  liveTelemetryText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11.5,
  },
  heroTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  heroPreview: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13.5,
    lineHeight: 19,
  },
  heroCtaWrap: {
    paddingTop: 4,
  },
  emptyWorkoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 10,
    minHeight: 44,
  },
  emptyWorkoutLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emptyWorkoutLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13.5,
  },
  cardSection: {
    gap: 12,
  },
  anatomySection: {
    marginTop: 4,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 16,
    letterSpacing: -0.15,
  },
  sectionMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
  },
  weekDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  dayCell: {
    alignItems: 'center',
    gap: 8,
    minWidth: 32,
  },
  dayLetter: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  dayDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
  },
  weekCopyStack: {
    gap: 2,
  },
  weekHeadline: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  weekDetail: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
});
