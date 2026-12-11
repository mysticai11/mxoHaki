/**
 * HAKI Native Split Balance Diff Sheet (Root-Portal Layer 9998)
 *
 * Driven by an explicit `CalibrationPhase` FSM (`idle -> calibrating ->
 * reviewing_diff -> committing -> idle`) so committing a balanced split NEVER
 * re-flashes the calibration loader.
 *
 * Guarantees:
 * - Plain human English throughout (zero MAV/MRV/HIT jargon, zero "lifts").
 * - Detected training style badge + 1-tap style override (`TRAINING_PHILOSOPHY_OPTIONS`)
 *   recomputing the diff instantaneously.
 * - Philosophy-synced coverage score (`computePhilosophySplitCoverage`) guaranteed
 *   never to regress (`8/10 -> 7/10`).
 * - Per-day toggle, per-exercise set +/-, swap, add, and remove controls with
 *   `keyboardShouldPersistTaps="handled"`.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ArrowLeftRight,
  Check,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import {
  EXERCISE_CATALOG,
  formatMuscleLabel,
  getExerciseById,
  splitBalancer,
} from '../../domain';
import type {
  SplitBalanceProposal,
  SplitDayDiff,
  TrainingPhilosophyId,
} from '../../domain/splitBalancer';
import type { TrainingProgram } from '../../domain/types';
import { RecessedWell, TactileButton } from '../../kit';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  transitionCalibrationPhase,
  type CalibrationPhase,
} from '../shared/phase6Helpers';

export interface SplitBalanceDiffSheetProps {
  readonly program: TrainingProgram;
  readonly onApprove: (
    updatedProgram: TrainingProgram,
    summaryLabel: string
  ) => Promise<void>;
  readonly onClose: () => void;
}

const CALIBRATION_TELEMETRY = [
  { label: 'Training style & effort cadence', pct: 34 },
  { label: 'Weekly sets across every muscle', pct: 70 },
  { label: 'Recovery spacing & session length', pct: 100 },
] as const;

export function SplitBalanceDiffSheet({
  program,
  onApprove,
  onClose,
}: SplitBalanceDiffSheetProps): React.ReactElement {
  const { palette } = useTheme();
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const profile = useActiveSessionStore((s) => s.profile);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const [phase, setPhase] = useState<CalibrationPhase>({ kind: 'calibrating', step: 0 });
  const phaseRef = useRef<CalibrationPhase>(phase);
  phaseRef.current = phase;
  const hasCompletedInitialCalibrationRef = useRef(false);

  const [overrideStyle, setOverrideStyle] = useState<TrainingPhilosophyId | null>(null);
  const [proposal, setProposal] = useState<SplitBalanceProposal | null>(null);
  const [dayDiffs, setDayDiffs] = useState<SplitDayDiff[]>([]);
  const [commitError, setCommitError] = useState<string | null>(null);

  // Inline swap/add sub-view inside the root-portal sheet (no nested modal!)
  const [pickerMode, setPickerMode] = useState<
    | { readonly kind: 'swap'; readonly dayId: string; readonly liftIdx: number }
    | { readonly kind: 'add'; readonly dayId: string }
    | null
  >(null);
  const [pickerQuery, setPickerQuery] = useState<string>('');

  useEffect(() => {
    if (phaseRef.current.kind === 'committing') return;

    const computeNow = () => {
      if (phaseRef.current.kind === 'committing') return;
      const next = splitBalancer.balanceWeeklySplit({
        program,
        workouts,
        gymSetup,
        volumeLandmarkPreset,
        customExercises,
        overrideStyle,
      });
      setProposal(next);
      setDayDiffs(next ? [...next.dayDiffs] : []);
      hasCompletedInitialCalibrationRef.current = true;
      setPhase((cur) => transitionCalibrationPhase(cur, { type: 'READY_DIFF' }));
    };

    // Once initial calibration finishes, style override or background updates never re-flash the 540ms loader
    if (overrideStyle !== null) {
      setPhase((cur) => transitionCalibrationPhase(cur, { type: 'OVERRIDE_STYLE' }));
      const tOverride = setTimeout(() => {
        tactile.calibrationStep(2);
        computeNow();
      }, 180);
      return () => clearTimeout(tOverride);
    }

    if (hasCompletedInitialCalibrationRef.current) {
      computeNow();
      return;
    }

    // Precision 540ms Warm Copper calibration cadence (150ms -> 340ms -> 540ms)
    setPhase((cur) =>
      transitionCalibrationPhase(cur, { type: 'OPEN_CALIBRATE', skipAnimation: false })
    );
    tactile.calibrationStep(0);

    const t1 = setTimeout(() => {
      tactile.calibrationStep(1);
      setPhase((cur) =>
        transitionCalibrationPhase(cur, { type: 'ADVANCE_STEP', step: 1 })
      );
    }, 150);
    const t2 = setTimeout(() => {
      tactile.calibrationStep(2);
      setPhase((cur) =>
        transitionCalibrationPhase(cur, { type: 'ADVANCE_STEP', step: 2 })
      );
    }, 340);
    const t3 = setTimeout(() => {
      computeNow();
    }, 540);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [program, workouts, gymSetup, volumeLandmarkPreset, customExercises, overrideStyle]);

  const materialized = useMemo(() => {
    if (!proposal || dayDiffs.length === 0) return null;
    return splitBalancer.materializeSplitBalanceProposal(
      program,
      dayDiffs,
      customExercises
    );
  }, [proposal, program, dayDiffs, customExercises]);

  const beforeCoverage = useMemo(
    () =>
      splitBalancer.computePhilosophySplitCoverage({
        program,
        workouts,
        volumeLandmarkPreset,
        customExercises,
        overrideStyle: proposal?.philosophy.style ?? overrideStyle,
      }),
    [program, workouts, volumeLandmarkPreset, customExercises, proposal?.philosophy.style, overrideStyle]
  );

  const afterCoverage = useMemo(() => {
    if (!materialized) return beforeCoverage;
    return splitBalancer.computePhilosophySplitCoverage({
      program: materialized.proposedProgram,
      workouts,
      volumeLandmarkPreset,
      customExercises,
      overrideStyle: proposal?.philosophy.style ?? overrideStyle,
    });
  }, [
    materialized,
    beforeCoverage,
    workouts,
    volumeLandmarkPreset,
    customExercises,
    proposal?.philosophy.style,
    overrideStyle,
  ]);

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
    tactile.scrubDetent(0.45, 1);
    setCommitError(null);
    setDayDiffs((prev) =>
      prev.map((d) => (d.dayId === dayId ? { ...d, enabled: !d.enabled } : d))
    );
  };

  const handleAdjustSets = (dayId: string, liftIdx: number, delta: number) => {
    tactile.scrubDetent(0.4, delta >= 0 ? 1 : -1);
    setCommitError(null);
    setDayDiffs((prev) =>
      prev.map((d) => {
        if (d.dayId !== dayId) return d;
        return {
          ...d,
          proposedLifts: d.proposedLifts.map((l, idx) =>
            idx === liftIdx
              ? { ...l, sets: Math.max(1, Math.min(8, l.sets + delta)) }
              : l
          ),
        };
      })
    );
  };

  const handleRemoveLift = (dayId: string, liftIdx: number) => {
    tactile.hydraulicRelease();
    setCommitError(null);
    setDayDiffs((prev) =>
      prev.map((d) => {
        if (d.dayId !== dayId) return d;
        if (d.proposedLifts.length <= 1) return d;
        return {
          ...d,
          proposedLifts: d.proposedLifts.filter((_, idx) => idx !== liftIdx),
        };
      })
    );
  };

  const handlePickExercise = (exerciseId: string) => {
    if (!pickerMode) return;
    tactile.magneticSnap();
    setCommitError(null);
    if (pickerMode.kind === 'swap') {
      const { dayId, liftIdx } = pickerMode;
      setDayDiffs((prev) =>
        prev.map((d) => {
          if (d.dayId !== dayId) return d;
          return {
            ...d,
            proposedLifts: d.proposedLifts.map((l, idx) =>
              idx === liftIdx ? { ...l, exerciseId } : l
            ),
          };
        })
      );
    } else {
      const { dayId } = pickerMode;
      setDayDiffs((prev) =>
        prev.map((d) => {
          if (d.dayId !== dayId) return d;
          return {
            ...d,
            proposedLifts: [
              ...d.proposedLifts,
              { exerciseId, sets: 3, repMin: 8, repMax: 12, restSec: 120 },
            ],
          };
        })
      );
    }
    setPickerMode(null);
    setPickerQuery('');
  };

  // R2.9: Await persistence BEFORE closing; surface inline error and stay open on failure
  const handleApprovePress = async () => {
    if (!materialized || !proposal || phaseRef.current.kind !== 'reviewing_diff') {
      return;
    }
    setCommitError(null);
    const nextPhase = transitionCalibrationPhase(phaseRef.current, {
      type: 'BEGIN_COMMIT',
    });
    phaseRef.current = nextPhase;
    setPhase(nextPhase);

    try {
      const targetProgram = materialized.proposedProgram;
      const summaryLabel = proposal.philosophy.shortLabel;
      await onApprove(targetProgram, summaryLabel);
      tactile.setLatch(0.7, false);
      onClose();
    } catch {
      tactile.validationReject();
      const recovered: CalibrationPhase = { kind: 'reviewing_diff' };
      phaseRef.current = recovered;
      setPhase(recovered);
      setCommitError('Could not save your balanced split. Your draft is still here—please try again.');
    }
  };

  // Inline exercise picker sub-view
  if (pickerMode) {
    return (
      <View style={styles.flexOne}>
        <View style={[styles.subBar, { borderBottomColor: palette.hairline }]}>
          <Text style={[styles.subBarTitle, { color: palette.textPrimary }]}>
            {pickerMode.kind === 'swap' ? 'Choose Replacement Exercise' : 'Add Exercise to Day'}
          </Text>
          <Pressable
            onPress={() => {
              tactile.scrubDetent(0.4, -1);
              setPickerMode(null);
              setPickerQuery('');
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back to split diff"
            style={[
              styles.smallBtn,
              { backgroundColor: palette.well, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.smallBtnText, { color: palette.textSecondary }]}>Back</Text>
          </Pressable>
        </View>

        <View style={styles.pickerSearchWrap}>
          <View
            style={[
              styles.searchField,
              { backgroundColor: palette.well, borderColor: palette.border },
            ]}
          >
            <Search size={15} strokeWidth={2} color={palette.textMuted} />
            <TextInput
              value={pickerQuery}
              onChangeText={setPickerQuery}
              placeholder="Search exercises or muscles..."
              placeholderTextColor={palette.textMuted}
              accessibilityLabel="Search exercises"
              style={[styles.searchInput, { color: palette.textPrimary }]}
            />
          </View>
        </View>

        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={styles.pickerList}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {pickerResults.length === 0 ? (
            <View
              style={[
                styles.emptySearchCard,
                { backgroundColor: palette.well, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.emptySearchTitle, { color: palette.textPrimary }]}>
                No exercises matched "{pickerQuery.trim()}"
              </Text>
              <Text style={[styles.emptySearchSub, { color: palette.textMuted }]}>
                Try another muscle, equipment type, or clear your search.
              </Text>
              <Pressable
                onPress={() => {
                  tactile.scrubDetent(0.4, -1);
                  setPickerQuery('');
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={[
                  styles.smallBtn,
                  { backgroundColor: palette.surface, borderColor: palette.borderStrong },
                ]}
              >
                <Text style={[styles.smallBtnText, { color: palette.textPrimary }]}>
                  Clear search
                </Text>
              </Pressable>
            </View>
          ) : (
            pickerResults.map((ex, idx) => (
              <Pressable
                key={ex.id}
                onPress={() => handlePickExercise(ex.id)}
                accessibilityRole="button"
                accessibilityLabel={`Select ${ex.name}`}
                style={[
                  styles.pickerRow,
                  idx < pickerResults.length - 1 && styles.rowHairlineBottom,
                  { borderBottomColor: palette.borderSubtle },
                ]}
              >
                <View style={styles.flexMin}>
                  <Text
                    numberOfLines={1}
                    style={[styles.pickerName, { color: palette.textPrimary }]}
                  >
                    {ex.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.pickerMeta, { color: palette.textMuted }]}
                  >
                    {formatMuscleLabel(ex.primaryMuscle)} · {ex.equipment}
                  </Text>
                </View>
                <Plus size={16} strokeWidth={2} color={palette.textSecondary} />
              </Pressable>
            ))
          )}
        </ScrollView>
      </View>
    );
  }

  // Calibrating progress state — 540ms Warm Copper precision beam locking 3 telemetry rows
  if (phase.kind === 'calibrating') {
    const activeStage = CALIBRATION_TELEMETRY[phase.step] ?? CALIBRATION_TELEMETRY[0];
    return (
      <View style={styles.calibratingWrap}>
        <View style={styles.calibratingHeader}>
          <View
            style={[
              styles.sparkBadge,
              {
                backgroundColor: palette.copperSoft,
                borderColor: palette.copper,
              },
            ]}
          >
            <Sparkles size={18} strokeWidth={2} color={palette.copperText} />
          </View>
          <View style={styles.flexMin}>
            <Text style={[styles.calibratingTitle, { color: palette.textPrimary }]}>
              Calibrating Split Balance
            </Text>
            <Text style={[styles.calibratingSub, TABULAR_NUMS_STYLE, { color: palette.copperText }]}>
              PASS {phase.step + 1} / 3 · {activeStage.pct}%
            </Text>
          </View>
        </View>

        {/* Hairline 2dp Warm Copper progress beam */}
        <View style={[styles.progressTrack, { backgroundColor: palette.well }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${activeStage.pct}%`,
                backgroundColor: palette.copper,
              },
            ]}
          />
        </View>

        {/* 3 locking telemetry rows */}
        <View style={styles.telemetryList}>
          {CALIBRATION_TELEMETRY.map((row, idx) => {
            const locked = idx <= phase.step;
            return (
              <View
                key={row.label}
                style={[
                  styles.telemetryRow,
                  {
                    backgroundColor: locked ? palette.surface : palette.well,
                    borderColor: locked ? palette.copper : palette.border,
                    opacity: locked ? 1 : 0.55,
                  },
                ]}
              >
                <View
                  style={[
                    styles.telemetryDot,
                    {
                      backgroundColor: locked ? palette.copper : palette.borderStrong,
                    },
                  ]}
                />
                <Text style={[styles.telemetryText, { color: palette.textPrimary }]}>
                  {row.label}
                </Text>
                <Text
                  style={[
                    styles.telemetryStatus,
                    TABULAR_NUMS_STYLE,
                    { color: locked ? palette.copperText : palette.textMuted },
                  ]}
                >
                  {locked ? 'LOCKED' : 'WAIT'}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  if (!proposal || !materialized) {
    return (
      <View style={styles.calibratingWrap}>
        <Text style={[styles.calibratingSub, { color: palette.textMuted }]}>
          Your split already looks balanced.
        </Text>
        <TactileButton label="Close" variant="secondary" fullWidth onPress={onClose} />
      </View>
    );
  }

  const enabledDayCount = dayDiffs.filter((d) => d.enabled).length;

  return (
    <View style={styles.flexOne}>
      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.diffScrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {commitError ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
              {commitError}
            </Text>
          </View>
        ) : null}

        {/* Detected Training Style + 1-Tap Philosophy Override */}
        <RecessedWell radius={16} padding={14}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            TRAINING STYLE
          </Text>
          <Text style={[styles.styleTitle, { color: palette.textPrimary }]}>
            {proposal.philosophy.label}
          </Text>
          <Text style={[styles.styleSub, { color: palette.textSecondary }]}>
            {proposal.philosophy.usedZeroHistoryFallback
              ? 'Matched to your current split structure. Tap another style to adjust immediately.'
              : 'Matched to your recent set volume and effort. Tap any style to adjust immediately.'}
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.styleChipsRow}
          >
            {splitBalancer.TRAINING_PHILOSOPHY_OPTIONS.map((opt) => {
              const active = proposal.philosophy.style === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => {
                    tactile.navTap();
                    setCommitError(null);
                    setOverrideStyle(opt.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  style={[
                    styles.styleChip,
                    {
                      backgroundColor: active ? palette.textPrimary : palette.surface,
                      borderColor: active ? palette.textPrimary : palette.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.styleChipText,
                      { color: active ? palette.bg : palette.textSecondary },
                    ]}
                  >
                    {opt.shortLabel}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </RecessedWell>

        {/* Philosophy-Synced Coverage Before -> After */}
        <RecessedWell radius={16} padding={14}>
          <View style={styles.coverageHeader}>
            <View style={styles.flexMin}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                WEEKLY MUSCLE COVERAGE
              </Text>
              <Text style={[styles.coverageHeadline, { color: palette.textPrimary }]}>
                {beforeCoverage.muscles.filter((m) => m.status === 'optimal').length}/
                {beforeCoverage.totalGroups}
                {'  →  '}
                {afterCoverage.muscles.filter((m) => m.status === 'optimal').length}/
                {afterCoverage.totalGroups} muscles on target
              </Text>
            </View>
          </View>
        </RecessedWell>

        {/* Per-Day Editable Diff Cards */}
        {dayDiffs.map((dayDiff) => (
          <View
            key={dayDiff.dayId}
            style={[
              styles.dayCard,
              {
                backgroundColor: palette.surface,
                borderColor: dayDiff.enabled ? palette.borderStrong : palette.border,
                opacity: dayDiff.enabled ? 1 : 0.62,
              },
            ]}
          >
            <View style={styles.dayHeaderRow}>
              <Pressable
                onPress={() => handleToggleDay(dayDiff.dayId)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: dayDiff.enabled }}
                style={styles.dayToggleRow}
              >
                <View
                  style={[
                    styles.checkBox,
                    {
                      backgroundColor: dayDiff.enabled
                        ? palette.accentBright
                        : palette.well,
                      borderColor: dayDiff.enabled
                        ? palette.accentBright
                        : palette.borderStrong,
                    },
                  ]}
                >
                  {dayDiff.enabled ? (
                    <Check size={13} strokeWidth={2.5} color={palette.accentInk} />
                  ) : null}
                </View>
                <View style={styles.flexMin}>
                  <Text
                    style={[styles.dayTitle, { color: palette.textPrimary }]}
                    numberOfLines={2}
                  >
                    {dayDiff.dayTitle}
                  </Text>
                  <Text
                    style={[styles.dayMeta, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}
                  >
                    {dayDiff.proposedLifts.length}{' '}
                    {dayDiff.proposedLifts.length === 1 ? 'exercise' : 'exercises'}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => {
                  tactile.scrubDetent(0.45, 1);
                  setPickerMode({ kind: 'add', dayId: dayDiff.dayId });
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Add exercise to ${dayDiff.dayTitle}`}
                style={[
                  styles.smallBtn,
                  { backgroundColor: palette.well, borderColor: palette.border },
                ]}
              >
                <Plus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                <Text style={[styles.smallBtnText, { color: palette.textSecondary }]}>Add</Text>
              </Pressable>
            </View>

            <View style={[styles.dayLiftList, { borderTopColor: palette.borderSubtle }]}>
              {dayDiff.proposedLifts.map((lift, liftIdx) => {
                const def = getExerciseById(lift.exerciseId, customExercises);
                const exName = def?.name ?? lift.exerciseId;
                const isLast = liftIdx === dayDiff.proposedLifts.length - 1;
                return (
                  <View
                    key={`${dayDiff.dayId}-${lift.exerciseId}-${liftIdx}`}
                    style={[
                      styles.liftDiffRow,
                      !isLast && styles.rowHairlineBottom,
                      {
                        borderBottomColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <View style={styles.flexMin}>
                      <Text
                        style={[styles.liftName, { color: palette.textPrimary }]}
                        numberOfLines={2}
                      >
                        {exName}
                      </Text>
                      <Text
                        style={[styles.liftSub, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}
                      >
                        {lift.sets} {lift.sets === 1 ? 'set' : 'sets'} · {lift.repMin}–{lift.repMax} reps
                      </Text>
                    </View>

                    <View style={styles.liftControls}>
                      <Pressable
                        onPress={() => handleAdjustSets(dayDiff.dayId, liftIdx, -1)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease sets for ${exName}`}
                        style={[
                          styles.iconCtrl,
                          { backgroundColor: palette.surface, borderColor: palette.border },
                        ]}
                      >
                        <Minus size={13} strokeWidth={2.2} color={palette.textSecondary} />
                      </Pressable>
                      <Text
                        style={[styles.setsBadge, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
                      >
                        {lift.sets}
                      </Text>
                      <Pressable
                        onPress={() => handleAdjustSets(dayDiff.dayId, liftIdx, 1)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Increase sets for ${exName}`}
                        style={[
                          styles.iconCtrl,
                          { backgroundColor: palette.surface, borderColor: palette.border },
                        ]}
                      >
                        <Plus size={13} strokeWidth={2.2} color={palette.textSecondary} />
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          tactile.scrubDetent(0.45, 1);
                          setPickerMode({
                            kind: 'swap',
                            dayId: dayDiff.dayId,
                            liftIdx,
                          });
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`Swap ${exName}`}
                        style={[
                          styles.iconCtrl,
                          { backgroundColor: palette.surface, borderColor: palette.border },
                        ]}
                      >
                        <ArrowLeftRight size={13} strokeWidth={2} color={palette.textSecondary} />
                      </Pressable>

                      {dayDiff.proposedLifts.length > 1 ? (
                        <Pressable
                          onPress={() => handleRemoveLift(dayDiff.dayId, liftIdx)}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${exName}`}
                          style={[
                            styles.iconCtrl,
                            { backgroundColor: palette.surface, borderColor: palette.border },
                          ]}
                        >
                          <Trash2 size={13} strokeWidth={2} color={palette.dangerText} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Sticky Opaque Footer CTA */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: palette.elevated,
            borderTopColor: palette.hairline,
          },
        ]}
      >
        <TactileButton
          label={
            phase.kind === 'committing'
              ? 'Applying Split…'
              : enabledDayCount === 0
                ? 'Select at least 1 day'
                : `Apply Balanced Split (${enabledDayCount} ${enabledDayCount === 1 ? 'day' : 'days'})`
          }
          variant="primary"
          size="lg"
          fullWidth
          disabled={enabledDayCount === 0 || phase.kind === 'committing'}
          onPress={() => void handleApprovePress()}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  calibratingWrap: {
    paddingHorizontal: 18,
    paddingVertical: 28,
    gap: 18,
  },
  calibratingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sparkBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calibratingTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14.5,
  },
  calibratingSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    marginTop: 2,
  },
  progressTrack: {
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 1,
  },
  telemetryList: {
    gap: 8,
  },
  telemetryRow: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  telemetryDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  telemetryText: {
    flex: 1,
    minWidth: 0,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  telemetryStatus: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10,
    letterSpacing: 0.7,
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
  emptySearchCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  emptySearchTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
    textAlign: 'center',
  },
  emptySearchSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    lineHeight: 17.5,
    textAlign: 'center',
  },
  diffScrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 12,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  styleTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 18,
    marginTop: 3,
  },
  styleSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    lineHeight: 17.5,
    marginTop: 4,
  },
  styleChipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
  },
  styleChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  styleChipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  coverageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  coverageHeadline: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14.5,
    marginTop: 4,
  },
  dayCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dayToggleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14.5,
  },
  dayMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11.5,
    marginTop: 1,
  },
  dayLiftList: {
    borderTopWidth: 1,
  },
  liftDiffRow: {
    paddingHorizontal: 2,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowHairlineBottom: {
    borderBottomWidth: 1,
  },
  liftName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  liftSub: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11,
    marginTop: 2,
  },
  liftControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  iconCtrl: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setsBadge: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
    minWidth: 16,
    textAlign: 'center',
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  smallBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  stickyFooter: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
    borderTopWidth: 1,
  },
  subBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  subBarTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  pickerSearchWrap: {
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    paddingVertical: 0,
  },
  pickerList: {
    paddingHorizontal: 18,
    paddingBottom: 24,
  },
  pickerRow: {
    paddingHorizontal: 2,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pickerName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 14,
  },
  pickerMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    marginTop: 2,
  },
});
