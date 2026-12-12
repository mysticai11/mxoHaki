import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, Reorder, useDragControls } from 'motion/react';
import {
  ArrowRight,
  Check,
  FileUp,
  GripVertical,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { EXERCISE_CATALOG, getExerciseById } from '../../domain/exercises/catalog';
import { formatLoadWithUnit } from '../../domain/formatters';
import {
  addLiftToProgramDay,
  createProgramFromPreset,
  detectSplitPresetId,
  getLocalDateKey,
  removeLiftFromProgramDay,
  SPLIT_PRESETS,
  WEEKDAY_LABELS,
  type SplitPresetId,
} from '../../domain/program';
import { computePhilosophySplitCoverage } from '../../domain/splitBalancer';
import type { ImportMode } from '../../domain/textImport';
import type { ProgramDay, ProgramLift, TrainingProgram } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  CardSurface,
  haptic,
  HelpHint,
  PhysicsSheet,
  pluralize,
  prefersReducedMotion,
  ScrubbableRail,
  SPRING,
  SwipeableRow,
  TactilePress,
} from '../motion';
import { PreWorkoutPreviewSheet } from './PreWorkoutPreviewSheet';
import { SplitBalanceDiffSheet } from './SplitBalanceDiffSheet';

interface ProgramsViewProps {
  readonly hasMiniBar?: boolean;
  readonly onStartWorkout: () => void;
  readonly onOpenLiftDossier: (exerciseId: string) => void;
  readonly onOpenImport?: (mode?: ImportMode) => void;
}

type ProgramSubTab = 'split' | 'simulator' | 'library';

const PROGRAM_SUBTABS: readonly { id: ProgramSubTab; label: string }[] = [
  { id: 'split', label: 'Weekly Split' },
  { id: 'simulator', label: 'Split Balance' },
  { id: 'library', label: 'Lift Library' },
];

function formatCompactRest(sec: number): string {
  const s = Math.max(15, Math.round(sec));
  if (s >= 60) {
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }
  return `${s}s`;
}

function shortDayCalendarLabel(day: ProgramDay): string {
  const title = day.title.toLowerCase();
  if (title.includes('chest')) return 'Chest';
  if (title.includes('leg')) return 'Legs';
  if (title.includes('arm')) return 'Arms';
  if (title.includes('push')) return 'Push';
  if (title.includes('pull')) return 'Pull';
  if (title.includes('upper')) return 'Upper';
  if (title.includes('lower')) return 'Lower';
  if (title.includes('full')) return 'Full';
  if (title.includes('back')) return 'Back';
  if (title.includes('shoulder') || title.includes('delt')) return 'Delts';
  const firstWord = day.title.trim().split(/[\s&/]+/)[0] ?? day.id;
  return firstWord.slice(0, 5);
}

interface ProgramLiftRowProps {
  readonly itemKey: string;
  readonly lift: ProgramLift;
  readonly name: string;
  readonly palette: ReturnType<typeof useTheme>['palette'];
  readonly onInspect: () => void;
  readonly onRemove: () => void;
}

/**
 * Guardrail #3: Scroll-safe Reorder.Item (dragListener={false}) + 48x48 touch-action: none grip
 * + SwipeableRow for swipe-left remove.
 */
