import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import {
  ArrowLeftRight,
  Clock,
  GripVertical,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { EXERCISE_CATALOG, getExerciseById } from '../../domain/exercises/catalog';
import { formatLoadWithUnit } from '../../domain/formatters';
import {
  balanceSingleSessionInWeeklyContext,
  estimateProgramDayDurationMinutes,
  trimSessionDraftToDuration,
  type SessionDraftLift,
} from '../../domain/splitBalancer';
import {
  computeTop3EquivalentSwaps,
  resolveExercisePrefill,
} from '../../domain/textImport';
import type { ProgramDay, WeightUnit } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import { haptic, PhysicsSheet, pluralize, TactilePress } from '../motion';

interface PreWorkoutPreviewSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly day: ProgramDay | null;
  readonly dateKey: string;
  readonly onBeganWorkout: () => void;
}

interface PreviewRowProps {
  readonly lift: SessionDraftLift;
  readonly name: string;
  readonly muscleLabel: string;
  readonly equipmentLabel: string;
  readonly prefillLabel: string;
  readonly showTopHairline: boolean;
  readonly palette: ReturnType<typeof useTheme>['palette'];
  readonly onChangeSets: (delta: number) => void;
  readonly onOpenSwap: () => void;
  readonly onRemove: () => void;
}

