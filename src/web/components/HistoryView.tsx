import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flame,
  Pencil,
  Plus,
  Repeat,
  Scale,
  Search,
  Share2,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  compareWeightEntriesChrono,
  computeWorkoutVolumeKg,
  getExerciseHistorySeries,
  getTopMuscles,
  resolveCanonicalBodyweightKg,
} from '../../domain/analytics';
import { computeBodyTrend } from '../../domain/bodyTrend';
import { EXERCISE_CATALOG, getExerciseById } from '../../domain/exercises/catalog';
import {
  formatDateShort,
  formatDuration,
  formatE1RM,
  formatLoadWithUnit,
  formatMuscleLabel,
  kgToUnit,
  unitToKg,
} from '../../domain/formatters';
import { computePassport } from '../../domain/passport';
import { getLocalDateKey } from '../../domain/program';
import type { ImportMode } from '../../domain/textImport';
import { computeExerciseRepMaxTable } from '../../domain/progression';
import { compareExerciseToPriorSession } from '../../domain/workout';
import { buildConsistencyGridModel } from '../../domain/selectors/consistency';
import {
  selectMonthlyHistoryBlocks,
  selectQuarterHistoryBlocks,
  selectStatsOverview,
  selectWeeklyHistoryBlocks,
  type HistoryPeriodTier,
  type StatsRangeKey,
} from '../../domain/selectors/historyHierarchy';
import { selectCalendarDayLookup, selectPRLedgerEntries } from '../../domain/selectors/train';
import type { SetType, WorkoutExercise, WorkoutRecord, WorkoutSet } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  CardSurface,
  FlywheelStepper,
  formatBodyweightOneDecimal,
  formatInlineLoad,
  formatInlineTonnage,
  haptic,
  HelpHint,
  parseSanitizedNumber,
  PhysicsSheet,
  pluralize,
  prefersReducedMotion,
  ScrubbableRail,
  SPRING,
  SwipeableRow,
  TactilePress,
} from '../motion';
import type { PosterExportTarget } from '../posters/posterCanvasRenderer';
import { PosterStudioSheet } from './PosterStudioSheet';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';

interface HistoryViewProps {
  readonly hasMiniBar?: boolean;
  readonly onRepeatWorkout: () => void;
  readonly onGoToTrain?: () => void;
  readonly onOpenImport?: (mode?: ImportMode) => void;
  readonly focusedExerciseId: string | null;
  readonly onClearFocusedExercise: () => void;
  readonly posterWorkoutId: string | null;
  readonly onOpenPoster: (workoutId: string) => void;
  readonly onClosePoster: () => void;
}

type HistoryTab = 'timeline' | 'calendar' | 'stats' | 'prs';

const HISTORY_TABS: readonly { readonly id: HistoryTab; readonly label: string }[] = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'stats', label: 'Stats' },
  { id: 'prs', label: 'Bests' },
];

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

