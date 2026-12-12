/**
 * HAKI Pre-Workout Preview & Customizer Sheet (Always-First Root-Portal Sheet)
 *
 * - Single-row top utility pills: [Balance Today's Session] [25 min] [35 min] (+ [Reset] when edited).
 * - Uniform 2-row exercise cards with BOTH a >= 44dp left drag-handle rail (`Gesture.Pan()`
 *   spring lift + live vertical reorder) AND compact one-tap up/down reorder buttons.
 * - Inline Top-3 biomechanical Swap sub-view filtered to `gymSetup` with bar-minimum-clamped
 *   weights (`>= 20 kg` barbell / `>= 10 kg` EZ-bar) + pinned library search input at top.
 * - Inline Add Exercise picker with pinned search input and `keyboardShouldPersistTaps="handled"`.
 * - Sticky opaque bottom footer: "Also update my weekly routine" toggle (default OFF) +
 *   full-width Tier-1 `Begin Workout` CTA ("N exercises · ~M min", never "lifts").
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
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import {
  EXERCISE_CATALOG,
  formatLoadWithUnit,
  formatMuscleLabel,
  getExerciseById,
  getLocalDateKey,
  resolveBodyweightKgAt,
  splitBalancer,
  swap,
} from '../../domain';
import type { SessionDraftLift } from '../../domain/splitBalancer';
import type { ExerciseDefinition, ProgramDay } from '../../domain/types';
import { RecessedWell, TactileButton } from '../../kit';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  clampSwapWeightToBarMinimumKg,
  formatExerciseDurationSummary,
  reorderArray,
} from './workoutHelpers';

export interface PreWorkoutPreviewSheetProps {
  readonly day: ProgramDay;
  readonly onStarted: () => void;
  readonly onClose: () => void;
}

interface RemovedUndoState {
  readonly lift: SessionDraftLift;
  readonly index: number;
  readonly name: string;
}

/* ───────────────────────────────────────────────────────────────────────────
 * Reorderable 2-Row Exercise Ledger Row (Crisp >=44dp Up/Down Reorder Buttons)
 * ─────────────────────────────────────────────────────────────────────────── */

interface DraftExerciseCardProps {
  readonly lift: SessionDraftLift;
  readonly index: number;
  readonly total: number;
  readonly isLast: boolean;
  readonly exerciseDef: ExerciseDefinition | null;
  readonly onMove: (fromIdx: number, toIdx: number) => void;
  readonly onStepSets: (index: number, delta: -1 | 1) => void;
  readonly onOpenSwap: (index: number) => void;
  readonly onRemove: (index: number) => void;
}