function ProgramLiftReorderRow({
  itemKey,
  lift,
  name,
  palette,
  onInspect,
  onRemove,
}: ProgramLiftRowProps) {
  const dragControls = useDragControls();
  return (
    <Reorder.Item
      value={itemKey}
      dragListener={false}
      dragControls={dragControls}
      as="div"
      className="list-none"
    >
      <SwipeableRow
        deleteLabel="Remove"
        onDelete={onRemove}
        borderRadius={13}
      >
        <div
          className="rounded-[13px] pr-3 border flex items-center gap-1"
          style={{
            backgroundColor: palette.well,
            borderColor: palette.wellBorder,
          }}
        >
          <div
            data-drag-handle="true"
            role="button"
            tabIndex={0}
            aria-label={`Drag to reorder ${name}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              haptic.tick();
              dragControls.start(e);
            }}
            style={{ touchAction: 'none', color: palette.inkTertiary }}
            className="w-[48px] h-[54px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <GripVertical className="w-4 h-4" />
          </div>

          <button
            type="button"
            onClick={onInspect}
            className="text-left min-w-0 flex-1 py-2.5 cursor-pointer"
          >
            <div
              className="text-[14px] font-medium leading-snug break-words line-clamp-2"
              style={{ color: palette.inkPrimary }}
            >
              {name}
            </div>
            <div
              className="font-mono-num text-[11px] mt-0.5"
              style={{ color: palette.inkTertiary }}
            >
              {lift.sets} sets · {lift.repMin}–{lift.repMax} reps · {formatCompactRest(lift.restSec)}{'\u00A0'}rest
            </div>
          </button>
        </div>
      </SwipeableRow>
    </Reorder.Item>
  );
}

const MUSCLE_FILTERS = [
  'all',
  'chest',
  'back',
  'shoulders',
  'quads',
  'hamstrings',
  'glutes',
  'biceps',
  'triceps',
  'calves',
  'core',
] as const;

export function ProgramsView({
  hasMiniBar = false,
  onStartWorkout,
  onOpenLiftDossier,
  onOpenImport,
}: ProgramsViewProps) {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const profile = useActiveSessionStore((s) => s.profile);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);

  const reduced = prefersReducedMotion();
  const [subTab, setSubTab] = useState<ProgramSubTab>('split');

  const [presetSheetOpen, setPresetSheetOpen] = useState(false);
  const [balanceSheetOpen, setBalanceSheetOpen] = useState(false);
  const [previewDay, setPreviewDay] = useState<ProgramDay | null>(null);
  const [addingToDayId, setAddingToDayId] = useState<string | null>(null);
  const [addExerciseQuery, setAddExerciseQuery] = useState('');
  const [pendingStartDay, setPendingStartDay] = useState<ProgramDay | null>(null);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<string>('all');
  const [visibleLibCount, setVisibleLibCount] = useState<number>(40);
  const [undoProgramSnapshot, setUndoProgramSnapshot] = useState<{
    readonly prevProgram: TrainingProgram;
    readonly label: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setVisibleLibCount(40);
  }, [libraryQuery, muscleFilter]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const program = profile?.program ?? null;
  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);
  const activePresetId = useMemo(() => detectSplitPresetId(program), [program]);
  const todayWeekday = new Date().getDay();

  const handleSubTabChange = (next: ProgramSubTab) => {
    setSubTab(next);
  };

  const cycleBreakdown = useMemo(() => {
    if (!program) return { trainingDays: 0, restDays: 7 };
    let trainingDays = 0;
    for (const wd of WEEKDAY_LABELS) {
      const slot = program.weekSchedule[String(wd.day)];
      const hasDay = Boolean(slot && 'dayId' in slot && program.days.some((d) => d.id === slot.dayId));
      if (hasDay) trainingDays += 1;
    }
    return { trainingDays, restDays: Math.max(0, 7 - trainingDays) };
  }, [program]);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);

  const philosophyCoverage = useMemo(() => {
    if (!program) return null;
    return computePhilosophySplitCoverage({
      program,
      workouts,
      volumeLandmarkPreset,
      customExercises,
    });
  }, [program, workouts, volumeLandmarkPreset, customExercises]);

  const filteredExercises = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    return all.filter((ex) => {
      if (muscleFilter !== 'all' && ex.primaryMuscle !== muscleFilter) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.primaryMuscle.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
      );
    });
  }, [libraryQuery, muscleFilter, customExercises]);

  // Isolated catalog search for "Add Exercise to Day" modal — never polluted by Lift Library muscleFilter
  const dayModalExercises = useMemo(() => {
    const q = addExerciseQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (!q) return all;
    return all.filter(
      (ex) =>
        ex.name.toLowerCase().includes(q) ||
        ex.primaryMuscle.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
    );
  }, [addExerciseQuery, customExercises]);

  const openPreviewForDay = (day: ProgramDay) => {
    setPendingStartDay(null);
    setPreviewDay(day);
  };

  const handleApplyPreset = async (presetId: SplitPresetId) => {
    const next = createProgramFromPreset(presetId);
    await updateProgram(next);
    haptic.light();
    setPresetSheetOpen(false);
  };

  if (!program) return null;

  return (
    <div className={`space-y-5 ${hasMiniBar ? 'pb-40' : 'pb-28'}`}>
      {/* Editorial Header — Full-Width Split Title (Zero 3-line crushing) */}
      <header className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
          <p
            className="font-mono-num text-[10.5px] uppercase tracking-[0.08em] min-w-0"
            style={{ color: palette.inkTertiary }}
          >
            {pluralize(cycleBreakdown.trainingDays, 'workout day')} ·{' '}
            {pluralize(cycleBreakdown.restDays, 'rest day')}
          </p>

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {onOpenImport && (
              <TactilePress
                hapticFeedback="tick"
                onPress={() => onOpenImport('baseline')}
                className="h-[34px] px-2.5 rounded-full border text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                  color: palette.inkSecondary,
                }}
              >
                <FileUp className="w-3.5 h-3.5 shrink-0" />
                <span>Import</span>
              </TactilePress>
            )}
            <TactilePress
              hapticFeedback="tick"
              onPress={() => setPresetSheetOpen(true)}
              className="h-[34px] px-3 rounded-full border text-[11.5px] font-semibold whitespace-nowrap shrink-0"
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.hairlineStrong,
                color: palette.inkPrimary,
              }}
            >
              Change Split
            </TactilePress>
          </div>
        </div>

        <h1
          className="font-display text-[26px] font-medium leading-[1.15] tracking-tight"
          style={{ color: palette.inkPrimary }}
        >
          {program.name}
        </h1>
      </header>

      {/* Concentric ScrubbableRail */}
      <ScrubbableRail
        ariaLabel="Plan section"
        outerRadius={15}
        padding={4}
        options={PROGRAM_SUBTABS}
        value={subTab}
        onChange={handleSubTabChange}
      />

      {/* Synchronous Sub-Tab Content */}
      {/* TAB 1: MY PLAN */}
      {subTab === 'split' && (
        <motion.div
          key="split"
          initial={reduced ? false : { opacity: 0.01 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className="space-y-5"
        >
            {/* 7-Day Weekly Overview */}
            <CardSurface
              as="div"
              maxTiltDeg={0}
              scrollSafe
              className="rounded-[20px] border p-2.5"
              contentClassName="grid grid-cols-7 gap-1"
            >
              {WEEKDAY_LABELS.map((wd) => {
                const slot = program.weekSchedule[String(wd.day)];
                const day =
                  slot && 'dayId' in slot ? program.days.find((d) => d.id === slot.dayId) : null;
                const isToday = wd.day === todayWeekday;
                return (
                  <div
                    key={wd.day}
                    className="min-w-0 overflow-hidden rounded-[11px] py-2 px-0.5 text-center border relative"
                    style={{
                      backgroundColor: isToday
                        ? palette.ctaFill
                        : day
                          ? palette.surfaceElevated
                          : palette.well,
                      borderColor: isToday
                        ? palette.ctaFill
                        : day
                          ? palette.hairlineStrong
                          : palette.wellBorder,
                    }}
                  >
                    <div
                      className="font-mono-num text-[9.5px] uppercase truncate"
                      style={{ color: isToday ? palette.ctaInk : palette.inkTertiary }}
                    >
                      {wd.short}
                    </div>
                    <div
                      className="text-[10px] font-semibold truncate mt-1 px-0.5"
                      style={{
                        color: isToday
                          ? palette.ctaInk
                          : day
                            ? palette.inkPrimary
                            : palette.inkMuted,
                      }}
                    >
                      {day ? shortDayCalendarLabel(day) : 'Rest'}
                    </div>
                  </div>
                );
              })}
            </CardSurface>

            {undoProgramSnapshot && (
              <div
                className="rounded-[14px] border px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px]"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                }}
              >
                <span className="leading-snug" style={{ color: palette.inkSecondary }}>
                  Removed {undoProgramSnapshot.label}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    void updateProgram(undoProgramSnapshot.prevProgram);
                    setUndoProgramSnapshot(null);
                  }}
                  className="font-semibold underline shrink-0 cursor-pointer"
                  style={{ color: palette.inkPrimary }}
                >
                  Undo
                </button>
              </div>
            )}

            {/* Workout Day Cards */}
            <div className="space-y-4">
              {program.days.map((day) => (
                  <CardSurface
                  key={day.id}
                  as="section"
                  inScrollList
                  maxTiltDeg={0}
                  scrollSafe
                  className="rounded-[20px] border p-5"
                  contentClassName="space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-mono-num text-[10.5px] uppercase tracking-[0.12em]"
                        style={{ color: palette.inkTertiary }}
                      >
                        {pluralize(day.lifts.length, 'exercise')}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <TactilePress
                          hapticFeedback="tick"
                          onPress={() => {
                            setAddExerciseQuery('');
                            setAddingToDayId(day.id);
                          }}
                          className="h-[34px] px-2.5 rounded-full border text-[12px] font-medium flex items-center gap-1"
                          style={{
                            borderColor: palette.hairlineStrong,
                            color: palette.inkSecondary,
                            backgroundColor: palette.well,
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </TactilePress>
                        <TactilePress
                          surfaceVariant="keycap"
                          showSpecularRim
                          hapticFeedback="light"
                          onPress={() => {
                            if (activeSession) {
                              setPendingStartDay(day);
                              return;
                            }
                            openPreviewForDay(day);
                          }}
                          className="h-[34px] px-3.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5"
                          style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Start</span>
                        </TactilePress>
                      </div>
                    </div>

                    <h2
                      className="font-display text-[21px] font-medium leading-tight break-words line-clamp-2"
                      style={{ color: palette.inkPrimary }}
                    >
                      {day.title}
                    </h2>
                  </div>

                  {/* Scroll-safe Drag-to-Reorder + Swipe-to-Remove Exercise List (Guardrail #3) */}
                  <Reorder.Group
                    axis="y"
                    values={day.lifts.map((lift, i) => `${day.id}-${lift.exerciseId}-${i}`)}
                    onReorder={(nextKeys) => {
                      const prevKeys = day.lifts.map(
                        (lift, i) => `${day.id}-${lift.exerciseId}-${i}`
                      );
                      const nextLifts: ProgramLift[] = [];
                      for (const key of nextKeys) {
                        const oldIdx = prevKeys.indexOf(key);
                        if (oldIdx >= 0 && day.lifts[oldIdx]) {
                          nextLifts.push(day.lifts[oldIdx]!);
                        }
                      }
                      if (nextLifts.length !== day.lifts.length) return;
                      haptic.tick();
                      const updated: TrainingProgram = {
                        ...program,
                        days: program.days.map((d) =>
                          d.id === day.id ? { ...d, lifts: nextLifts } : d
                        ),
                      };
                      void updateProgram(updated);
                    }}
                    as="div"
                    className="space-y-1.5"
                  >
                    {day.lifts.map((lift, liftIdx) => {
                      const def = getExerciseById(lift.exerciseId, customExercises);
                      const itemKey = `${day.id}-${lift.exerciseId}-${liftIdx}`;
                      return (
                        <ProgramLiftReorderRow
                          key={itemKey}
                          itemKey={itemKey}
                          lift={lift}
                          name={def?.name ?? lift.exerciseId}
                          palette={palette}
                          onInspect={() => {
                            haptic.tick();
                            onOpenLiftDossier(lift.exerciseId);
                          }}
                          onRemove={() => {
                            haptic.medium();
                            const snap = {
                              prevProgram: program,
                              label: def?.name ?? 'exercise',
                            };
                            setUndoProgramSnapshot(snap);
                            if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
                            undoTimerRef.current = window.setTimeout(
                              () => setUndoProgramSnapshot(null),
                              4500
                            );
                            const updated = removeLiftFromProgramDay(program, day.id, liftIdx);
                            void updateProgram(updated);
                          }}
                        />
                      );
                    })}
                  </Reorder.Group>
                </CardSurface>
              ))}
            </div>
          </motion.div>
        )}

        {/* TAB 2: SPLIT BALANCE (Unified Philosophy-Aware Target Coverage Engine) */}
        {subTab === 'simulator' && philosophyCoverage && (
          <motion.section
            key="simulator"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="rounded-[20px] border p-4 space-y-4"
            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <p
                    className="font-mono-num text-[10px] uppercase tracking-[0.14em]"
                    style={{ color: palette.inkTertiary }}
                  >
                    {philosophyCoverage.philosophy.shortLabel}
                  </p>
                  <HelpHint
                    label="Weekly Muscle Balance"
                    text="Target ranges match your detected training style so Balance My Split and your weekly score always agree."
                  />
                </div>
                <h2
                  className="font-display text-[21px] font-medium mt-0.5"
                  style={{ color: palette.inkPrimary }}
                >
                  Target Set Coverage
                </h2>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-num text-[22px] font-semibold" style={{ color: palette.sage }}>
                  {philosophyCoverage.score}/{philosophyCoverage.totalGroups}
                </div>
                <div
                  className="font-mono-num text-[10px] uppercase tracking-wider"
                  style={{ color: palette.inkTertiary }}
                >
                  On Track
                </div>
              </div>
            </div>

            {undoProgramSnapshot && (
              <div
                className="rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px]"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                }}
              >
                <span className="leading-snug" style={{ color: palette.inkSecondary }}>
                  {undoProgramSnapshot.label}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    haptic.tick();
                    void updateProgram(undoProgramSnapshot.prevProgram);
                    setUndoProgramSnapshot(null);
                  }}
                  className="font-semibold underline shrink-0 cursor-pointer"
                  style={{ color: palette.inkPrimary }}
                >
                  Undo
                </button>
              </div>
            )}

            {/* 1-Tap Philosophy-Preserving Split Auto-Balancer CTA */}
            <TactilePress
              surfaceVariant="keycap"
              showSpecularRim
              hapticFeedback="light"
              onPress={() => setBalanceSheetOpen(true)}
              className="w-full h-[50px] rounded-full text-[14.5px] font-semibold flex items-center justify-center gap-2 shadow-md"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Balance My Split</span>
            </TactilePress>

            <div
              className="rounded-[14px] border px-3.5 py-2.5 text-[12.5px] leading-snug"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.hairlineStrong,
                color: palette.inkSecondary,
              }}
            >
              <span className="font-semibold" style={{ color: palette.inkPrimary }}>
                {philosophyCoverage.philosophy.label}:
              </span>{' '}
              {philosophyCoverage.coachingTip}
            </div>

            <div className="space-y-2">
              {philosophyCoverage.muscles.map((band, idx) => {
                const pct =
                  band.maxTarget > 0
                    ? Math.min(100, Math.round((band.sets / band.maxTarget) * 100))
                    : 0;
                const statusColor =
                  band.status === 'optimal'
                    ? palette.sage
                    : band.status === 'high'
                      ? palette.muscleLoaded
                      : palette.inkSecondary;

                const statusLabel =
                  band.status === 'optimal'
                    ? 'Good range'
                    : band.status === 'high'
                      ? 'High'
                      : 'A bit low';

                return (
                  <div
                    key={band.muscle}
                    className="rounded-[14px] p-3.5 border"
                    style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px] mb-1.5">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="font-semibold capitalize" style={{ color: palette.inkPrimary }}>
                          {band.muscle.replace('_', ' ')}
                        </span>
                        <span
                          className="text-[10.5px] font-medium px-1.5 py-0.5 rounded-[6px] shrink-0"
                          style={{
                            backgroundColor:
                              band.status === 'optimal' ? palette.sageSoft : palette.surface,
                            color: statusColor,
                          }}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <span className="font-mono-num text-[11px] shrink-0" style={{ color: palette.inkTertiary }}>
                        Goal: {band.minTarget}–{band.maxTarget}&nbsp;sets
                      </span>
                    </div>

                    <div className="flex items-center justify-between font-mono-num text-[11px] mb-2">
                      <span className="font-semibold" style={{ color: statusColor }}>
                        {band.sets.toFixed(1)}&nbsp;sets/week
                      </span>
                      <span style={{ color: palette.inkTertiary }}>
                        {philosophyCoverage.philosophy.shortLabel}
                      </span>
                    </div>

                    <div
                      className="h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: palette.surface }}
                    >
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: Math.max(0.03, pct / 100) }}
                        transition={{ ...SPRING.settle, delay: Math.min(idx * 0.028, 0.25) }}
                        className="h-full rounded-full"
                        style={{
                          width: '100%',
                          transformOrigin: 'left center',
                          backgroundColor: statusColor,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}

        {/* TAB 3: EXERCISES */}
        {subTab === 'library' && (
          <motion.div
            key="library"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-3"
          >
            <div
              className="flex items-center gap-2 rounded-[14px] border px-3.5 h-[48px]"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
              <input
                type="text"
                enterKeyHint="search"
                autoComplete="off"
                value={libraryQuery}
                onChange={(e) => setLibraryQuery(e.target.value)}
                placeholder={`Search ${EXERCISE_CATALOG.length + customExercises.length} exercises…`}
                className="w-full bg-transparent text-[16px] outline-none"
                style={{ color: palette.inkPrimary }}
              />
              {libraryQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLibraryQuery('')}
                  aria-label="Clear search"
                  className="w-8 h-8 -mr-1.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                  style={{ color: palette.inkTertiary }}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Horizontal Muscle Filter Strip */}
            <div className="relative">
              <div className="flex gap-1.5 overflow-x-auto pb-1 pr-8 no-scrollbar">
                {MUSCLE_FILTERS.map((m) => {
                  const active = muscleFilter === m;
                  return (
                    <TactilePress
                      key={m}
                      hapticFeedback="tick"
                      onPress={() => setMuscleFilter(m)}
                      className="shrink-0 min-h-[40px] px-3.5 rounded-full border text-[12px] font-medium capitalize transition-colors"
                      style={{
                        backgroundColor: active ? palette.ctaFill : palette.surface,
                        borderColor: active ? palette.ctaFill : palette.hairline,
                        color: active ? palette.ctaInk : palette.inkTertiary,
                      }}
                    >
                      {m === 'all' ? 'All Muscles' : m}
                    </TactilePress>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${palette.canvas} 100%)`,
                }}
              />
            </div>

            <div className="space-y-2">
              {filteredExercises.length === 0 ? (
                <div
                  className="rounded-[14px] border p-6 text-center space-y-2"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <p className="text-[13.5px] font-medium" style={{ color: palette.inkSecondary }}>
                    No exercises found for this filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryQuery('');
                      setMuscleFilter('all');
                    }}
                    className="text-[12.5px] font-semibold underline underline-offset-4 cursor-pointer"
                    style={{ color: palette.sage }}
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className="rounded-[18px] border overflow-hidden"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairline,
                    }}
                  >
                    {filteredExercises.slice(0, visibleLibCount).map((ex, idx) => {
                      const baseline = exerciseBaselines[ex.id];
                      const baselineText =
                        baseline && baseline.workingWeightKg !== null && baseline.workingWeightKg > 0
                          ? `${formatLoadWithUnit(baseline.workingWeightKg, unit)}${baseline.workingReps > 0 ? ` × ${baseline.workingReps}` : ''}`
                          : baseline && baseline.workingReps > 0
                            ? `BW × ${baseline.workingReps}`
                            : null;
                      return (
                        <div key={ex.id}>
                          {idx > 0 && (
                            <div
                              className="mx-4 h-px"
                              style={{ backgroundColor: palette.hairline }}
                            />
                          )}
                          <TactilePress
                            hapticFeedback="tick"
                            onPress={() => onOpenLiftDossier(ex.id)}
                            className="w-full min-w-0 text-left px-4 py-3 flex items-center justify-between gap-3"
                            style={{ backgroundColor: 'transparent' }}
                          >
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-[14px] font-medium leading-snug break-words line-clamp-2"
                                style={{ color: palette.inkPrimary }}
                              >
                                {ex.name}
                              </div>
                              <div
                                className="text-[11.5px] capitalize mt-0.5 truncate"
                                style={{ color: palette.inkTertiary }}
                              >
                                {ex.primaryMuscle.replace(/_/g, ' ')} · {ex.equipment}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {baselineText && (
                                <span
                                  className="font-mono-num text-[11.5px] font-semibold px-2 py-0.5 rounded-[7px]"
                                  style={{
                                    backgroundColor: palette.accentSoft,
                                    color: palette.accent,
                                  }}
                                >
                                  {baselineText}
                                </span>
                              )}
                              <ArrowRight
                                className="w-4 h-4 shrink-0"
                                style={{ color: palette.inkMuted }}
                              />
                            </div>
                          </TactilePress>
                        </div>
                      );
                    })}
                  </div>
                  {filteredExercises.length > visibleLibCount && (
                    <TactilePress
                      hapticFeedback="tick"
                      onPress={() => setVisibleLibCount((n) => n + 40)}
                      className="w-full h-[44px] rounded-full border text-[13px] font-medium flex items-center justify-center"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.hairlineStrong,
                        color: palette.inkSecondary,
                      }}
                    >
                      Show more ({filteredExercises.length - visibleLibCount} remaining)
                    </TactilePress>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}

      {/* Switch Plan PhysicsSheet */}
      <PhysicsSheet
        open={presetSheetOpen}
        onClose={() => setPresetSheetOpen(false)}
        title="Choose a Weekly Plan"
        subtitle="Switching updates your weekly schedule while keeping all your saved workouts"
      >
        <div className="space-y-2.5 pb-2">
          {SPLIT_PRESETS.map((preset) => {
            const isCurrent = preset.id === activePresetId;
            return (
              <TactilePress
                key={preset.id}
                hapticFeedback="light"
                onPress={() => void handleApplyPreset(preset.id)}
                className="w-full text-left rounded-[16px] p-4 border flex items-center justify-between gap-3"
                style={{
                  backgroundColor: isCurrent ? palette.surfaceElevated : palette.well,
                  borderColor: isCurrent ? palette.inkPrimary : palette.wellBorder,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                      {preset.name}
                    </span>
                    <span
                      className="font-mono-num text-[10.5px] px-2 py-0.5 rounded-[7px]"
                      style={{ backgroundColor: palette.surfaceElevated, color: palette.inkTertiary }}
                    >
                      {preset.frequencyLabel}
                    </span>
                  </div>
                  <p className="text-[12px] mt-1 leading-snug" style={{ color: palette.inkSecondary }}>
                    {preset.tagline}
                  </p>
                </div>

                <span
                  className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
                  style={{
                    borderColor: isCurrent ? palette.inkPrimary : palette.hairlineStrong,
                    backgroundColor: isCurrent ? palette.inkPrimary : 'transparent',
                  }}
                >
                  {isCurrent && (
                    <Check className="w-3 h-3" style={{ color: palette.ctaInk }} strokeWidth={2.8} />
                  )}
                </span>
              </TactilePress>
            );
          })}
        </div>
      </PhysicsSheet>

      {/* Replace Active Workout Confirmation Sheet (Bug #8) */}
      <PhysicsSheet
        open={Boolean(pendingStartDay)}
        onClose={() => setPendingStartDay(null)}
        title="Replace active workout?"
        subtitle={
          activeSession && pendingStartDay
            ? `You currently have "${activeSession.name}" in progress. Starting "${pendingStartDay.title}" will replace it.`
            : undefined
        }
      >
        <div className="space-y-2.5 pb-2">
          <TactilePress
            hapticFeedback="light"
            onPress={() => {
              if (pendingStartDay) openPreviewForDay(pendingStartDay);
            }}
            className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center"
            style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
          >
            {pendingStartDay ? `Preview ${pendingStartDay.title}` : 'Preview Workout'}
          </TactilePress>
          <TactilePress
            hapticFeedback="tick"
            onPress={() => {
              setPendingStartDay(null);
              onStartWorkout();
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

      {/* Pre-Workout Session Preview Sheet */}
      <PreWorkoutPreviewSheet
        open={Boolean(previewDay)}
        onClose={() => setPreviewDay(null)}
        day={previewDay}
        dateKey={getLocalDateKey(Date.now())}
        onBeganWorkout={onStartWorkout}
      />

      {/* Philosophy-Aware Weekly Split Balance Diff Sheet */}
      <SplitBalanceDiffSheet
        open={balanceSheetOpen}
        onClose={() => setBalanceSheetOpen(false)}
        program={program}
        onApprove={async (updatedProgram, styleLabel) => {
          const prevProgram = program;
          await updateProgram(updatedProgram);
          setUndoProgramSnapshot({
            prevProgram,
            label: `Balanced split (${styleLabel})`,
          });
          if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
          undoTimerRef.current = window.setTimeout(() => setUndoProgramSnapshot(null), 6000);
        }}
      />

      {/* Add Exercise To Program Day PhysicsSheet */}
      <PhysicsSheet
        open={Boolean(addingToDayId)}
        onClose={() => setAddingToDayId(null)}
        title={`Add Exercise to Day ${addingToDayId ?? ''}`}
        subtitle="Tap any exercise to add it to this workout day"
      >
        <div className="space-y-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-[12px] border px-3.5 h-[48px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              value={addExerciseQuery}
              onChange={(e) => setAddExerciseQuery(e.target.value)}
              placeholder="Search exercise…"
              className="w-full bg-transparent text-[16px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
            {addExerciseQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setAddExerciseQuery('')}
                aria-label="Clear search"
                className="w-8 h-8 -mr-1.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                style={{ color: palette.inkTertiary }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {dayModalExercises.length === 0 ? (
              <div
                className="rounded-[12px] border p-6 text-center space-y-2"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <p className="text-[13.5px] font-medium" style={{ color: palette.inkSecondary }}>
                  No matching exercises found.
                </p>
                <button
                  type="button"
                  onClick={() => setAddExerciseQuery('')}
                  className="text-[12.5px] font-semibold underline underline-offset-4 cursor-pointer"
                  style={{ color: palette.sage }}
                >
                  Clear search
                </button>
              </div>
            ) : (
              dayModalExercises.slice(0, 40).map((ex) => (
                <TactilePress
                  key={ex.id}
                  hapticFeedback="light"
                  onPress={async () => {
                    if (!addingToDayId) return;
                    const updated = addLiftToProgramDay(program, addingToDayId, ex.id, customExercises);
                    await updateProgram(updated);
                    setAddingToDayId(null);
                  }}
                  className="w-full text-left rounded-[12px] px-3.5 py-3 border flex items-center justify-between gap-2"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                      {ex.name}
                    </div>
                    <div className="text-[11px] capitalize mt-0.5" style={{ color: palette.inkTertiary }}>
                      {ex.primaryMuscle.replace('_', ' ')} · {ex.equipment}
                    </div>
                  </div>
                  <Plus className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
                </TactilePress>
              ))
            )}
          </div>
        </div>
      </PhysicsSheet>
    </div>
  );
}
