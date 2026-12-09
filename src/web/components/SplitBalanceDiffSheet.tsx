import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CANONICAL_MUSCLE_ORDER,
  EXERCISE_CATALOG,
  getExerciseById,
} from '../../domain/exercises/catalog';
import {
  balanceWeeklySplit,
  materializeSplitBalanceProposal,
  TRAINING_PHILOSOPHY_OPTIONS,
  type SplitBalanceProposal,
  type SplitDayDiff,
  type TrainingPhilosophyId,
} from '../../domain/splitBalancer';
import type { TrainingProgram } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import { haptic, PhysicsSheet, SPRING, TactilePress } from '../motion';

interface SplitBalanceDiffSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly program: TrainingProgram;
  readonly onApprove: (updatedProgram: TrainingProgram, summaryLabel: string) => Promise<void>;
}

type CalibrationPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'calibrating'; readonly step: number }
  | { readonly kind: 'reviewing_diff' }
  | { readonly kind: 'committing' };

const CALIBRATION_STAGES = [
  'Reviewing your training style and effort…',
  'Checking weekly sets across every muscle…',
  'Spacing recovery days and session length…',
] as const;

export function SplitBalanceDiffSheet({
  open,
  onClose,
  program,
  onApprove,
}: SplitBalanceDiffSheetProps) {
  const { palette } = useTheme();
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const profile = useActiveSessionStore((s) => s.profile);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);

  const [phase, setPhase] = useState<CalibrationPhase>({ kind: 'idle' });
  const [overrideStyle, setOverrideStyle] = useState<TrainingPhilosophyId | null>(null);
  const [dayDiffs, setDayDiffs] = useState<SplitDayDiff[]>([]);
  const [proposal, setProposal] = useState<SplitBalanceProposal | null>(null);
  const [swapCtx, setSwapCtx] = useState<{ dayId: string; liftIdx: number } | null>(null);
  const [addDayId, setAddDayId] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const phaseRef = useRef<CalibrationPhase>(phase);
  phaseRef.current = phase;

  const isCalibrating = phase.kind === 'calibrating';
  const calibratingStage = phase.kind === 'calibrating' ? phase.step : 0;

  // Recompute proposal cleanly whenever opened or philosophy override changes
  useEffect(() => {
    if (!open || phaseRef.current.kind === 'committing') return;

    const compute = () => {
      const next = balanceWeeklySplit({
        program,
        workouts,
        gymSetup,
        volumeLandmarkPreset,
        customExercises,
        overrideStyle,
      });
      setProposal(next);
      setDayDiffs(next ? [...next.dayDiffs] : []);
      setPhase({ kind: 'reviewing_diff' });
    };

    if (overrideStyle !== null) {
      // Guardrail #2: 1-tap Philosophy Override recomputes diff instantaneously
      compute();
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      compute();
      return;
    }

    setPhase({ kind: 'calibrating', step: 0 });
    const t1 = window.setTimeout(
      () => setPhase((cur) => (cur.kind === 'calibrating' ? { kind: 'calibrating', step: 1 } : cur)),
      360
    );
    const t2 = window.setTimeout(
      () => setPhase((cur) => (cur.kind === 'calibrating' ? { kind: 'calibrating', step: 2 } : cur)),
      720
    );
    const t3 = window.setTimeout(() => {
      if (phaseRef.current.kind === 'committing') return;
      compute();
    }, 1080);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [open, program, workouts, gymSetup, volumeLandmarkPreset, customExercises, overrideStyle]);

  useEffect(() => {
    if (!open) {
      setPhase({ kind: 'idle' });
      setOverrideStyle(null);
      setSwapCtx(null);
      setAddDayId(null);
    }
  }, [open]);

  const materialized = useMemo(() => {
    if (!proposal || dayDiffs.length === 0) return null;
    return materializeSplitBalanceProposal(program, dayDiffs, customExercises);
  }, [proposal, program, dayDiffs, customExercises]);

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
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
  }, [pickerQuery, customExercises]);

  const handleToggleDay = (dayId: string) => {
    haptic.tick();
    setDayDiffs((prev) =>
      prev.map((d) => (d.dayId === dayId ? { ...d, enabled: !d.enabled } : d))
    );
  };

  const handleAdjustLiftSets = (dayId: string, liftIdx: number, delta: number) => {
    haptic.tick();
    setDayDiffs((prev) =>
      prev.map((d) => {
        if (d.dayId !== dayId) return d;
        return {
          ...d,
          proposedLifts: d.proposedLifts.map((l, idx) =>
            idx === liftIdx ? { ...l, sets: Math.max(1, Math.min(8, l.sets + delta)) } : l
          ),
        };
      })
    );
  };

  const handleRemoveLift = (dayId: string, liftIdx: number) => {
    haptic.tick();
    setDayDiffs((prev) =>
      prev.map((d) => {
        if (d.dayId !== dayId) return d;
        return {
          ...d,
          proposedLifts: d.proposedLifts.filter((_, idx) => idx !== liftIdx),
        };
      })
    );
  };

  const handleApprove = async () => {
    if (!materialized || !proposal || phaseRef.current.kind !== 'reviewing_diff') return;
    setPhase({ kind: 'committing' });
    phaseRef.current = { kind: 'committing' };
    haptic.light();
    const targetProgram = materialized.proposedProgram;
    const summaryLabel = proposal.philosophy.shortLabel;
    onClose();
    await onApprove(targetProgram, summaryLabel);
  };

  return (
    <>
      <PhysicsSheet
        open={open}
        onClose={onClose}
        title="Balance My Split"
        subtitle={
          isCalibrating
            ? 'Reviewing your weekly plan'
            : proposal
              ? `${proposal.philosophy.label}${proposal.philosophy.usedZeroHistoryFallback ? ' · inferred from split' : ''}`
              : 'Weekly split review'
        }
      >
        {isCalibrating ? (
          <div className="py-10 px-2 space-y-5">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-full border flex items-center justify-center shrink-0"
                style={{ backgroundColor: palette.sageSoft, borderColor: palette.sage }}
              >
                <Sparkles className="w-4 h-4" style={{ color: palette.sage }} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                  {CALIBRATION_STAGES[calibratingStage]}
                </p>
                <p className="text-[12px] mt-0.5" style={{ color: palette.inkTertiary }}>
                  Step {calibratingStage + 1} of 3
                </p>
              </div>
            </div>

            <div
              className="h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: palette.well }}
            >
              <motion.div
                initial={{ width: '16%' }}
                animate={{ width: `${((calibratingStage + 1) / 3) * 100}%` }}
                transition={SPRING.settle}
                className="h-full rounded-full"
                style={{ backgroundColor: palette.sage }}
              />
            </div>
          </div>
        ) : proposal && materialized ? (
          <div className="space-y-4 pb-2">
            {/* Detected Training Philosophy + Guardrail #2 1-Tap Philosophy Override */}
            <div
              className="rounded-[14px] border p-3.5 space-y-2.5"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div>
                <p
                  className="text-[11px] font-semibold uppercase tracking-[0.08em]"
                  style={{ color: palette.sage }}
                >
                  Training Philosophy · {proposal.philosophy.label}
                </p>
                <p className="text-[12.5px] leading-snug mt-1" style={{ color: palette.inkSecondary }}>
                  {proposal.philosophy.summary}
                </p>
              </div>

              {/* 1-Tap Philosophy Override */}
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                {TRAINING_PHILOSOPHY_OPTIONS.map((opt) => {
                  const active = proposal.philosophy.style === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        setOverrideStyle(opt.id);
                      }}
                      className="h-[30px] px-2.5 rounded-full border text-[11.5px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: active ? palette.ctaFill : palette.surface,
                        borderColor: active ? palette.ctaFill : palette.hairline,
                        color: active ? palette.ctaInk : palette.inkSecondary,
                      }}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Before vs After Summary */}
            <div
              className="rounded-[14px] border p-3.5 space-y-2.5"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <p className="text-[13px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                {proposal.summaryHeadline}
              </p>

              <div className="grid grid-cols-2 gap-2">
                {CANONICAL_MUSCLE_ORDER.filter(
                  (m) =>
                    proposal.beforeVolume[m] !== materialized.afterVolume[m] ||
                    materialized.afterVolume[m] > 0
                )
                  .slice(0, 8)
                  .map((muscle) => {
                    const before = proposal.beforeVolume[muscle];
                    const after = materialized.afterVolume[muscle];
                    const changed = Math.abs(after - before) >= 0.4;
                    return (
                      <div
                        key={muscle}
                        className="min-w-0 rounded-[10px] px-2.5 py-2 border flex flex-wrap items-baseline justify-between gap-x-1.5 gap-y-0.5"
                        style={{
                          backgroundColor: changed ? palette.sageSoft : palette.well,
                          borderColor: changed ? palette.sage : palette.wellBorder,
                        }}
                      >
                        <span
                          className="text-[12px] font-medium capitalize leading-tight min-w-0"
                          style={{ color: palette.inkPrimary }}
                        >
                          {muscle}
                        </span>
                        <span
                          className="font-mono-num text-[11px] font-semibold whitespace-nowrap shrink-0"
                          style={{ color: changed ? palette.sage : palette.inkSecondary }}
                        >
                          {changed ? `${before} → ${after}` : `${after}`} sets
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Day-by-Day Diff Cards */}
            <div className="space-y-3">
              {dayDiffs.map((diff) => (
                <div
                  key={diff.dayId}
                  className="rounded-[16px] border p-3.5 space-y-2.5"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: diff.enabled ? palette.hairlineStrong : palette.hairline,
                    opacity: diff.enabled ? 1 : 0.6,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-semibold break-words line-clamp-2" style={{ color: palette.inkPrimary }}>
                        {diff.dayTitle}
                      </div>
                      <div className="font-mono-num text-[11px] break-words" style={{ color: palette.inkTertiary }}>
                        ~{diff.beforeDurationMinutes} min → ~{diff.afterDurationMinutes} min ·{' '}
                        {diff.changes.length === 0
                          ? 'Unchanged'
                          : `${diff.changes.length} adjustment${diff.changes.length === 1 ? '' : 's'}`}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleDay(diff.dayId)}
                      className="h-[32px] px-2.5 rounded-full border text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                      style={{
                        backgroundColor: diff.enabled ? palette.sageSoft : palette.well,
                        borderColor: diff.enabled ? palette.sage : palette.hairline,
                        color: diff.enabled ? palette.inkPrimary : palette.inkTertiary,
                      }}
                    >
                      {diff.enabled && <Check className="w-3 h-3" style={{ color: palette.sage }} />}
                      <span>{diff.enabled ? 'Included' : 'Skipped'}</span>
                    </button>
                  </div>

                  {/* Change Rationales */}
                  {diff.changes.length > 0 && (
                    <div className="space-y-1.5">
                      {diff.changes.map((chg) => (
                        <div
                          key={chg.id}
                          className="rounded-[10px] px-2.5 py-2 border text-[12px] leading-snug"
                          style={{
                            backgroundColor: palette.well,
                            borderColor: palette.wellBorder,
                            color: palette.inkSecondary,
                          }}
                        >
                          <span
                            className="font-semibold uppercase text-[10px] tracking-[0.08em] mr-1.5"
                            style={{ color: palette.sage }}
                          >
                            {chg.kind === 'added'
                              ? 'Added'
                              : chg.kind === 'swapped'
                                ? 'Swapped'
                                : 'Sets Adjusted'}
                          </span>
                          <span className="font-medium" style={{ color: palette.inkPrimary }}>
                            {chg.exerciseName}
                          </span>
                          {' — '}
                          {chg.reason}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Full Manual Edit List */}
                  <div className="space-y-1.5 pt-1">
                    {diff.proposedLifts.map((lift, lIdx) => {
                      const def = getExerciseById(lift.exerciseId, customExercises);
                      return (
                        <div
                          key={`${diff.dayId}_${lift.exerciseId}_${lIdx}`}
                          className="rounded-[10px] border px-3 py-2 flex items-center justify-between gap-2"
                          style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium leading-snug break-words line-clamp-2" style={{ color: palette.inkPrimary }}>
                              {def?.name ?? lift.exerciseId}
                            </div>
                            <div className="font-mono-num text-[11px] leading-snug" style={{ color: palette.inkTertiary }}>
                              {lift.sets} sets × {lift.repMin}–{lift.repMax}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleAdjustLiftSets(diff.dayId, lIdx, -1)}
                              className="w-7 h-7 rounded-[7px] border font-mono-num text-[13px] cursor-pointer"
                              style={{ borderColor: palette.hairline, color: palette.inkPrimary }}
                            >
                              −
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdjustLiftSets(diff.dayId, lIdx, 1)}
                              className="w-7 h-7 rounded-[7px] border font-mono-num text-[13px] cursor-pointer"
                              style={{ borderColor: palette.hairline, color: palette.inkPrimary }}
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPickerQuery('');
                                setSwapCtx({ dayId: diff.dayId, liftIdx: lIdx });
                              }}
                              aria-label="Swap lift"
                              className="w-7 h-7 rounded-[7px] border flex items-center justify-center cursor-pointer"
                              style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveLift(diff.dayId, lIdx)}
                              aria-label="Remove lift"
                              className="w-7 h-7 rounded-[7px] border flex items-center justify-center cursor-pointer"
                              style={{ borderColor: palette.hairline, color: palette.inkTertiary }}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        setPickerQuery('');
                        setAddDayId(diff.dayId);
                      }}
                      className="w-full h-[36px] rounded-[10px] border text-[12px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                      style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add lift to {diff.dayTitle}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Single Tier-1 Approval CTA */}
            <TactilePress
              surfaceVariant="keycap"
              showSpecularRim
              switchAudio
              sakugaCommit
              hapticFeedback="light"
              onPress={() => void handleApprove()}
              className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
              <span>Approve & Update Split</span>
            </TactilePress>
          </div>
        ) : null}
      </PhysicsSheet>

      {/* Swap / Add Exercise Picker inside Split Balance */}
      <PhysicsSheet
        open={Boolean(swapCtx || addDayId)}
        onClose={() => {
          setSwapCtx(null);
          setAddDayId(null);
        }}
        title={swapCtx ? 'Swap Proposed Exercise' : 'Add Exercise to Day'}
        subtitle="Select any movement from the library"
      >
        <div className="space-y-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-[12px] border px-3.5 h-[46px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Search exercise…"
              className="w-full bg-transparent text-[15px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
          </div>

          <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
            {pickerResults.map((ex) => (
              <TactilePress
                key={ex.id}
                hapticFeedback="tick"
                onPress={() => {
                  const repMatch = /^(\d+)\s*[-–]\s*(\d+)/.exec(ex.reps);
                  const repMin = repMatch ? Number(repMatch[1]) : 8;
                  const repMax = repMatch ? Number(repMatch[2]) : 12;
                  if (swapCtx) {
                    setDayDiffs((prev) =>
                      prev.map((d) =>
                        d.dayId === swapCtx.dayId
                          ? {
                              ...d,
                              proposedLifts: d.proposedLifts.map((l, idx) =>
                                idx === swapCtx.liftIdx
                                  ? { ...l, exerciseId: ex.id, repMin, repMax, cue: ex.cue }
                                  : l
                              ),
                            }
                          : d
                      )
                    );
                    setSwapCtx(null);
                  } else if (addDayId) {
                    setDayDiffs((prev) =>
                      prev.map((d) =>
                        d.dayId === addDayId
                          ? {
                              ...d,
                              proposedLifts: [
                                ...d.proposedLifts,
                                {
                                  exerciseId: ex.id,
                                  sets: ex.sets || 3,
                                  repMin,
                                  repMax,
                                  restSec: ex.rest || 90,
                                  cue: ex.cue,
                                },
                              ],
                            }
                          : d
                      )
                    );
                    setAddDayId(null);
                  }
                }}
                className="w-full text-left rounded-[12px] px-3.5 py-2.5 border flex items-center justify-between gap-2"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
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
      </PhysicsSheet>
    </>
  );
}