export function HistoryView({
  hasMiniBar = false,
  onRepeatWorkout,
  onGoToTrain,
  onOpenImport,
  focusedExerciseId,
  onClearFocusedExercise,
  posterWorkoutId,
  onOpenPoster,
  onClosePoster,
}: HistoryViewProps) {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const repeatWorkoutSession = useActiveSessionStore((s) => s.repeatWorkoutSession);
  const deleteWorkoutRecord = useActiveSessionStore((s) => s.deleteWorkoutRecord);
  const restoreWorkout = useActiveSessionStore((s) => s.restoreWorkout);
  const lastDeletedWorkout = useActiveSessionStore((s) => s.lastDeletedWorkout);
  const clearDeletedWorkoutUndo = useActiveSessionStore((s) => s.clearDeletedWorkoutUndo);
  const editCompletedWorkoutRecord = useActiveSessionStore((s) => s.editCompletedWorkoutRecord);
  const undoEditWorkoutRecord = useActiveSessionStore((s) => s.undoEditWorkoutRecord);
  const lastEditedWorkoutSnapshot = useActiveSessionStore((s) => s.lastEditedWorkoutSnapshot);
  const clearEditedWorkoutUndo = useActiveSessionStore((s) => s.clearEditedWorkoutUndo);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);
  const deleteWeightEntry = useActiveSessionStore((s) => s.deleteWeightEntry);
  const undoDeleteWeight = useActiveSessionStore((s) => s.undoDeleteWeight);
  const lastDeletedWeight = useActiveSessionStore((s) => s.lastDeletedWeight);
  const setManualExerciseBaseline = useActiveSessionStore((s) => s.setManualExerciseBaseline);
  const clearExerciseBaseline = useActiveSessionStore((s) => s.clearExerciseBaseline);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);

  const reduced = prefersReducedMotion();
  const [tab, setTab] = useState<HistoryTab>('timeline');

  // Guardrail #7: Quiet 4-tier micro-chips inside Timeline
  const [periodTier, setPeriodTier] = useState<HistoryPeriodTier>('day');
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});

  // Stats range
  const [statsRange, setStatsRange] = useState<StatsRangeKey>('30d');
  const [selectedBarId, setSelectedBarId] = useState<string | null>(null);

  // Detail & Post-Session Editor sheets
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutRecord | null>(null);
  const [editingWorkout, setEditingWorkout] = useState<WorkoutRecord | null>(null);
  const [editCompletedTime, setEditCompletedTime] = useState<string>('18:00');
  const [editAddLiftOpen, setEditAddLiftOpen] = useState(false);
  const [editAddLiftQuery, setEditAddLiftQuery] = useState('');
  const [emptySessionDeletePrompt, setEmptySessionDeletePrompt] = useState(false);

  const [pendingRepeatWorkout, setPendingRepeatWorkout] = useState<WorkoutRecord | null>(null);
  const [localDossierExerciseId, setLocalDossierExerciseId] = useState<string | null>(null);
  const [weightSheetOpen, setWeightSheetOpen] = useState(false);
  const [recordSheetOpen, setRecordSheetOpen] = useState(false);
  const [quickWeightVal, setQuickWeightVal] = useState<number>(72.0);
  const [weightNote, setWeightNote] = useState('');
  const undoWorkoutTimerRef = useRef<number | null>(null);
  const undoEditTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!lastDeletedWorkout) return;
    if (undoWorkoutTimerRef.current !== null) {
      window.clearTimeout(undoWorkoutTimerRef.current);
    }
    undoWorkoutTimerRef.current = window.setTimeout(() => {
      clearDeletedWorkoutUndo();
      undoWorkoutTimerRef.current = null;
    }, 6000);
    return () => {
      if (undoWorkoutTimerRef.current !== null) {
        window.clearTimeout(undoWorkoutTimerRef.current);
        undoWorkoutTimerRef.current = null;
      }
    };
  }, [lastDeletedWorkout?.id, clearDeletedWorkoutUndo]);

  useEffect(() => {
    if (!lastEditedWorkoutSnapshot) return;
    if (undoEditTimerRef.current !== null) {
      window.clearTimeout(undoEditTimerRef.current);
    }
    undoEditTimerRef.current = window.setTimeout(() => {
      clearEditedWorkoutUndo();
      undoEditTimerRef.current = null;
    }, 6000);
    return () => {
      if (undoEditTimerRef.current !== null) {
        window.clearTimeout(undoEditTimerRef.current);
        undoEditTimerRef.current = null;
      }
    };
  }, [lastEditedWorkoutSnapshot, clearEditedWorkoutUndo]);

  // Unified 4-tier Mirror Selfie Poster Studio target
  const [posterTarget, setPosterTarget] = useState<PosterExportTarget | null>(null);

  // Calendar Month State
  const todayKey = getLocalDateKey(Date.now());
  const todayDate = new Date();
  const [calYear, setCalYear] = useState(todayDate.getFullYear());
  const [calMonth, setCalMonth] = useState(todayDate.getMonth());
  const [selectedCalendarDateKey, setSelectedCalendarDateKey] = useState<string | null>(todayKey);
  const [showAllMilestones, setShowAllMilestones] = useState(false);
  const [visibleDailyCount, setVisibleDailyCount] = useState(25);
  const [visiblePrCount, setVisiblePrCount] = useState(30);

  const activeDossierId = focusedExerciseId ?? localDossierExerciseId;
  const activeDossierBaseline = activeDossierId ? exerciseBaselines[activeDossierId] ?? null : null;
  const [baselineWeightInput, setBaselineWeightInput] = useState<string>('');
  const [baselineRepsInput, setBaselineRepsInput] = useState<string>('');
  const [baselineSavedToast, setBaselineSavedToast] = useState<string | null>(null);

  useEffect(() => {
    if (!activeDossierId) {
      setBaselineWeightInput('');
      setBaselineRepsInput('');
      setBaselineSavedToast(null);
      return;
    }
    const base = exerciseBaselines[activeDossierId];
    if (base) {
      const displayW =
        base.workingWeightKg !== null && base.workingWeightKg > 0
          ? String(Math.round(kgToUnit(base.workingWeightKg, unit) * 10) / 10)
          : '';
      setBaselineWeightInput(displayW);
      setBaselineRepsInput(base.workingReps > 0 ? String(base.workingReps) : '');
    } else {
      setBaselineWeightInput('');
      setBaselineRepsInput('');
    }
    setBaselineSavedToast(null);
  }, [activeDossierId, activeDossierBaseline?.updatedAt, unit]);

  const workouts = useMemo(
    () =>
      [...(profile?.workouts ?? [])].sort((a, b) => {
        const byDate = b.dateKey.localeCompare(a.dateKey);
        if (byDate !== 0) return byDate;
        const aTime = a.endTime ?? a.startTime ?? '';
        const bTime = b.endTime ?? b.startTime ?? '';
        const byTime = bTime.localeCompare(aTime);
        if (byTime !== 0) return byTime;
        return b.id.localeCompare(a.id);
      }),
    [profile?.workouts]
  );
  const workoutById = useMemo(() => {
    const map = new Map<string, WorkoutRecord>();
    for (const w of workouts) map.set(w.id, w);
    return map;
  }, [workouts]);
  const dailyDateCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of workouts) {
      map.set(w.dateKey, (map.get(w.dateKey) ?? 0) + 1);
    }
    return map;
  }, [workouts]);
  const weightEntries = useMemo(
    () => [...(profile?.weights ?? [])].sort((a, b) => compareWeightEntriesChrono(b, a)),
    [profile?.weights]
  );
  const canonicalWeightKg = useMemo(
    () => resolveCanonicalBodyweightKg(weightEntries),
    [weightEntries]
  );
  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);

  const formatSessionTimeOfDay = (w: WorkoutRecord | undefined): string | null => {
    const iso = w?.endTime ?? w?.startTime;
    if (!iso) return null;
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return null;
    return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  };

  // Sync external posterWorkoutId prop into PosterStudioSheet
  useEffect(() => {
    if (!posterWorkoutId) return;
    const match = workouts.find((w) => w.id === posterWorkoutId) ?? workouts[0] ?? null;
    if (match) {
      setPosterTarget({ scope: 'day', workout: match });
    }
  }, [posterWorkoutId, workouts]);

  const handleClosePosterStudio = () => {
    setPosterTarget(null);
    if (posterWorkoutId) onClosePoster();
  };

  const handleTabChange = (next: HistoryTab) => {
    setTab(next);
  };

  // Pure 4-tier domain selectors (RN-portable)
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

  const statsOverview = useMemo(
    () =>
      selectStatsOverview({
        workouts,
        range: statsRange,
        todayKey,
        customExercises,
        muscleTargets: profile?.muscleTargets,
      }),
    [workouts, statsRange, todayKey, customExercises, profile?.muscleTargets]
  );

  const consistency = useMemo(
    () => buildConsistencyGridModel({ workouts, todayKey }),
    [workouts, todayKey]
  );

  const bodyTrend = useMemo(
    () =>
      computeBodyTrend({
        entries: weightEntries,
        goalKg: profile?.weightGoal?.targetWeightKg ?? null,
        todayKey,
      }),
    [weightEntries, profile?.weightGoal?.targetWeightKg, todayKey]
  );

  const passport = useMemo(
    () => computePassport({ workouts, weights: weightEntries, customExercises }),
    [workouts, weightEntries, customExercises]
  );

  const calendarLookup = useMemo(
    () => selectCalendarDayLookup(workouts, weightEntries),
    [workouts, weightEntries]
  );

  const prLedger = useMemo(
    () => selectPRLedgerEntries(workouts, customExercises),
    [workouts, customExercises]
  );

  const dossierExercise = useMemo(
    () => (activeDossierId ? getExerciseById(activeDossierId, customExercises) : null),
    [activeDossierId, customExercises]
  );
  const dossierHistory = useMemo(
    () =>
      activeDossierId ? getExerciseHistorySeries(workouts, activeDossierId, customExercises) : [],
    [activeDossierId, workouts, customExercises]
  );
  const dossierRepMax = useMemo(
    () =>
      activeDossierId ? computeExerciseRepMaxTable(workouts, activeDossierId, customExercises) : null,
    [activeDossierId, workouts, customExercises]
  );

  const toggleExpand = (id: string) => {
    haptic.tick();
    setExpandedBlockIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Calendar grid helper
  const calendarDays = useMemo(() => {
    const first = new Date(calYear, calMonth, 1);
    const totalDays = new Date(calYear, calMonth + 1, 0).getDate();
    const startOffset = (first.getDay() + 6) % 7; // Mon = 0
    const cells: { key: string; day: number | null; dateKey: string | null }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ key: `pad-${i}`, day: null, dateKey: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dateKey = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ key: dateKey, day: d, dateKey });
    }
    return cells;
  }, [calYear, calMonth]);

  const monthHeading = new Date(calYear, calMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const stepMonth = (delta: number) => {
    haptic.tick();
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
    setSelectedCalendarDateKey(null);
  };

  const openWeightTrend = () => {
    const latest = canonicalWeightKg;
    setQuickWeightVal(
      latest ? Math.round(kgToUnit(latest, unit) * 10) / 10 : unit === 'lb' ? 160.0 : 72.0
    );
    setWeightNote('');
    setWeightSheetOpen(true);
  };

  const savingWeightRef = useRef<boolean>(false);
  const repeatingRef = useRef<boolean>(false);

  const executeRepeatWorkout = async (target: WorkoutRecord) => {
    if (repeatingRef.current) return;
    repeatingRef.current = true;
    try {
      setSelectedWorkout(null);
      setPendingRepeatWorkout(null);
      await repeatWorkoutSession(target, todayKey, Date.now());
      onRepeatWorkout();
    } finally {
      repeatingRef.current = false;
    }
  };

  const handleSaveWeight = async () => {
    if (savingWeightRef.current) return;
    const minBw = unit === 'lb' ? 55 : 25;
    const maxBw = unit === 'lb' ? 660 : 300;
    if (!Number.isFinite(quickWeightVal) || quickWeightVal < minBw || quickWeightVal > maxBw) return;
    savingWeightRef.current = true;
    try {
      await logWeightEntry({
        weightKg: unitToKg(quickWeightVal, unit),
        dateKey: todayKey,
        note: weightNote.trim() || undefined,
      });
      haptic.light();
      setWeightNote('');
    } finally {
      savingWeightRef.current = false;
    }
  };

  const activeBar =
    statsOverview.bars.find((b) => b.id === selectedBarId) ??
    statsOverview.bars[statsOverview.bars.length - 1] ??
    null;

  const maxBarVolume = Math.max(1, ...statsOverview.bars.map((b) => b.volumeKg));

  return (
    <div className={`space-y-5 ${hasMiniBar ? 'pb-40' : 'pb-28'}`}>
      {/* Top Header + Canonical Utility Chips (Weight Trend & Strength Records — Zero Truncation) */}
      <header className="space-y-3.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <h1
              className="font-display text-[28px] leading-none font-medium tracking-tight"
              style={{ color: palette.inkPrimary }}
            >
              History
            </h1>
            <p className="text-[12.5px] mt-1 leading-snug break-words" style={{ color: palette.inkTertiary }}>
              {pluralize(workouts.length, 'session')} logged · {consistency.averageSessionsPerWeek.toFixed(1)} per week
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenImport && (
              <TactilePress
                hapticFeedback="tick"
                onPress={() => onOpenImport('retro_session')}
                className="h-[40px] px-3 rounded-full border text-[12.5px] font-semibold flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <FileText className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                <span>Import</span>
              </TactilePress>
            )}
            {workouts.length > 0 && (
              <TactilePress
                hapticFeedback="tick"
                onPress={() => {
                  if (periodTier === 'week' && weeklyBlocks[0]) {
                    setPosterTarget({ scope: 'week', block: weeklyBlocks[0] });
                  } else if (periodTier === 'month' && monthlyBlocks[0]) {
                    setPosterTarget({ scope: 'month', block: monthlyBlocks[0] });
                  } else if (periodTier === 'quarter' && quarterBlocks[0]) {
                    setPosterTarget({ scope: 'quarter', block: quarterBlocks[0] });
                  } else if (workouts[0]) {
                    setPosterTarget({ scope: 'day', workout: workouts[0] });
                  }
                }}
                className="h-[40px] px-3.5 rounded-full border text-[12.5px] font-semibold flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <Share2 className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                <span>Share</span>
              </TactilePress>
            )}
          </div>
        </div>

        {/* Canonical Utility Pair — locked equal height, p-4, untruncated titles & aligned baselines */}
        <div className="grid grid-cols-2 auto-rows-fr gap-2.5 items-stretch">
          <TactilePress
            surfaceVariant="card"
            showSpecularRim
            tiltMax={1.4}
            scrollSafe
            hapticFeedback="tick"
            onPress={openWeightTrend}
            className="min-w-0 h-full min-h-[84px] rounded-[20px] border p-4 text-left flex flex-col justify-between gap-2.5"
            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
          >
            <div className="flex items-start justify-between gap-1.5 w-full min-w-0">
              <div
                className="flex items-start gap-1.5 min-w-0 flex-1 text-[13px] min-[375px]:text-[13.5px] font-medium leading-tight"
                style={{ color: palette.inkTertiary }}
              >
                <Scale className="w-3.5 h-3.5 shrink-0 mt-[2px]" />
                <span>Weight Trend</span>
              </div>
              <ChevronRight className="w-4 h-4 shrink-0 mt-[1px]" style={{ color: palette.inkMuted }} />
            </div>
            <div
              className="w-full min-w-0 font-mono-num text-[15px] font-bold leading-tight break-words"
              style={{ color: palette.inkPrimary }}
            >
              {canonicalWeightKg !== null
                ? formatBodyweightOneDecimal(canonicalWeightKg, unit)
                : 'Log weight'}
            </div>
          </TactilePress>

          <TactilePress
            surfaceVariant="card"
            showSpecularRim
            tiltMax={1.4}
            scrollSafe
            hapticFeedback="tick"
            onPress={() => setRecordSheetOpen(true)}
            className="min-w-0 h-full min-h-[84px] rounded-[20px] border p-4 text-left flex flex-col justify-between gap-2.5"
            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
          >
            <div className="flex items-start justify-between gap-1.5 w-full min-w-0">
              <div
                className="flex items-start gap-1.5 min-w-0 flex-1 text-[13px] min-[375px]:text-[13.5px] font-medium leading-tight"
                style={{ color: palette.inkTertiary }}
              >
                <Award className="w-3.5 h-3.5 shrink-0 mt-[2px]" />
                <span>Strength Records</span>
              </div>
              <ChevronRight className="w-4 h-4 shrink-0 mt-[1px]" style={{ color: palette.inkMuted }} />
            </div>
            <div
              className="w-full min-w-0 font-mono-num text-[15px] font-bold leading-tight break-words"
              style={{ color: palette.inkPrimary }}
            >
              {passport.clubTotalKg > 0
                ? formatE1RM(passport.clubTotalKg, unit)
                : pluralize(prLedger.length, 'personal best')}
            </div>
          </TactilePress>
        </div>

        {/* Primary Segmented Control (Only ONE heavy rail — Guardrail #7) */}
        <ScrubbableRail
          ariaLabel="History views"
          size="sm"
          outerRadius={14}
          padding={3}
          options={HISTORY_TABS}
          value={tab}
          onChange={handleTabChange}
        />
      </header>

      {/* 1. 4-TIER TIMELINE TAB */}
      {tab === 'timeline' && (
        <motion.div
          key="tab-timeline"
          initial={reduced ? false : { opacity: 0.01 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className="space-y-4"
        >
            {/* Guardrail #7: Quiet Inline Micro-Chips (Daily · Weekly · Monthly · 3 Months) */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {TIMELINE_TIERS.map((tier) => {
                const active = periodTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setPeriodTier(tier.id);
                    }}
                    className="h-[34px] px-3.5 rounded-full text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer border"
                    style={{
                      backgroundColor: active ? palette.ctaFill : 'transparent',
                      borderColor: active ? palette.ctaFill : palette.hairline,
                      color: active ? palette.ctaInk : palette.inkSecondary,
                    }}
                  >
                    {tier.label}
                  </button>
                );
              })}
            </div>

            {/* Safe 6-second Undo Banner after editing a past session */}
            <AnimatePresence>
              {lastEditedWorkoutSnapshot && !lastDeletedWorkout && (
                <motion.div
                  key={`undo-edit-${lastEditedWorkoutSnapshot.prev.id}`}
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={SPRING.pop}
                  className="rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
                  style={{
                    backgroundColor: palette.surfaceElevated,
                    borderColor: palette.hairlineStrong,
                  }}
                >
                  <span className="leading-snug min-w-0" style={{ color: palette.inkSecondary }}>
                    Changes saved ({lastEditedWorkoutSnapshot.label})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      void undoEditWorkoutRecord();
                    }}
                    className="font-semibold underline underline-offset-4 shrink-0 cursor-pointer"
                    style={{ color: palette.sage }}
                  >
                    Undo
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Safe 6-second Undo Banner after swipe-delete */}
            <AnimatePresence>
              {lastDeletedWorkout && (
                <motion.div
                  key={`undo-${lastDeletedWorkout.id}`}
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={SPRING.pop}
                  className="rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
                  style={{
                    backgroundColor: palette.surfaceElevated,
                    borderColor: palette.hairlineStrong,
                  }}
                >
                  <span className="leading-snug min-w-0" style={{ color: palette.inkSecondary }}>
                    Deleted &ldquo;{lastDeletedWorkout.name}&rdquo;
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      void restoreWorkout(lastDeletedWorkout);
                    }}
                    className="font-semibold underline underline-offset-4 shrink-0 cursor-pointer"
                    style={{ color: palette.sage }}
                  >
                    Undo
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {workouts.length === 0 ? (
              <div
                className="rounded-[20px] border p-8 text-center space-y-3"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <p className="text-[15px] font-semibold" style={{ color: palette.inkPrimary }}>
                  No workouts logged yet
                </p>
                <p className="text-[13px] leading-relaxed" style={{ color: palette.inkTertiary }}>
                  Finish your first session on Train to unlock daily logs, weekly rollups, and shareable cards.
                </p>
                {onGoToTrain && (
                  <div className="pt-1">
                    <TactilePress
                      hapticFeedback="light"
                      onPress={onGoToTrain}
                      className="h-[46px] px-6 rounded-full text-[13.5px] font-semibold inline-flex items-center justify-center"
                      style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                    >
                      Start First Workout
                    </TactilePress>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* TIER 1: DAILY SESSIONS (Year-3 windowed for 120 Hz scrolling) */}
                {periodTier === 'day' && (
                  <div className="space-y-3.5">
                    {workouts.slice(0, visibleDailyCount).map((w) => {
                      const vol = formatInlineTonnage(computeWorkoutVolumeKg(w), unit);
                      const setsCount = w.exercises.reduce(
                        (s, ex) => s + ex.sets.filter((st) => st.isCompleted && st.setType !== 'warmup').length,
                        0
                      );
                      const muscles = getTopMuscles(w, 3, customExercises).map(formatMuscleLabel);

                      return (
                        <SwipeableRow
                          key={w.id}
                          deleteLabel="Delete"
                          onDelete={() => void deleteWorkoutRecord(w.id)}
                          borderRadius={20}
                        >
                          <CardSurface
                            as="div"
                            inScrollList
                            maxTiltDeg={0}
                            scrollSafe
                            className="rounded-[20px] border p-4"
                            contentClassName="flex items-start justify-between gap-3"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                haptic.tick();
                                setSelectedWorkout(w);
                              }}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11.5px] font-mono-num" style={{ color: palette.inkTertiary }}>
                                <span>
                                  {formatDateShort(w.dateKey)}
                                  {(dailyDateCounts.get(w.dateKey) ?? 0) > 1 && formatSessionTimeOfDay(w)
                                    ? ` · ${formatSessionTimeOfDay(w)}`
                                    : ''}
                                </span>
                                <span>·</span>
                                <span>{formatDuration(w.durationMinutes)}</span>
                              </div>
                              <div
                                className="text-[16px] font-semibold leading-snug mt-0.5 break-words line-clamp-2"
                                style={{ color: palette.inkPrimary }}
                              >
                                {w.name}
                              </div>
                              <div
                                className="font-mono-num text-[12px] mt-1.5 flex items-center gap-2 flex-wrap"
                                style={{ color: palette.inkSecondary }}
                              >
                                <span>{setsCount} sets</span>
                                <span style={{ color: palette.hairlineStrong }}>·</span>
                                <span>{vol}</span>
                                <span style={{ color: palette.hairlineStrong }}>·</span>
                                <span>{pluralize(w.exercises.length, 'lift')}</span>
                              </div>
                              {muscles.length > 0 && (
                                <p
                                  className="text-[11.5px] mt-1 leading-snug break-words line-clamp-2"
                                  style={{ color: palette.inkTertiary }}
                                >
                                  {muscles.join(' · ')}
                                </p>
                              )}
                            </button>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => {
                                setPosterTarget({ scope: 'day', workout: w });
                                onOpenPoster(w.id);
                              }}
                              aria-label={`Share ${w.name}`}
                              className="w-[42px] h-[42px] rounded-[12px] border flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.wellBorder,
                                color: palette.inkSecondary,
                              }}
                            >
                              <Share2 className="w-4 h-4" />
                            </TactilePress>
                          </CardSurface>
                        </SwipeableRow>
                      );
                    })}
                    {workouts.length > visibleDailyCount && (
                      <TactilePress
                        hapticFeedback="tick"
                        onPress={() => setVisibleDailyCount((n) => n + 25)}
                        className="w-full h-[44px] rounded-full border text-[13px] font-medium flex items-center justify-center"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairlineStrong,
                          color: palette.inkSecondary,
                        }}
                      >
                        Show older workouts ({workouts.length - visibleDailyCount} remaining)
                      </TactilePress>
                    )}
                  </div>
                )}

                {/* TIER 2: WEEKLY ROLLUPS */}
                {periodTier === 'week' && (
                  <div className="space-y-4">
                    {weeklyBlocks.map((block) => {
                      const isExpanded = Boolean(expandedBlockIds[block.id]);
                      return (
                        <CardSurface
                          key={block.id}
                          as="section"
                          inScrollList
                          maxTiltDeg={0}
                          scrollSafe
                          className="rounded-[20px] border p-4"
                          contentClassName="space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3
                                  className="text-[15.5px] font-semibold"
                                  style={{ color: palette.inkPrimary }}
                                >
                                  {block.rangeLabel}
                                </h3>
                                <span
                                  className="font-mono-num text-[11px] font-semibold"
                                  style={{
                                    color:
                                      block.delta.direction === 'up'
                                        ? palette.sage
                                        : palette.inkTertiary,
                                  }}
                                >
                                  {block.delta.label}
                                </span>
                              </div>
                              <p className="font-mono-num text-[12px] mt-0.5" style={{ color: palette.inkSecondary }}>
                                {pluralize(block.sessionCount, 'workout')} · {block.totalSets} sets ·{' '}
                                {formatInlineTonnage(block.totalVolumeKg, unit)} ·{' '}
                                {formatDuration(block.totalDurationMinutes)}
                              </p>
                            </div>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => setPosterTarget({ scope: 'week', block })}
                              aria-label={`Share week ${block.rangeLabel}`}
                              className="h-[38px] px-3 rounded-[11px] border text-[12px] font-medium flex items-center gap-1.5 shrink-0"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.wellBorder,
                                color: palette.inkPrimary,
                              }}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share</span>
                            </TactilePress>
                          </div>

                          {/* 7-Day Activity Mini-Bars */}
                          <div className="grid grid-cols-7 gap-1.5 items-end pt-1">
                            {block.dayCells.map((cell) => (
                              <div key={cell.dateKey} className="flex flex-col items-center gap-1">
                                <div className="w-full h-[38px] flex items-end justify-center">
                                  <div
                                    className="w-full max-w-[22px] rounded-[5px]"
                                    style={{
                                      height: cell.isActive ? `${Math.max(20, Math.round(cell.ratio * 100))}%` : '4px',
                                      backgroundColor: cell.isActive
                                        ? palette.sage
                                        : palette.wellBorder,
                                    }}
                                  />
                                </div>
                                <span
                                  className="font-mono-num text-[10px]"
                                  style={{ color: cell.isActive ? palette.inkPrimary : palette.inkMuted }}
                                >
                                  {cell.weekday.slice(0, 1)}
                                </span>
                              </div>
                            ))}
                          </div>

                          {/* Top Muscles + Expand Sessions */}
                          <div
                            className="flex items-start justify-between gap-2 pt-2 border-t text-[12px]"
                            style={{ borderColor: palette.hairline }}
                          >
                            <span className="leading-snug" style={{ color: palette.inkTertiary }}>
                              {block.topMuscles
                                .slice(0, 3)
                                .map((m) => `${m.label} ${m.pct}%`)
                                .join(' · ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExpand(block.id)}
                              className="inline-flex items-center gap-1 font-medium shrink-0 cursor-pointer"
                              style={{ color: palette.inkSecondary }}
                            >
                              <span>{isExpanded ? 'Hide' : 'Sessions'}</span>
                              <ChevronDown
                                className="w-3.5 h-3.5 transition-transform"
                                style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                              />
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="space-y-1.5 pt-1">
                              {block.sessions.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => setSelectedWorkout(s)}
                                  className="w-full rounded-[12px] border px-3 py-2.5 flex items-center justify-between text-left cursor-pointer"
                                  style={{
                                    backgroundColor: palette.well,
                                    borderColor: palette.wellBorder,
                                  }}
                                >
                                  <div className="min-w-0">
                                    <div
                                      className="text-[13px] font-medium leading-snug"
                                      style={{ color: palette.inkPrimary }}
                                    >
                                      {s.name}
                                    </div>
                                    <div
                                      className="font-mono-num text-[11px]"
                                      style={{ color: palette.inkTertiary }}
                                    >
                                      {formatDateShort(s.dateKey)} · {formatDuration(s.durationMinutes)}
                                    </div>
                                  </div>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.inkMuted }} />
                                </button>
                              ))}
                            </div>
                          )}
                        </CardSurface>
                      );
                    })}
                  </div>
                )}

                {/* TIER 3: MONTHLY REPORTS */}
                {periodTier === 'month' && (
                  <div className="space-y-4">
                    {monthlyBlocks.map((block) => {
                      const isExpanded = Boolean(expandedBlockIds[block.id]);
                      return (
                        <CardSurface
                          key={block.id}
                          as="section"
                          inScrollList
                          maxTiltDeg={0}
                          scrollSafe
                          className="rounded-[20px] border p-4"
                          contentClassName="space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3
                                  className="font-display text-[21px] leading-tight"
                                  style={{ color: palette.inkPrimary }}
                                >
                                  {block.monthLabel}
                                </h3>
                                <span
                                  className="font-mono-num text-[11px] font-semibold"
                                  style={{
                                    color:
                                      block.delta.direction === 'up'
                                        ? palette.sage
                                        : palette.inkTertiary,
                                  }}
                                >
                                  {block.delta.label}
                                </span>
                              </div>
                              <p className="text-[12px] mt-0.5 leading-snug" style={{ color: palette.inkTertiary }}>
                                {block.activeDays} active days · {block.avgSessionsPerWeek} workouts per week
                                {block.totalPRs > 0
                                  ? ` · ${pluralize(block.totalPRs, 'personal best')}`
                                  : ''}
                              </p>
                            </div>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => setPosterTarget({ scope: 'month', block })}
                              aria-label={`Share ${block.monthLabel}`}
                              className="h-[38px] px-3 rounded-[11px] border text-[12px] font-medium flex items-center gap-1.5 shrink-0"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.wellBorder,
                                color: palette.inkPrimary,
                              }}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share</span>
                            </TactilePress>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Workouts
                              </div>
                              <div className="font-mono-num text-[15px] min-[360px]:text-[16px] font-bold" style={{ color: palette.inkPrimary }}>
                                {block.sessionCount}
                              </div>
                            </div>
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Volume
                              </div>
                              <div className="font-mono-num text-[13.5px] min-[360px]:text-[15px] font-bold leading-snug break-words" style={{ color: palette.inkPrimary }}>
                                {formatInlineTonnage(block.totalVolumeKg, unit)}
                              </div>
                            </div>
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Sets
                              </div>
                              <div className="font-mono-num text-[15px] min-[360px]:text-[16px] font-bold" style={{ color: palette.inkPrimary }}>
                                {block.totalSets}
                              </div>
                            </div>
                          </div>

                          {/* Weekly cadence bars inside month */}
                          <div className="grid grid-cols-4 gap-2 items-end pt-1">
                            {block.weeklyBreakdown.slice(0, 4).map((w) => (
                              <div key={w.weekLabel} className="space-y-1">
                                <div className="h-[28px] flex items-end">
                                  <div
                                    className="w-full rounded-[6px]"
                                    style={{
                                      height: w.sessions > 0 ? `${Math.max(22, Math.round(w.ratio * 100))}%` : '4px',
                                      backgroundColor:
                                        w.sessions > 0 ? palette.inkPrimary : palette.wellBorder,
                                      opacity: w.sessions > 0 ? 0.82 : 1,
                                    }}
                                  />
                                </div>
                                <div className="flex items-center justify-between font-mono-num text-[10px]" style={{ color: palette.inkTertiary }}>
                                  <span>{w.weekLabel}</span>
                                  <span>{w.sessions}×</span>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div
                            className="flex items-start justify-between gap-2 pt-2 border-t text-[12px]"
                            style={{ borderColor: palette.hairline }}
                          >
                            <span className="leading-snug" style={{ color: palette.inkTertiary }}>
                              {block.topMuscles
                                .slice(0, 3)
                                .map((m) => `${m.label} ${m.pct}%`)
                                .join(' · ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExpand(block.id)}
                              className="inline-flex items-center gap-1 font-medium shrink-0 cursor-pointer"
                              style={{ color: palette.inkSecondary }}
                            >
                              <span>{isExpanded ? 'Hide' : `${block.sessionCount} sessions`}</span>
                              <ChevronDown
                                className="w-3.5 h-3.5 transition-transform"
                                style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                              />
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="space-y-1.5 pt-1">
                              {block.sessions.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => setSelectedWorkout(s)}
                                  className="w-full rounded-[12px] border px-3 py-2 flex items-center justify-between text-left cursor-pointer"
                                  style={{
                                    backgroundColor: palette.well,
                                    borderColor: palette.wellBorder,
                                  }}
                                >
                                  <div className="min-w-0">
                                    <div className="text-[13px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                                      {s.name}
                                    </div>
                                    <div className="font-mono-num text-[11px]" style={{ color: palette.inkTertiary }}>
                                      {formatDateShort(s.dateKey)}
                                    </div>
                                  </div>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.inkMuted }} />
                                </button>
                              ))}
                            </div>
                          )}
                        </CardSurface>
                      );
                    })}
                  </div>
                )}

                {/* TIER 4: 3-MONTH QUARTERLY BLOCKS */}
                {periodTier === 'quarter' && (
                  <div className="space-y-4">
                    {quarterBlocks.map((block) => {
                      const isExpanded = Boolean(expandedBlockIds[block.id]);
                      return (
                        <CardSurface
                          key={block.id}
                          as="section"
                          inScrollList
                          maxTiltDeg={0}
                          scrollSafe
                          className="rounded-[20px] border p-4"
                          contentClassName="space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3
                                  className="font-display text-[22px] leading-tight"
                                  style={{ color: palette.inkPrimary }}
                                >
                                  {block.title}
                                </h3>
                                <span
                                  className="font-mono-num text-[11px] font-semibold"
                                  style={{
                                    color:
                                      block.delta.direction === 'up'
                                        ? palette.sage
                                        : palette.inkTertiary,
                                  }}
                                >
                                  {block.delta.label}
                                </span>
                              </div>
                              <p className="text-[12px] mt-0.5 leading-snug" style={{ color: palette.inkTertiary }}>
                                {block.rangeLabel} · {formatDuration(block.totalDurationMinutes)} total
                                {block.totalPRs > 0
                                  ? ` · ${pluralize(block.totalPRs, 'personal best')}`
                                  : ''}
                              </p>
                            </div>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => setPosterTarget({ scope: 'quarter', block })}
                              aria-label={`Share ${block.title}`}
                              className="h-[38px] px-3 rounded-[11px] border text-[12px] font-medium flex items-center gap-1.5 shrink-0"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.wellBorder,
                                color: palette.inkPrimary,
                              }}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share</span>
                            </TactilePress>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Sessions
                              </div>
                              <div className="font-mono-num text-[15px] min-[360px]:text-[16px] font-bold" style={{ color: palette.inkPrimary }}>
                                {block.sessionCount}
                              </div>
                            </div>
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Volume
                              </div>
                              <div className="font-mono-num text-[13.5px] min-[360px]:text-[15px] font-bold leading-snug break-words" style={{ color: palette.inkPrimary }}>
                                {formatInlineTonnage(block.totalVolumeKg, unit)}
                              </div>
                            </div>
                            <div
                              className="min-w-0 rounded-[13px] border p-2.5"
                              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                            >
                              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                                Sets
                              </div>
                              <div className="font-mono-num text-[15px] min-[360px]:text-[16px] font-bold" style={{ color: palette.inkPrimary }}>
                                {block.totalSets}
                              </div>
                            </div>
                          </div>

                          {/* 3-Month Comparison Bars */}
                          <div className="grid grid-cols-3 gap-2.5 pt-1">
                            {block.monthSlices.map((m) => (
                              <div
                                key={m.monthPrefix}
                                className="rounded-[12px] border p-2.5 space-y-1.5"
                                style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                              >
                                <div className="flex items-center justify-between text-[11px] font-mono-num">
                                  <span className="font-semibold" style={{ color: palette.inkPrimary }}>
                                    {m.shortMonth}
                                  </span>
                                  <span style={{ color: palette.inkTertiary }}>{m.sessions}×</span>
                                </div>
                                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: palette.surface }}>
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.round(m.ratio * 100)}%`,
                                      backgroundColor: palette.sage,
                                    }}
                                  />
                                </div>
                                <div className="font-mono-num text-[10.5px]" style={{ color: palette.inkSecondary }}>
                                  {m.sets} sets
                                </div>
                              </div>
                            ))}
                          </div>

                          <div
                            className="flex items-start justify-between gap-2 pt-2 border-t text-[12px]"
                            style={{ borderColor: palette.hairline }}
                          >
                            <span className="leading-snug" style={{ color: palette.inkTertiary }}>
                              {block.topMuscles
                                .slice(0, 3)
                                .map((m) => `${m.label} ${m.pct}%`)
                                .join(' · ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExpand(block.id)}
                              className="inline-flex items-center gap-1 font-medium shrink-0 cursor-pointer"
                              style={{ color: palette.inkSecondary }}
                            >
                              <span>{isExpanded ? 'Hide lifts' : 'Key lifts'}</span>
                              <ChevronDown
                                className="w-3.5 h-3.5 transition-transform"
                                style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                              />
                            </button>
                          </div>

                          {isExpanded && block.topLifts.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {block.topLifts.map((lift) => (
                                <div
                                  key={lift.name}
                                  className="rounded-[12px] border px-3 py-2 flex items-start justify-between gap-2 text-[12.5px]"
                                  style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                                >
                                  <span className="font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                                    {lift.name}
                                  </span>
                                  <span className="font-mono-num shrink-0" style={{ color: palette.inkSecondary }}>
                                    {lift.bestWeightKg && lift.bestWeightKg > 0
                                      ? `${formatInlineLoad(lift.bestWeightKg, unit)} × ${lift.bestReps}`
                                      : `Bodyweight × ${lift.bestReps}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardSurface>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}

        {/* 2. CALENDAR TAB */}
        {tab === 'calendar' && (
          <motion.div
            key="tab-calendar"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-5"
          >
            <section
              className="rounded-[20px] border p-4 space-y-3.5"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <div className="flex items-center justify-between">
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => stepMonth(-1)}
                  aria-label="Previous month"
                  className="w-[38px] h-[38px] rounded-[11px] border flex items-center justify-center"
                  style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </TactilePress>
                <span className="font-display text-[20px]" style={{ color: palette.inkPrimary }}>
                  {monthHeading}
                </span>
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => stepMonth(1)}
                  aria-label="Next month"
                  className="w-[38px] h-[38px] rounded-[11px] border flex items-center justify-center"
                  style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                >
                  <ChevronRight className="w-4 h-4" />
                </TactilePress>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAY_HEADERS.map((wd, i) => (
                  <span
                    key={`${wd}-${i}`}
                    className="font-mono-num text-[11px] py-1"
                    style={{ color: palette.inkTertiary }}
                  >
                    {wd}
                  </span>
                ))}
                {calendarDays.map((cell) => {
                  if (!cell.dateKey || cell.day === null) {
                    return <div key={cell.key} className="h-[42px]" />;
                  }
                  const dayWorkouts = calendarLookup.workoutsByDate.get(cell.dateKey) ?? [];
                  const hasWorkout = dayWorkouts.length > 0;
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedCalendarDateKey;

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        setSelectedCalendarDateKey(cell.dateKey);
                      }}
                      className="h-[42px] rounded-[11px] border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
                      style={{
                        backgroundColor: isSelected
                          ? palette.ctaFill
                          : hasWorkout
                            ? palette.well
                            : 'transparent',
                        borderColor: isSelected
                          ? palette.ctaFill
                          : isToday
                            ? palette.inkPrimary
                            : hasWorkout
                              ? palette.hairlineStrong
                              : 'transparent',
                        color: isSelected ? palette.ctaInk : palette.inkPrimary,
                      }}
                    >
                      <span className="font-mono-num text-[12.5px] font-semibold leading-none">
                        {cell.day}
                      </span>
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{
                          backgroundColor: hasWorkout
                            ? isSelected
                              ? palette.ctaInk
                              : palette.sage
                            : 'transparent',
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </section>

            {selectedCalendarDateKey && (() => {
              const list = calendarLookup.workoutsByDate.get(selectedCalendarDateKey) ?? [];
              return (
                <section
                  className="rounded-[20px] border p-4 space-y-2.5"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-mono-num" style={{ color: palette.inkTertiary }}>
                      <CalendarIcon className="w-3.5 h-3.5" />
                      <span>{formatDateShort(selectedCalendarDateKey)}</span>
                    </div>
                    {list.length > 0 && (
                      <span className="font-mono-num text-[11px]" style={{ color: palette.inkMuted }}>
                        {pluralize(list.length, 'session')}
                      </span>
                    )}
                  </div>
                  {list.length === 0 ? (
                    <p className="text-[13px]" style={{ color: palette.inkSecondary }}>
                      Rest day — no workouts logged.
                    </p>
                  ) : (
                    list.map((w) => {
                      const setsCount = w.exercises.reduce(
                        (s, ex) => s + ex.sets.filter((st) => st.isCompleted && st.setType !== 'warmup').length,
                        0
                      );
                      const timeStr = list.length > 1 ? formatSessionTimeOfDay(w) : null;
                      return (
                        <div
                          key={w.id}
                          className="w-full rounded-[14px] border px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                          style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              haptic.tick();
                              setSelectedWorkout(w);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="text-[14.5px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                              {w.name}
                            </div>
                            <div className="font-mono-num text-[11.5px] mt-0.5" style={{ color: palette.inkTertiary }}>
                              {timeStr ? `${timeStr} · ` : ''}
                              {setsCount} sets · {formatDuration(w.durationMinutes)} ·{' '}
                              {formatInlineTonnage(computeWorkoutVolumeKg(w), unit)}
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => {
                                setPosterTarget({ scope: 'day', workout: w });
                                onOpenPoster(w.id);
                              }}
                              aria-label={`Share ${w.name}`}
                              className="w-[36px] h-[36px] rounded-[10px] border flex items-center justify-center"
                              style={{
                                backgroundColor: palette.surface,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </TactilePress>
                            <button
                              type="button"
                              onClick={() => {
                                haptic.tick();
                                setSelectedWorkout(w);
                              }}
                              aria-label={`Inspect ${w.name}`}
                              className="w-[28px] h-[36px] flex items-center justify-center cursor-pointer"
                              style={{ color: palette.inkMuted }}
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </section>
              );
            })()}
          </motion.div>
        )}

        {/* 3. STATS & ANALYTICS TAB (Vast Yet Effortless to Understand) */}
        {tab === 'stats' && (
          <motion.div
            key="tab-stats"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-5"
          >
            {/* Quiet Range Micro-Chips (Clean uncluttered row) */}
            <div className="flex flex-wrap items-center gap-1.5">
              {STATS_RANGES.map((r) => {
                const active = statsRange === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setStatsRange(r.id);
                      setSelectedBarId(null);
                    }}
                    className="h-[34px] px-3.5 rounded-full text-[12px] font-semibold border cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: active ? palette.ctaFill : 'transparent',
                      borderColor: active ? palette.ctaFill : palette.hairline,
                      color: active ? palette.ctaInk : palette.inkSecondary,
                    }}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>

            {/* 4-Metric KPI Strip — Equal-Height Cards, p-4, 3-Tier Vertical Total Volume */}
            <div className="grid grid-cols-2 auto-rows-fr gap-2.5 items-stretch">
              <div
                className="min-w-0 h-full rounded-[16px] border p-4 flex flex-col justify-start"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="text-[11px] leading-tight min-w-0" style={{ color: palette.inkTertiary }}>
                  Workouts
                </div>
                <div
                  className="font-mono-num text-[17.5px] min-[360px]:text-[22px] font-bold leading-tight whitespace-nowrap mt-1"
                  style={{ color: palette.inkPrimary }}
                >
                  {statsOverview.sessionCount}
                </div>
              </div>
              <div
                className="min-w-0 h-full rounded-[16px] border p-4 flex flex-col justify-start"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="text-[11px] leading-tight min-w-0" style={{ color: palette.inkTertiary }}>
                  Total Volume
                </div>
                <div
                  className="font-mono-num text-[17.5px] min-[360px]:text-[22px] font-bold leading-tight whitespace-nowrap mt-1"
                  style={{ color: palette.inkPrimary }}
                >
                  {formatInlineTonnage(statsOverview.totalVolumeKg, unit)}
                </div>
                <div
                  className="font-mono-num text-[11px] font-medium leading-tight mt-1 min-w-0 break-words"
                  style={{
                    color:
                      statsOverview.volumeDelta.direction === 'up'
                        ? palette.sage
                        : palette.inkTertiary,
                  }}
                >
                  {statsOverview.volumeDelta.label}
                </div>
              </div>
              <div
                className="min-w-0 h-full rounded-[16px] border p-4 flex flex-col justify-start"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="text-[11px] leading-tight min-w-0" style={{ color: palette.inkTertiary }}>
                  Working Sets
                </div>
                <div
                  className="font-mono-num text-[17.5px] min-[360px]:text-[22px] font-bold leading-tight whitespace-nowrap mt-1"
                  style={{ color: palette.inkPrimary }}
                >
                  {statsOverview.totalSets}
                </div>
              </div>
              <div
                className="min-w-0 h-full rounded-[16px] border p-4 flex flex-col justify-start"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="text-[11px] leading-tight min-w-0" style={{ color: palette.inkTertiary }}>
                  Average Duration
                </div>
                <div
                  className="font-mono-num text-[17.5px] min-[360px]:text-[22px] font-bold leading-tight whitespace-nowrap mt-1"
                  style={{ color: palette.inkPrimary }}
                >
                  {statsOverview.avgDurationMinutes > 0
                    ? `${statsOverview.avgDurationMinutes}\u00A0min`
                    : '—'}
                </div>
              </div>
            </div>

            {/* Interactive Tap-to-Inspect Volume Chart with Date Labels (Fault-Isolated Boundary) */}
            <WidgetErrorBoundary
              label="Training Charts"
              fallbackHint="Your workout records remain intact above."
            >
            <section
              className="rounded-[20px] border p-4 space-y-3 overflow-hidden"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                    <h2 className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                      Session Volume
                    </h2>
                  </div>
                  {activeBar ? (
                    <p className="font-mono-num text-[12px] mt-0.5" style={{ color: palette.inkSecondary }}>
                      {activeBar.label} · {activeBar.workoutName} ·{' '}
                      {formatInlineTonnage(activeBar.volumeKg, unit)} ({activeBar.sets} sets)
                    </p>
                  ) : (
                    <p className="text-[12px] mt-0.5" style={{ color: palette.inkTertiary }}>
                      No sessions in this window yet
                    </p>
                  )}
                </div>
              </div>

              {statsOverview.bars.length > 0 && (
                <div className="flex items-end gap-2 pt-2 overflow-x-auto no-scrollbar pb-0.5">
                  {statsOverview.bars.slice(-20).map((bar) => {
                    const isFocused = activeBar?.id === bar.id;
                    const heightPct = Math.max(14, Math.round((bar.volumeKg / maxBarVolume) * 100));
                    // Compact date label (e.g. "Dec 9")
                    const shortLabel = bar.label.includes(', ')
                      ? bar.label.split(', ')[1] ?? bar.label
                      : bar.label;
                    return (
                      <button
                        key={bar.id}
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          setSelectedBarId(bar.id);
                        }}
                        aria-label={`${bar.workoutName} on ${bar.label}`}
                        className="flex-1 min-w-[38px] flex flex-col items-center gap-1.5 cursor-pointer group"
                      >
                        <div className="w-full h-[104px] flex items-end justify-center">
                          <span
                            className="w-full max-w-[30px] rounded-t-[6px] transition-all"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: isFocused ? palette.sage : palette.inkPrimary,
                              opacity: isFocused ? 1 : 0.32,
                            }}
                          />
                        </div>
                        <span
                          className="font-mono-num text-[10px] leading-none whitespace-nowrap"
                          style={{
                            color: isFocused ? palette.inkPrimary : palette.inkTertiary,
                            fontWeight: isFocused ? 600 : 400,
                          }}
                        >
                          {shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Muscle Group Balance Card */}
            <section
              className="rounded-[20px] border p-4 space-y-3"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                    Muscle Group Balance
                  </h2>
                  <HelpHint
                    label="Muscle Balance"
                    text="Compares your average weekly hard sets per muscle against your target range so nothing falls behind."
                  />
                </div>
                <span className="text-[11px] shrink-0" style={{ color: palette.inkTertiary }}>
                  Average sets / week
                </span>
              </div>

              <div className="space-y-2.5">
                {statsOverview.muscles.slice(0, 8).map((m) => (
                  <div key={m.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12.5px] min-w-0">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="font-medium" style={{ color: palette.inkPrimary }}>
                          {m.label}
                        </span>
                        <span
                          className="text-[10.5px] font-medium"
                          style={{
                            color:
                              m.status === 'On track'
                                ? palette.sage
                                : m.status === 'High load'
                                  ? palette.muscleLoaded
                                  : palette.inkTertiary,
                          }}
                        >
                          {m.status}
                        </span>
                      </div>
                      <span className="font-mono-num text-[12px] shrink-0" style={{ color: palette.inkSecondary }}>
                        {m.weeklyAvgSets}/{m.targetSets}
                      </span>
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden"
                      style={{ backgroundColor: palette.well }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(3, m.fillPct)}%`,
                          backgroundColor:
                            m.status === 'On track'
                              ? palette.sage
                              : m.status === 'High load'
                                ? palette.muscleLoaded
                                : palette.inkSecondary,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 12-Week Consistency Heatmap */}
            <section
              className="rounded-[20px] border p-4 space-y-2.5"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" style={{ color: palette.sage }} />
                  <h2 className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                    12-Week Consistency
                  </h2>
                </div>
                <span className="font-mono-num text-[11.5px]" style={{ color: palette.inkTertiary }}>
                  {pluralize(consistency.totalSessionsInWindow, 'workout')}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-1">
                {consistency.weeks.slice(-12).map((wk) => (
                  <div key={wk.weekStartKey} className="space-y-1">
                    {wk.cells.map((d) => (
                      <div
                        key={d.dateKey}
                        title={`${d.dateKey}: ${pluralize(d.count, 'workout')}`}
                        className="w-full aspect-square rounded-[3px]"
                        style={{
                          backgroundColor:
                            d.count > 0 ? palette.sage : palette.well,
                          opacity:
                            d.count === 0
                              ? 1
                              : d.count >= 2
                                ? 1
                                : 0.78,
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </section>
            </WidgetErrorBoundary>
          </motion.div>
        )}

        {/* 4. PERSONAL RECORDS (PRs) TAB */}
        {tab === 'prs' && (
          <motion.div
            key="tab-prs"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-3"
          >
            {prLedger.length === 0 ? (
              <div
                className="rounded-[20px] border p-8 text-center space-y-3"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <p className="text-[15px] font-semibold" style={{ color: palette.inkPrimary }}>
                  No personal bests yet
                </p>
                <p className="text-[13px] leading-relaxed" style={{ color: palette.inkSecondary }}>
                  Log working sets to track your all-time personal bests automatically.
                </p>
                {onGoToTrain && (
                  <div className="pt-1">
                    <TactilePress
                      hapticFeedback="light"
                      onPress={onGoToTrain}
                      className="h-[46px] px-6 rounded-full text-[13.5px] font-semibold inline-flex items-center justify-center"
                      style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                    >
                      Start First Workout
                    </TactilePress>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div
                  className="rounded-[18px] border overflow-hidden"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  {prLedger.slice(0, visiblePrCount).map((entry, idx) => (
                    <div key={entry.exerciseId}>
                      {idx > 0 && (
                        <div className="mx-4 h-px" style={{ backgroundColor: palette.hairline }} />
                      )}
                      <TactilePress
                        hapticFeedback="tick"
                        onPress={() => setLocalDossierExerciseId(entry.exerciseId)}
                        className="w-full min-w-0 px-4 py-3.5 text-left flex items-start justify-between gap-3"
                        style={{ backgroundColor: 'transparent' }}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[14.5px] font-semibold leading-snug break-words line-clamp-2"
                            style={{ color: palette.inkPrimary }}
                          >
                            {entry.exerciseName}
                          </div>
                          <div className="font-mono-num text-[11.5px] mt-1 leading-snug break-words" style={{ color: palette.inkTertiary }}>
                            Best:{' '}
                            {entry.topWeightKg && entry.topWeightKg > 0
                              ? `${formatInlineLoad(entry.topWeightKg, unit)} × ${entry.topReps}`
                              : `Bodyweight × ${entry.topReps}`}{' '}
                            · {formatDateShort(entry.dateKey)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-[15px] font-bold whitespace-nowrap" style={{ color: palette.sage }}>
                            {entry.e1rmKg !== null ? formatE1RM(entry.e1rmKg, unit) : `${entry.topReps} reps`}
                          </div>
                          <div className="text-[10.5px] whitespace-nowrap" style={{ color: palette.inkTertiary }}>
                            {entry.e1rmKg !== null ? 'Est. 1-Rep Max' : 'Best reps'}
                          </div>
                        </div>
                      </TactilePress>
                    </div>
                  ))}
                </div>
                {prLedger.length > visiblePrCount && (
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={() => setVisiblePrCount((n) => n + 30)}
                    className="w-full h-[44px] rounded-full border text-[13px] font-medium flex items-center justify-center"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkSecondary,
                    }}
                  >
                    Show more personal bests ({prLedger.length - visiblePrCount} remaining)
                  </TactilePress>
                )}
              </>
            )}
          </motion.div>
        )}

      {/* Workout Detail Sheet */}
      <PhysicsSheet
        open={Boolean(selectedWorkout)}
        onClose={() => setSelectedWorkout(null)}
        title={selectedWorkout?.name ?? 'Workout'}
        subtitle={
          selectedWorkout
            ? `${formatDateShort(selectedWorkout.dateKey)} · ${formatDuration(selectedWorkout.durationMinutes)}`
            : undefined
        }
      >
        {selectedWorkout && (
          <div className="space-y-3.5 pb-3">
            <div className="grid grid-cols-3 gap-2">
              <TactilePress
                hapticFeedback="light"
                onPress={() => {
                  const target = selectedWorkout;
                  if (activeSession) {
                    setSelectedWorkout(null);
                    setPendingRepeatWorkout(target);
                    return;
                  }
                  void executeRepeatWorkout(target);
                }}
                className="h-[46px] rounded-[12px] text-[13px] font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Repeat</span>
              </TactilePress>
              <TactilePress
                hapticFeedback="tick"
                onPress={() => {
                  const target = selectedWorkout;
                  const endDt = target.endTime ? new Date(target.endTime) : new Date();
                  const hhmm = Number.isFinite(endDt.getTime())
                    ? `${String(endDt.getHours()).padStart(2, '0')}:${String(endDt.getMinutes()).padStart(2, '0')}`
                    : '18:00';
                  setSelectedWorkout(null);
                  setEditCompletedTime(hhmm);
                  setEditAddLiftOpen(false);
                  setEditAddLiftQuery('');
                  setEmptySessionDeletePrompt(false);
                  setEditingWorkout(JSON.parse(JSON.stringify(target)) as WorkoutRecord);
                }}
                className="h-[46px] rounded-[12px] border text-[13px] font-semibold flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </TactilePress>
              <TactilePress
                hapticFeedback="tick"
                onPress={() => {
                  const target = selectedWorkout;
                  setSelectedWorkout(null);
                  setPosterTarget({ scope: 'day', workout: target });
                  onOpenPoster(target.id);
                }}
                className="h-[46px] rounded-[12px] border text-[13px] font-semibold flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </TactilePress>
            </div>

            <div
              className="rounded-[16px] border overflow-hidden"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              {selectedWorkout.exercises.map((ex, idx) => {
                const delta = compareExerciseToPriorSession({
                  workouts,
                  targetWorkoutId: selectedWorkout.id,
                  exerciseId: ex.exerciseId,
                  customExercises: profile?.customExercises ?? [],
                  unit,
                });
                const deltaColor =
                  delta.status === 'up'
                    ? palette.sage
                    : delta.status === 'down'
                      ? palette.accent
                      : palette.inkTertiary;
                const deltaBg =
                  delta.status === 'up'
                    ? palette.sageSoft
                    : delta.status === 'down'
                      ? palette.accentSoft
                      : palette.surface;
                return (
                  <div key={ex.id}>
                    {idx > 0 && (
                      <div className="mx-3.5 h-px" style={{ backgroundColor: palette.hairline }} />
                    )}
                    <div className="px-3.5 py-3 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWorkout(null);
                          setLocalDossierExerciseId(ex.exerciseId);
                        }}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <span
                          className="text-[14px] font-semibold min-w-0 truncate"
                          style={{ color: palette.inkPrimary }}
                        >
                          {ex.name}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {delta.status !== 'first' && delta.deltaLabel && (
                            <span
                              className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-[7px] whitespace-nowrap"
                              style={{ backgroundColor: deltaBg, color: deltaColor }}
                            >
                              {delta.deltaLabel}
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.inkMuted }} />
                        </div>
                      </button>
                      <div className="space-y-1">
                        {ex.sets
                          .filter((s) => s.isCompleted)
                          .map((s) => (
                            <div
                              key={s.id}
                              className="flex items-center justify-between font-mono-num text-[12px]"
                              style={{ color: palette.inkSecondary }}
                            >
                              <span>Set {s.setNumber}</span>
                              <span style={{ color: s.isPR ? palette.sage : palette.inkPrimary }}>
                                {s.weightKg && s.weightKg > 0
                                  ? `${formatInlineLoad(s.weightKg, unit)} × ${s.reps}`
                                  : `Bodyweight × ${s.reps}`}
                                {s.isPR ? ' · Personal Best' : ''}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </PhysicsSheet>

      {/* Weight Trend Sheet (with Sparkline + SwipeableRow delete + Undo) */}
      <PhysicsSheet
        open={weightSheetOpen}
        onClose={() => setWeightSheetOpen(false)}
        title="Weight Trend"
        subtitle={
          canonicalWeightKg !== null
            ? `Latest ${formatBodyweightOneDecimal(canonicalWeightKg, unit)} · Smooth trend ${formatBodyweightOneDecimal(bodyTrend.trendKg ?? canonicalWeightKg, unit)}`
            : 'Log weigh-ins to see your smooth moving trend'
        }
      >
        <div className="space-y-4 pb-3">
          {/* Compact SVG Weight Trend Sparkline */}
          {bodyTrend.points.length >= 2 && (() => {
            const pts = bodyTrend.points.slice(-24);
            const values = pts.flatMap((p) => [p.rawKg, p.trendKg]);
            const minV = Math.min(...values);
            const maxV = Math.max(...values);
            const span = Math.max(0.6, maxV - minV);
            const padMin = minV - span * 0.14;
            const padMax = maxV + span * 0.14;
            const W = 320;
            const H = 82;
            const padX = 10;
            const padY = 10;
            const toX = (i: number) =>
              pts.length === 1
                ? W / 2
                : padX + (i / (pts.length - 1)) * (W - padX * 2);
            const toY = (v: number) =>
              H - padY - ((v - padMin) / Math.max(0.1, padMax - padMin)) * (H - padY * 2);

            const trendPath = pts
              .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.trendKg).toFixed(1)}`)
              .join(' ');
            const firstLabel = formatDateShort(pts[0]!.dateKey);
            const lastLabel = formatDateShort(pts[pts.length - 1]!.dateKey);

            return (
              <div
                className="rounded-[16px] border p-3.5 space-y-2"
                style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
              >
                <div className="flex items-center justify-between text-[11px] font-mono-num" style={{ color: palette.inkTertiary }}>
                  <span>{pts.length}-day trend</span>
                  <span>
                    Range {formatBodyweightOneDecimal(minV, unit)} – {formatBodyweightOneDecimal(maxV, unit)}
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="w-full h-[82px] overflow-visible"
                  role="img"
                  aria-label="Bodyweight trend chart"
                >
                  {/* Baseline hairlines */}
                  <line
                    x1={padX}
                    y1={padY}
                    x2={W - padX}
                    y2={padY}
                    stroke={palette.hairline}
                    strokeDasharray="2 3"
                    strokeWidth="1"
                  />
                  <line
                    x1={padX}
                    y1={H - padY}
                    x2={W - padX}
                    y2={H - padY}
                    stroke={palette.hairline}
                    strokeDasharray="2 3"
                    strokeWidth="1"
                  />
                  {/* Smooth EWMA trend line */}
                  <path
                    d={trendPath}
                    fill="none"
                    stroke={palette.sage}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Raw weigh-in markers */}
                  {pts.map((p, i) => (
                    <circle
                      key={p.dateKey}
                      cx={toX(i)}
                      cy={toY(p.rawKg)}
                      r={i === pts.length - 1 ? 3.5 : 2.3}
                      fill={i === pts.length - 1 ? palette.sage : palette.inkSecondary}
                      opacity={i === pts.length - 1 ? 1 : 0.65}
                    />
                  ))}
                </svg>
                <div className="flex items-center justify-between font-mono-num text-[10.5px]" style={{ color: palette.inkMuted }}>
                  <span>{firstLabel}</span>
                  <span>{lastLabel}</span>
                </div>
              </div>
            );
          })()}
          <FlywheelStepper
            label={`Log Today (${unit})`}
            displayValue={quickWeightVal.toFixed(1)}
            unitLabel={unit}
            numericValueForInput={quickWeightVal}
            subtitle={unit === 'kg' ? '±0.1\u00A0kg' : '±0.2\u00A0lb'}
            onStep={(dir) => {
              const inc = unit === 'kg' ? 0.1 : 0.2;
              const minBw = unit === 'lb' ? 55 : 25;
              const maxBw = unit === 'lb' ? 660 : 300;
              setQuickWeightVal((prev) =>
                Math.max(minBw, Math.min(maxBw, Math.round((prev + dir * inc) * 10) / 10)),
              );
            }}
            onDirectInput={(raw) => {
              const minBw = unit === 'lb' ? 55 : 25;
              const maxBw = unit === 'lb' ? 660 : 300;
              const num = parseSanitizedNumber(raw, { min: minBw, max: maxBw, decimals: 1 });
              if (num !== null) {
                setQuickWeightVal(num);
              }
            }}
          />

          <div className="flex gap-2">
            <input
              type="text"
              enterKeyHint="done"
              value={weightNote}
              onChange={(e) => setWeightNote(e.target.value)}
              placeholder="Optional note…"
              className="flex-1 h-[46px] rounded-[13px] border px-3 text-[16px] outline-none"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.hairline,
                color: palette.inkPrimary,
              }}
            />
            <TactilePress
              hapticFeedback="light"
              onPress={() => void handleSaveWeight()}
              className="h-[46px] px-5 rounded-[13px] text-[13.5px] font-semibold shrink-0"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              Save
            </TactilePress>
          </div>

          {lastDeletedWeight && (
            <div
              className="rounded-[12px] border px-3 py-2 flex items-center justify-between text-[12px]"
              style={{ backgroundColor: palette.well, borderColor: palette.hairlineStrong }}
            >
              <span style={{ color: palette.inkSecondary }}>Weigh-in deleted</span>
              <button
                type="button"
                onClick={() => void undoDeleteWeight()}
                className="font-semibold underline cursor-pointer"
                style={{ color: palette.inkPrimary }}
              >
                Undo
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[11.5px]" style={{ color: palette.inkTertiary }}>
              Recent weigh-ins · Swipe left to delete
            </p>
            {weightEntries.slice(0, 14).map((entry) => (
              <SwipeableRow
                key={entry.id}
                deleteLabel="Delete"
                onDelete={() => void deleteWeightEntry(entry.id)}
                borderRadius={13}
              >
                <div
                  className="rounded-[13px] border px-3.5 py-2.5 flex items-center justify-between"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <div>
                    <div className="font-mono-num text-[14px] font-bold" style={{ color: palette.inkPrimary }}>
                      {formatBodyweightOneDecimal(entry.weightKg, unit)}
                    </div>
                    {entry.note && (
                      <div className="text-[11.5px]" style={{ color: palette.inkTertiary }}>
                        {entry.note}
                      </div>
                    )}
                  </div>
                  <span className="font-mono-num text-[11.5px]" style={{ color: palette.inkTertiary }}>
                    {formatDateShort(entry.dateKey)}
                  </span>
                </div>
              </SwipeableRow>
            ))}
          </div>
        </div>
      </PhysicsSheet>

      {/* Strength Records Sheet */}
      <PhysicsSheet
        open={recordSheetOpen}
        onClose={() => {
          setRecordSheetOpen(false);
          setShowAllMilestones(false);
        }}
        title="Strength Records"
        subtitle="Your all-time training totals and Big 3 benchmarks"
      >
        <div className="space-y-3.5 pb-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className="rounded-[15px] border p-3.5"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="text-[11px]" style={{ color: palette.inkTertiary }}>
                Big 3 Total (Est. 1RM)
              </div>
              <div className="font-mono-num text-[22px] font-bold mt-0.5" style={{ color: palette.inkPrimary }}>
                {passport.clubTotalKg > 0 ? formatE1RM(passport.clubTotalKg, unit) : '—'}
              </div>
            </div>
            <div
              className="rounded-[15px] border p-3.5"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="text-[11px]" style={{ color: palette.inkTertiary }}>
                Lifetime Tonnage
              </div>
              <div className="font-mono-num text-[22px] font-bold mt-0.5" style={{ color: palette.inkPrimary }}>
                {formatInlineTonnage(passport.lifetime.tonnageKg, unit)}
              </div>
            </div>
          </div>

          {passport.clubTotalKg <= 0 && (
            <p className="text-[12px] leading-snug px-0.5" style={{ color: palette.inkTertiary }}>
              Log Barbell Squat, Bench Press &amp; Deadlift to unlock your Big 3 Total.
            </p>
          )}

          {(() => {
            // Surface earned milestones first, then active in-progress milestones (highest % first),
            // so achievements are never buried beneath a wall of 0% entries.
            const earned = passport.stamps.filter((s) => Boolean(s.achievedDateKey));
            const inProgress = passport.stamps
              .filter((s) => !s.achievedDateKey && s.progress > 0)
              .sort((a, b) => b.progress - a.progress);
            const upcoming = passport.stamps.filter((s) => !s.achievedDateKey && s.progress <= 0);
            const orderedStamps = [...earned, ...inProgress, ...upcoming];
            const visibleStamps = showAllMilestones ? orderedStamps : orderedStamps.slice(0, 8);

            return (
              <div
                className="rounded-[15px] border p-3.5 space-y-2.5"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="flex items-center justify-between text-[11.5px] pb-0.5" style={{ color: palette.inkTertiary }}>
                  <span>Strength Milestones</span>
                  <span className="font-mono-num">
                    {passport.achievedStamps.length}/{passport.stamps.length} earned
                  </span>
                </div>
                <div className="space-y-2">
                  {visibleStamps.map((stamp) => (
                    <div
                      key={stamp.id}
                      className="flex items-center justify-between gap-2 text-[13px]"
                    >
                      <span
                        className="font-medium leading-snug"
                        style={{
                          color: stamp.achievedDateKey
                            ? palette.inkPrimary
                            : stamp.progress > 0
                              ? palette.inkPrimary
                              : palette.inkSecondary,
                        }}
                      >
                        {stamp.label}
                      </span>
                      <span
                        className="font-mono-num font-bold shrink-0"
                        style={{ color: stamp.achievedDateKey ? palette.sage : palette.inkTertiary }}
                      >
                        {stamp.achievedDateKey
                          ? formatDateShort(stamp.achievedDateKey)
                          : `${Math.round(stamp.progress * 100)}%`}
                      </span>
                    </div>
                  ))}
                </div>
                {orderedStamps.length > 8 && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setShowAllMilestones((v) => !v);
                    }}
                    className="w-full pt-2 border-t text-[12px] font-semibold text-center cursor-pointer"
                    style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                  >
                    {showAllMilestones
                      ? 'Show top milestones'
                      : `Show all ${orderedStamps.length} milestones`}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      </PhysicsSheet>

      {/* Exercise Dossier Sheet */}
      <PhysicsSheet
        open={Boolean(activeDossierId && dossierExercise)}
        onClose={() => {
          setLocalDossierExerciseId(null);
          if (focusedExerciseId) onClearFocusedExercise();
        }}
        title={dossierExercise?.name ?? 'Exercise History'}
        subtitle={
          dossierExercise
            ? `${formatMuscleLabel(dossierExercise.primaryMuscle)} · ${dossierExercise.equipment}`
            : undefined
        }
      >
        {dossierExercise && (
          <div className="space-y-4 pb-3">
            {dossierRepMax &&
              (dossierRepMax.rm1Kg !== null ||
                dossierRepMax.rm5Kg !== null ||
                dossierRepMax.rm8Kg !== null) && (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { rep: 1, kg: dossierRepMax.rm1Kg },
                      { rep: 5, kg: dossierRepMax.rm5Kg },
                      { rep: 8, kg: dossierRepMax.rm8Kg },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.rep}
                      className="rounded-[13px] border p-2.5 text-center"
                      style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                    >
                      <div className="font-mono-num text-[11px]" style={{ color: palette.inkTertiary }}>
                        Est. {item.rep}-Rep Max
                      </div>
                      <div className="font-mono-num text-[15px] font-bold mt-0.5" style={{ color: palette.inkPrimary }}>
                        {item.kg !== null ? formatE1RM(item.kg, unit) : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

            {/* Working Baseline Editor (Manual Override for Ghost Targets & Prefills) */}
            <div
              className="rounded-[15px] border p-3.5 space-y-2.5"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-semibold" style={{ color: palette.inkPrimary }}>
                    Working Baseline
                  </div>
                  <div className="text-[11px]" style={{ color: palette.inkTertiary }}>
                    Prefills Ghost Targets before split history exists
                  </div>
                </div>
                {activeDossierBaseline && (
                  <span
                    className="font-mono-num text-[11.5px] font-semibold px-2 py-0.5 rounded-[7px] shrink-0"
                    style={{
                      backgroundColor: palette.accentSoft,
                      color: palette.accent,
                    }}
                  >
                    {activeDossierBaseline.workingWeightKg && activeDossierBaseline.workingWeightKg > 0
                      ? `${formatLoadWithUnit(activeDossierBaseline.workingWeightKg, unit)}${activeDossierBaseline.workingReps > 0 ? ` × ${activeDossierBaseline.workingReps}` : ''}`
                      : activeDossierBaseline.workingReps > 0
                        ? `BW × ${activeDossierBaseline.workingReps}`
                        : 'Saved'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block min-w-0">
                  <span className="block text-[10.5px] mb-1" style={{ color: palette.inkTertiary }}>
                    Weight ({unit})
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step={unit === 'lb' ? '2.5' : '0.5'}
                    min="0"
                    placeholder={dossierExercise.bodyweight ? 'BW (0)' : 'e.g. 80'}
                    value={baselineWeightInput}
                    onChange={(e) => setBaselineWeightInput(e.target.value)}
                    className="w-full h-[38px] rounded-[10px] border px-2.5 font-mono-num text-[13.5px] outline-none"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  />
                </label>
                <label className="block min-w-0">
                  <span className="block text-[10.5px] mb-1" style={{ color: palette.inkTertiary }}>
                    Target Reps
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="100"
                    placeholder="e.g. 8"
                    value={baselineRepsInput}
                    onChange={(e) => setBaselineRepsInput(e.target.value)}
                    className="w-full h-[38px] rounded-[10px] border px-2.5 font-mono-num text-[13.5px] outline-none"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <TactilePress
                  hapticFeedback="light"
                  onPress={async () => {
                    if (!activeDossierId) return;
                    const parsedW =
                      parseSanitizedNumber(baselineWeightInput, { min: 0, max: 2000, decimals: 2 }) ?? 0;
                    const parsedR = parseSanitizedNumber(baselineRepsInput, {
                      min: 1,
                      max: 100,
                      decimals: 0,
                    });
                    const weightKg =
                      parsedW > 0 ? Math.round(unitToKg(parsedW, unit) * 100) / 100 : 0;
                    const reps = parsedR !== null && parsedR > 0 ? Math.round(parsedR) : undefined;
                    if (weightKg <= 0 && reps === undefined) return;
                    await setManualExerciseBaseline({
                      exerciseId: activeDossierId,
                      weightKg,
                      reps,
                    });
                    setBaselineSavedToast('Working baseline saved');
                  }}
                  className="flex-1 h-[38px] rounded-[10px] text-[12.5px] font-semibold flex items-center justify-center"
                  style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                >
                  Save Baseline
                </TactilePress>
                {activeDossierBaseline && (
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={async () => {
                      if (!activeDossierId) return;
                      await clearExerciseBaseline(activeDossierId);
                      setBaselineWeightInput('');
                      setBaselineRepsInput('');
                      setBaselineSavedToast('Baseline cleared');
                    }}
                    className="h-[38px] px-3.5 rounded-[10px] border text-[12px] font-semibold flex items-center justify-center"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkSecondary,
                    }}
                  >
                    Clear
                  </TactilePress>
                )}
              </div>

              {baselineSavedToast && (
                <div className="text-[11.5px] font-medium" style={{ color: palette.sage }}>
                  {baselineSavedToast}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                Recent Sessions
              </p>
              {dossierHistory.length === 0 ? (
                <p className="text-[13px]" style={{ color: palette.inkTertiary }}>
                  No logged sets for this lift yet.
                </p>
              ) : (() => {
                const recent = dossierHistory.slice(-8).reverse();
                const dateCounts = new Map<string, number>();
                for (const pt of recent) {
                  dateCounts.set(pt.dateKey, (dateCounts.get(pt.dateKey) ?? 0) + 1);
                }
                return (
                  <div
                    className="rounded-[14px] border overflow-hidden"
                    style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                  >
                    {recent.map((pt, idx) => {
                      const duplicateDate = (dateCounts.get(pt.dateKey) ?? 0) > 1;
                      const timeOfDay = duplicateDate
                        ? formatSessionTimeOfDay(workoutById.get(pt.workoutId))
                        : null;
                      return (
                        <div key={`${pt.workoutId}-${pt.dateKey}`}>
                          {idx > 0 && (
                            <div className="mx-3.5 h-px" style={{ backgroundColor: palette.hairline }} />
                          )}
                          <div className="px-3.5 py-2.5 flex items-center justify-between font-mono-num text-[12.5px]">
                            <span style={{ color: palette.inkTertiary }}>
                              {formatDateShort(pt.dateKey)}
                              {timeOfDay ? ` · ${timeOfDay}` : ''}
                            </span>
                            <span className="font-semibold" style={{ color: palette.inkPrimary }}>
                              {pt.topWeightKg && pt.topWeightKg > 0
                                ? `${formatInlineLoad(pt.topWeightKg, unit)} × ${pt.topReps}`
                                : `Bodyweight × ${pt.topReps}`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </PhysicsSheet>

      {/* Replace Active Workout Confirmation Sheet for Repeat (Bug #8) */}
      <PhysicsSheet
        open={Boolean(pendingRepeatWorkout)}
        onClose={() => setPendingRepeatWorkout(null)}
        title="Replace active workout?"
        subtitle={
          activeSession && pendingRepeatWorkout
            ? `You currently have "${activeSession.name}" in progress. Repeating "${pendingRepeatWorkout.name}" will replace it.`
            : undefined
        }
      >
        <div className="space-y-2.5 pb-2">
          <TactilePress
            hapticFeedback="light"
            onPress={() => {
              if (pendingRepeatWorkout) void executeRepeatWorkout(pendingRepeatWorkout);
            }}
            className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center"
            style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
          >
            Repeat Workout
          </TactilePress>
          <TactilePress
            hapticFeedback="tick"
            onPress={() => {
              setPendingRepeatWorkout(null);
              onRepeatWorkout();
            }}
            className="w-full h-[48px] rounded-full border text-[14px] font-medium flex items-center justify-center"
            style={{
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
              backgroundColor: 'transparent',
            }}
          >
            Resume Current Session
          </TactilePress>
        </div>
      </PhysicsSheet>

      {/* Full Post-Session Editor Sheet (Guardrail #5 clamps + empty-session prompt) */}
      <PhysicsSheet
        open={Boolean(editingWorkout)}
        onClose={() => {
          setEditingWorkout(null);
          setEmptySessionDeletePrompt(false);
          setEditAddLiftOpen(false);
        }}
        title="Edit Session"
        subtitle={editingWorkout ? `Update title, time, exercises, or sets` : undefined}
      >
        {editingWorkout && (() => {
          const allCatalog = [...EXERCISE_CATALOG, ...customExercises];
          const q = editAddLiftQuery.trim().toLowerCase();
          const filteredLifts = q
            ? allCatalog
                .filter(
                  (ex) =>
                    ex.name.toLowerCase().includes(q) ||
                    ex.primaryMuscle.toLowerCase().includes(q) ||
                    ex.equipment.toLowerCase().includes(q)
                )
                .slice(0, 20)
            : allCatalog.slice(0, 18);

          const totalEditedSets = editingWorkout.exercises.reduce(
            (sum, ex) => sum + ex.sets.length,
            0
          );

          const moveEditExercise = (fromIdx: number, toIdx: number) => {
            if (toIdx < 0 || toIdx >= editingWorkout.exercises.length) return;
            haptic.tick();
            const next = [...editingWorkout.exercises];
            const [item] = next.splice(fromIdx, 1);
            if (!item) return;
            next.splice(toIdx, 0, item);
            setEditingWorkout({ ...editingWorkout, exercises: next });
          };

          const handleSaveEditedWorkout = async () => {
            if (totalEditedSets === 0) {
              haptic.medium();
              setEmptySessionDeletePrompt(true);
              return;
            }
            const clampedDuration = Math.max(
              1,
              Math.min(360, Math.round(editingWorkout.durationMinutes || 45))
            );
            const [hhStr, mmStr] = editCompletedTime.split(':');
            const hh = Math.max(0, Math.min(23, Number(hhStr) || 18));
            const mm = Math.max(0, Math.min(59, Number(mmStr) || 0));
            const [y, m, d] = editingWorkout.dateKey.split('-').map(Number);
            const localEnd = new Date(y || 2026, (m || 1) - 1, d || 1, hh, mm, 0, 0).getTime();
            const completedAtMs = Math.min(
              Date.now(),
              Number.isFinite(localEnd) ? localEnd : Date.now()
            );
            const startedAtMs = completedAtMs - clampedDuration * 60_000;

            const cleanedExercises: WorkoutExercise[] = editingWorkout.exercises
              .filter((ex) => ex.sets.length > 0)
              .map((ex) => ({
                ...ex,
                sets: ex.sets.map((s, idx) => ({
                  ...s,
                  setNumber: idx + 1,
                  isCompleted: true,
                })),
              }));

            const finalRecord: WorkoutRecord = {
              ...editingWorkout,
              name: editingWorkout.name.trim() || 'Workout',
              durationMinutes: clampedDuration,
              startTime: new Date(startedAtMs).toISOString(),
              endTime: new Date(completedAtMs).toISOString(),
              notes: editingWorkout.notes?.trim() || undefined,
              exercises: cleanedExercises,
            };

            await editCompletedWorkoutRecord(finalRecord);
            haptic.success();
            setEditingWorkout(null);
            setEmptySessionDeletePrompt(false);
          };

          return (
            <div className="space-y-4 pb-4">
              {/* Session Metadata */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold mb-1" style={{ color: palette.inkSecondary }}>
                    Session Title
                  </label>
                  <input
                    type="text"
                    value={editingWorkout.name}
                    onChange={(e) =>
                      setEditingWorkout({ ...editingWorkout, name: e.target.value })
                    }
                    className="w-full h-[42px] rounded-[11px] border px-3 text-[14.5px] font-medium outline-none"
                    style={{
                      backgroundColor: palette.well,
                      borderColor: palette.hairline,
                      color: palette.inkPrimary,
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10.5px] mb-1" style={{ color: palette.inkTertiary }}>
                      Date
                    </label>
                    <input
                      type="date"
                      max={todayKey}
                      value={editingWorkout.dateKey}
                      onChange={(e) =>
                        setEditingWorkout({
                          ...editingWorkout,
                          dateKey: e.target.value || editingWorkout.dateKey,
                        })
                      }
                      className="w-full h-[38px] rounded-[10px] border px-2 font-mono-num text-[12px] outline-none"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                        color: palette.inkPrimary,
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] mb-1" style={{ color: palette.inkTertiary }}>
                      Finished At
                    </label>
                    <input
                      type="time"
                      value={editCompletedTime}
                      onChange={(e) => setEditCompletedTime(e.target.value || editCompletedTime)}
                      className="w-full h-[38px] rounded-[10px] border px-2 font-mono-num text-[12px] outline-none"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                        color: palette.inkPrimary,
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] mb-1" style={{ color: palette.inkTertiary }}>
                      Duration (min)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={360}
                      value={editingWorkout.durationMinutes}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (!Number.isFinite(n)) return;
                        setEditingWorkout({
                          ...editingWorkout,
                          durationMinutes: Math.max(1, Math.min(360, Math.round(n))),
                        });
                      }}
                      className="w-full h-[38px] rounded-[10px] border px-2 font-mono-num text-[12px] outline-none"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                        color: palette.inkPrimary,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold mb-1" style={{ color: palette.inkSecondary }}>
                    Notes
                  </label>
                  <input
                    type="text"
                    value={editingWorkout.notes ?? ''}
                    onChange={(e) =>
                      setEditingWorkout({ ...editingWorkout, notes: e.target.value })
                    }
                    placeholder="Optional session notes…"
                    className="w-full h-[40px] rounded-[11px] border px-3 text-[13.5px] outline-none"
                    style={{
                      backgroundColor: palette.well,
                      borderColor: palette.hairline,
                      color: palette.inkPrimary,
                    }}
                  />
                </div>
              </div>

              {/* Editable Exercises & Sets */}
              <div className="space-y-3">
                {editingWorkout.exercises.map((ex, exIdx) => (
                  <div
                    key={ex.id}
                    className="rounded-[15px] border p-3 space-y-2"
                    style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                        {ex.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={exIdx === 0}
                          onClick={() => moveEditExercise(exIdx, exIdx - 1)}
                          aria-label="Move exercise up"
                          className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer disabled:opacity-30"
                          style={{ color: palette.inkSecondary }}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={exIdx === editingWorkout.exercises.length - 1}
                          onClick={() => moveEditExercise(exIdx, exIdx + 1)}
                          aria-label="Move exercise down"
                          className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer disabled:opacity-30"
                          style={{ color: palette.inkSecondary }}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            haptic.tick();
                            setEmptySessionDeletePrompt(false);
                            setEditingWorkout({
                              ...editingWorkout,
                              exercises: editingWorkout.exercises.filter((_, i) => i !== exIdx),
                            });
                          }}
                          aria-label="Remove exercise"
                          className="w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer"
                          style={{ color: palette.danger }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {ex.sets.map((s, sIdx) => {
                        const displayVal =
                          s.weightKg !== null
                            ? Math.round(kgToUnit(s.weightKg, unit) * 10) / 10
                            : '';
                        return (
                          <div
                            key={s.id}
                            className="rounded-[10px] border px-2 py-1.5 flex flex-wrap items-center gap-1.5"
                            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                          >
                            <span
                              className="font-mono-num text-[11px] font-semibold w-5"
                              style={{ color: palette.inkTertiary }}
                            >
                              {sIdx + 1}
                            </span>
                            <input
                              type="number"
                              step="any"
                              min={0}
                              max={2200}
                              value={displayVal}
                              placeholder="BW"
                              aria-label={`Set ${sIdx + 1} weight in ${unit}`}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const nextKg =
                                  raw.trim() === ''
                                    ? null
                                    : Number.isFinite(Number(raw)) && Number(raw) >= 0
                                      ? Math.round(unitToKg(Math.min(2200, Number(raw)), unit) * 100) / 100
                                      : s.weightKg;
                                setEditingWorkout({
                                  ...editingWorkout,
                                  exercises: editingWorkout.exercises.map((item, i) =>
                                    i === exIdx
                                      ? {
                                          ...item,
                                          sets: item.sets.map((st, j) =>
                                            j === sIdx ? { ...st, weightKg: nextKg } : st
                                          ),
                                        }
                                      : item
                                  ),
                                });
                              }}
                              className="w-[62px] h-[32px] rounded-[8px] border px-2 font-mono-num text-[12px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkPrimary,
                              }}
                            />
                            <span className="text-[11px]" style={{ color: palette.inkTertiary }}>
                              {unit} ×
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={s.reps}
                              aria-label={`Set ${sIdx + 1} reps`}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (!Number.isFinite(n)) return;
                                setEditingWorkout({
                                  ...editingWorkout,
                                  exercises: editingWorkout.exercises.map((item, i) =>
                                    i === exIdx
                                      ? {
                                          ...item,
                                          sets: item.sets.map((st, j) =>
                                            j === sIdx
                                              ? { ...st, reps: Math.max(1, Math.min(200, Math.round(n))) }
                                              : st
                                          ),
                                        }
                                      : item
                                  ),
                                });
                              }}
                              className="w-[50px] h-[32px] rounded-[8px] border px-2 font-mono-num text-[12px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkPrimary,
                              }}
                            />
                            <select
                              value={s.setType}
                              onChange={(e) =>
                                setEditingWorkout({
                                  ...editingWorkout,
                                  exercises: editingWorkout.exercises.map((item, i) =>
                                    i === exIdx
                                      ? {
                                          ...item,
                                          sets: item.sets.map((st, j) =>
                                            j === sIdx
                                              ? { ...st, setType: e.target.value as SetType }
                                              : st
                                          ),
                                        }
                                      : item
                                  ),
                                })
                              }
                              className="h-[32px] rounded-[8px] border px-1.5 text-[11px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <option value="working">Normal</option>
                              <option value="warmup">Warm-up</option>
                              <option value="drop">Drop</option>
                              <option value="failure">Max</option>
                            </select>
                            <select
                              value={s.rir === null || s.rir === undefined ? '' : String(s.rir)}
                              onChange={(e) => {
                                const v = e.target.value;
                                setEditingWorkout({
                                  ...editingWorkout,
                                  exercises: editingWorkout.exercises.map((item, i) =>
                                    i === exIdx
                                      ? {
                                          ...item,
                                          sets: item.sets.map((st, j) =>
                                            j === sIdx
                                              ? {
                                                  ...st,
                                                  rir: v === '' ? null : Number(v),
                                                  effortSelected: v !== '',
                                                }
                                              : st
                                          ),
                                        }
                                      : item
                                  ),
                                });
                              }}
                              className="h-[32px] rounded-[8px] border px-1.5 font-mono-num text-[11px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <option value="">Reps Left —</option>
                              <option value="0">0 left</option>
                              <option value="1">1 left</option>
                              <option value="2">2 left</option>
                              <option value="3">3 left</option>
                              <option value="4">4+ left</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                haptic.tick();
                                setEmptySessionDeletePrompt(false);
                                setEditingWorkout({
                                  ...editingWorkout,
                                  exercises: editingWorkout.exercises.map((item, i) =>
                                    i === exIdx
                                      ? { ...item, sets: item.sets.filter((_, j) => j !== sIdx) }
                                      : item
                                  ),
                                });
                              }}
                              aria-label="Delete set"
                              className="ml-auto w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer"
                              style={{ color: palette.inkTertiary }}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        const prev = ex.sets[ex.sets.length - 1];
                        const newSet: WorkoutSet = {
                          id: `ed_set_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                          setNumber: ex.sets.length + 1,
                          weightKg: prev?.weightKg ?? null,
                          plannedWeightKg: prev?.weightKg ?? null,
                          reps: prev?.reps ?? 8,
                          plannedReps: prev?.reps ?? 8,
                          setType: 'working',
                          isCompleted: true,
                          rir: prev?.rir ?? null,
                          effortSelected: prev?.rir !== null && prev?.rir !== undefined,
                          isPR: false,
                          completedAtMs: null,
                        };
                        setEmptySessionDeletePrompt(false);
                        setEditingWorkout({
                          ...editingWorkout,
                          exercises: editingWorkout.exercises.map((item, i) =>
                            i === exIdx ? { ...item, sets: [...item.sets, newSet] } : item
                          ),
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer"
                      style={{ color: palette.sage }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Set</span>
                    </button>
                  </div>
                ))}
              </div>

              {/* Add Exercise inline drawer */}
              {editAddLiftOpen ? (
                <div
                  className="rounded-[15px] border p-3 space-y-2"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairlineStrong }}
                >
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
                    <input
                      type="text"
                      value={editAddLiftQuery}
                      onChange={(e) => setEditAddLiftQuery(e.target.value)}
                      placeholder="Search exercise to add…"
                      className="flex-1 bg-transparent text-[13.5px] outline-none"
                      style={{ color: palette.inkPrimary }}
                    />
                    <button
                      type="button"
                      onClick={() => setEditAddLiftOpen(false)}
                      className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                      style={{ color: palette.inkTertiary }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-[180px] overflow-y-auto space-y-1">
                    {filteredLifts.map((def) => (
                      <button
                        key={def.id}
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          const newEx: WorkoutExercise = {
                            id: `ed_ex_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                            exerciseId: def.id,
                            name: def.name,
                            primaryMuscle: def.primaryMuscle,
                            secondaryMuscle: def.secondaryMuscle ?? null,
                            equipment: def.equipment,
                            bodyweight: Boolean(def.bodyweight),
                            targetSets: 3,
                            targetReps: '8-10',
                            restSeconds: def.rest ?? 90,
                            supersetGroupId: null,
                            sets: [
                              {
                                id: `ed_set_${Date.now()}_1`,
                                setNumber: 1,
                                weightKg: def.bodyweight ? 0 : 20,
                                plannedWeightKg: def.bodyweight ? 0 : 20,
                                reps: 8,
                                plannedReps: 8,
                                setType: 'working',
                                isCompleted: true,
                                rir: null,
                                effortSelected: false,
                                isPR: false,
                                completedAtMs: null,
                              },
                            ],
                          };
                          setEmptySessionDeletePrompt(false);
                          setEditingWorkout({
                            ...editingWorkout,
                            exercises: [...editingWorkout.exercises, newEx],
                          });
                          setEditAddLiftOpen(false);
                          setEditAddLiftQuery('');
                        }}
                        className="w-full rounded-[10px] border px-3 py-2 text-left flex items-center justify-between text-[13px] cursor-pointer"
                        style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
                      >
                        <span style={{ color: palette.inkPrimary }}>{def.name}</span>
                        <Plus className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    setEditAddLiftOpen(true);
                  }}
                  className="w-full h-[42px] rounded-[12px] border border-dashed text-[12.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ borderColor: palette.hairlineStrong, color: palette.inkSecondary }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Exercise</span>
                </button>
              )}

              {/* Guardrail #5 Empty-Session Confirmation Prompt */}
              {emptySessionDeletePrompt ? (
                <div
                  className="rounded-[15px] border p-3.5 space-y-2.5"
                  style={{ backgroundColor: palette.dangerSoft, borderColor: palette.danger }}
                >
                  <p className="text-[13px] font-medium" style={{ color: palette.inkPrimary }}>
                    This session has no sets left. Delete this empty session?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <TactilePress
                      hapticFeedback="tick"
                      onPress={() => setEmptySessionDeletePrompt(false)}
                      className="h-[42px] rounded-[11px] border text-[13px] font-semibold flex items-center justify-center"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.hairlineStrong,
                        color: palette.inkPrimary,
                      }}
                    >
                      Cancel
                    </TactilePress>
                    <TactilePress
                      hapticFeedback="medium"
                      onPress={async () => {
                        const idToDelete = editingWorkout.id;
                        setEditingWorkout(null);
                        setEmptySessionDeletePrompt(false);
                        await deleteWorkoutRecord(idToDelete);
                      }}
                      className="h-[42px] rounded-[11px] text-[13px] font-semibold flex items-center justify-center"
                      style={{ backgroundColor: palette.danger, color: palette.ground }}
                    >
                      Delete Session
                    </TactilePress>
                  </div>
                </div>
              ) : (
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  onPress={() => void handleSaveEditedWorkout()}
                  className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center shadow-lg"
                  style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                >
                  Save Changes
                </TactilePress>
              )}
            </div>
          );
        })()}
      </PhysicsSheet>

      {/* Unified Mirror Selfie & 4-Tier Share Poster Studio Sheet (Fault-Isolated Boundary) */}
      <WidgetErrorBoundary
        label="Share Poster Studio"
        fallbackHint="Close and retry if image rendering was interrupted."
      >
        <PosterStudioSheet
          open={Boolean(posterTarget)}
          onClose={handleClosePosterStudio}
          target={posterTarget}
          unit={unit}
          customExercises={customExercises}
        />
      </WidgetErrorBoundary>
    </div>
  );
}
