/**
 * HAKI Phase 5 Active Workout Root-Portal Sub-Sheets:
 * - `WorkoutQueueSheetBody` (exercise queue overview, jump, up/down reorder, remove, add)
 * - `WorkoutSwapSheetBody` (Top-3 biomechanical swaps with bar-minimum clamp + pinned search)
 * - `WorkoutAddExerciseSheetBody` (pinned library search adding directly to live session)
 * - `WorkoutLiftOptionsSheetBody` (warmup ramp, duplicate/delete set, sticky note, remove exercise)
 * - `OverwriteConfirmSheetBody` (destructive confirm for replacing active session)
 */

import React, { useMemo, useState } from 'react';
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
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flame,
  Plus,
  Search,
  Trash2,
} from 'lucide-react-native';
import {
  EXERCISE_CATALOG,
  formatLoadWithUnit,
  formatMuscleLabel,
  getExerciseById,
  getLocalDateKey,
  isWarmupRampEligible,
  resolveBodyweightKgAt,
  splitBalancer,
  swap,
} from '../../domain';
import { TactileButton } from '../../kit';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import { clampSwapWeightToBarMinimumKg } from './workoutHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * 1. Queue Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WorkoutQueueSheetBodyProps {
  readonly onClose: () => void;
  readonly onOpenAddExercise: () => void;
}