function DraftExerciseCard({
  lift,
  index,
  total,
  isLast,
  exerciseDef,
  onMove,
  onStepSets,
  onOpenSwap,
  onRemove,
}: DraftExerciseCardProps): React.ReactElement {
  const { palette } = useTheme();
  const name = exerciseDef?.name ?? lift.exerciseId;
  const muscleLabel = exerciseDef ? formatMuscleLabel(exerciseDef.primaryMuscle) : 'Full Body';
  const equipLabel = exerciseDef?.equipment ?? 'machine';

  return (
    <View
      style={[
        styles.exerciseRow,
        !isLast && {
          borderBottomWidth: 1,
          borderBottomColor: palette.borderSubtle,
        },
      ]}
    >
      {/* Row 1: Crisp Up/Down Reorder Buttons (>= 44dp hit target) + Title + Swap / Remove */}
      <View style={styles.cardRow1}>
        <View style={styles.upDownStack}>
          <Pressable
            disabled={index === 0}
            onPress={() => {
              tactile.navTap();
              onMove(index, index - 1);
            }}
            hitSlop={{ top: 8, bottom: 2, left: 10, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Move ${name} up`}
            style={[
              styles.orderBtn,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
                opacity: index === 0 ? 0.28 : 1,
              },
            ]}
          >
            <ChevronUp size={15} strokeWidth={2.2} color={palette.textSecondary} />
          </Pressable>
          <Pressable
            disabled={index === total - 1}
            onPress={() => {
              tactile.navTap();
              onMove(index, index + 1);
            }}
            hitSlop={{ top: 2, bottom: 8, left: 10, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Move ${name} down`}
            style={[
              styles.orderBtn,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
                opacity: index === total - 1 ? 0.28 : 1,
              },
            ]}
          >
            <ChevronDown size={15} strokeWidth={2.2} color={palette.textSecondary} />
          </Pressable>
        </View>

        <View style={styles.cardTitleWrap}>
          <Text
            numberOfLines={2}
            style={[styles.cardExerciseName, { color: palette.textPrimary }]}
          >
            {name}
          </Text>
        </View>

        <View style={styles.cardIconActions}>
          <Pressable
            onPress={() => {
              tactile.navTap();
              onOpenSwap(index);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Swap ${name}`}
            style={[
              styles.smallIconBtn,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
              },
            ]}
          >
            <ArrowLeftRight size={14} strokeWidth={2} color={palette.textSecondary} />
          </Pressable>

          <Pressable
            onPress={() => {
              tactile.navTap();
              onRemove(index);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            style={[
              styles.smallIconBtn,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
              },
            ]}
          >
            <Trash2 size={14} strokeWidth={2} color={palette.dangerText} />
          </Pressable>
        </View>
      </View>

      {/* Row 2: Metadata Left + Pinned [-] N sets [+] Stepper Right */}
      <View style={styles.cardRow2}>
        <View style={styles.cardMetaCol}>
          <Text numberOfLines={1} style={[styles.cardMetaText, { color: palette.textMuted }]}>
            {muscleLabel} · {equipLabel} · {lift.repMin}–{lift.repMax} reps
          </Text>
          {lift.rationale ? (
            <Text
              numberOfLines={1}
              style={[styles.cardRationale, { color: palette.copperText }]}
            >
              {lift.rationale}
            </Text>
          ) : null}
        </View>

        <View
          style={[
            styles.setStepper,
            {
              backgroundColor: palette.well,
              borderColor: palette.border,
            },
          ]}
        >
          <Pressable
            disabled={lift.sets <= 1}
            onPress={() => {
              tactile.navTap();
              onStepSets(index, -1);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Decrease sets for ${name}`}
            style={[styles.setStepBtn, { opacity: lift.sets <= 1 ? 0.3 : 1 }]}
          >
            <Minus size={14} strokeWidth={2.2} color={palette.textPrimary} />
          </Pressable>

          <Text
            style={[
              styles.setStepLabel,
              TABULAR_NUMS_STYLE,
              { color: palette.textPrimary },
            ]}
          >
            {lift.sets} {lift.sets === 1 ? 'set' : 'sets'}
          </Text>

          <Pressable
            disabled={lift.sets >= 12}
            onPress={() => {
              tactile.navTap();
              onStepSets(index, 1);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Increase sets for ${name}`}
            style={[styles.setStepBtn, { opacity: lift.sets >= 12 ? 0.3 : 1 }]}
          >
            <Plus size={14} strokeWidth={2.2} color={palette.textPrimary} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * PreWorkoutPreviewSheet
 * ─────────────────────────────────────────────────────────────────────────── */

export function PreWorkoutPreviewSheet({
  day,
  onStarted,
  onClose,
}: PreWorkoutPreviewSheetProps): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const startCustomDraftSession = useActiveSessionStore((s) => s.startCustomDraftSession);
  const unit = usePreferencesStore((s) => s.unit);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const availablePlatesKg = usePreferencesStore((s) => s.availablePlatesKg);

  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const todayKey = useMemo(() => getLocalDateKey(Date.now()), []);
  const bodyweightKg = useMemo(
    () => resolveBodyweightKgAt(profile?.weights, todayKey),
    [profile?.weights, todayKey]
  );

  const initialDrafts = useMemo<SessionDraftLift[]>(
    () =>
      day.lifts.map((l, idx) => ({
        draftId: `draft_${day.id}_${idx}_${l.exerciseId}`,
        exerciseId: l.exerciseId,
        sets: Math.max(1, l.sets),
        repMin: Math.max(1, l.repMin),
        repMax: Math.max(l.repMin, l.repMax),
        restSec: Math.max(30, l.restSec),
        ...(l.cue ? { cue: l.cue } : {}),
        ...(l.increment ? { increment: l.increment } : {}),
      })),
    [day]
  );

  const [draftLifts, setDraftLifts] = useState<SessionDraftLift[]>(initialDrafts);
  const [isModified, setIsModified] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [alsoUpdateRoutine, setAlsoUpdateRoutine] = useState<boolean>(false);
  const [subMode, setSubMode] = useState<'list' | 'swap' | 'add'>('list');
  const [swapIndex, setSwapIndex] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [starting, setStarting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [removedUndo, setRemovedUndo] = useState<RemovedUndoState | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const estimatedMinutes = useMemo(
    () => splitBalancer.estimateProgramDayDurationMinutes(draftLifts),
    [draftLifts]
  );

  const allowedEquipment = useMemo(
    () => splitBalancer.getAllowedEquipmentForGymSetup(gymSetup),
    [gymSetup]
  );

  const allExercises = useMemo(
    () => [...EXERCISE_CATALOG, ...customExercises],
    [customExercises]
  );

  const handleBalanceToday = () => {
    tactile.magneticSnap();
    const result = splitBalancer.balanceSingleSessionInWeeklyContext({
      program: profile?.program ?? null,
      todayDateKey: getLocalDateKey(Date.now()),
      draftLifts,
      workouts,
      gymSetup,
      volumeLandmarkPreset,
      customExercises,
      nowMs: Date.now(),
    });
    setDraftLifts([...result.adjustedLifts]);
    if (result.hasChanges) setIsModified(true);
    setStatusNote(result.summary.replace(/\blift(s?)\b/gi, 'exercise$1'));
  };

  const handleTrimDuration = (targetMinutes: number) => {
    tactile.navTap();
    const result = splitBalancer.trimSessionDraftToDuration({
      draftLifts,
      targetMinutes,
      customExercises,
    });
    setDraftLifts([...result.lifts]);
    setIsModified(true);
    setStatusNote(result.summary.replace(/\blift(s?)\b/gi, 'exercise$1'));
  };

  const handleReset = () => {
    tactile.hydraulicRelease();
    setDraftLifts(initialDrafts);
    setIsModified(false);
    setStatusNote(null);
    setRemovedUndo(null);
  };

  const handleMove = useCallback((fromIdx: number, toIdx: number) => {
    setDraftLifts((prev) => reorderArray(prev, fromIdx, toIdx));
    setIsModified(true);
  }, []);

  const handleStepSets = useCallback((index: number, delta: -1 | 1) => {
    setDraftLifts((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? { ...item, sets: Math.max(1, Math.min(12, item.sets + delta)) }
          : item
      )
    );
    setIsModified(true);
  }, []);

  const handleRemove = useCallback(
    (index: number) => {
      setDraftLifts((prev) => {
        const target = prev[index];
        if (!target) return prev;
        const def = getExerciseById(target.exerciseId, customExercises);
        if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
        setRemovedUndo({
          lift: target,
          index,
          name: def?.name ?? target.exerciseId,
        });
        undoTimerRef.current = setTimeout(() => {
          setRemovedUndo(null);
        }, 4000);
        return prev.filter((_, idx) => idx !== index);
      });
      setIsModified(true);
    },
    [customExercises]
  );

  const handleUndoRemove = () => {
    if (!removedUndo) return;
    tactile.navTap();
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    const snap = removedUndo;
    setRemovedUndo(null);
    setDraftLifts((prev) => {
      const next = [...prev];
      next.splice(Math.min(snap.index, next.length), 0, snap.lift);
      return next;
    });
  };

  const handleOpenSwap = useCallback((index: number) => {
    setSwapIndex(index);
    setSearchQuery('');
    setSubMode('swap');
  }, []);

  // Top-3 Biomechanical Swaps with bar-minimum-clamped converted weights
  const swapTargetLift = swapIndex !== null ? draftLifts[swapIndex] ?? null : null;
  const swapTargetDef = swapTargetLift
    ? getExerciseById(swapTargetLift.exerciseId, customExercises) ?? null
    : null;

  const top3Swaps = useMemo(() => {
    if (!swapTargetLift) return [];
    const excludeIds = draftLifts
      .filter((_, idx) => idx !== swapIndex)
      .map((l) => l.exerciseId);
    const ranked = swap.rankSwapCandidates({
      exerciseId: swapTargetLift.exerciseId,
      availableEquipment: allowedEquipment,
      excludeIds,
      customExercises,
      limit: 3,
    });
    const baseWorkingKg = swapTargetLift.prefillWeightKg ?? 40;
    return ranked.map((cand) => {
      const candDef = getExerciseById(cand.exerciseId, customExercises) ?? null;
      const est = swap.estimateSwapLoad({
        fromExerciseId: swapTargetLift.exerciseId,
        toExerciseId: cand.exerciseId,
        fromWorkingKg: baseWorkingKg,
        fromReps: swapTargetLift.repMin,
        nowDateKey: todayKey,
        workouts,
        customExercises,
        availablePlatesKg,
        bodyweightKg,
      });
      const clampedKg = clampSwapWeightToBarMinimumKg(candDef, est.startKg);
      return {
        candidate: cand,
        def: candDef,
        convertedKg: clampedKg,
        perSide: est.perSide,
      };
    });
  }, [
    swapTargetLift,
    draftLifts,
    swapIndex,
    allowedEquipment,
    customExercises,
    todayKey,
    workouts,
    availablePlatesKg,
    bodyweightKg,
  ]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const allowedSet = new Set(allowedEquipment);
    const pool = allExercises.filter((ex) => {
      if (subMode === 'swap' && swapTargetLift && ex.id === swapTargetLift.exerciseId) {
        return false;
      }
      if (!q && !allowedSet.has(ex.equipment)) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.primaryMuscle.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
      );
    });
    return pool.slice(0, 32);
  }, [searchQuery, allowedEquipment, allExercises, subMode, swapTargetLift]);

  const handleConfirmSwap = (newExerciseId: string, convertedKg: number | null) => {
    if (swapIndex === null) return;
    tactile.magneticSnap();
    Keyboard.dismiss();
    const def = getExerciseById(newExerciseId, customExercises) ?? null;
    const clampedKg = clampSwapWeightToBarMinimumKg(def, convertedKg);
    setDraftLifts((prev) =>
      prev.map((item, idx) =>
        idx === swapIndex
          ? {
              ...item,
              exerciseId: newExerciseId,
              prefillWeightKg: clampedKg,
              cue: def?.cue ?? item.cue,
              rationale: 'Swapped for today',
              changeKind: 'swapped',
            }
          : item
      )
    );
    setIsModified(true);
    setSubMode('list');
    setSwapIndex(null);
  };

  const handleAddExercise = (def: ExerciseDefinition) => {
    tactile.magneticSnap();
    Keyboard.dismiss();
    const repMatch = /^(\d+)\D+(\d+)/.exec(def.reps ?? '8-12');
    const repMin = repMatch ? Number(repMatch[1]) : 8;
    const repMax = repMatch ? Number(repMatch[2]) : 12;
    const nextLift: SessionDraftLift = {
      draftId: `add_${Date.now()}_${def.id}`,
      exerciseId: def.id,
      sets: Math.max(1, def.sets || 3),
      repMin,
      repMax: Math.max(repMin, repMax),
      restSec: Math.max(30, def.rest || 90),
      cue: def.cue,
      rationale: 'Added for today',
      changeKind: 'added',
    };
    setDraftLifts((prev) => [...prev, nextLift]);
    setIsModified(true);
    setSubMode('list');
    setSearchQuery('');
  };

  const handleBeginWorkout = async () => {
    if (draftLifts.length === 0 || starting) {
      tactile.validationReject();
      return;
    }
    setStarting(true);
    setErrorMsg(null);
    try {
      await startCustomDraftSession({
        dayTitle: day.title,
        programId: profile?.program?.id ?? null,
        programDayId: day.id,
        draftLifts,
        dateKey: todayKey,
        nowMs: Date.now(),
        alsoUpdateRoutine,
      });
      tactile.setLatch(1.0, false);
      onClose();
      onStarted();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to start workout. Please try again.'
      );
    } finally {
      setStarting(false);
    }
  };

  /* ── Sub-view: Swap or Add Exercise Picker ── */
  if (subMode === 'swap' || subMode === 'add') {
    const isSwap = subMode === 'swap';
    return (
      <View style={styles.container}>
        {/* Sub-view Top Return + Pinned Search Input */}
        <View style={styles.subHeader}>
          <Pressable
            onPress={() => {
              Keyboard.dismiss();
              tactile.navTap();
              setSubMode('list');
              setSwapIndex(null);
            }}
            hitSlop={10}
            accessibilityRole="button"
            style={styles.backRowBtn}
          >
            <ArrowLeft size={16} strokeWidth={2.2} color={palette.textPrimary} />
            <Text style={[styles.backRowLabel, { color: palette.textPrimary }]}>
              {isSwap ? `Swap ${swapTargetDef?.name ?? 'Exercise'}` : 'Add Exercise'}
            </Text>
          </Pressable>

          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: palette.well,
                borderColor: palette.border,
              },
            ]}
          >
            <Search size={15} strokeWidth={2} color={palette.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search exercises, muscle, equipment..."
              placeholderTextColor={palette.textMuted}
              returnKeyType="search"
              style={[styles.searchInput, { color: palette.textPrimary }]}
            />
          </View>
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.subListContent}
        >
          {isSwap && searchQuery.trim().length === 0 && top3Swaps.length > 0 ? (
            <View style={styles.subSection}>
              <Text style={[styles.sectionEyebrow, { color: palette.accentBright }]}>
                TOP BIOMECHANICAL MATCHES
              </Text>
              <View
                style={[
                  styles.pickGroup,
                  { backgroundColor: palette.surface, borderColor: palette.borderStrong },
                ]}
              >
                {top3Swaps.map(({ candidate, def, convertedKg, perSide }, idx) => {
                  const isLast = idx === top3Swaps.length - 1;
                  return (
                    <Pressable
                      key={candidate.exerciseId}
                      onPress={() => handleConfirmSwap(candidate.exerciseId, convertedKg)}
                      style={[
                        styles.pickRow,
                        !isLast && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: palette.hairline,
                        },
                      ]}
                    >
                      <View style={styles.pickRowMain}>
                        <Text
                          numberOfLines={1}
                          style={[styles.pickName, { color: palette.textPrimary }]}
                        >
                          {candidate.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.pickMeta, { color: palette.textMuted }]}
                        >
                          {candidate.equipment} · {candidate.reasons[0] ?? 'Matched pattern'}
                        </Text>
                      </View>
                      {convertedKg !== null && convertedKg > 0 && !def?.bodyweight ? (
                        <Text
                          style={[
                            styles.convertedBadge,
                            TABULAR_NUMS_STYLE,
                            { color: palette.accentBright },
                          ]}
                        >
                          ~{formatLoadWithUnit(convertedKg, unit)}
                          {perSide ? '/side' : ''}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.subSection}>
            <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
              {searchQuery.trim().length > 0 ? 'SEARCH RESULTS' : 'EXERCISE LIBRARY'}
            </Text>
            {filteredCatalog.length === 0 ? (
              <View style={styles.emptySearchBox}>
                <Text style={[styles.emptySearchText, { color: palette.textMuted }]}>
                  No exercises match "{searchQuery.trim()}".
                </Text>
                <Pressable
                  onPress={() => setSearchQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={[styles.emptySearchClear, { color: palette.accentBright }]}>
                    Clear search
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View
                style={[
                  styles.pickGroup,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                {filteredCatalog.map((ex, idx) => {
                  const isLast = idx === filteredCatalog.length - 1;
                  return (
                    <Pressable
                      key={ex.id}
                      onPress={() => {
                        if (isSwap && swapTargetLift) {
                          const est = swap.estimateSwapLoad({
                            fromExerciseId: swapTargetLift.exerciseId,
                            toExerciseId: ex.id,
                            fromWorkingKg: swapTargetLift.prefillWeightKg ?? 40,
                            fromReps: swapTargetLift.repMin,
                            nowDateKey: todayKey,
                            workouts,
                            customExercises,
                            availablePlatesKg,
                            bodyweightKg,
                          });
                          handleConfirmSwap(ex.id, est.startKg);
                        } else {
                          handleAddExercise(ex);
                        }
                      }}
                      style={[
                        styles.pickRow,
                        !isLast && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: palette.hairline,
                        },
                      ]}
                    >
                      <View style={styles.pickRowMain}>
                        <Text
                          numberOfLines={1}
                          style={[styles.pickName, { color: palette.textPrimary }]}
                        >
                          {ex.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.pickMeta, { color: palette.textMuted }]}
                        >
                          {formatMuscleLabel(ex.primaryMuscle)} · {ex.equipment}
                        </Text>
                      </View>
                      <Plus size={16} strokeWidth={2} color={palette.textSecondary} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    );
  }

  /* ── Primary List View ── */
  return (
    <View style={styles.container}>
      {/* Single-Row Top Utility Pills (Compact fit — zero right-edge clip on 35 min) */}
      <View style={styles.utilityRow}>
        <Pressable
          onPress={handleBalanceToday}
          accessibilityRole="button"
          accessibilityLabel="Balance Session"
          style={[
            styles.utilityPill,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Sparkles size={12} strokeWidth={2} color={palette.copperText} />
          <Text numberOfLines={1} style={[styles.utilityPillText, { color: palette.textPrimary }]}>
            Balance Session
          </Text>
        </Pressable>

        <Pressable
          onPress={() => handleTrimDuration(25)}
          accessibilityRole="button"
          accessibilityLabel="Trim to 25 minutes"
          style={[
            styles.utilityPill,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Clock size={11.5} strokeWidth={2} color={palette.textSecondary} />
          <Text
            numberOfLines={1}
            style={[styles.utilityPillText, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
          >
            25 min
          </Text>
        </Pressable>

        <Pressable
          onPress={() => handleTrimDuration(35)}
          accessibilityRole="button"
          accessibilityLabel="Trim to 35 minutes"
          style={[
            styles.utilityPill,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Clock size={11.5} strokeWidth={2} color={palette.textSecondary} />
          <Text
            numberOfLines={1}
            style={[styles.utilityPillText, TABULAR_NUMS_STYLE, { color: palette.textPrimary }]}
          >
            35 min
          </Text>
        </Pressable>

        {isModified ? (
          <Pressable
            onPress={handleReset}
            accessibilityRole="button"
            accessibilityLabel="Reset session"
            style={[
              styles.utilityResetBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <RotateCcw size={12} strokeWidth={2} color={palette.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {errorMsg ? (
        <View style={styles.statusNoteWrap}>
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorMsg}</Text>
          </View>
        </View>
      ) : null}

      {statusNote ? (
        <View style={styles.statusNoteWrap}>
          <RecessedWell radius={12} padding={10}>
            <Text style={[styles.statusNoteText, { color: palette.textSecondary }]}>
              {statusNote}
            </Text>
          </RecessedWell>
        </View>
      ) : null}

      {removedUndo ? (
        <View style={styles.statusNoteWrap}>
          <View
            style={[
              styles.undoBanner,
              {
                backgroundColor: palette.surface,
                borderColor: palette.borderStrong,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.undoText, { color: palette.textSecondary }]}
            >
              Removed {removedUndo.name}
            </Text>
            <Pressable onPress={handleUndoRemove} hitSlop={10}>
              <Text style={[styles.undoBtnText, { color: palette.accentBright }]}>Undo</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Grouped Hairline Exercise List (Zero Box-Inside-Box) */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
      >
        {draftLifts.length > 0 ? (
          <View
            style={[
              styles.exerciseGroupCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {draftLifts.map((lift, idx) => (
              <DraftExerciseCard
                key={lift.draftId}
                lift={lift}
                index={idx}
                total={draftLifts.length}
                isLast={idx === draftLifts.length - 1}
                exerciseDef={getExerciseById(lift.exerciseId, customExercises) ?? null}
                onMove={handleMove}
                onStepSets={handleStepSets}
                onOpenSwap={handleOpenSwap}
                onRemove={handleRemove}
              />
            ))}
          </View>
        ) : null}

        <TactileButton
          label="Add Exercise"
          variant="secondary"
          size="md"
          fullWidth
          leftIcon={<Plus size={15} strokeWidth={2} color={palette.textPrimary} />}
          onPress={() => {
            setSearchQuery('');
            setSubMode('add');
          }}
        />
      </ScrollView>

      {/* Sticky Opaque Bottom Footer */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: palette.elevated,
            borderTopColor: palette.hairline,
          },
        ]}
      >
        <Pressable
          onPress={() => {
            tactile.navTap();
            setAlsoUpdateRoutine((v) => !v);
          }}
          hitSlop={6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: alsoUpdateRoutine }}
          style={styles.routineToggleRow}
        >
          <View
            style={[
              styles.checkboxBox,
              {
                backgroundColor: alsoUpdateRoutine ? palette.accent : 'transparent',
                borderColor: alsoUpdateRoutine ? palette.accent : palette.borderStrong,
              },
            ]}
          >
            {alsoUpdateRoutine ? (
              <Check size={12} strokeWidth={2.6} color={palette.ctaText} />
            ) : null}
          </View>
          <Text style={[styles.routineToggleLabel, { color: palette.textSecondary }]}>
            Also update my weekly routine
          </Text>
        </Pressable>

        <TactileButton
          label={
            starting
              ? 'Starting Workout...'
              : `Begin Workout · ${formatExerciseDurationSummary(draftLifts.length, estimatedMinutes)}`
          }
          variant="primary"
          size="lg"
          fullWidth
          disabled={draftLifts.length === 0 || starting}
          onPress={handleBeginWorkout}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 11,
    gap: 6,
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  utilityPillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  utilityResetBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusNoteWrap: {
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  statusNoteText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  undoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  undoText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  undoBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingBottom: 16,
    gap: 12,
  },
  exerciseGroupCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  exerciseRow: {
    backgroundColor: 'transparent',
    paddingVertical: 13,
    gap: 9,
  },
  cardRow1: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  upDownStack: {
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  orderBtn: {
    width: 28,
    height: 24,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  cardExerciseName: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14.5,
    lineHeight: 19,
  },
  cardIconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  smallIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardRow2: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingLeft: 36,
  },
  cardMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardMetaText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  cardRationale: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  setStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    height: 34,
    paddingHorizontal: 4,
    gap: 6,
    flexShrink: 0,
  },
  setStepBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setStepLabel: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
    minWidth: 46,
    textAlign: 'center',
  },
  stickyFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    borderTopWidth: 1,
    gap: 10,
  },
  routineToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 32,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routineToggleLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  subHeader: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
  },
  backRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
  },
  backRowLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
    flex: 1,
  },
  searchBox: {
    height: 44,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    paddingVertical: 4,
  },
  subListContent: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 16,
  },
  subSection: {
    gap: 8,
  },
  sectionEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  pickGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pickRowMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickName: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  pickMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  convertedBadge: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
    flexShrink: 0,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
    lineHeight: 17,
  },
  emptySearchBox: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 6,
  },
  emptySearchText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
  },
  emptySearchClear: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
});