function PreviewLiftReorderRow({
  lift,
  name,
  muscleLabel,
  equipmentLabel,
  prefillLabel,
  showTopHairline,
  palette,
  onChangeSets,
  onOpenSwap,
  onRemove,
}: PreviewRowProps) {
  const dragControls = useDragControls();
  return (
    <Reorder.Item
      value={lift.draftId}
      dragListener={false}
      dragControls={dragControls}
      as="div"
      className="list-none"
      style={{ backgroundColor: palette.surface }}
    >
      {showTopHairline && (
        <div className="ml-[44px] mr-3 h-px" style={{ backgroundColor: palette.hairline }} />
      )}
      <div
        className="pr-3 py-3 flex items-start gap-1.5"
        style={{
          backgroundColor: lift.changeKind ? palette.sageSoft : 'transparent',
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
          className="w-[44px] min-h-[48px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <GripVertical className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div
                className="text-[14px] font-semibold leading-snug break-words line-clamp-2"
                style={{ color: palette.inkPrimary }}
              >
                {name}
              </div>
              <div className="text-[11.5px] capitalize mt-0.5" style={{ color: palette.inkTertiary }}>
                {muscleLabel} · {equipmentLabel}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenSwap}
                aria-label={`Swap ${name}`}
                className="w-[32px] h-[32px] rounded-[9px] border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                  color: palette.inkSecondary,
                }}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${name}`}
                className="w-[32px] h-[32px] rounded-[9px] border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                  color: palette.inkTertiary,
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 min-w-0">
            <div className="font-mono-num text-[11.5px] min-w-0 leading-snug break-words" style={{ color: palette.inkSecondary }}>
              {lift.repMin}–{lift.repMax} reps{prefillLabel ? ` · ${prefillLabel}` : ''}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onChangeSets(-1)}
                disabled={lift.sets <= 1}
                aria-label={`Decrease sets for ${name}`}
                className="w-7 h-7 rounded-[8px] border font-mono-num text-[14px] font-semibold flex items-center justify-center cursor-pointer disabled:opacity-35"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                  color: palette.inkPrimary,
                }}
              >
                −
              </button>
              <span
                className="font-mono-num text-[11.5px] font-semibold min-w-[46px] text-center whitespace-nowrap"
                style={{ color: palette.inkPrimary }}
              >
                {lift.sets} {lift.sets === 1 ? 'set' : 'sets'}
              </span>
              <button
                type="button"
                onClick={() => onChangeSets(1)}
                disabled={lift.sets >= 8}
                aria-label={`Increase sets for ${name}`}
                className="w-7 h-7 rounded-[8px] border font-mono-num text-[14px] font-semibold flex items-center justify-center cursor-pointer disabled:opacity-35"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                  color: palette.inkPrimary,
                }}
              >
                +
              </button>
            </div>
          </div>

          {lift.rationale && (
            <div
              className="rounded-[8px] px-2.5 py-1.5 text-[11.5px] leading-snug"
              style={{
                backgroundColor: palette.sageSoft,
                color: palette.inkPrimary,
              }}
            >
              {lift.rationale}
            </div>
          )}
        </div>
      </div>
    </Reorder.Item>
  );
}

function buildInitialDraft(day: ProgramDay): SessionDraftLift[] {
  return day.lifts.map((l, idx) => ({
    draftId: `${day.id}_${l.exerciseId}_${idx}`,
    exerciseId: l.exerciseId,
    sets: Math.max(1, l.sets || 3),
    repMin: Math.max(1, l.repMin || 8),
    repMax: Math.max(l.repMin || 8, l.repMax || 12),
    restSec: Math.max(30, l.restSec || 90),
    cue: l.cue,
    increment: l.increment,
    rationale: null,
    changeKind: null,
  }));
}

export function PreWorkoutPreviewSheet({
  open,
  onClose,
  day,
  dateKey,
  onBeganWorkout,
}: PreWorkoutPreviewSheetProps) {
  const { palette } = useTheme();
  const unit: WeightUnit = usePreferencesStore((s) => s.unit);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);

  const profile = useActiveSessionStore((s) => s.profile);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const startCustomDraftSession = useActiveSessionStore((s) => s.startCustomDraftSession);

  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);

  // Guardrail #3: Keep an intact originalDraft snapshot + per-transform snapshots/flags
  const [originalDraft, setOriginalDraft] = useState<SessionDraftLift[]>([]);
  const [draftLifts, setDraftLifts] = useState<SessionDraftLift[]>([]);
  const [preBalanceSnapshot, setPreBalanceSnapshot] = useState<SessionDraftLift[] | null>(null);
  const [balanceSummary, setBalanceSummary] = useState<string | null>(null);
  const [trimTargetMin, setTrimTargetMin] = useState<25 | 35 | null>(null);
  const [preTrimSnapshot, setPreTrimSnapshot] = useState<SessionDraftLift[] | null>(null);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [alsoUpdateRoutine, setAlsoUpdateRoutine] = useState(false);

  const [removedUndo, setRemovedUndo] = useState<{
    readonly lift: SessionDraftLift;
    readonly index: number;
    readonly name: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [swapTargetIndex, setSwapTargetIndex] = useState<number | null>(null);
  const [swapQuery, setSwapQuery] = useState('');
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const startingRef = useRef(false);

  useEffect(() => {
    if (open && day) {
      const initial = buildInitialDraft(day);
      setOriginalDraft(initial);
      setDraftLifts(initial);
      setPreBalanceSnapshot(null);
      setBalanceSummary(null);
      setTrimTargetMin(null);
      setPreTrimSnapshot(null);
      setIsCalibrating(false);
      setAlsoUpdateRoutine(false);
      setRemovedUndo(null);
      setSwapTargetIndex(null);
      setAddSheetOpen(false);
    }
  }, [open, day]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const estMinutes = useMemo(
    () => estimateProgramDayDurationMinutes(draftLifts),
    [draftLifts]
  );

  const totalSets = useMemo(
    () => draftLifts.reduce((sum, l) => sum + l.sets, 0),
    [draftLifts]
  );

  const targetMusclesSummary = useMemo(() => {
    const seen = new Set<string>();
    for (const l of draftLifts) {
      const def = getExerciseById(l.exerciseId, customExercises);
      if (def?.primaryMuscle && def.primaryMuscle !== 'other') {
        seen.add(def.primaryMuscle.replace(/_/g, ' '));
      }
    }
    return [...seen].slice(0, 4).join(', ');
  }, [draftLifts, customExercises]);

  const hasChangesFromPlanned = useMemo(() => {
    if (draftLifts.length !== originalDraft.length) return true;
    return draftLifts.some((l, i) => {
      const o = originalDraft[i];
      return !o || l.exerciseId !== o.exerciseId || l.sets !== o.sets;
    });
  }, [draftLifts, originalDraft]);

  const handleBalanceToday = () => {
    if (isCalibrating) return;
    if (preBalanceSnapshot) {
      // Revert Balance cleanly without leaving orphaned rationale badges
      haptic.tick();
      setDraftLifts(preBalanceSnapshot);
      setPreBalanceSnapshot(null);
      setBalanceSummary(null);
      return;
    }

    haptic.light();
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const runBalance = () => {
      const snap = draftLifts.map((l) => ({ ...l, rationale: null, changeKind: null }));
      const res = balanceSingleSessionInWeeklyContext({
        draftLifts: snap,
        todayDateKey: dateKey,
        nowMs: Date.now(),
        program: profile?.program ?? null,
        workouts,
        gymSetup,
        volumeLandmarkPreset,
        customExercises,
      });
      setPreBalanceSnapshot(snap);
      setDraftLifts([...res.adjustedLifts]);
      setBalanceSummary(res.summary);
      setIsCalibrating(false);
    };

    if (reducedMotion) {
      runBalance();
    } else {
      setIsCalibrating(true);
      window.setTimeout(runBalance, 720);
    }
  };

  const handleToggleTrim = (target: 25 | 35) => {
    haptic.tick();
    if (trimTargetMin === target && preTrimSnapshot) {
      setDraftLifts(preTrimSnapshot);
      setPreTrimSnapshot(null);
      setTrimTargetMin(null);
      return;
    }
    const base = preTrimSnapshot ?? draftLifts.map((l) => ({ ...l }));
    if (!preTrimSnapshot) setPreTrimSnapshot(base);
    const trimmed = trimSessionDraftToDuration({
      draftLifts: base,
      targetMinutes: target,
      customExercises,
    });
    setDraftLifts([...trimmed.lifts]);
    setTrimTargetMin(target);
  };

  const handleResetToPlanned = () => {
    haptic.tick();
    setDraftLifts(originalDraft.map((l) => ({ ...l })));
    setPreBalanceSnapshot(null);
    setBalanceSummary(null);
    setPreTrimSnapshot(null);
    setTrimTargetMin(null);
    setRemovedUndo(null);
  };

  const swapSourceLift = swapTargetIndex !== null ? draftLifts[swapTargetIndex] ?? null : null;
  const top3Equivalents = useMemo(() => {
    if (!swapSourceLift) return [];
    const prefill = resolveExercisePrefill({
      exerciseId: swapSourceLift.exerciseId,
      workouts,
      baselines: exerciseBaselines,
      customExercises,
    });
    return computeTop3EquivalentSwaps({
      fromExerciseId: swapSourceLift.exerciseId,
      fromWorkingKg: prefill.weightKg ?? 40,
      fromReps: prefill.reps ?? swapSourceLift.repMin,
      gymSetup,
      nowDateKey: dateKey,
      excludeIds: draftLifts.map((l) => l.exerciseId),
      workouts,
      customExercises,
      bodyweightKg: profile?.weights[0]?.weightKg ?? null,
    });
  }, [swapSourceLift, workouts, exerciseBaselines, customExercises, gymSetup, dateKey, draftLifts, profile?.weights]);

  const swapCatalogResults = useMemo(() => {
    const q = swapQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (!q) return all.slice(0, 30);
    return all
      .filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [swapQuery, customExercises]);

  const addCatalogResults = useMemo(() => {
    const q = addQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (!q) return all.slice(0, 35);
    return all
      .filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [addQuery, customExercises]);

  const handleBeginWorkout = async () => {
    if (!day || draftLifts.length === 0 || startingRef.current) return;
    startingRef.current = true;
    try {
      haptic.light();
      await startCustomDraftSession({
        dayTitle: day.title,
        programId: profile?.program?.id ?? null,
        programDayId: day.id,
        draftLifts,
        dateKey,
        nowMs: Date.now(),
        alsoUpdateRoutine,
      });
      onClose();
      onBeganWorkout();
    } finally {
      startingRef.current = false;
    }
  };

  if (!day) return null;

  return (
    <>
      <PhysicsSheet
        open={open}
        onClose={onClose}
        title={day.title}
        subtitle={`${pluralize(draftLifts.length, 'exercise')} · ${pluralize(totalSets, 'set')} · ~${estMinutes} min${targetMusclesSummary ? ` · ${targetMusclesSummary}` : ''}`}
      >
        <div className="space-y-4 pb-2">
          {/* Single-Row Top Utility Pills (Zero messy wrapping) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <TactilePress
              hapticFeedback="light"
              onPress={handleBalanceToday}
              className="shrink-0 h-[36px] px-3 rounded-full border text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
              style={{
                backgroundColor: preBalanceSnapshot ? palette.sageSoft : palette.surface,
                borderColor: preBalanceSnapshot ? palette.sage : palette.hairlineStrong,
                color: palette.inkPrimary,
              }}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: palette.sage }} />
              <span>
                {isCalibrating
                  ? 'Balancing…'
                  : preBalanceSnapshot
                    ? 'Revert Balance'
                    : "Balance Today's Session"}
              </span>
            </TactilePress>

            {([25, 35] as const).map((mins) => {
              const active = trimTargetMin === mins;
              return (
                <TactilePress
                  key={mins}
                  hapticFeedback="tick"
                  onPress={() => handleToggleTrim(mins)}
                  className="shrink-0 h-[36px] px-2.5 rounded-full border text-[12px] font-medium flex items-center gap-1 whitespace-nowrap"
                  style={{
                    backgroundColor: active ? palette.ctaFill : palette.well,
                    borderColor: active ? palette.ctaFill : palette.wellBorder,
                    color: active ? palette.ctaInk : palette.inkSecondary,
                  }}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{mins} min</span>
                </TactilePress>
              );
            })}

            {hasChangesFromPlanned && (
              <button
                type="button"
                onClick={handleResetToPlanned}
                className="shrink-0 h-[36px] px-2 text-[12px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                style={{ color: palette.inkTertiary }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Calibration Status / Balance Summary */}
          {isCalibrating && (
            <div
              className="rounded-[12px] border px-3.5 py-2.5 text-[12.5px] leading-snug"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.hairlineStrong,
                color: palette.inkSecondary,
              }}
            >
              Reviewing completed sets earlier this week, upcoming split days, and 72-hour muscle recovery…
            </div>
          )}

          {!isCalibrating && balanceSummary && (
            <div
              className="rounded-[12px] border px-3.5 py-2.5 text-[12.5px] leading-snug"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.sage,
                color: palette.inkPrimary,
              }}
            >
              {balanceSummary}
            </div>
          )}

          {removedUndo && (
            <div
              className="rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px]"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
              }}
            >
              <span style={{ color: palette.inkSecondary }}>Removed {removedUndo.name}</span>
              <button
                type="button"
                onClick={() => {
                  haptic.tick();
                  setDraftLifts((prev) => {
                    const copy = [...prev];
                    copy.splice(Math.min(removedUndo.index, copy.length), 0, removedUndo.lift);
                    return copy;
                  });
                  setRemovedUndo(null);
                }}
                className="font-semibold underline cursor-pointer shrink-0"
                style={{ color: palette.inkPrimary }}
              >
                Undo
              </button>
            </div>
          )}

          {/* Reorderable Exercise List — Unified Hairline-Divided Group */}
          <Reorder.Group
            axis="y"
            values={draftLifts.map((l) => l.draftId)}
            onReorder={(nextIds) => {
              const byId = new Map(draftLifts.map((l) => [l.draftId, l]));
              const next: SessionDraftLift[] = [];
              for (const id of nextIds) {
                const found = byId.get(id);
                if (found) next.push(found);
              }
              if (next.length === draftLifts.length) {
                haptic.tick();
                setDraftLifts(next);
              }
            }}
            as="div"
            className="rounded-[18px] border overflow-hidden"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.hairline,
            }}
          >
            {draftLifts.map((lift, idx) => {
              const def = getExerciseById(lift.exerciseId, customExercises);
              const prefill = resolveExercisePrefill({
                exerciseId: lift.exerciseId,
                workouts,
                baselines: exerciseBaselines,
                customExercises,
              });
              const displayWeightKg =
                lift.prefillWeightKg !== undefined && lift.prefillWeightKg !== null
                  ? lift.prefillWeightKg
                  : prefill.weightKg;
              const prefillLabel =
                displayWeightKg !== null && displayWeightKg > 0
                  ? `${formatLoadWithUnit(displayWeightKg, unit)}${prefill.source === 'baseline' && lift.prefillWeightKg === undefined ? ' baseline' : ''}`
                  : '';

              return (
                <PreviewLiftReorderRow
                  key={lift.draftId}
                  lift={lift}
                  name={def?.name ?? lift.exerciseId}
                  muscleLabel={(def?.primaryMuscle ?? 'strength').replace(/_/g, ' ')}
                  equipmentLabel={def?.equipment ?? 'barbell'}
                  prefillLabel={prefillLabel}
                  showTopHairline={idx > 0}
                  palette={palette}
                  onChangeSets={(delta) => {
                    haptic.tick();
                    setDraftLifts((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, sets: Math.max(1, Math.min(8, item.sets + delta)) }
                          : item
                      )
                    );
                  }}
                  onOpenSwap={() => {
                    setSwapQuery('');
                    setSwapTargetIndex(idx);
                  }}
                  onRemove={() => {
                    haptic.medium();
                    setRemovedUndo({
                      lift,
                      index: idx,
                      name: def?.name ?? lift.exerciseId,
                    });
                    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
                    undoTimerRef.current = window.setTimeout(() => setRemovedUndo(null), 4000);
                    setDraftLifts((prev) => prev.filter((_, i) => i !== idx));
                  }}
                />
              );
            })}
          </Reorder.Group>

          {/* Add Exercise Button */}
          <TactilePress
            hapticFeedback="tick"
            onPress={() => {
              setAddQuery('');
              setAddSheetOpen(true);
            }}
            className="w-full h-[44px] rounded-[12px] border text-[13px] font-medium flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: 'transparent',
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
            }}
          >
            <Plus className="w-4 h-4" />
            <span>Add Exercise</span>
          </TactilePress>

          {/* Sticky Opaque Bottom Footer (Always reachable Begin Workout CTA) */}
          <div
            className="sticky bottom-0 -mx-5 px-5 pt-3 pb-2 border-t space-y-2.5"
            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
          >
            {hasChangesFromPlanned && (
              <label className="flex items-center justify-between gap-3 py-0.5 px-1 cursor-pointer">
                <span className="text-[12.5px]" style={{ color: palette.inkSecondary }}>
                  Also update my weekly routine
                </span>
                <input
                  type="checkbox"
                  checked={alsoUpdateRoutine}
                  onChange={(e) => setAlsoUpdateRoutine(e.target.checked)}
                  className="w-4 h-4 accent-current"
                />
              </label>
            )}

            <TactilePress
              surfaceVariant="keycap"
              showSpecularRim
              switchAudio
              sakugaCommit
              hapticFeedback="light"
              disabled={draftLifts.length === 0}
              onPress={() => void handleBeginWorkout()}
              className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg disabled:opacity-40"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              <Play className="w-4 h-4 fill-current shrink-0" />
              <span>Begin Workout</span>
            </TactilePress>
          </div>
        </div>
      </PhysicsSheet>

      {/* Swap Sheet: Pinned Library Search at Top + Top 3 Biomechanical Equivalents */}
      <PhysicsSheet
        open={swapTargetIndex !== null}
        onClose={() => setSwapTargetIndex(null)}
        title="Swap Exercise"
        subtitle="Top equivalents auto-convert your working load for today"
      >
        <div className="space-y-4 pb-2">
          <div
            className="flex items-center gap-2 rounded-[12px] border px-3.5 h-[46px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              value={swapQuery}
              onChange={(e) => setSwapQuery(e.target.value)}
              placeholder="Search full exercise library…"
              className="w-full bg-transparent text-[15px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
            {swapQuery && (
              <button
                type="button"
                onClick={() => setSwapQuery('')}
                className="p-1 cursor-pointer"
                style={{ color: palette.inkTertiary }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {swapQuery.trim().length === 0 && top3Equivalents.length > 0 && (
            <div className="space-y-2">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.1em]"
                style={{ color: palette.inkTertiary }}
              >
                Top 3 Equivalents for Your Setup
              </p>
              {top3Equivalents.map((opt) => (
                <TactilePress
                  key={opt.exerciseId}
                  hapticFeedback="light"
                  onPress={() => {
                    if (swapTargetIndex === null) return;
                    const def = getExerciseById(opt.exerciseId, customExercises);
                    setDraftLifts((prev) =>
                      prev.map((l, i) =>
                        i === swapTargetIndex
                          ? {
                              ...l,
                              exerciseId: opt.exerciseId,
                              prefillWeightKg: opt.convertedWeightKg,
                              cue: def?.cue,
                              rationale: opt.convertedWeightKg
                                ? `Swapped with converted start load (${formatLoadWithUnit(opt.convertedWeightKg, unit)}${opt.perSide ? ' per hand' : ''})`
                                : 'Swapped to equipment equivalent',
                              changeKind: 'swapped',
                            }
                          : l
                      )
                    );
                    setSwapTargetIndex(null);
                  }}
                  className="w-full text-left rounded-[14px] border px-3.5 py-3 flex items-center justify-between gap-2.5"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: palette.hairlineStrong,
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold leading-snug break-words line-clamp-2" style={{ color: palette.inkPrimary }}>
                      {opt.name}
                    </div>
                    <div className="text-[11.5px] mt-0.5 capitalize" style={{ color: palette.inkTertiary }}>
                      {opt.equipment} · {opt.reasons.slice(0, 2).join(' · ')}
                    </div>
                    {opt.loadNote && (
                      <div className="text-[11px] mt-0.5" style={{ color: palette.inkSecondary }}>
                        {opt.loadNote}
                      </div>
                    )}
                  </div>
                  {opt.convertedWeightKg !== null && (
                    <span
                      className="font-mono-num text-[12px] font-semibold px-2.5 py-1 rounded-[8px] shrink-0"
                      style={{ backgroundColor: palette.sageSoft, color: palette.inkPrimary }}
                    >
                      {formatLoadWithUnit(opt.convertedWeightKg, unit)}
                      {opt.perSide ? '/hand' : ''}
                    </span>
                  )}
                </TactilePress>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {swapQuery.trim().length === 0 && (
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.1em]"
                style={{ color: palette.inkTertiary }}
              >
                All Exercises
              </p>
            )}
            <div className="space-y-1.5 max-h-[280px] overflow-y-auto">
              {swapCatalogResults.map((ex) => (
                <TactilePress
                  key={ex.id}
                  hapticFeedback="tick"
                  onPress={() => {
                    if (swapTargetIndex === null) return;
                    setDraftLifts((prev) =>
                      prev.map((l, i) =>
                        i === swapTargetIndex
                          ? {
                              ...l,
                              exerciseId: ex.id,
                              prefillWeightKg: null,
                              cue: ex.cue,
                              rationale: null,
                              changeKind: null,
                            }
                          : l
                      )
                    );
                    setSwapTargetIndex(null);
                  }}
                  className="w-full text-left rounded-[12px] px-3.5 py-2.5 border flex items-center justify-between gap-2"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium leading-snug break-words line-clamp-2" style={{ color: palette.inkPrimary }}>
                      {ex.name}
                    </div>
                    <div className="text-[11px] capitalize" style={{ color: palette.inkTertiary }}>
                      {ex.primaryMuscle.replace(/_/g, ' ')} · {ex.equipment}
                    </div>
                  </div>
                </TactilePress>
              ))}
            </div>
          </div>
        </div>
      </PhysicsSheet>

      {/* Add Exercise Sheet */}
      <PhysicsSheet
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Add Exercise to Today"
        subtitle="Adds to today's draft session"
      >
        <div className="space-y-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-[12px] border px-3.5 h-[46px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
              placeholder="Search exercise…"
              className="w-full bg-transparent text-[15px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
          </div>
          <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
            {addCatalogResults.map((ex) => (
              <TactilePress
                key={ex.id}
                hapticFeedback="light"
                onPress={() => {
                  const repMatch = /^(\d+)\s*[-–]\s*(\d+)/.exec(ex.reps);
                  const repMin = repMatch ? Number(repMatch[1]) : 8;
                  const repMax = repMatch ? Number(repMatch[2]) : 12;
                  setDraftLifts((prev) => [
                    ...prev,
                    {
                      draftId: `add_${ex.id}_${Date.now()}`,
                      exerciseId: ex.id,
                      sets: ex.sets || 3,
                      repMin,
                      repMax,
                      restSec: ex.rest || 90,
                      cue: ex.cue,
                      rationale: null,
                      changeKind: null,
                    },
                  ]);
                  setAddSheetOpen(false);
                }}
                className="w-full text-left rounded-[12px] px-3.5 py-2.5 border flex items-center justify-between gap-2"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium leading-snug break-words line-clamp-2" style={{ color: palette.inkPrimary }}>
                    {ex.name}
                  </div>
                  <div className="text-[11px] capitalize" style={{ color: palette.inkTertiary }}>
                    {ex.primaryMuscle.replace(/_/g, ' ')} · {ex.equipment}
                  </div>
                </div>
                <Plus className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
              </TactilePress>
            ))}
          </div>
        </div>
      </PhysicsSheet>
    </>
  );
}
