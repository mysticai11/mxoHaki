/**
 * HAKI Native History Screen — Timeline, Calendar, Stats & Bests (Phase 7 Round 3)
 *
 * Guarantees:
 * - Driven by `useForegroundClock()` so `todayKey` and calendar/stats stay fresh past midnight (ENG-024).
 * - Heavy selectors (`weeklyBlocks`, `monthlyBlocks`, `quarterBlocks`, `calendarLookup`,
 *   `statsOverview`, `ironPassport`) lazily gated on `isActive` + active `subTab`/`periodTier` (ENG-026).
 * - Virtualized `<Animated.FlatList>` across all 4 Timeline tiers (`Daily`, `Weekly`, `Monthly`,
 *   `3 Months`) with empty states + `Show More` pagination on every tier & `Bests` (UX-020 / UX-036).
 * - Warm Copper earned milestone & PR treatment, semantic `palette.warning`/`palette.danger`,
 *   and all feedback routed exclusively through `tactile.ts`.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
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
  getWorkingSetsCount,
  hasCompletedWorkingSets,
  passport,
  resolveCanonicalBodyweightKg,
} from '../../domain';
import type { WorkoutRecord } from '../../domain/types';
import {
  selectMonthlyHistoryBlocks,
  selectQuarterHistoryBlocks,
  selectStatsOverview,
  selectWeeklyHistoryBlocks,
  type HistoryPeriodTier,
  type MonthlyHistoryBlock,
  type QuarterHistoryBlock,
  type StatsRangeKey,
  type WeeklyHistoryBlock,
} from '../../domain/selectors/historyHierarchy';
import {
  selectCalendarDayLookup,
  selectPRLedgerEntries,
} from '../../domain/selectors/train';
import {
  DepthCard,
  MachinedCard,
  RecessedWell,
  SafeScreen,
  ScrubbableRail,
  SwipeableRow,
  TactileButton,
  TactilePressable,
  useBottomDockClearance,
} from '../../kit';
import { useScrollStringHandler } from '../../motion';
import { tactile } from '../../native/tactile';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { useForegroundClock } from '../../state/useForegroundClock';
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

type TimelineRowItem =
  | { readonly kind: 'day'; readonly key: string; readonly workout: WorkoutRecord }
  | { readonly kind: 'week'; readonly key: string; readonly block: WeeklyHistoryBlock }
  | { readonly kind: 'month'; readonly key: string; readonly block: MonthlyHistoryBlock }
  | { readonly kind: 'quarter'; readonly key: string; readonly block: QuarterHistoryBlock };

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
const BESTS_PAGE_SIZE = 30;

export interface HistoryScreenProps {
  readonly hasMiniBar?: boolean;
  readonly isActive?: boolean;
}

export function HistoryScreen({
  hasMiniBar = false,
  isActive = true,
}: HistoryScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const dockClearance = useBottomDockClearance(hasMiniBar);
  const scrollHandler = useScrollStringHandler();
  const { openPhase5Sheet, openFullscreenOverlay } = usePhase5Overlay();
  const { todayKey } = useForegroundClock();

  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const deleteWorkoutRecord = useActiveSessionStore((s) => s.deleteWorkoutRecord);
  const restoreWorkout = useActiveSessionStore((s) => s.restoreWorkout);
  const lastDeletedWorkout = useActiveSessionStore((s) => s.lastDeletedWorkout);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const weights = useMemo(() => profile?.weights ?? [], [profile?.weights]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const [subTab, setSubTab] = useState<HistorySubTab>('timeline');
  const [periodTier, setPeriodTier] = useState<HistoryPeriodTier>('day');
  const [timelineLimit, setTimelineLimit] = useState<number>(TIMELINE_PAGE_SIZE);
  const [bestsLimit, setBestsLimit] = useState<number>(BESTS_PAGE_SIZE);
  const [statsRange, setStatsRange] = useState<StatsRangeKey>('30d');
  const [selectedBarId, setSelectedBarId] = useState<string | null>(null);
  const timelineListRef = useRef<any>(null);
  const subTabScrollRef = useRef<any>(null);

  useEffect(() => {
    if (!isActive) return;
    if (subTab === 'timeline') {
      timelineListRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    } else {
      subTabScrollRef.current?.scrollTo?.({ y: 0, animated: false });
    }
  }, [isActive, subTab, periodTier]);

  // Calendar month navigation
  const initialCalDate = useMemo(() => new Date(), []);
  const [calYear, setCalYear] = useState<number>(initialCalDate.getFullYear());
  const [calMonth0, setCalMonth0] = useState<number>(initialCalDate.getMonth());
  const [selectedCalDateKey, setSelectedCalDateKey] = useState<string>(todayKey);

  // Hub card metrics (cached across inactive tab frames to prevent blank flash — Phase 5.5)
  const cachedLatestWeightRef = useRef<number | null>(null);
  const latestWeightKg = useMemo(() => {
    if (!isActive) return cachedLatestWeightRef.current;
    const next = resolveCanonicalBodyweightKg(weights);
    cachedLatestWeightRef.current = next;
    return next;
  }, [isActive, weights]);

  const cachedPrLedgerRef = useRef<ReturnType<typeof selectPRLedgerEntries>>([]);
  const prLedger = useMemo(() => {
    if (!isActive) return cachedPrLedgerRef.current;
    const next = selectPRLedgerEntries(workouts, customExercises, exerciseBaselines);
    cachedPrLedgerRef.current = next;
    return next;
  }, [isActive, workouts, customExercises, exerciseBaselines]);

  const cachedPassportRef = useRef<ReturnType<typeof passport.computePassport> | null>(null);
  const ironPassport = useMemo(() => {
    if (!isActive || subTab !== 'bests') return cachedPassportRef.current;
    const next = passport.computePassport({ workouts, weights, customExercises });
    cachedPassportRef.current = next;
    return next;
  }, [isActive, subTab, workouts, weights, customExercises]);

  // Completed workouts sorted newest first (cached when inactive for zero-flash tab switching)
  const cachedCompletedDescRef = useRef<WorkoutRecord[]>([]);
  const completedWorkoutsDesc = useMemo(() => {
    if (!isActive) return cachedCompletedDescRef.current;
    const next = workouts
      .filter(hasCompletedWorkingSets)
      .slice()
      .sort((a, b) => {
        const cmp = b.dateKey.localeCompare(a.dateKey);
        if (cmp !== 0) return cmp;
        return (b.endTime ?? '').localeCompare(a.endTime ?? '');
      });
    cachedCompletedDescRef.current = next;
    return next;
  }, [isActive, workouts]);

  // Higher timeline tiers (strictly gated on active tab + selected tier, cached on tab switch)
  const cachedWeeklyRef = useRef<WeeklyHistoryBlock[]>([]);
  const weeklyBlocks = useMemo(() => {
    if (!isActive) return cachedWeeklyRef.current;
    if (subTab !== 'timeline' || periodTier !== 'week') return cachedWeeklyRef.current;
    const next = selectWeeklyHistoryBlocks(workouts, customExercises);
    cachedWeeklyRef.current = next;
    return next;
  }, [isActive, subTab, periodTier, workouts, customExercises]);

  const cachedMonthlyRef = useRef<MonthlyHistoryBlock[]>([]);
  const monthlyBlocks = useMemo(() => {
    if (!isActive) return cachedMonthlyRef.current;
    if (subTab !== 'timeline' || periodTier !== 'month') return cachedMonthlyRef.current;
    const next = selectMonthlyHistoryBlocks(workouts, customExercises);
    cachedMonthlyRef.current = next;
    return next;
  }, [isActive, subTab, periodTier, workouts, customExercises]);

  const cachedQuarterRef = useRef<QuarterHistoryBlock[]>([]);
  const quarterBlocks = useMemo(() => {
    if (!isActive) return cachedQuarterRef.current;
    if (subTab !== 'timeline' || periodTier !== 'quarter') return cachedQuarterRef.current;
    const next = selectQuarterHistoryBlocks(workouts, customExercises);
    cachedQuarterRef.current = next;
    return next;
  }, [isActive, subTab, periodTier, workouts, customExercises]);

  // Unified flat list rows for active Timeline tier
  const timelineTotalCount = useMemo(() => {
    if (periodTier === 'day') return completedWorkoutsDesc.length;
    if (periodTier === 'week') return weeklyBlocks.length;
    if (periodTier === 'month') return monthlyBlocks.length;
    return quarterBlocks.length;
  }, [
    periodTier,
    completedWorkoutsDesc.length,
    weeklyBlocks.length,
    monthlyBlocks.length,
    quarterBlocks.length,
  ]);

  const timelineItems: readonly TimelineRowItem[] = useMemo(() => {
    if (subTab !== 'timeline') return [];
    if (periodTier === 'day') {
      return completedWorkoutsDesc.slice(0, timelineLimit).map((workout) => ({
        kind: 'day' as const,
        key: `day-${workout.id}`,
        workout,
      }));
    }
    if (periodTier === 'week') {
      return weeklyBlocks.slice(0, timelineLimit).map((block) => ({
        kind: 'week' as const,
        key: `week-${block.id}`,
        block,
      }));
    }
    if (periodTier === 'month') {
      return monthlyBlocks.slice(0, timelineLimit).map((block) => ({
        kind: 'month' as const,
        key: `month-${block.id}`,
        block,
      }));
    }
    return quarterBlocks.slice(0, timelineLimit).map((block) => ({
      kind: 'quarter' as const,
      key: `quarter-${block.id}`,
      block,
    }));
  }, [
    subTab,
    periodTier,
    completedWorkoutsDesc,
    weeklyBlocks,
    monthlyBlocks,
    quarterBlocks,
    timelineLimit,
  ]);

  // Calendar lookup & cells (cached when inactive for zero-flash tab switching)
  const cachedCalendarLookupRef = useRef<ReturnType<typeof selectCalendarDayLookup> | null>(null);
  const calendarLookup = useMemo(() => {
    if (!isActive || subTab !== 'calendar') return cachedCalendarLookupRef.current;
    const next = selectCalendarDayLookup(workouts, weights);
    cachedCalendarLookupRef.current = next;
    return next;
  }, [isActive, subTab, workouts, weights]);

  const cachedCalendarCellsRef = useRef<ReturnType<typeof buildMonthCalendarCells>>([]);
  const calendarCells = useMemo(() => {
    if (!isActive || subTab !== 'calendar') return cachedCalendarCellsRef.current;
    const next = buildMonthCalendarCells(calYear, calMonth0);
    cachedCalendarCellsRef.current = next;
    return next;
  }, [isActive, subTab, calYear, calMonth0]);

  const selectedDayWorkouts = useMemo(
    () => calendarLookup?.workoutsByDate.get(selectedCalDateKey) ?? [],
    [calendarLookup, selectedCalDateKey]
  );

  // Stats overview (cached when inactive for zero-flash tab switching)
  const cachedStatsOverviewRef = useRef<ReturnType<typeof selectStatsOverview> | null>(null);
  const statsOverview = useMemo(() => {
    if (!isActive || subTab !== 'stats') return cachedStatsOverviewRef.current;
    const next = selectStatsOverview({
      workouts,
      range: statsRange,
      todayKey,
      customExercises,
    });
    cachedStatsOverviewRef.current = next;
    return next;
  }, [isActive, subTab, workouts, statsRange, todayKey, customExercises]);

  const maxBarVolume = useMemo(
    () =>
      statsOverview
        ? Math.max(1, ...statsOverview.bars.map((b) => b.volumeKg))
        : 1,
    [statsOverview]
  );

  const shiftCalMonth = (delta: number) => {
    tactile.navTap();
    const d = new Date(calYear, calMonth0 + delta, 1, 12, 0, 0);
    setCalYear(d.getFullYear());
    setCalMonth0(d.getMonth());
  };

  const monthPrefix = `${calYear}-${String(calMonth0 + 1).padStart(2, '0')}`;

  const topHeaderBlock = (
    <View style={styles.topStack}>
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

        <TactilePressable
          onPress={() => {
            tactile.navTap();
            openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' });
          }}
          hitSlop={6}
          pressedScale={0.95}
          accessibilityRole="button"
          accessibilityLabel="Import past workouts"
          contentStyle={[
            styles.importPill,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <FileUp size={14} strokeWidth={2} color={palette.textSecondary} />
          <Text style={[styles.importPillText, { color: palette.textPrimary }]}>
            Import
          </Text>
        </TactilePressable>
      </View>

      {/* Equal-Height Twin Hub Cards — Zero Mid-Word Truncation */}
      <View style={styles.hubRow}>
        <TactilePressable
          onPress={() => {
            tactile.navTap();
            openPhase5Sheet({ id: 'weight_trend' });
          }}
          pressedScale={0.975}
          accessibilityRole="button"
          accessibilityLabel="Open Weight Trend"
          style={styles.hubCardSlot}
          contentStyle={styles.hubCardSlot}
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
        </TactilePressable>

        <TactilePressable
          onPress={() => {
            tactile.navTap();
            openPhase5Sheet({ id: 'strength_records' });
          }}
          pressedScale={0.975}
          accessibilityRole="button"
          accessibilityLabel="Open Strength Records"
          style={styles.hubCardSlot}
          contentStyle={styles.hubCardSlot}
        >
          <MachinedCard elevation="L1" padding={13} radius={17} style={styles.hubCardInner}>
            <View style={styles.hubIconRow}>
              <Award size={15} strokeWidth={2} color={palette.copperText} />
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
        </TactilePressable>
      </View>

      {/* Deleted Workout 6s Undo Banner */}
      {lastDeletedWorkout ? (
        <View
          accessibilityRole="alert"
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
              tactile.hydraulicRelease();
              void restoreWorkout(lastDeletedWorkout);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Undo deleting ${lastDeletedWorkout.name}`}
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
    </View>
  );

  const renderTimelineItem = useCallback(
    ({ item }: { item: TimelineRowItem }) => {
      if (item.kind === 'day') {
        const w = item.workout;
        const vol = computeWorkoutVolumeKg(w);
        const sets = getWorkingSetsCount(w);
        return (
          <SwipeableRow
            deleteLabel="Delete"
            radius={16}
            onDelete={() => {
              tactile.hydraulicRelease();
              void deleteWorkoutRecord(w.id);
            }}
          >
            <TactilePressable
              onPress={() => {
                tactile.navTap();
                openFullscreenOverlay({ id: 'workout_detail', workout: w });
              }}
              pressedScale={0.985}
              accessibilityRole="button"
              accessibilityLabel={`${w.name}, ${formatDateShort(w.dateKey)}, ${sets} sets`}
              contentStyle={[
                styles.workoutRowCard,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <View style={styles.flexMin}>
                <Text style={[styles.workoutRowDate, { color: palette.textMuted }]}>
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

              <View style={styles.rowActionsInline}>
                <TactilePressable
                  onPress={(e) => {
                    e.stopPropagation();
                    tactile.navTap();
                    openPhase5Sheet({
                      id: 'poster_studio',
                      target: { scope: 'day', workout: w },
                    });
                  }}
                  hitSlop={8}
                  pressedScale={0.92}
                  accessibilityRole="button"
                  accessibilityLabel={`Share ${w.name} poster`}
                  contentStyle={[
                    styles.shareMiniBtn,
                    { backgroundColor: palette.well, borderColor: palette.border },
                  ]}
                >
                  <Share2 size={15} strokeWidth={2} color={palette.textSecondary} />
                </TactilePressable>
                <ChevronRight size={16} strokeWidth={2} color={palette.textMuted} />
              </View>
            </TactilePressable>
          </SwipeableRow>
        );
      }

      if (item.kind === 'week') {
        const block = item.block;
        return (
          <MachinedCard elevation="L1" padding={14} radius={16}>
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
              <TactilePressable
                onPress={() => {
                  tactile.navTap();
                  openPhase5Sheet({
                    id: 'poster_studio',
                    target: { scope: 'week', block },
                  });
                }}
                hitSlop={8}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel={`Share weekly poster for ${block.rangeLabel}`}
                contentStyle={[
                  styles.shareMiniBtn,
                  { backgroundColor: palette.well, borderColor: palette.border },
                ]}
              >
                <Share2 size={15} strokeWidth={2} color={palette.textSecondary} />
              </TactilePressable>
            </View>
          </MachinedCard>
        );
      }

      if (item.kind === 'month') {
        const block = item.block;
        return (
          <MachinedCard elevation="L1" padding={14} radius={16}>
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
              <TactilePressable
                onPress={() => {
                  tactile.navTap();
                  openPhase5Sheet({
                    id: 'poster_studio',
                    target: { scope: 'month', block },
                  });
                }}
                hitSlop={8}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel={`Share monthly poster for ${block.monthLabel}`}
                contentStyle={[
                  styles.shareMiniBtn,
                  { backgroundColor: palette.well, borderColor: palette.border },
                ]}
              >
                <Share2 size={15} strokeWidth={2} color={palette.textSecondary} />
              </TactilePressable>
            </View>
          </MachinedCard>
        );
      }

      const block = item.block;
      return (
        <MachinedCard elevation="L1" padding={14} radius={16}>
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
            <TactilePressable
              onPress={() => {
                tactile.navTap();
                openPhase5Sheet({
                  id: 'poster_studio',
                  target: { scope: 'quarter', block },
                });
              }}
              hitSlop={8}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel={`Share 3-month poster for ${block.title}`}
              contentStyle={[
                styles.shareMiniBtn,
                { backgroundColor: palette.well, borderColor: palette.border },
              ]}
            >
              <Share2 size={15} strokeWidth={2} color={palette.textSecondary} />
            </TactilePressable>
          </View>
        </MachinedCard>
      );
    },
    [
      deleteWorkoutRecord,
      openFullscreenOverlay,
      openPhase5Sheet,
      palette.border,
      palette.dangerBorder,
      palette.dangerSoft,
      palette.dangerText,
      palette.surface,
      palette.textMuted,
      palette.textPrimary,
      palette.textSecondary,
      palette.well,
      unit,
    ]
  );

  const renderTimelineSeparator = useCallback(
    () => <View style={styles.listGap10} />,
    []
  );

  // Virtualized FlatList path for 4-Tier Timeline (Year-3 450+ workout scalability — UX-036)
  if (subTab === 'timeline') {
    const emptyTierTitle =
      periodTier === 'day'
        ? 'No sessions logged yet'
        : periodTier === 'week'
          ? 'No weekly blocks yet'
          : periodTier === 'month'
            ? 'No monthly blocks yet'
            : 'No 3-month blocks yet';

    return (
      <SafeScreen>
        <Animated.FlatList
          ref={timelineListRef}
          data={timelineItems}
          keyExtractor={(item) => item.key}
          renderItem={renderTimelineItem}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: dockClearance + 24 },
          ]}
          ItemSeparatorComponent={renderTimelineSeparator}
          ListHeaderComponent={
            <View style={styles.timelineHeaderWrap}>
              {topHeaderBlock}
              <View style={styles.chipRow}>
                {TIMELINE_TIERS.map((tier) => {
                  const active = periodTier === tier.id;
                  return (
                    <Pressable
                      key={tier.id}
                      onPress={() => {
                        tactile.navTap();
                        setPeriodTier(tier.id);
                        setTimelineLimit(TIMELINE_PAGE_SIZE);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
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
            </View>
          }
          ListEmptyComponent={
            <DepthCard depthMultiplier={0.75} tiltEnabled padding={20} radius={20}>
              <View style={{ gap: 10 }}>
                <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                  {emptyTierTitle}
                </Text>
                <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                  Finish a session on Train or import past gym notes to build your timeline.
                </Text>
                <TactileButton
                  label="Import Notes or CSV"
                  variant="primary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    tactile.navTap();
                    openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' });
                  }}
                />
              </View>
            </DepthCard>
          }
          ListFooterComponent={
            timelineLimit < timelineTotalCount ? (
              <View style={styles.showMoreWrap}>
                <TactileButton
                  label={`Show More (${timelineTotalCount - timelineLimit} remaining)`}
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    setTimelineLimit((n) => n + TIMELINE_PAGE_SIZE);
                  }}
                />
              </View>
            ) : undefined
          }
        />
      </SafeScreen>
    );
  }

  return (
    <SafeScreen>
      <Animated.ScrollView
        ref={subTabScrollRef}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: dockClearance + 24 },
        ]}
      >
        {topHeaderBlock}

        {/* SUB-TAB 2: INTERACTIVE CALENDAR */}
        {subTab === 'calendar' && calendarLookup ? (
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
                        tactile.navTap();
                        setSelectedCalDateKey(cell.dateKey!);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`Select ${cell.dateKey}${hasWorkouts ? ', workout logged' : ''}`}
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
                      tactile.glide(true);
                      openFullscreenOverlay({ id: 'workout_detail', workout: w });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${w.name}`}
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
        {subTab === 'stats' && statsOverview ? (
          <View style={styles.sectionStack}>
            {/* Inline Timeframe Chips */}
            <View style={styles.chipRow}>
              {STATS_RANGES.map((r) => {
                const active = statsRange === r.id;
                return (
                    <Pressable
                      key={r.id}
                      onPress={() => {
                        tactile.navTap();
                        setStatsRange(r.id);
                        setSelectedBarId(null);
                      }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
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
                <Text
                  style={[
                    styles.kpiFoot,
                    { color: statsOverview.totalPRs > 0 ? palette.copperText : palette.textMuted },
                  ]}
                  numberOfLines={1}
                >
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
                            tactile.navTap();
                            setSelectedBarId(isSel ? null : bar.id);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${bar.workoutName}, ${formatInlineTonnageNoBreak(bar.volumeKg, unit)}`}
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
                                  ? palette.warning
                                  : palette.danger,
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

        {/* SUB-TAB 4: BESTS (WARM COPPER MILESTONES + PAGINATED DUAL-UNIT E1RM) */}
        {subTab === 'bests' && ironPassport ? (
          <View style={styles.sectionStack}>
            <MachinedCard elevation="L1" padding={15} radius={18}>
              <View style={styles.milestoneHeaderRow}>
                <Award size={15} strokeWidth={2} color={palette.copperText} />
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
                            backgroundColor: earned ? palette.copperSoft : palette.well,
                            borderColor: earned ? palette.copper : palette.border,
                          },
                        ]}
                      >
                        {earned ? (
                          <Check size={12} strokeWidth={2.5} color={palette.copperText} />
                        ) : null}
                        <Text
                          style={[
                            styles.stampChipText,
                            {
                              color: earned ? palette.copperText : palette.textSecondary,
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
                  <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                    No personal bests yet
                  </Text>
                  <Text style={[styles.emptySub, { color: palette.textMuted }]}>
                    Log working sets to track Estimated 1-Rep Max records automatically.
                  </Text>
                </MachinedCard>
              ) : (
                <>
                  <MachinedCard elevation="L1" padding={0} radius={18}>
                    {prLedger.slice(0, bestsLimit).map((entry, idx, arr) => (
                      <React.Fragment key={entry.exerciseId}>
                        <TactilePressable
                          onPress={() => {
                            tactile.navTap();
                            openPhase5Sheet({
                              id: 'lift_dossier',
                              exerciseId: entry.exerciseId,
                            });
                          }}
                          pressedScale={0.985}
                          accessibilityRole="button"
                          accessibilityLabel={`${entry.exerciseName}, estimated 1RM ${
                            entry.e1rmKg
                              ? formatE1RM(entry.e1rmKg, unit)
                              : `${entry.topReps} reps`
                          }`}
                          contentStyle={styles.prUnifiedRow}
                        >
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
                                { color: palette.copperText },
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
                        </TactilePressable>
                        {idx < arr.length - 1 ? (
                          <View
                            style={[
                              styles.prRowDivider,
                              { backgroundColor: palette.hairline },
                            ]}
                          />
                        ) : null}
                      </React.Fragment>
                    ))}
                  </MachinedCard>

                  {bestsLimit < prLedger.length ? (
                    <TactileButton
                      label={`Show More (${prLedger.length - bestsLimit} remaining)`}
                      variant="secondary"
                      size="md"
                      fullWidth
                      onPress={() => {
                        setBestsLimit((n) => n + BESTS_PAGE_SIZE);
                      }}
                    />
                  ) : null}
                </>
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
  topStack: {
    gap: 14,
  },
  timelineHeaderWrap: {
    gap: 14,
    marginBottom: 12,
  },
  listGap10: {
    height: 10,
  },
  showMoreWrap: {
    marginTop: 12,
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
    minHeight: 38,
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
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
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
  rowActionsInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shareMiniBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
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
    width: 36,
    height: 36,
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
  prUnifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  prRowDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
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
