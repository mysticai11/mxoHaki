/**
 * HAKI Native History Screen — Timeline, Calendar, Stats & Bests (Phase 6)
 *
 * Guarantees:
 * - Equal-height twin hub cards with ZERO truncation: full untruncated `Weight Trend`
 *   and full untruncated `Strength Records` (never `Strength Reco...`).
 * - 4-Tier Timeline (`Daily / Weekly / Monthly / 3 Months`) with incremental windowing,
 *   opacity-gated `SwipeableRow` (strictly hidden until `-12dp` drag — zero ghost `Delete`),
 *   6s snapshot Undo, and 4-Tier Poster Studio export triggers.
 * - Interactive Calendar with Monday-first inert blank cells; tapping any date renders
 *   that day's logged workout card(s) directly below the calendar grid.
 * - Zero overflow in `Stats`: 4 cleanly stacked 3-tier vertical KPI cards (`Workouts`,
 *   `Total Volume`, `Working Sets`, `Average Duration` — title -> value -> delta/context
 *   strictly inside card borders), inline timeframe chips (`7 Days / 30 Days / 90 Days / All`),
 *   date labels under Session Volume bars, and Week-1 active-span muscle balance averages.
 * - Bests tab with top-surfaced earned & active milestones and dual-unit rounded e1RM.
 */

