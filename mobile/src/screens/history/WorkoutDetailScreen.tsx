/**
 * HAKI Native Workout Detail & Post-Workout `Edit Session` Screen (Layer 20 Fullscreen)
 *
 * Guarantees:
 * - Controlled string draft maps for weight & reps parsed synchronously on Save (never drops
 *   unsaved keystrokes on `defaultValue`/`onEndEditing`).
 * - Dirty-edit discard guard wired to both top Back button and centralized Android `BackHandler`.
 * - Wrapped in `<KeyboardAvoidingView>` with `keyboardShouldPersistTaps="handled"`.
 * - Honest bodyweight formatting (`ex.bodyweight` check rather than `weightKg === 0` fallback).
 * - Atomic save via `editCompletedWorkoutRecord` wrapped in `try/catch/finally` with inline error
 *   banner + `tactile.validationReject()`, plus 6-second Undo banner.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ArrowLeft,
  Award,
  Check,
  Clock,
  Minus,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  compareExerciseToPriorSession,
  computeWorkoutVolumeKg,
  formatDateShort,
  formatDuration,
  formatLoadNumber,
  formatLoadWithUnit,
  getLocalDateKey,
  getWorkingSetsCount,
} from '../../domain';
import type { WorkoutExercise, WorkoutRecord, WorkoutSet } from '../../domain/types';
import { MachinedCard, RecessedWell, TactileButton, TactilePressable } from '../../kit';
import { tactile } from '../../native/tactile';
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
  parseRepsDraft,
  parseWeightDraft,
  sanitizeDecimalInput,
  sanitizeIntegerInput,
} from '../import/importDraftNumeric';
import {
  formatExerciseCountLabel,
  formatInlineTonnageNoBreak,
} from '../shared/phase6Helpers';
import {
  clampCompletionTimestampMs,
  clampFinishDurationMinutes,
  formatClockTime,
} from '../workout/workoutHelpers';

export interface WorkoutDetailScreenProps {
  readonly workout: WorkoutRecord;
  readonly startInEditMode?: boolean;
  readonly onClose: () => void;
}

function buildWeightTextMap(
  exercises: readonly WorkoutExercise[],
  unit: 'kg' | 'lb'
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ex of exercises) {
    for (const s of ex.sets) {
      map[s.id] = s.weightKg !== null ? formatLoadNumber(s.weightKg, unit) : '';
    }
  }
  return map;
}

function buildRepsTextMap(exercises: readonly WorkoutExercise[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const ex of exercises) {
    for (const s of ex.sets) {
      map[s.id] = String(s.reps);
    }
  }
  return map;
}

export function WorkoutDetailScreen({
  workout: initialWorkout,
  startInEditMode = false,
  onClose,
}: WorkoutDetailScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const unit = usePreferencesStore((s) => s.unit);
  const { openPhase5Sheet, expandWorkout, registerOverlayBackHandler } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const repeatWorkoutSession = useActiveSessionStore((s) => s.repeatWorkoutSession);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);
  const deleteWorkoutRecord = useActiveSessionStore((s) => s.deleteWorkoutRecord);
  const editCompletedWorkoutRecord = useActiveSessionStore(
    (s) => s.editCompletedWorkoutRecord
  );
  const undoEditWorkoutRecord = useActiveSessionStore((s) => s.undoEditWorkoutRecord);
  const lastEditedWorkoutSnapshot = useActiveSessionStore(
    (s) => s.lastEditedWorkoutSnapshot
  );

  // Always read freshest workout from store if edited
  const liveWorkout = useMemo(
    () =>
      profile?.workouts.find((w) => w.id === initialWorkout.id) ?? initialWorkout,
    [profile?.workouts, initialWorkout]
  );

  const [isEditing, setIsEditing] = useState<boolean>(startInEditMode);
  const [draftExercises, setDraftExercises] = useState<WorkoutExercise[]>(() =>
    liveWorkout.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s })),
    }))
  );
  const [weightTextBySetId, setWeightTextBySetId] = useState<Record<string, string>>(() =>
    buildWeightTextMap(liveWorkout.exercises, unit)
  );
  const [repsTextBySetId, setRepsTextBySetId] = useState<Record<string, string>>(() =>
    buildRepsTextMap(liveWorkout.exercises)
  );
  const [draftDurationMin, setDraftDurationMin] = useState<number>(
    clampFinishDurationMinutes(liveWorkout.durationMinutes || 35)
  );
  const [draftEndMs, setDraftEndMs] = useState<number>(() => {
    const parsed = liveWorkout.endTime ? Date.parse(liveWorkout.endTime) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  });
  const [draftNotes, setDraftNotes] = useState<string>(liveWorkout.notes ?? '');
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState<boolean>(false);
  const [deletingSession, setDeletingSession] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const scrollRef = React.useRef<ScrollView | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [liveWorkout.id, isEditing]);

  const volumeKg = useMemo(() => computeWorkoutVolumeKg(liveWorkout), [liveWorkout]);
  const workingSets = useMemo(() => getWorkingSetsCount(liveWorkout), [liveWorkout]);

  const enterEditMode = useCallback(() => {
    tactile.navTap();
    const cloned = liveWorkout.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s })),
    }));
    setDraftExercises(cloned);
    setWeightTextBySetId(buildWeightTextMap(cloned, unit));
    setRepsTextBySetId(buildRepsTextMap(cloned));
    setDraftDurationMin(clampFinishDurationMinutes(liveWorkout.durationMinutes || 35));
    const parsed = liveWorkout.endTime ? Date.parse(liveWorkout.endTime) : Number.NaN;
    setDraftEndMs(Number.isFinite(parsed) ? parsed : Date.now());
    setDraftNotes(liveWorkout.notes ?? '');
    setIsDirty(false);
    setConfirmDiscard(false);
    setSaveError(null);
    setIsEditing(true);
  }, [liveWorkout, unit]);

  const handleRequestExitEdit = useCallback(() => {
    if (!isEditing) {
      tactile.glide(false);
      onClose();
      return;
    }
    if (isDirty) {
      tactile.validationReject();
      setConfirmDiscard(true);
      return;
    }
    tactile.glide(false);
    setIsEditing(false);
    setSaveError(null);
    setConfirmDiscard(false);
  }, [isDirty, isEditing, onClose]);

  const handleConfirmDiscardEdits = useCallback(() => {
    tactile.hydraulicRelease();
    setConfirmDiscard(false);
    setIsDirty(false);
    setIsEditing(false);
    setSaveError(null);
  }, []);

  // Wire into centralized root BackHandler (Tier 4)
  useEffect(() => {
    registerOverlayBackHandler(() => {
      if (!isEditing) return false;
      if (isDirty && !confirmDiscard) {
        tactile.validationReject();
        setConfirmDiscard(true);
        return true;
      }
      if (confirmDiscard) {
        setConfirmDiscard(false);
        return true;
      }
      tactile.glide(false);
      setIsEditing(false);
      setSaveError(null);
      return true;
    });
    return () => registerOverlayBackHandler(null);
  }, [confirmDiscard, isDirty, isEditing, registerOverlayBackHandler]);

  const handleAddDraftSet = (exIdx: number) => {
    tactile.navTap();
    const newId = `edit_set_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let createdWeightKg: number | null = 20;
    let createdReps = 8;

    setDraftExercises((prev) =>
      prev.map((ex, eI) => {
        if (eI !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        createdWeightKg = last?.weightKg ?? (ex.bodyweight ? 0 : 20);
        createdReps = last?.reps ?? 8;
        const nextSet: WorkoutSet = {
          id: newId,
          setNumber: ex.sets.length + 1,
          setType: 'working',
          weightKg: createdWeightKg,
          reps: createdReps,
          isCompleted: true,
        };
        return { ...ex, sets: [...ex.sets, nextSet] };
      })
    );
    setWeightTextBySetId((prev) => ({
      ...prev,
      [newId]:
        createdWeightKg !== null ? formatLoadNumber(createdWeightKg, unit) : '',
    }));
    setRepsTextBySetId((prev) => ({
      ...prev,
      [newId]: String(createdReps),
    }));
    setIsDirty(true);
    setConfirmDiscard(false);
  };

  const handleRemoveDraftSet = (exIdx: number, setIdx: number) => {
    tactile.hydraulicRelease();
    const removedId = draftExercises[exIdx]?.sets[setIdx]?.id;
    setDraftExercises((prev) =>
      prev
        .map((ex, eI) => {
          if (eI !== exIdx) return ex;
          const remaining = ex.sets
            .filter((_, sI) => sI !== setIdx)
            .map((s, idx) => ({ ...s, setNumber: idx + 1 }));
          return { ...ex, sets: remaining };
        })
        .filter((ex) => ex.sets.length > 0)
    );
    if (removedId) {
      setWeightTextBySetId((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
      setRepsTextBySetId((prev) => {
        const next = { ...prev };
        delete next[removedId];
        return next;
      });
    }
    setIsDirty(true);
    setConfirmDiscard(false);
  };

  const handleSaveEdits = async () => {
    if (saving) return;
    Keyboard.dismiss();

    // Synchronously parse all controlled string drafts right before saving
    const resolvedExercises: WorkoutExercise[] = [];
    for (const ex of draftExercises) {
      const nextSets: WorkoutSet[] = [];
      for (const s of ex.sets) {
        const rawW = weightTextBySetId[s.id];
        const rawR = repsTextBySetId[s.id];

        let weightKg = s.weightKg;
        if (rawW !== undefined) {
          const parsedW = parseWeightDraft(rawW, unit);
          if (!parsedW.valid) {
            tactile.validationReject();
            setSaveError(`Check the weight entered for ${ex.name} (Set ${s.setNumber}).`);
            return;
          }
          weightKg = parsedW.weightKg ?? (ex.bodyweight ? 0 : 0);
        }

        let reps = s.reps;
        if (rawR !== undefined) {
          const parsedR = parseRepsDraft(rawR, null);
          if (parsedR === null) {
            tactile.validationReject();
            setSaveError(`Enter at least 1 rep for ${ex.name} (Set ${s.setNumber}).`);
            return;
          }
          reps = parsedR;
        }

        nextSets.push({
          ...s,
          weightKg,
          reps,
        });
      }
      resolvedExercises.push({
        ...ex,
        sets: nextSets,
      });
    }

    const completedCount = resolvedExercises.reduce(
      (sum, ex) =>
        sum +
        ex.sets.filter((s) => s.isCompleted && s.setType !== 'warmup' && s.reps > 0)
          .length,
      0
    );
    if (completedCount === 0) {
      tactile.validationReject();
      setSaveError('Keep at least 1 completed working set before saving this session.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const now = Date.now();
      const safeEnd = clampCompletionTimestampMs(draftEndMs, now);
      const safeDuration = clampFinishDurationMinutes(draftDurationMin);
      const safeStart = safeEnd - safeDuration * 60_000;

      await editCompletedWorkoutRecord({
        ...liveWorkout,
        durationMinutes: safeDuration,
        startTime: new Date(safeStart).toISOString(),
        endTime: new Date(safeEnd).toISOString(),
        notes: draftNotes.trim() || undefined,
        exercises: resolvedExercises,
      });

      tactile.setLatch(1.0, false);
      setIsEditing(false);
      setIsDirty(false);
      setConfirmDiscard(false);
      setSaveError(null);
    } catch (err) {
      tactile.validationReject();
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Unable to save session edits. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRepeat = () => {
    tactile.glide(true);
    const doRepeat = async () => {
      try {
        await repeatWorkoutSession(liveWorkout, getLocalDateKey(Date.now()), Date.now());
        onClose();
        expandWorkout();
      } catch (err) {
        tactile.validationReject();
        setSaveError(
          err instanceof Error ? err.message : 'Unable to start repeated session.'
        );
      }
    };
    if (activeSession) {
      openPhase5Sheet({
        id: 'overwrite_active_confirm',
        title: 'Workout Already Active',
        message: `Replace "${activeSession.name}" and repeat "${liveWorkout.name}"?`,
        confirmLabel: 'Replace & Repeat',
        onConfirm: async () => {
          await discardWorkout();
          await doRepeat();
        },
      });
      return;
    }
    void doRepeat();
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          paddingTop: Math.max(insets.top, 14),
        },
      ]}
    >
      {/* Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: palette.hairline }]}>
        <TactilePressable
          onPress={handleRequestExitEdit}
          hitSlop={10}
          pressedScale={0.92}
          accessibilityRole="button"
          accessibilityLabel={isEditing ? 'Cancel editing' : 'Back to History'}
          contentStyle={[
            styles.iconBtn,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <ArrowLeft size={18} strokeWidth={2} color={palette.textPrimary} />
        </TactilePressable>

        <View style={styles.flexMin}>
          <Text
            numberOfLines={1}
            style={[styles.topTitle, { color: palette.textPrimary }]}
          >
            {isEditing ? 'Edit Session' : liveWorkout.name}
          </Text>
          <Text style={[styles.topSub, { color: palette.textMuted }]}>
            {formatDateShort(liveWorkout.dateKey)} · {formatDuration(liveWorkout.durationMinutes)}
          </Text>
        </View>

        {!isEditing ? (
          <View style={styles.topActions}>
            <TactilePressable
              onPress={() => {
                tactile.navTap();
                openPhase5Sheet({
                  id: 'poster_studio',
                  target: { scope: 'day', workout: liveWorkout },
                });
              }}
              hitSlop={8}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Share poster"
              contentStyle={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Share2 size={16} strokeWidth={2} color={palette.textPrimary} />
            </TactilePressable>

            <TactilePressable
              onPress={enterEditMode}
              hitSlop={8}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Edit session"
              contentStyle={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Pencil size={16} strokeWidth={2} color={palette.textPrimary} />
            </TactilePressable>

            <TactilePressable
              onPress={() => {
                tactile.navTap();
                setConfirmDeleteSession((prev) => !prev);
              }}
              hitSlop={8}
              pressedScale={0.92}
              accessibilityRole="button"
              accessibilityLabel="Delete session"
              contentStyle={[
                styles.iconBtn,
                {
                  backgroundColor: confirmDeleteSession ? palette.dangerSoft : palette.surface,
                  borderColor: confirmDeleteSession ? palette.danger : palette.border,
                },
              ]}
            >
              <Trash2 size={16} strokeWidth={2} color={palette.dangerText} />
            </TactilePressable>
          </View>
        ) : null}
      </View>

      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flexOne}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 28 },
          ]}
        >
          {/* Inline Delete Session Confirmation */}
          {!isEditing && confirmDeleteSession ? (
            <View
              style={[
                styles.discardBanner,
                {
                  backgroundColor: palette.dangerSoft,
                  borderColor: palette.danger,
                },
              ]}
            >
              <Text style={[styles.discardTitle, { color: palette.dangerText }]}>
                Delete this workout session?
              </Text>
              <Text style={[styles.discardSub, { color: palette.textSecondary }]}>
                Removes this session from History and recalculates your personal records. You can Undo right after from History.
              </Text>
              <View style={styles.discardActions}>
                <TactileButton
                  label="Cancel"
                  variant="secondary"
                  size="sm"
                  disabled={deletingSession}
                  onPress={() => setConfirmDeleteSession(false)}
                />
                <TactileButton
                  label={deletingSession ? 'Deleting…' : 'Delete Session'}
                  variant="danger"
                  size="sm"
                  disabled={deletingSession}
                  onPress={() => {
                    setDeletingSession(true);
                    setSaveError(null);
                    void deleteWorkoutRecord(liveWorkout.id)
                      .then(() => {
                        tactile.hydraulicRelease();
                        onClose();
                      })
                      .catch((err: unknown) => {
                        tactile.validationReject();
                        setConfirmDeleteSession(false);
                        setSaveError(
                          err instanceof Error
                            ? err.message
                            : 'Unable to delete workout session. Please try again.'
                        );
                      })
                      .finally(() => {
                        setDeletingSession(false);
                      });
                  }}
                />
              </View>
            </View>
          ) : null}

          {!isEditing && saveError ? (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
              ]}
            >
              <Text style={[styles.errorText, { color: palette.dangerText }]}>{saveError}</Text>
            </View>
          ) : null}

          {/* Inline Discard Unsaved Edits Guard */}
          {isEditing && confirmDiscard ? (
            <View
              style={[
                styles.discardBanner,
                {
                  backgroundColor: palette.dangerSoft,
                  borderColor: palette.danger,
                },
              ]}
            >
              <Text style={[styles.discardTitle, { color: palette.dangerText }]}>
                Discard unsaved edits?
              </Text>
              <Text style={[styles.discardSub, { color: palette.textSecondary }]}>
                Your changes to weights, reps, or notes have not been saved yet.
              </Text>
              <View style={styles.discardActions}>
                <View style={styles.flexOne}>
                  <TactileButton
                    label="Keep Editing"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    onPress={() => setConfirmDiscard(false)}
                  />
                </View>
                <View style={styles.flexOne}>
                  <TactileButton
                    label="Discard"
                    variant="danger"
                    size="sm"
                    fullWidth
                    onPress={handleConfirmDiscardEdits}
                  />
                </View>
              </View>
            </View>
          ) : null}

          {/* 6s Undo Banner after saving an edit */}
          {!isEditing && lastEditedWorkoutSnapshot?.prev.id === liveWorkout.id ? (
            <View
              style={[
                styles.undoBanner,
                { backgroundColor: palette.elevated, borderColor: palette.accentBorder },
              ]}
            >
              <Text style={[styles.undoText, { color: palette.textPrimary }]}>
                Session updated · PRs recalculated
              </Text>
              <Pressable
                onPress={() => {
                  tactile.hydraulicRelease();
                  void undoEditWorkoutRecord();
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Undo session edit"
                style={styles.undoAction}
              >
                <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
                <Text style={[styles.undoActionText, { color: palette.accentBright }]}>
                  Undo
                </Text>
              </Pressable>
            </View>
          ) : null}

          {saveError && !isEditing ? (
            <View
              style={[
                styles.errorBanner,
                { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
              ]}
            >
              <Text style={[styles.errorText, { color: palette.dangerText }]}>
                {saveError}
              </Text>
            </View>
          ) : null}

          {isEditing ? (
            <>
              {/* Timing Editor Card */}
              <MachinedCard elevation="L1" padding={14} radius={18}>
                <View style={styles.timingHeader}>
                  <Clock size={14} strokeWidth={2} color={palette.textMuted} />
                  <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                    DURATION & COMPLETION TIME
                  </Text>
                </View>

                <View style={styles.timingRow}>
                  <Text style={[styles.timingLabel, { color: palette.textSecondary }]}>
                    Duration
                  </Text>
                  <View style={styles.stepPill}>
                    <Pressable
                      onPress={() => {
                        tactile.navTap();
                        setDraftDurationMin((m) => clampFinishDurationMinutes(m - 5));
                        setIsDirty(true);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease duration by 5 minutes"
                      style={[
                        styles.stepBtn,
                        { backgroundColor: palette.well, borderColor: palette.border },
                      ]}
                    >
                      <Minus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    </Pressable>
                    <Text
                      style={[
                        styles.stepValue,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {draftDurationMin} min
                    </Text>
                    <Pressable
                      onPress={() => {
                        tactile.navTap();
                        setDraftDurationMin((m) => clampFinishDurationMinutes(m + 5));
                        setIsDirty(true);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Increase duration by 5 minutes"
                      style={[
                        styles.stepBtn,
                        { backgroundColor: palette.well, borderColor: palette.border },
                      ]}
                    >
                      <Plus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.hairSep, { backgroundColor: palette.hairline }]} />

                <View style={styles.timingRow}>
                  <Text style={[styles.timingLabel, { color: palette.textSecondary }]}>
                    Finished At
                  </Text>
                  <View style={styles.stepPill}>
                    <Pressable
                      onPress={() => {
                        tactile.navTap();
                        setDraftEndMs((ms) =>
                          clampCompletionTimestampMs(ms - 15 * 60_000, Date.now())
                        );
                        setIsDirty(true);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Move completion time 15 minutes earlier"
                      style={[
                        styles.stepBtn,
                        { backgroundColor: palette.well, borderColor: palette.border },
                      ]}
                    >
                      <Minus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    </Pressable>
                    <Text
                      style={[
                        styles.stepValue,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {formatClockTime(draftEndMs)}
                    </Text>
                    <Pressable
                      onPress={() => {
                        tactile.navTap();
                        setDraftEndMs((ms) =>
                          clampCompletionTimestampMs(ms + 15 * 60_000, Date.now())
                        );
                        setIsDirty(true);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Move completion time 15 minutes later"
                      style={[
                        styles.stepBtn,
                        { backgroundColor: palette.well, borderColor: palette.border },
                      ]}
                    >
                      <Plus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    </Pressable>
                  </View>
                </View>
              </MachinedCard>

              {/* Session Notes */}
              <MachinedCard elevation="L1" padding={14} radius={18}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                  SESSION NOTES
                </Text>
                <TextInput
                  value={draftNotes}
                  onChangeText={(txt) => {
                    setDraftNotes(txt);
                    setIsDirty(true);
                  }}
                  placeholder="How did this session feel?"
                  placeholderTextColor={palette.textMuted}
                  multiline
                  style={[
                    styles.notesBox,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.border,
                      color: palette.textPrimary,
                    },
                  ]}
                />
              </MachinedCard>

              {/* Editable Exercises & Sets */}
              {draftExercises.map((ex, exIdx) => (
                <MachinedCard
                  key={`${ex.exerciseId}-${exIdx}`}
                  elevation="L1"
                  padding={14}
                  radius={18}
                >
                  <View style={styles.exEditHeader}>
                    <Text
                      style={[styles.exTitle, styles.flexMin, { color: palette.textPrimary }]}
                      numberOfLines={2}
                    >
                      {ex.name}
                    </Text>
                    <Pressable
                      onPress={() => handleAddDraftSet(exIdx)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Add set to ${ex.name}`}
                      style={[
                        styles.addSetPill,
                        { backgroundColor: palette.well, borderColor: palette.border },
                      ]}
                    >
                      <Plus size={13} strokeWidth={2.2} color={palette.textSecondary} />
                      <Text style={[styles.addSetText, { color: palette.textSecondary }]}>
                        Set
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.setEditList}>
                    {ex.sets.map((s, sIdx) => {
                      const weightText =
                        weightTextBySetId[s.id] ??
                        (s.weightKg !== null ? formatLoadNumber(s.weightKg, unit) : '');
                      const repsText = repsTextBySetId[s.id] ?? String(s.reps);
                      return (
                        <View
                          key={s.id}
                          style={[
                            styles.setEditRow,
                            { backgroundColor: palette.well, borderColor: palette.border },
                          ]}
                        >
                          <Text
                            style={[
                              styles.setIndexBadge,
                              TABULAR_NUMS_STYLE,
                              { color: palette.textMuted },
                            ]}
                          >
                            S{sIdx + 1}
                          </Text>

                          <TextInput
                            value={weightText}
                            keyboardType="decimal-pad"
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            placeholder={ex.bodyweight ? 'BW' : '0'}
                            placeholderTextColor={palette.textDisabled}
                            accessibilityLabel={`${ex.name} set ${sIdx + 1} weight in ${unit}`}
                            onChangeText={(txt) => {
                              const cleaned = sanitizeDecimalInput(txt);
                              setWeightTextBySetId((prev) => ({ ...prev, [s.id]: cleaned }));
                              setIsDirty(true);
                              setConfirmDiscard(false);
                              if (saveError) setSaveError(null);
                            }}
                            style={[
                              styles.numInput,
                              TABULAR_NUMS_STYLE,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.border,
                                color: palette.textPrimary,
                              },
                            ]}
                          />
                          <Text style={[styles.unitSmall, { color: palette.textMuted }]}>
                            {unit}
                          </Text>

                          <Text style={[styles.timesSign, { color: palette.textMuted }]}>
                            ×
                          </Text>

                          <TextInput
                            value={repsText}
                            keyboardType="number-pad"
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            placeholder="0"
                            placeholderTextColor={palette.textDisabled}
                            accessibilityLabel={`${ex.name} set ${sIdx + 1} reps`}
                            onChangeText={(txt) => {
                              const cleaned = sanitizeIntegerInput(txt);
                              setRepsTextBySetId((prev) => ({ ...prev, [s.id]: cleaned }));
                              setIsDirty(true);
                              setConfirmDiscard(false);
                              if (saveError) setSaveError(null);
                            }}
                            style={[
                              styles.numInputSmall,
                              TABULAR_NUMS_STYLE,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.border,
                                color: palette.textPrimary,
                              },
                            ]}
                          />
                          <Text style={[styles.unitSmall, { color: palette.textMuted }]}>
                            reps
                          </Text>

                          <Pressable
                            onPress={() => handleRemoveDraftSet(exIdx, sIdx)}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Delete set ${sIdx + 1}`}
                            style={styles.trashMini}
                          >
                            <Trash2 size={14} strokeWidth={2} color={palette.dangerText} />
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </MachinedCard>
              ))}

              {saveError ? (
                <View
                  style={[
                    styles.errorBanner,
                    { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                  ]}
                >
                  <Text style={[styles.errorText, { color: palette.dangerText }]}>
                    {saveError}
                  </Text>
                </View>
              ) : null}

              <TactileButton
                label={saving ? 'Saving Changes…' : 'Save Session Edits'}
                variant="primary"
                size="lg"
                fullWidth
                disabled={saving}
                leftIcon={<Check size={16} strokeWidth={2.4} color={palette.ctaText} />}
                onPress={() => void handleSaveEdits()}
              />
            </>
          ) : (
            <>
              {/* Summary Metrics */}
              <RecessedWell radius={18} padding={14}>
                <View style={styles.summaryGrid}>
                  <View style={styles.summaryStat}>
                    <Text style={[styles.summaryLabel, { color: palette.textMuted }]}>
                      Volume
                    </Text>
                    <Text
                      style={[
                        styles.summaryValue,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {formatInlineTonnageNoBreak(volumeKg, unit)}
                    </Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryStat}>
                    <Text style={[styles.summaryLabel, { color: palette.textMuted }]}>
                      Working Sets
                    </Text>
                    <Text
                      style={[
                        styles.summaryValue,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {workingSets}
                    </Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryStat}>
                    <Text style={[styles.summaryLabel, { color: palette.textMuted }]}>
                      Exercises
                    </Text>
                    <Text
                      style={[
                        styles.summaryValue,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {liveWorkout.exercises.length}
                    </Text>
                  </View>
                </View>
              </RecessedWell>

              {liveWorkout.notes ? (
                <MachinedCard elevation="L1" padding={14} radius={16}>
                  <Text style={[styles.eyebrow, { color: palette.textMuted }]}>NOTES</Text>
                  <Text style={[styles.notesRead, { color: palette.textSecondary }]}>
                    {liveWorkout.notes}
                  </Text>
                </MachinedCard>
              ) : null}

              {/* Exercise Breakdown */}
              <View style={styles.readList}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                  {formatExerciseCountLabel(liveWorkout.exercises.length).toUpperCase()}
                </Text>
                {liveWorkout.exercises.map((ex, idx) => {
                  const delta = compareExerciseToPriorSession({
                    workouts: profile?.workouts ?? [liveWorkout],
                    targetWorkoutId: liveWorkout.id,
                    exerciseId: ex.exerciseId,
                    customExercises: profile?.customExercises ?? [],
                    unit,
                  });
                  const completedSets = ex.sets.filter((s) => s.isCompleted);
                  return (
                    <MachinedCard
                      key={`${ex.exerciseId}-${idx}`}
                      elevation="L1"
                      padding={14}
                      radius={16}
                    >
                      <View style={styles.exReadHeader}>
                        <Text
                          numberOfLines={1}
                          style={[styles.exTitle, styles.flexMin, { color: palette.textPrimary }]}
                        >
                          {ex.name}
                        </Text>
                        {delta.deltaLabel ? (
                          <Text
                            style={[
                              styles.exDeltaText,
                              TABULAR_NUMS_STYLE,
                              {
                                color:
                                  delta.status === 'up'
                                    ? palette.accentBright
                                    : palette.textMuted,
                              },
                            ]}
                          >
                            {delta.deltaLabel}
                          </Text>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.readSetList,
                          { borderTopColor: palette.hairline },
                        ]}
                      >
                        {completedSets.map((s, sIdx) => {
                          const loadText =
                            s.weightKg && s.weightKg > 0
                              ? `${formatLoadWithUnit(s.weightKg, unit)} × ${s.reps}`
                              : ex.bodyweight
                                ? `Bodyweight × ${s.reps}`
                                : `0 ${unit} × ${s.reps}`;
                          const isLast = sIdx === completedSets.length - 1;
                          return (
                            <View
                              key={s.id}
                              style={[
                                styles.readSetRow,
                                !isLast && {
                                  borderBottomWidth: StyleSheet.hairlineWidth,
                                  borderBottomColor: palette.hairline,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.setIndexBadge,
                                  TABULAR_NUMS_STYLE,
                                  { color: palette.textMuted },
                                ]}
                              >
                                {s.setType === 'warmup' ? 'W' : `S${sIdx + 1}`}
                              </Text>
                              <Text
                                style={[
                                  styles.readSetLoad,
                                  TABULAR_NUMS_STYLE,
                                  { color: palette.textPrimary },
                                ]}
                              >
                                {loadText}
                              </Text>
                              {s.isPR ? (
                                <View
                                  style={[
                                    styles.prBadge,
                                    {
                                      backgroundColor: palette.copperSoft,
                                      borderColor: palette.copper,
                                    },
                                  ]}
                                >
                                  <Award
                                    size={11}
                                    strokeWidth={2.4}
                                    color={palette.copperText}
                                  />
                                  <Text
                                    style={[
                                      styles.prBadgeText,
                                      { color: palette.copperText },
                                    ]}
                                  >
                                    PR
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    </MachinedCard>
                  );
                })}
              </View>

              {/* Single Tier-1 Primary CTA: Repeat Session */}
              <TactileButton
                label="Repeat This Session"
                variant="primary"
                size="lg"
                fullWidth
                leftIcon={<Repeat size={15} strokeWidth={2.2} color={palette.ctaText} />}
                onPress={handleRepeat}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 19,
  },
  topSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    marginTop: 1,
  },
  topActions: {
    flexDirection: 'row',
    gap: 8,
  },
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 16,
    gap: 14,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  discardBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 8,
  },
  discardTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13.5,
  },
  discardSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  discardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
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
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  undoAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  undoActionText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  summaryGrid: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryStat: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  summarySep: {
    width: 1,
    height: 30,
  },
  summaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  summaryValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 16,
  },
  notesRead: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13.5,
    lineHeight: 19.5,
    marginTop: 6,
  },
  readList: {
    gap: 10,
  },
  exReadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  exTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
  },
  exDeltaText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11.5,
    flexShrink: 0,
  },
  readSetList: {
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  readSetRow: {
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  setIndexBadge: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11.5,
    width: 24,
  },
  readSetLoad: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13.5,
  },
  prBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  prBadgeText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10.5,
  },
  timingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  timingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  timingLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13.5,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 13.5,
    minWidth: 74,
    textAlign: 'center',
  },
  hairSep: {
    height: 1,
    marginVertical: 10,
  },
  notesBox: {
    marginTop: 8,
    minHeight: 72,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  exEditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  addSetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  addSetText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  setEditList: {
    gap: 8,
  },
  setEditRow: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  numInput: {
    width: 66,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13.5,
    textAlign: 'center',
  },
  numInputSmall: {
    width: 50,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 6,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13.5,
    textAlign: 'center',
  },
  unitSmall: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11.5,
  },
  timesSign: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13,
  },
  trashMini: {
    marginLeft: 'auto',
    padding: 6,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
});
