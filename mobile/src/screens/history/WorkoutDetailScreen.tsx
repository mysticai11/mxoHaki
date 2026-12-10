/**
 * HAKI Native Workout Detail & Post-Workout `Edit Session` Screen (Layer 20 Fullscreen)
 *
 * Guarantees:
 * - Complete read view of any past workout: volume, working sets, duration, PR badges,
 *   `Share Poster` (4-Tier Poster Studio), `Repeat Session`, and `Edit Session`.
 * - Full `Edit Session` editor: edit weights, reps, add/remove sets, adjust duration
 *   (`1..360 min`) & completion time (`<= now`), edit notes, empty-session guard (must
 *   retain at least 1 completed working set), atomic save via `editCompletedWorkoutRecord`
 *   recomputing PRs & muscle recovery, plus 6-second Undo banner.
 * - Strictly `keyboardShouldPersistTaps="handled"` and zero `<Modal>`.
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
  computeWorkoutVolumeKg,
  formatDateShort,
  formatDuration,
  formatLoadNumber,
  formatLoadWithUnit,
  getLocalDateKey,
  getWorkingSetsCount,
  kgToUnit,
  unitToKg,
} from '../../domain';
import type { WorkoutExercise, WorkoutRecord, WorkoutSet } from '../../domain/types';
import { MachinedCard, RecessedWell, TactileButton } from '../../kit';
import { audio } from '../../native/audio';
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

export function WorkoutDetailScreen({
  workout: initialWorkout,
  startInEditMode = false,
  onClose,
}: WorkoutDetailScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const unit = usePreferencesStore((s) => s.unit);
  const { openPhase5Sheet, expandWorkout } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const repeatWorkoutSession = useActiveSessionStore((s) => s.repeatWorkoutSession);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);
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
  const [draftDurationMin, setDraftDurationMin] = useState<number>(
    clampFinishDurationMinutes(liveWorkout.durationMinutes || 35)
  );
  const [draftEndMs, setDraftEndMs] = useState<number>(() => {
    const parsed = liveWorkout.endTime ? Date.parse(liveWorkout.endTime) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  });
  const [draftNotes, setDraftNotes] = useState<string>(liveWorkout.notes ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const volumeKg = useMemo(() => computeWorkoutVolumeKg(liveWorkout), [liveWorkout]);
  const workingSets = useMemo(() => getWorkingSetsCount(liveWorkout), [liveWorkout]);

  const enterEditMode = () => {
    haptics.tick();
    setDraftExercises(
      liveWorkout.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s })),
      }))
    );
    setDraftDurationMin(clampFinishDurationMinutes(liveWorkout.durationMinutes || 35));
    const parsed = liveWorkout.endTime ? Date.parse(liveWorkout.endTime) : Number.NaN;
    setDraftEndMs(Number.isFinite(parsed) ? parsed : Date.now());
    setDraftNotes(liveWorkout.notes ?? '');
    setSaveError(null);
    setIsEditing(true);
  };

  const updateDraftSet = (
    exIdx: number,
    setIdx: number,
    patch: Partial<Pick<WorkoutSet, 'weightKg' | 'reps'>>
  ) => {
    setDraftExercises((prev) =>
      prev.map((ex, eI) =>
        eI !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, sI) => (sI !== setIdx ? s : { ...s, ...patch })),
            }
      )
    );
  };

  const handleAddDraftSet = (exIdx: number) => {
    haptics.tick();
    setDraftExercises((prev) =>
      prev.map((ex, eI) => {
        if (eI !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        const nextSet: WorkoutSet = {
          id: `edit_set_${Date.now()}_${ex.sets.length + 1}`,
          setNumber: ex.sets.length + 1,
          setType: 'working',
          weightKg: last?.weightKg ?? (ex.bodyweight ? 0 : 20),
          reps: last?.reps ?? 8,
          isCompleted: true,
        };
        return { ...ex, sets: [...ex.sets, nextSet] };
      })
    );
  };

  const handleRemoveDraftSet = (exIdx: number, setIdx: number) => {
    haptics.light();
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
  };

  const handleSaveEdits = async () => {
    const completedCount = draftExercises.reduce(
      (sum, ex) =>
        sum +
        ex.sets.filter((s) => s.isCompleted && s.setType !== 'warmup' && s.reps > 0)
          .length,
      0
    );
    if (completedCount === 0) {
      haptics.error();
      setSaveError('Keep at least 1 completed set before saving this session.');
      return;
    }

    setSaving(true);
    Keyboard.dismiss();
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
      exercises: draftExercises,
    });

    haptics.success();
    void audio.playCue('success');
    setSaving(false);
    setIsEditing(false);
    setSaveError(null);
  };

  const handleRepeat = () => {
    haptics.light();
    const doRepeat = async () => {
      await repeatWorkoutSession(liveWorkout, getLocalDateKey(Date.now()), Date.now());
      onClose();
      expandWorkout();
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
        <Pressable
          onPress={() => {
            if (isEditing) {
              setIsEditing(false);
              setSaveError(null);
            } else {
              haptics.light();
              onClose();
            }
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={isEditing ? 'Cancel editing' : 'Back to History'}
          style={[
            styles.iconBtn,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <ArrowLeft size={18} strokeWidth={2} color={palette.textPrimary} />
        </Pressable>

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
            <Pressable
              onPress={() => {
                haptics.tick();
                openPhase5Sheet({
                  id: 'poster_studio',
                  target: { scope: 'day', workout: liveWorkout },
                });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share poster"
              style={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Share2 size={16} strokeWidth={2} color={palette.textPrimary} />
            </Pressable>

            <Pressable
              onPress={enterEditMode}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit session"
              style={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Pencil size={16} strokeWidth={2} color={palette.textPrimary} />
            </Pressable>
          </View>
        ) : null}
      </View>

      <ScrollView
        style={styles.flexOne}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
      >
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
                haptics.light();
                void undoEditWorkoutRecord();
              }}
              hitSlop={8}
              style={styles.undoAction}
            >
              <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
              <Text style={[styles.undoActionText, { color: palette.accentBright }]}>
                Undo
              </Text>
            </Pressable>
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
                      haptics.tick();
                      setDraftDurationMin((m) => clampFinishDurationMinutes(m - 5));
                    }}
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
                      haptics.tick();
                      setDraftDurationMin((m) => clampFinishDurationMinutes(m + 5));
                    }}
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
                      haptics.tick();
                      setDraftEndMs((ms) =>
                        clampCompletionTimestampMs(ms - 15 * 60_000, Date.now())
                      );
                    }}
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
                      haptics.tick();
                      setDraftEndMs((ms) =>
                        clampCompletionTimestampMs(ms + 15 * 60_000, Date.now())
                      );
                    }}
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
                onChangeText={setDraftNotes}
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
              <MachinedCard key={`${ex.exerciseId}-${exIdx}`} elevation="L1" padding={14} radius={18}>
                <View style={styles.exEditHeader}>
                  <Text
                    style={[styles.exTitle, { color: palette.textPrimary }]}
                    numberOfLines={2}
                  >
                    {ex.name}
                  </Text>
                  <Pressable
                    onPress={() => handleAddDraftSet(exIdx)}
                    hitSlop={6}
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
                    const dispW =
                      s.weightKg !== null ? formatLoadNumber(s.weightKg, unit) : '0';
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
                          defaultValue={dispW}
                          keyboardType="decimal-pad"
                          onEndEditing={(e) => {
                            const parsed = Number.parseFloat(
                              e.nativeEvent.text.replace(',', '.')
                            );
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              updateDraftSet(exIdx, sIdx, {
                                weightKg: unitToKg(parsed, unit),
                              });
                            }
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

                        <Text style={[styles.timesSign, { color: palette.textMuted }]}>×</Text>

                        <TextInput
                          defaultValue={String(s.reps)}
                          keyboardType="number-pad"
                          onEndEditing={(e) => {
                            const parsed = Number.parseInt(e.nativeEvent.text, 10);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              updateDraftSet(exIdx, sIdx, {
                                reps: Math.min(200, parsed),
                              });
                            }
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
                          <Trash2 size={14} strokeWidth={2} color={palette.danger} />
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </MachinedCard>
            ))}

            {saveError ? (
              <Text style={[styles.errorText, { color: palette.danger }]}>
                {saveError}
              </Text>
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
              {liveWorkout.exercises.map((ex, idx) => (
                <MachinedCard key={`${ex.exerciseId}-${idx}`} elevation="L1" padding={14} radius={16}>
                  <Text style={[styles.exTitle, { color: palette.textPrimary }]}>
                    {ex.name}
                  </Text>
                  <View style={styles.readSetList}>
                    {ex.sets
                      .filter((s) => s.isCompleted)
                      .map((s, sIdx) => (
                        <View
                          key={s.id}
                          style={[
                            styles.readSetRow,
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
                            {s.setType === 'warmup' ? 'W' : `S${sIdx + 1}`}
                          </Text>
                          <Text
                            style={[
                              styles.readSetLoad,
                              TABULAR_NUMS_STYLE,
                              { color: palette.textPrimary },
                            ]}
                          >
                            {s.weightKg && s.weightKg > 0
                              ? `${formatLoadWithUnit(s.weightKg, unit)} × ${s.reps}`
                              : `Bodyweight × ${s.reps}`}
                          </Text>
                          {s.isPR ? (
                            <View
                              style={[
                                styles.prBadge,
                                {
                                  backgroundColor: palette.accentSoft,
                                  borderColor: palette.accentBorder,
                                },
                              ]}
                            >
                              <Award size={11} strokeWidth={2.4} color={palette.accentBright} />
                              <Text
                                style={[styles.prBadgeText, { color: palette.accentBright }]}
                              >
                                PR
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      ))}
                  </View>
                </MachinedCard>
              ))}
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
    width: 38,
    height: 38,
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
  exTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
  },
  readSetList: {
    marginTop: 10,
    gap: 6,
  },
  readSetRow: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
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
    width: 30,
    height: 30,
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
    paddingVertical: 5,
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
    padding: 4,
  },
  errorText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    textAlign: 'center',
  },
});