export function WorkoutQueueSheetBody({
  onClose,
  onOpenAddExercise,
}: WorkoutQueueSheetBodyProps): React.ReactElement | null {
  const { palette } = useTheme();
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const focusedExerciseIndex = useActiveSessionStore((s) => s.focusedExerciseIndex);
  const setActiveFocusCursor = useActiveSessionStore((s) => s.setActiveFocusCursor);
  const moveExercise = useActiveSessionStore((s) => s.moveExercise);
  const removeExercise = useActiveSessionStore((s) => s.removeExercise);

  if (!activeSession) return null;

  return (
    <View style={styles.fillContainer}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
      >
        {activeSession.exercises.map((ex, idx) => {
          const done = ex.sets.filter((s) => s.isCompleted).length;
          const total = ex.sets.length;
          const isAllDone = total > 0 && done === total;
          const isCurrent = idx === focusedExerciseIndex;
          const isLast = idx === activeSession.exercises.length - 1;

          return (
            <View
              key={ex.id}
              style={[
                styles.queueCard,
                isCurrent
                  ? {
                      backgroundColor: palette.copperSoft,
                      borderColor: palette.copper,
                      borderWidth: 1,
                      borderRadius: 13,
                      paddingLeft: 12,
                      paddingRight: 6,
                      marginVertical: 2,
                    }
                  : !isLast
                    ? {
                        borderBottomWidth: 1,
                        borderBottomColor: palette.borderSubtle,
                      }
                    : undefined,
              ]}
            >
              <Pressable
                onPress={() => {
                  tactile.navTap();
                  const nextUnlogged = ex.sets.findIndex((s) => !s.isCompleted);
                  setActiveFocusCursor(idx, nextUnlogged >= 0 ? nextUnlogged : Math.max(0, total - 1));
                  onClose();
                }}
                style={styles.queueMainPress}
              >
                <View style={styles.queueTitleRow}>
                  <Text
                    numberOfLines={1}
                    style={[styles.queueTitle, { color: palette.textPrimary }]}
                  >
                    {idx + 1}. {ex.name}
                  </Text>
                  {isAllDone ? (
                    <Check size={14} strokeWidth={2.5} color={palette.accentBright} />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.queueMeta,
                    TABULAR_NUMS_STYLE,
                    { color: palette.textMuted },
                  ]}
                >
                  {done}/{total} sets logged
                </Text>
              </Pressable>

              <View style={styles.queueControls}>
                <Pressable
                  disabled={idx === 0}
                  onPress={() => {
                    tactile.navTap();
                    void moveExercise(idx, idx - 1);
                  }}
                  hitSlop={8}
                  style={[styles.iconBtn, { opacity: idx === 0 ? 0.28 : 1 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Move ${ex.name} up`}
                >
                  <ChevronUp size={16} strokeWidth={2.2} color={palette.textSecondary} />
                </Pressable>

                <Pressable
                  disabled={idx === activeSession.exercises.length - 1}
                  onPress={() => {
                    tactile.navTap();
                    void moveExercise(idx, idx + 1);
                  }}
                  hitSlop={8}
                  style={[
                    styles.iconBtn,
                    { opacity: idx === activeSession.exercises.length - 1 ? 0.28 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Move ${ex.name} down`}
                >
                  <ChevronDown size={16} strokeWidth={2.2} color={palette.textSecondary} />
                </Pressable>

                {activeSession.exercises.length > 1 ? (
                  <Pressable
                    onPress={() => {
                      tactile.hydraulicRelease();
                      void removeExercise(idx);
                    }}
                    hitSlop={8}
                    style={styles.iconBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${ex.name}`}
                  >
                    <Trash2 size={15} strokeWidth={2} color={palette.dangerText} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.stickyFooter,
          { backgroundColor: palette.elevated, borderTopColor: palette.hairline },
        ]}
      >
        <TactileButton
          label="Add Exercise to Workout"
          variant="primary"
          size="md"
          fullWidth
          leftIcon={<Plus size={15} strokeWidth={2.2} color={palette.ctaText} />}
          onPress={onOpenAddExercise}
        />
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 2. Live Swap Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WorkoutSwapSheetBodyProps {
  readonly exerciseIndex: number;
  readonly onClose: () => void;
}

export function WorkoutSwapSheetBody({
  exerciseIndex,
  onClose,
}: WorkoutSwapSheetBodyProps): React.ReactElement | null {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const swapExerciseWithLoad = useActiveSessionStore((s) => s.swapExerciseWithLoad);

  const unit = usePreferencesStore((s) => s.unit);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const availablePlatesKg = usePreferencesStore((s) => s.availablePlatesKg);

  const [query, setQuery] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const targetExercise = activeSession?.exercises[exerciseIndex] ?? null;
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
  const allowedEquipment = useMemo(
    () => splitBalancer.getAllowedEquipmentForGymSetup(gymSetup),
    [gymSetup]
  );

  const currentWorkingKg = useMemo(() => {
    if (!targetExercise) return 40;
    const found = targetExercise.sets.find(
      (s) => s.setType !== 'warmup' && s.weightKg !== null && s.weightKg > 0
    );
    return found?.weightKg ?? 40;
  }, [targetExercise]);

  const currentReps = targetExercise?.sets[0]?.reps ?? 8;

  const top3Swaps = useMemo(() => {
    if (!targetExercise || !activeSession) return [];
    const excludeIds = activeSession.exercises
      .filter((_, idx) => idx !== exerciseIndex)
      .map((ex) => ex.exerciseId);
    const ranked = swap.rankSwapCandidates({
      exerciseId: targetExercise.exerciseId,
      availableEquipment: allowedEquipment,
      excludeIds,
      customExercises,
      limit: 3,
    });
    return ranked.map((cand) => {
      const def = getExerciseById(cand.exerciseId, customExercises) ?? null;
      const est = swap.estimateSwapLoad({
        fromExerciseId: targetExercise.exerciseId,
        toExerciseId: cand.exerciseId,
        fromWorkingKg: currentWorkingKg,
        fromReps: currentReps,
        nowDateKey: todayKey,
        workouts,
        customExercises,
        availablePlatesKg,
        bodyweightKg,
      });
      return {
        candidate: cand,
        def,
        convertedKg: clampSwapWeightToBarMinimumKg(def, est.startKg),
        perSide: est.perSide,
      };
    });
  }, [
    targetExercise,
    activeSession,
    exerciseIndex,
    allowedEquipment,
    customExercises,
    currentWorkingKg,
    currentReps,
    todayKey,
    workouts,
    availablePlatesKg,
    bodyweightKg,
  ]);

  const catalogList = useMemo(() => {
    if (!targetExercise) return [];
    const q = query.trim().toLowerCase();
    const allowedSet = new Set(allowedEquipment);
    return [...EXERCISE_CATALOG, ...customExercises]
      .filter((ex) => {
        if (ex.id === targetExercise.exerciseId) return false;
        if (!q && !allowedSet.has(ex.equipment)) return false;
        if (!q) return true;
        return (
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
        );
      })
      .slice(0, 32);
  }, [targetExercise, query, allowedEquipment, customExercises]);

  if (!targetExercise) return null;

  const applySwap = async (newExerciseId: string, proposedKg: number | null, perSide: boolean) => {
    Keyboard.dismiss();
    setErrorMsg(null);
    try {
      const def = getExerciseById(newExerciseId, customExercises) ?? null;
      const clampedKg = clampSwapWeightToBarMinimumKg(def, proposedKg);
      await swapExerciseWithLoad(exerciseIndex, newExerciseId, clampedKg, perSide);
      tactile.magneticSnap();
      onClose();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(err instanceof Error ? err.message : 'Unable to swap exercise.');
    }
  };

  return (
    <View style={styles.fillContainer}>
      <View style={styles.searchHeader}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.well, borderColor: palette.border },
          ]}
        >
          <Search size={15} strokeWidth={2} color={palette.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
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
        contentContainerStyle={styles.listContent}
      >
        {query.trim().length === 0 && top3Swaps.length > 0 ? (
          <View style={styles.subSection}>
            <Text style={[styles.eyebrow, { color: palette.copperText }]}>
              TOP BIOMECHANICAL MATCHES
            </Text>
            <View
              style={[
                styles.groupedCard,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              {top3Swaps.map(({ candidate, def, convertedKg, perSide }, idx) => (
                <Pressable
                  key={candidate.exerciseId}
                  onPress={() => void applySwap(candidate.exerciseId, convertedKg, perSide)}
                  style={[
                    styles.pickRowGrouped,
                    idx < top3Swaps.length - 1 && styles.rowHairlineBottom,
                    { borderBottomColor: palette.borderSubtle },
                  ]}
                >
                  <View style={styles.pickMain}>
                    <Text
                      numberOfLines={1}
                      style={[styles.pickTitle, { color: palette.textPrimary }]}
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
                        { color: palette.copperText },
                      ]}
                    >
                      ~{formatLoadWithUnit(convertedKg, unit)}
                      {perSide ? '/side' : ''}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {errorMsg ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorMsg}</Text>
          </View>
        ) : null}

        <View style={styles.subSection}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            {query.trim().length > 0 ? 'SEARCH RESULTS' : 'ALL EXERCISES'}
          </Text>
          {catalogList.length === 0 ? (
            <View style={styles.emptySearchBox}>
              <Text style={[styles.emptySearchText, { color: palette.textMuted }]}>
                No exercises match "{query.trim()}".
              </Text>
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={[styles.emptySearchClear, { color: palette.copperText }]}>
                  Clear search
                </Text>
              </Pressable>
            </View>
          ) : (
            catalogList.map((ex, idx) => (
              <Pressable
                key={ex.id}
                onPress={() => {
                  const est = swap.estimateSwapLoad({
                    fromExerciseId: targetExercise.exerciseId,
                    toExerciseId: ex.id,
                    fromWorkingKg: currentWorkingKg,
                    fromReps: currentReps,
                    nowDateKey: todayKey,
                    workouts,
                    customExercises,
                    availablePlatesKg,
                    bodyweightKg,
                  });
                  void applySwap(ex.id, est.startKg, est.perSide);
                }}
                style={[
                  styles.pickRow,
                  idx < catalogList.length - 1 && styles.rowHairlineBottom,
                  { borderBottomColor: palette.borderSubtle },
                ]}
              >
                <View style={styles.pickMain}>
                  <Text
                    numberOfLines={1}
                    style={[styles.pickTitle, { color: palette.textPrimary }]}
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
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 3. Add Exercise to Active Workout Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WorkoutAddExerciseSheetBodyProps {
  readonly onClose: () => void;
}

export function WorkoutAddExerciseSheetBody({
  onClose,
}: WorkoutAddExerciseSheetBodyProps): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const addExerciseToSession = useActiveSessionStore((s) => s.addExerciseToSession);
  const setActiveFocusCursor = useActiveSessionStore((s) => s.setActiveFocusCursor);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);

  const [query, setQuery] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const allowedEquipment = useMemo(
    () => splitBalancer.getAllowedEquipmentForGymSetup(gymSetup),
    [gymSetup]
  );

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allowedSet = new Set(allowedEquipment);
    return [...EXERCISE_CATALOG, ...(profile?.customExercises ?? [])]
      .filter((ex) => {
        if (!q && !allowedSet.has(ex.equipment)) return false;
        if (!q) return true;
        return (
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
        );
      })
      .slice(0, 36);
  }, [query, allowedEquipment, profile?.customExercises]);

  const handlePick = async (exerciseId: string) => {
    Keyboard.dismiss();
    setErrorMsg(null);
    try {
      const beforeCount = useActiveSessionStore.getState().activeSession?.exercises.length ?? 0;
      await addExerciseToSession(exerciseId);
      setActiveFocusCursor(beforeCount, 0);
      tactile.magneticSnap();
      onClose();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add exercise.');
    }
  };

  return (
    <View style={styles.fillContainer}>
      <View style={styles.searchHeader}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.well, borderColor: palette.border },
          ]}
        >
          <Search size={15} strokeWidth={2} color={palette.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search exercises..."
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
        contentContainerStyle={styles.listContent}
      >
        {errorMsg ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorMsg}</Text>
          </View>
        ) : null}

        {items.length === 0 ? (
          <View style={styles.emptySearchBox}>
            <Text style={[styles.emptySearchText, { color: palette.textMuted }]}>
              No exercises match "{query.trim()}".
            </Text>
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text style={[styles.emptySearchClear, { color: palette.accentBright }]}>
                Clear search
              </Text>
            </Pressable>
          </View>
        ) : (
          items.map((ex, idx) => (
            <Pressable
              key={ex.id}
              onPress={() => void handlePick(ex.id)}
              style={[
                styles.pickRow,
                idx < items.length - 1 && styles.rowHairlineBottom,
                { borderBottomColor: palette.borderSubtle },
              ]}
            >
              <View style={styles.pickMain}>
                <Text
                  numberOfLines={1}
                  style={[styles.pickTitle, { color: palette.textPrimary }]}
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
          ))
        )}
      </ScrollView>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 4. Lift Options Sheet (Warmup Ramp, Duplicate/Delete Set, Sticky Note, Remove)
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WorkoutLiftOptionsSheetBodyProps {
  readonly exerciseIndex: number;
  readonly setIndex: number;
  readonly onClose: () => void;
}

export function WorkoutLiftOptionsSheetBody({
  exerciseIndex,
  setIndex,
  onClose,
}: WorkoutLiftOptionsSheetBodyProps): React.ReactElement | null {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const exerciseStickyNotes = useActiveSessionStore((s) => s.exerciseStickyNotes);
  const saveExerciseStickyNote = useActiveSessionStore((s) => s.saveExerciseStickyNote);
  const setManualExerciseBaseline = useActiveSessionStore((s) => s.setManualExerciseBaseline);
  const insertWarmupRamp = useActiveSessionStore((s) => s.insertWarmupRamp);
  const duplicateSet = useActiveSessionStore((s) => s.duplicateSet);
  const deleteSet = useActiveSessionStore((s) => s.deleteSet);
  const removeExercise = useActiveSessionStore((s) => s.removeExercise);

  const exercise = activeSession?.exercises[exerciseIndex] ?? null;
  const currentSet = exercise?.sets[setIndex] ?? null;
  const [noteDraft, setNoteDraft] = useState<string>(
    exercise ? (exerciseStickyNotes[exercise.exerciseId] ?? '') : ''
  );
  const [baselineSavedMsg, setBaselineSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!activeSession || !exercise) return null;

  const activeWeightKg =
    currentSet?.weightKg !== null && currentSet?.weightKg !== undefined && currentSet.weightKg > 0
      ? currentSet.weightKg
      : (exercise.sets.find((s) => s.weightKg && s.weightKg > 0)?.weightKg ?? 0);
  const canAddWarmupRamp = isWarmupRampEligible(
    exercise,
    activeWeightKg > 0 ? activeWeightKg : null
  );

  const runAction = async (fn: () => Promise<void>, release = false) => {
    setErrorMsg(null);
    try {
      await fn();
      if (release) tactile.hydraulicRelease();
      else tactile.magneticSnap();
      onClose();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update exercise.');
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.optionsContent}
    >
      {errorMsg ? (
        <View
          style={[
            styles.errorBanner,
            { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
          ]}
        >
          <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorMsg}</Text>
        </View>
      ) : null}

      <View style={styles.subSection}>
        <Text style={[styles.eyebrow, { color: palette.textMuted }]}>EXERCISE NOTE</Text>
        <TextInput
          value={noteDraft}
          onChangeText={setNoteDraft}
          onBlur={() => void saveExerciseStickyNote(exercise.exerciseId, noteDraft)}
          placeholder="Form cues, grip width, tempo..."
          placeholderTextColor={palette.textMuted}
          multiline
          maxLength={220}
          style={[
            styles.noteArea,
            {
              backgroundColor: palette.well,
              borderColor: palette.border,
              color: palette.textPrimary,
            },
          ]}
        />
      </View>

      <View style={styles.actionStack}>
        {!exercise.bodyweight && activeWeightKg > 0 ? (
          <TactileButton
            label={
              baselineSavedMsg ??
              `Save ${formatLoadWithUnit(activeWeightKg, unit)} as Baseline`
            }
            variant="secondary"
            size="md"
            fullWidth
            leftIcon={
              baselineSavedMsg ? (
                <Check size={15} strokeWidth={2.4} color={palette.accentBright} />
              ) : (
                <BookmarkCheck size={15} strokeWidth={2} color={palette.accentBright} />
              )
            }
            onPress={async () => {
              setErrorMsg(null);
              try {
                await setManualExerciseBaseline({
                  exerciseId: exercise.exerciseId,
                  weightKg: activeWeightKg,
                  reps: currentSet?.reps ?? 8,
                });
                tactile.magneticSnap();
                setBaselineSavedMsg(`Baseline saved (${formatLoadWithUnit(activeWeightKg, unit)})`);
              } catch (err) {
                tactile.validationReject();
                setErrorMsg(err instanceof Error ? err.message : 'Unable to save baseline.');
              }
            }}
          />
        ) : null}

        {canAddWarmupRamp ? (
          <TactileButton
            label="Add Warm-Up Ramp Sets"
            variant="secondary"
            size="md"
            fullWidth
            leftIcon={<Flame size={15} strokeWidth={2} color={palette.textPrimary} />}
            onPress={() => void runAction(() => insertWarmupRamp(exerciseIndex, activeWeightKg))}
          />
        ) : null}

        {currentSet ? (
          <TactileButton
            label={`Duplicate Set ${setIndex + 1}`}
            variant="secondary"
            size="md"
            fullWidth
            leftIcon={<Copy size={15} strokeWidth={2} color={palette.textPrimary} />}
            onPress={() => void runAction(() => duplicateSet(exerciseIndex, setIndex))}
          />
        ) : null}

        {exercise.sets.length > 1 && currentSet ? (
          <TactileButton
            label={`Delete Set ${setIndex + 1}`}
            variant="danger"
            size="md"
            fullWidth
            leftIcon={<Trash2 size={15} strokeWidth={2} color={palette.dangerInk} />}
            onPress={() => void runAction(() => deleteSet(exerciseIndex, setIndex), true)}
          />
        ) : null}

        {activeSession.exercises.length > 1 ? (
          <TactileButton
            label="Remove Exercise from Session"
            variant="danger"
            size="md"
            fullWidth
            onPress={() => void runAction(() => removeExercise(exerciseIndex), true)}
          />
        ) : null}
      </View>

      <TactileButton
        label="Done"
        variant="primary"
        size="md"
        fullWidth
        onPress={async () => {
          Keyboard.dismiss();
          await runAction(() => saveExerciseStickyNote(exercise.exerciseId, noteDraft));
        }}
      />
    </ScrollView>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 5. Overwrite Active Session Confirmation Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export interface OverwriteConfirmSheetBodyProps {
  readonly message: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => void | Promise<void>;
  readonly onClose: () => void;
}

export function OverwriteConfirmSheetBody({
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: OverwriteConfirmSheetBodyProps): React.ReactElement {
  const { palette } = useTheme();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  return (
    <View style={styles.confirmBody}>
      <Text style={[styles.confirmMessage, { color: palette.textSecondary }]}>
        {message}
      </Text>
      {errorMsg ? (
        <View
          style={[
            styles.errorBanner,
            { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
          ]}
        >
          <Text style={[styles.errorText, { color: palette.dangerText }]}>{errorMsg}</Text>
        </View>
      ) : null}
      <View style={styles.confirmRow}>
        <TactileButton
          label="Cancel"
          variant="secondary"
          size="md"
          style={styles.flexBtn}
          disabled={busy}
          onPress={onClose}
        />
        <TactileButton
          label={busy ? 'Starting...' : confirmLabel}
          variant="danger"
          size="md"
          style={styles.flexBtn}
          disabled={busy}
          onPress={async () => {
            if (busy) return;
            setBusy(true);
            setErrorMsg(null);
            try {
              await onConfirm();
              tactile.magneticSnap();
              onClose();
            } catch (err) {
              tactile.validationReject();
              setErrorMsg(
                err instanceof Error ? err.message : 'Unable to start session. Try again.'
              );
            } finally {
              setBusy(false);
            }
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fillContainer: {
    flex: 1,
    minHeight: 0,
  },
  searchHeader: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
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
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 20,
    gap: 6,
  },
  optionsContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 22,
    gap: 16,
  },
  subSection: {
    gap: 6,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  groupedCard: {
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  queueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 4,
    paddingRight: 2,
    paddingVertical: 12,
    gap: 8,
  },
  queueMainPress: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  queueTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  queueTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
    flexShrink: 1,
  },
  queueMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 12,
  },
  queueControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  iconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    borderTopWidth: 1,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 2,
    paddingVertical: 13,
  },
  pickRowGrouped: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 13,
  },
  rowHairlineBottom: {
    borderBottomWidth: 1,
  },
  pickMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickTitle: {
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
  noteArea: {
    minHeight: 74,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  actionStack: {
    gap: 10,
  },
  confirmBody: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 16,
  },
  confirmMessage: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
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