import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  FileUp,
  RotateCcw,
  Scale,
  Share2,
} from 'lucide-react-native';
import Animated from 'react-native-reanimated';
import {
  computeWorkoutVolumeKg,
  formatBodyweight,
  formatDateShort,
  formatDuration,
  formatE1RM,
  formatLoadWithUnit,
  formatMonthYear,
  getLocalDateKey,
  getWorkingSetsCount,
  hasCompletedWorkingSets,
  passport,
  resolveCanonicalBodyweightKg,
} from '../../domain';
import {
  selectMonthlyHistoryBlocks,
  selectQuarterHistoryBlocks,
  selectStatsOverview,
  selectWeeklyHistoryBlocks,
  type HistoryPeriodTier,
  type StatsRangeKey,
} from '../../domain/selectors/historyHierarchy';
import {
  selectCalendarDayLookup,
  selectPRLedgerEntries,
} from '../../domain/selectors/train';
import {
  MachinedCard,
  RecessedWell,
  SafeScreen,
  ScrubbableRail,
  SwipeableRow,
  TactileButton,
  useBottomDockClearance,
} from '../../kit';
import { useScrollStringHandler } from '../../motion';
import { haptics } from '../../native/haptics';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import {
  NATIVE_FONT_FAMILY,
  SPACING,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../../theme';
import {
  buildMonthCalendarCells,
  formatExerciseCountLabel,
  formatInlineTonnageNoBreak,
  formatSessionCountLabel,
} from '../shared/phase6Helpers';

type HistorySubTab = 'timeline' | 'calendar' | 'stats' | 'bests';

const HISTORY_SUBTABS = [
  { value: 'timeline', label: 'Timeline' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'stats', label: 'Stats' },
  { value: 'bests', label: 'Bests' },
] as const;

const TIMELINE_TIERS: readonly { readonly id: HistoryPeriodTier; readonly label: string }[] = [
  { id: 'day', label: 'Daily' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' },
  { id: 'quarter', label: '3 Months' },
];

const STATS_RANGES: readonly { readonly id: StatsRangeKey; readonly label: string }[] = [
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
  { id: 'all', label: 'All' },
];

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
const TIMELINE_PAGE_SIZE = 15;

export interface HistoryScreenProps {
  readonly hasMiniBar?: boolean;
}

export function HistoryScreen({
  hasMiniBar = false,
}: HistoryScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const dockClearance = useBottomDockClearance(hasMiniBar);
  const scrollHandler = useScrollStringHandler();
  const { openPhase5Sheet, openFullscreenOverlay } = usePhase5Overlay();

  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const deleteWorkoutRecord = useActiveSessionStore((s) => s.deleteWorkoutRecord);
  const restoreWorkout = useActiveSessionStore((s) => s.restoreWorkout);
  const lastDeletedWorkout = useActiveSessionStore((s) => s.lastDeletedWorkout);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const weights = useMemo(() => profile?.weights ?? [], [profile?.weights]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const todayKey = useMemo(() => getLocalDateKey(Date.now()), []);
  const nowDate = useMemo(() => new Date(), []);

  const [subTab, setSubTab] = useState<HistorySubTab>('timeline');
  const [periodTier, setPeriodTier] = useState<HistoryPeriodTier>('day');
  const [timelineLimit, setTimelineLimit] = useState<number>(TIMELINE_PAGE_SIZE);
  const [statsRange, setStatsRange] = useState<StatsRangeKey>('30d');
  const [selectedBarId, setSelectedBarId] = useState<string | null>(null);

  // Calendar month navigation
  const [calYear, setCalYear] = useState<number>(nowDate.getFullYear());
  const [calMonth0, setCalMonth0] = useState<number>(nowDate.getMonth());
  const [selectedCalDateKey, setSelectedCalDateKey] = useState<string>(todayKey);

  // Hub card metrics
  const latestWeightKg = useMemo(
    () => resolveCanonicalBodyweightKg(weights),
    [weights]
  );
  const prLedger = useMemo(
    () => selectPRLedgerEntries(workouts, customExercises),
    [workouts, customExercises]
  );
  const ironPassport = useMemo(
    () => passport.computePassport({ workouts, weights, customExercises }),
    [workouts, weights, customExercises]
  );

  // Completed workouts sorted newest first
  const completedWorkoutsDesc = useMemo(
    () =>
      workouts
        .filter(hasCompletedWorkingSets)
        .slice()
        .sort((a, b) => {
          const cmp = b.dateKey.localeCompare(a.dateKey);
          if (cmp !== 0) return cmp;
          return (b.endTime ?? '').localeCompare(a.endTime ?? '');
        }),
    [workouts]
  );

  // Higher timeline tiers
  const weeklyBlocks = useMemo(
    () => selectWeeklyHistoryBlocks(workouts, customExercises),
    [workouts, customExercises]
  );
  const monthlyBlocks = useMemo(
    () => selectMonthlyHistoryBlocks(workouts, customExercises),
    [workouts, customExercises]
  );
  const quarterBlocks = useMemo(
    () => selectQuarterHistoryBlocks(workouts, customExercises),
    [workouts, customExercises]
  );

  // Calendar lookup & cells
  const calendarLookup = useMemo(
    () => selectCalendarDayLookup(workouts, weights),
    [workouts, weights]
  );
  const calendarCells = useMemo(
    () => buildMonthCalendarCells(calYear, calMonth0),
    [calYear, calMonth0]
  );
  const selectedDayWorkouts = useMemo(
    () => calendarLookup.workoutsByDate.get(selectedCalDateKey) ?? [],
    [calendarLookup, selectedCalDateKey]
  );

  // Stats overview (Week-1 active-span muscle balance baked into selectStatsOverview)
  const statsOverview = useMemo(
    () =>
      selectStatsOverview({
        workouts,
        range: statsRange,
        todayKey,
        customExercises,
      }),
    [workouts, statsRange, todayKey, customExercises]
  );

  const maxBarVolume = useMemo(
    () =>
      Math.max(
        1,
        ...statsOverview.bars.map((b) => b.volumeKg)
      ),
    [statsOverview.bars]
  );

  const shiftCalMonth = (delta: number) => {
    haptics.tick();
    const d = new Date(calYear, calMonth0 + delta, 1, 12, 0, 0);
    setCalYear(d.getFullYear());
    setCalMonth0(d.getMonth());
  };

  const monthPrefix = `${calYear}-${String(calMonth0 + 1).padStart(2, '0')}`;

  return (
    <SafeScreen>
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: dockClearance + 24 },
        ]}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.flexMin}>
            <Text style={[styles.eyebrow, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
              {formatSessionCountLabel(completedWorkoutsDesc.length).toUpperCase()} LOGGED
            </Text>
            <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
              History
            </Text>
          </View>

          <Pressable
            onPress={() => {
              haptics.tick();
              openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Import past workouts"
            style={[
              styles.importPill,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <FileUp size={14} strokeWidth={2} color={palette.textSecondary} />
            <Text style={[styles.importPillText, { color: palette.textPrimary }]}>
              Import
            </Text>
          </Pressable>
        </View>

        {/* Equal-Height Twin Hub Cards — Zero Mid-Word Truncation */}
        <View style={styles.hubRow}>
          <Pressable
            onPress={() => {
              haptics.tick();
              openPhase5Sheet({ id: 'weight_trend' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Open Weight Trend"
            style={styles.hubCardSlot}
          >
            <MachinedCard elevation="L1" padding={13} radius={17} style={styles.hubCardInner}>
              <View style={styles.hubIconRow}>
                <Scale size={15} strokeWidth={2} color={palette.accentBright} />
                <ChevronRight size={14} strokeWidth={2} color={palette.textMuted} />
              </View>
              <Text
                numberOfLines={2}
                style={[styles.hubCardTitle, { color: palette.textPrimary }]}
              >
                Weight Trend
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.hubCardMetric,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textSecondary },
                ]}
              >
                {latestWeightKg ? formatBodyweight(latestWeightKg, unit) : 'Tap to log'}
              </Text>
            </MachinedCard>
          </Pressable>

          <Pressable
            onPress={() => {
              haptics.tick();
              openPhase5Sheet({ id: 'strength_records' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Open Strength Records"
            style={styles.hubCardSlot}
          >
            <MachinedCard elevation="L1" padding={13} radius={17} style={styles.hubCardInner}>
              <View style={styles.hubIconRow}>
                <Award size={15} strokeWidth={2} color={palette.accentBright} />
                <ChevronRight size={14} strokeWidth={2} color={palette.textMuted} />
              </View>
              <Text
                numberOfLines={2}
                style={[styles.hubCardTitle, { color: palette.textPrimary }]}
              >
                Strength Records
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.hubCardMetric,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textSecondary },
                ]}
              >
                {prLedger.length} {prLedger.length === 1 ? 'record' : 'records'}
              </Text>
            </MachinedCard>
          </Pressable>
        </View>

        {/* Deleted Workout 6s Undo Banner */}
        {lastDeletedWorkout ? (
          <View
            style={[
              styles.undoBanner,
              { backgroundColor: palette.elevated, borderColor: palette.accentBorder },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.undoText, { color: palette.textPrimary }]}
            >
              Deleted "{lastDeletedWorkout.name}"
            </Text>
            <Pressable
              onPress={() => {
                haptics.light();
                void restoreWorkout(lastDeletedWorkout);
              }}
              hitSlop={8}
              style={styles.undoActionBtn}
            >
              <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
              <Text style={[styles.undoActionText, { color: palette.accentBright }]}>
                Undo
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* 4-Tab Rail */}
        <ScrubbableRail
          options={HISTORY_SUBTABS}
          value={subTab}
          onChange={(v) => setSubTab(v as HistorySubTab)}
        />

        {/* SUB-TAB 1: 4-TIER TIMELINE */}
        {subTab === 'timeline' ? (
          <View style={styles.sectionStack}>
            <View style={styles.chipRow}>
              {TIMELINE_TIERS.map((tier) => {
                const active = periodTier === tier.id;
                return (
                  <Pressable
                    key={tier.id}
                    onPress={() => {
                      haptics.tick();
                      setPeriodTier(tier.id);
                      setTimelineLimit(TIMELINE_PAGE_SIZE);
                    }}
                    style={[
                      styles.microChip,
                      {
                        backgroundColor: active ? palette.elevated : palette.surface,
                        borderColor: active ? palette.accentBorder : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.microChipText,
                        { color: active ? palette.accentBright : palette.textSecondary },
                      ]}
                    >
                      {tier.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* DAILY TIER */}
            {periodTier === 'day' ? (
              completedWorkoutsDesc.length === 0 ? (
                <MachinedCard elevation="L1" padding={18} radius={18}>
                  <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                    No sessions logged yet
                  </Text>
                  <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                    Finish a workout on Train or import past gym notes to build your timeline.
                  </Text>
                </MachinedCard>
              ) : (
                <View style={styles.cardList}>
                  {completedWorkoutsDesc.slice(0, timelineLimit).map((w) => {
                    const vol = computeWorkoutVolumeKg(w);
                    const sets = getWorkingSetsCount(w);
                    return (
                      <SwipeableRow
                        key={w.id}
                        deleteLabel="Delete"
                        radius={16}
                        onDelete={() => void deleteWorkoutRecord(w.id)}
                      >
                        <Pressable
                          onPress={() => {
                            haptics.tick();
                            openFullscreenOverlay({ id: 'workout_detail', workout: w });
                          }}
                          style={[
                            styles.workoutRowCard,
                            {
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <View style={styles.flexMin}>
                            <Text
                              style={[styles.workoutRowDate, { color: palette.textMuted }]}
                            >
                              {formatDateShort(w.dateKey)} · {formatDuration(w.durationMinutes)}
                            </Text>
                            <Text
                              style={[styles.workoutRowTitle, { color: palette.textPrimary }]}
                              numberOfLines={2}
                            >
                              {w.name}
                            </Text>
                            <Text
                              style={[
                                styles.workoutRowMeta,
                                TABULAR_NUMS_STYLE,
                                { color: palette.textSecondary },
                              ]}
                            >
                              {formatExerciseCountLabel(w.exercises.length)} · {sets} sets ·{' '}
                              {formatInlineTonnageNoBreak(vol, unit)}
                            </Text>
                          </View>

                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              haptics.tick();
                              openPhase5Sheet({
                                id: 'poster_studio',
                                target: { scope: 'day', workout: w },
                              });
                            }}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Share ${w.name} poster`}
                            style={[
                              styles.shareMiniBtn,
                              { backgroundColor: palette.well, borderColor: palette.border },
                            ]}
                          >
                            <Share2 size={14} strokeWidth={2} color={palette.textSecondary} />
                          </Pressable>
                        </Pressable>
                      </SwipeableRow>
                    );
                  })}

                  {timelineLimit < completedWorkoutsDesc.length ? (
                    <TactileButton
                      label={`Show More (${completedWorkoutsDesc.length - timelineLimit} remaining)`}
                      variant="secondary"
                      size="md"
                      fullWidth
                      onPress={() => {
                        haptics.tick();
                        setTimelineLimit((n) => n + TIMELINE_PAGE_SIZE);
                      }}
                    />
                  ) : null}
                </View>
              )
            ) : null}

            {/* WEEKLY TIER */}
            {periodTier === 'week' ? (
              <View style={styles.cardList}>
                {weeklyBlocks.slice(0, timelineLimit).map((block) => (
                  <MachinedCard key={block.id} elevation="L1" padding={14} radius={16}>
                    <View style={styles.blockHeader}>
                      <View style={styles.flexMin}>
                        <Text style={[styles.workoutRowTitle, { color: palette.textPrimary }]}>
                          {block.rangeLabel}
                        </Text>
                        <Text
                          style={[
                            styles.workoutRowMeta,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textSecondary },
                          ]}
                        >
                          {formatSessionCountLabel(block.sessionCount)} · {block.totalSets} sets ·{' '}
                          {formatInlineTonnageNoBreak(block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          haptics.tick();
                          openPhase5Sheet({
                            id: 'poster_studio',
                            target: { scope: 'week', block },
                          });
                        }}
                        hitSlop={8}
                        style={[
                          styles.shareMiniBtn,
                          { backgroundColor: palette.well, borderColor: palette.border },
                        ]}
                      >
                        <Share2 size={14} strokeWidth={2} color={palette.textSecondary} />
                      </Pressable>
                    </View>
                  </MachinedCard>
                ))}
              </View>
            ) : null}

            {/* MONTHLY TIER */}
            {periodTier === 'month' ? (
              <View style={styles.cardList}>
                {monthlyBlocks.slice(0, timelineLimit).map((block) => (
                  <MachinedCard key={block.id} elevation="L1" padding={14} radius={16}>
                    <View style={styles.blockHeader}>
                      <View style={styles.flexMin}>
                        <Text style={[styles.workoutRowTitle, { color: palette.textPrimary }]}>
                          {block.monthLabel}
                        </Text>
                        <Text
                          style={[
                            styles.workoutRowMeta,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textSecondary },
                          ]}
                        >
                          {formatSessionCountLabel(block.sessionCount)} · {block.totalSets} sets ·{' '}
                          {formatInlineTonnageNoBreak(block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          haptics.tick();
                          openPhase5Sheet({
                            id: 'poster_studio',
                            target: { scope: 'month', block },
                          });
                        }}
                        hitSlop={8}
                        style={[
                          styles.shareMiniBtn,
                          { backgroundColor: palette.well, borderColor: palette.border },
                        ]}
                      >
                        <Share2 size={14} strokeWidth={2} color={palette.textSecondary} />
                      </Pressable>
                    </View>
                  </MachinedCard>
                ))}
              </View>
            ) : null}

            {/* 3-MONTH QUARTER TIER */}
            {periodTier === 'quarter' ? (
              <View style={styles.cardList}>
                {quarterBlocks.slice(0, timelineLimit).map((block) => (
                  <MachinedCard key={block.id} elevation="L1" padding={14} radius={16}>
                    <View style={styles.blockHeader}>
                      <View style={styles.flexMin}>
                        <Text style={[styles.workoutRowTitle, { color: palette.textPrimary }]}>
                          {block.title}
                        </Text>
                        <Text
                          style={[
                            styles.workoutRowMeta,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textSecondary },
                          ]}
                        >
                          {formatSessionCountLabel(block.sessionCount)} · {block.totalSets} sets ·{' '}
                          {formatInlineTonnageNoBreak(block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          haptics.tick();
                          openPhase5Sheet({
                            id: 'poster_studio',
                            target: { scope: 'quarter', block },
                          });
                        }}
                        hitSlop={8}
                        style={[
                          styles.shareMiniBtn,
                          { backgroundColor: palette.well, borderColor: palette.border },
                        ]}
                      >
                        <Share2 size={14} strokeWidth={2} color={palette.textSecondary} />
                      </Pressable>
                    </View>
                  </MachinedCard>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* SUB-TAB 2: INTERACTIVE CALENDAR */}
        {subTab === 'calendar' ? (
          <View style={styles.sectionStack}>
            <MachinedCard elevation="L1" padding={14} radius={18}>
              <View style={styles.calHeader}>
                <Pressable
                  onPress={() => shiftCalMonth(-1)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                  style={[
                    styles.calNavBtn,
                    { backgroundColor: palette.well, borderColor: palette.border },
                  ]}
                >
                  <ChevronLeft size={16} strokeWidth={2} color={palette.textPrimary} />
                </Pressable>

                <Text style={[styles.calMonthTitle, { color: palette.textPrimary }]}>
                  {formatMonthYear(monthPrefix)}
                </Text>

                <Pressable
                  onPress={() => shiftCalMonth(1)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  style={[
                    styles.calNavBtn,
                    { backgroundColor: palette.well, borderColor: palette.border },
                  ]}
                >
                  <ChevronRight size={16} strokeWidth={2} color={palette.textPrimary} />
                </Pressable>
              </View>

              {/* M T W T F S S Header */}
              <View style={styles.calGridRow}>
                {WEEKDAY_HEADERS.map((letter, idx) => (
                  <Text
                    key={`${letter}-${idx}`}
                    style={[styles.calWeekdayLabel, { color: palette.textMuted }]}
                  >
                    {letter}
                  </Text>
                ))}
              </View>

              {/* 7-Column Date Grid (Inert Blank Cells) */}
              <View style={styles.calCellsWrap}>
                {calendarCells.map((cell) => {
                  if (cell.isBlank || !cell.dateKey) {
                    return <View key={cell.key} style={styles.calCellSlot} />;
                  }
                  const hasWorkouts = Boolean(
                    calendarLookup.workoutsByDate.get(cell.dateKey)?.length
                  );
                  const isSelected = cell.dateKey === selectedCalDateKey;
                  const isToday = cell.dateKey === todayKey;

                  return (
                    <Pressable
                      key={cell.key}
                      onPress={() => {
                        haptics.tick();
                        setSelectedCalDateKey(cell.dateKey!);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${cell.dateKey}`}
                      style={[
                        styles.calCellSlot,
                        styles.calCellBtn,
                        {
                          backgroundColor: isSelected
                            ? palette.elevated
                            : hasWorkouts
                              ? palette.accentSoft
                              : 'transparent',
                          borderColor: isSelected
                            ? palette.accentBorder
                            : isToday
                              ? palette.borderStrong
                              : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.calCellNum,
                          TABULAR_NUMS_STYLE,
                          {
                            color: hasWorkouts || isSelected
                              ? palette.textPrimary
                              : palette.textSecondary,
                          },
                        ]}
                      >
                        {cell.dayNumber}
                      </Text>
                      {hasWorkouts ? (
                        <View
                          style={[
                            styles.calDot,
                            { backgroundColor: palette.accentBright },
                          ]}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </MachinedCard>

            {/* Selected Calendar Date Sessions Rendered Directly Below Grid */}
            <View style={styles.calDetailGroup}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                {formatDateShort(selectedCalDateKey).toUpperCase()}
              </Text>
              {selectedDayWorkouts.length === 0 ? (
                <RecessedWell radius={14} padding={14}>
                  <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                    No sessions logged on {formatDateShort(selectedCalDateKey)}.
                  </Text>
                </RecessedWell>
              ) : (
                selectedDayWorkouts.map((w) => (
                  <Pressable
                    key={w.id}
                    onPress={() => {
                      haptics.tick();
                      openFullscreenOverlay({ id: 'workout_detail', workout: w });
                    }}
                    style={[
                      styles.workoutRowCard,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <View style={styles.flexMin}>
                      <Text style={[styles.workoutRowTitle, { color: palette.textPrimary }]}>
                        {w.name}
                      </Text>
                      <Text
                        style={[
                          styles.workoutRowMeta,
                          TABULAR_NUMS_STYLE,
                          { color: palette.textSecondary },
                        ]}
                      >
                        {formatExerciseCountLabel(w.exercises.length)} ·{' '}
                        {getWorkingSetsCount(w)} sets ·{' '}
                        {formatInlineTonnageNoBreak(computeWorkoutVolumeKg(w), unit)}
                      </Text>
                    </View>
                    <ChevronRight size={16} strokeWidth={2} color={palette.textMuted} />
                  </Pressable>
                ))
              )}
            </View>
          </View>
        ) : null}

        {/* SUB-TAB 3: STATS (ZERO OVERFLOW 3-TIER KPI CARDS + ACTIVE-SPAN MUSCLE BALANCE) */}
        {subTab === 'stats' ? (
          <View style={styles.sectionStack}>
            {/* Inline Timeframe Chips */}
            <View style={styles.chipRow}>
              {STATS_RANGES.map((r) => {
                const active = statsRange === r.id;
                return (
                  <Pressable
                    key={r.id}
                    onPress={() => {
                      haptics.tick();
                      setStatsRange(r.id);
                      setSelectedBarId(null);
                    }}
                    style={[
                      styles.microChip,
                      {
                        backgroundColor: active ? palette.elevated : palette.surface,
                        borderColor: active ? palette.accentBorder : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.microChipText,
                        { color: active ? palette.accentBright : palette.textSecondary },
                      ]}
                    >
                      {r.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 4 Cleanly Stacked 3-Tier Vertical KPI Cards (2×2 Grid, Strictly Contained) */}
            <View style={styles.kpiGrid}>
              <MachinedCard elevation="L1" padding={13} radius={16} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  Workouts
                </Text>
                <Text
                  style={[styles.kpiValue, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {statsOverview.sessionCount}
                </Text>
                <Text style={[styles.kpiFoot, { color: palette.textMuted }]} numberOfLines={1}>
                  {statsOverview.totalPRs} PR{statsOverview.totalPRs === 1 ? '' : 's'}
                </Text>
              </MachinedCard>

              <MachinedCard elevation="L1" padding={13} radius={16} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  Total Volume
                </Text>
                <Text
                  style={[styles.kpiValue, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {formatInlineTonnageNoBreak(statsOverview.totalVolumeKg, unit)}
                </Text>
                <Text
                  style={[
                    styles.kpiFoot,
                    {
                      color:
                        statsOverview.volumeDelta.direction === 'up'
                          ? palette.accentBright
                          : palette.textMuted,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {statsOverview.volumeDelta.label}
                </Text>
              </MachinedCard>

              <MachinedCard elevation="L1" padding={13} radius={16} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  Working Sets
                </Text>
                <Text
                  style={[styles.kpiValue, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {statsOverview.totalSets}
                </Text>
                <Text style={[styles.kpiFoot, { color: palette.textMuted }]} numberOfLines={1}>
                  Completed sets
                </Text>
              </MachinedCard>

              <MachinedCard elevation="L1" padding={13} radius={16} style={styles.kpiCard}>
                <Text style={[styles.kpiLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  Average Duration
                </Text>
                <Text
                  style={[styles.kpiValue, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {statsOverview.avgDurationMinutes > 0
                    ? `${statsOverview.avgDurationMinutes}m`
                    : '—'}
                </Text>
                <Text style={[styles.kpiFoot, { color: palette.textMuted }]} numberOfLines={1}>
                  Per session
                </Text>
              </MachinedCard>
            </View>

            {/* Session Volume Bars with Date Labels Below */}
            <MachinedCard elevation="L1" padding={15} radius={18}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                SESSION VOLUME
              </Text>
              {statsOverview.bars.length === 0 ? (
                <Text style={[styles.emptySub, { color: palette.textMuted, marginTop: 8 }]}>
                  No sessions recorded in this timeframe.
                </Text>
              ) : (
                <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.barsScrollRow}
                  >
                    {statsOverview.bars.slice(-14).map((bar) => {
                      const heightPct = Math.max(
                        10,
                        Math.round((bar.volumeKg / maxBarVolume) * 100)
                      );
                      const isSel = selectedBarId === bar.id;
                      return (
                        <Pressable
                          key={bar.id}
                          onPress={() => {
                            haptics.tick();
                            setSelectedBarId(isSel ? null : bar.id);
                          }}
                          style={styles.barCol}
                        >
                          <View style={[styles.barWell, { backgroundColor: palette.well }]}>
                            <View
                              style={[
                                styles.barStick,
                                {
                                  height: `${heightPct}%`,
                                  backgroundColor: isSel
                                    ? palette.textPrimary
                                    : palette.accentBright,
                                },
                              ]}
                            />
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.barDateLabel,
                              TABULAR_NUMS_STYLE,
                              { color: isSel ? palette.textPrimary : palette.textMuted },
                            ]}
                          >
                            {bar.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {selectedBarId ? (() => {
                    const b = statsOverview.bars.find((item) => item.id === selectedBarId);
                    if (!b) return null;
                    return (
                      <Text
                        style={[
                          styles.barCaption,
                          TABULAR_NUMS_STYLE,
                          { color: palette.textSecondary },
                        ]}
                      >
                        {b.workoutName} · {formatInlineTonnageNoBreak(b.volumeKg, unit)} · {b.sets} sets
                      </Text>
                    );
                  })() : null}
                </>
              )}
            </MachinedCard>

            {/* Muscle Group Balance (Active-Span Weekly Averages) */}
            <MachinedCard elevation="L1" padding={15} radius={18}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                MUSCLE GROUP BALANCE (WEEKLY AVG)
              </Text>
              <View style={styles.muscleList}>
                {statsOverview.muscles.map((row) => (
                  <View key={row.id} style={styles.muscleRow}>
                    <View style={styles.muscleTopRow}>
                      <Text style={[styles.muscleLabel, { color: palette.textPrimary }]}>
                        {row.label}
                      </Text>
                      <Text
                        style={[
                          styles.muscleMeta,
                          TABULAR_NUMS_STYLE,
                          { color: palette.textSecondary },
                        ]}
                      >
                        {row.weeklyAvgSets.toFixed(1)} sets/wk · {row.status}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: palette.well }]}>
                      <View
                        style={[
                          styles.barTrackFill,
                          {
                            width: `${Math.max(4, row.fillPct)}%`,
                            backgroundColor:
                              row.status === 'On track'
                                ? palette.accentBright
                                : row.status === 'Under target'
                                  ? '#D48754'
                                  : '#DE505B',
                          },
                        ]}
                      />
                    </View>
                  </View>
                ))}
              </View>
            </MachinedCard>
          </View>
        ) : null}

        {/* SUB-TAB 4: BESTS (TOP-SURFACED MILESTONES + DUAL-UNIT ROUNDED E1RM) */}
        {subTab === 'bests' ? (
          <View style={styles.sectionStack}>
            <MachinedCard elevation="L1" padding={15} radius={18}>
              <View style={styles.milestoneHeaderRow}>
                <Award size={15} strokeWidth={2} color={palette.accentBright} />
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                  STRENGTH MILESTONES
                </Text>
              </View>
              <View style={styles.stampsWrap}>
                {ironPassport.stamps
                  .slice()
                  .sort(
                    (a, b) =>
                      Number(Boolean(b.achievedDateKey)) - Number(Boolean(a.achievedDateKey))
                  )
                  .slice(0, 8)
                  .map((stamp) => {
                    const earned = Boolean(stamp.achievedDateKey);
                    return (
                      <View
                        key={stamp.id}
                        style={[
                          styles.stampChip,
                          {
                            backgroundColor: earned ? palette.accentSoft : palette.well,
                            borderColor: earned ? palette.accentBorder : palette.border,
                          },
                        ]}
                      >
                        {earned ? (
                          <Check size={12} strokeWidth={2.5} color={palette.accentBright} />
                        ) : null}
                        <Text
                          style={[
                            styles.stampChipText,
                            {
                              color: earned ? palette.accentBright : palette.textSecondary,
                            },
                          ]}
                        >
                          {stamp.label}
                        </Text>
                      </View>
                    );
                  })}
              </View>
            </MachinedCard>

            <View style={styles.cardList}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                PERSONAL BESTS ({prLedger.length})
              </Text>
              {prLedger.length === 0 ? (
                <MachinedCard elevation="L1" padding={16} radius={16}>
                  <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                    Log working sets to track Estimated 1-Rep Max records automatically.
                  </Text>
                </MachinedCard>
              ) : (
                prLedger.slice(0, 30).map((entry) => (
                  <MachinedCard key={entry.exerciseId} elevation="L1" padding={13} radius={15}>
                    <View style={styles.prRow}>
                      <View style={styles.flexMin}>
                        <Text
                          style={[styles.workoutRowTitle, { color: palette.textPrimary }]}
                          numberOfLines={2}
                        >
                          {entry.exerciseName}
                        </Text>
                        <Text style={[styles.workoutRowDate, { color: palette.textMuted }]}>
                          {formatDateShort(entry.dateKey)}
                          {entry.topWeightKg && entry.topWeightKg > 0
                            ? ` · ${formatLoadWithUnit(entry.topWeightKg, unit)} × ${entry.topReps}`
                            : ` · ${entry.topReps} reps`}
                        </Text>
                      </View>
                      <View style={styles.prRight}>
                        <Text
                          style={[
                            styles.prValue,
                            TABULAR_NUMS_STYLE,
                            { color: palette.accentBright },
                          ]}
                        >
                          {entry.e1rmKg
                            ? formatE1RM(entry.e1rmKg, unit)
                            : `${entry.topReps} reps`}
                        </Text>
                        <Text style={[styles.prTag, { color: palette.textMuted }]}>
                          Est. 1RM
                        </Text>
                      </View>
                    </View>
                  </MachinedCard>
                ))
              )}
            </View>
          </View>
        ) : null}
      </Animated.ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 12,
    gap: 15,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  screenTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  importPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  importPillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  hubRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },
  hubCardSlot: {
    flex: 1,
    minWidth: 0,
  },
  hubCardInner: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  hubIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hubCardTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
    lineHeight: 18.5,
  },
  hubCardMetric: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
  },
  undoBanner: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  undoText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  undoActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  undoActionText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  sectionStack: {
    gap: 13,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  microChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  microChipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  cardList: {
    gap: 10,
  },
  workoutRowCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  workoutRowDate: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
  },
  workoutRowTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
    marginTop: 2,
  },
  workoutRowMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 12,
    marginTop: 3,
  },
  shareMiniBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  emptyTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 17,
  },
  emptySub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
    lineHeight: 18.5,
    marginTop: 4,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 17,
  },
  calGridRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  calWeekdayLabel: {
    width: '14.285%',
    textAlign: 'center',
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  calCellsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calCellSlot: {
    width: '14.285%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calCellBtn: {
    borderRadius: 10,
    borderWidth: 1,
  },
  calCellNum: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13,
  },
  calDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.5,
    marginTop: 2,
  },
  calDetailGroup: {
    gap: 8,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    gap: 4,
  },
  kpiLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  kpiValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 22,
  },
  kpiFoot: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11.5,
  },
  barsScrollRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingTop: 14,
    paddingBottom: 4,
  },
  barCol: {
    width: 38,
    alignItems: 'center',
    gap: 6,
  },
  barWell: {
    width: 24,
    height: 92,
    borderRadius: 8,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barStick: {
    width: '100%',
    borderRadius: 8,
  },
  barDateLabel: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 10,
  },
  barCaption: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
    marginTop: 10,
  },
  muscleList: {
    marginTop: 12,
    gap: 10,
  },
  muscleRow: {
    gap: 5,
  },
  muscleTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  muscleLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  muscleMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11.5,
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barTrackFill: {
    height: '100%',
    borderRadius: 3,
  },
  milestoneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  stampsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  stampChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  stampChipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  prRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  prRight: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  prValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 15,
  },
  prTag: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 10.5,
  },
});
