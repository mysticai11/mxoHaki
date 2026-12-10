/**
 * HAKI Native Programs Screen — Weekly Split, Split Balance & Lift Library (Phase 6)
 *
 * Guarantees:
 * - Zero right-edge bleed down to `320dp`: stacks eyebrow (`5 WORKOUT DAYS · 2 REST DAYS`)
 *   and full-width Fraunces split title above a cleanly contained `[Import]` & `[Change Split]`
 *   action row strictly inside the `20dp` horizontal gutter.
 * - Readable weekday chips (`Chest`, `Legs`, `Arms`, `Rest` — never cryptic `CB1`/`LS1`).
 * - Non-breaking `2 sets · 6–10 reps · 2:30\u00A0rest` subtitles, quick up/down reorder +
 *   opacity-gated `SwipeableRow` remove, and active-session overwrite protection before launch.
 * - Philosophy-synced Split Balance coverage + `Balance My Split` diff sheet with 6s Undo.
 * - Incremental Lift Library pagination with soft right-edge gradient fade on muscle filters.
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
import { LinearGradient } from 'expo-linear-gradient';
import {
  ChevronDown,
  ChevronUp,
  FileUp,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react-native';
import Animated from 'react-native-reanimated';
import {
  CANONICAL_MUSCLE_ORDER,
  EXERCISE_CATALOG,
  formatMuscleLabel,
  getExerciseById,
  getProgramTrainingDaysCount,
  removeLiftFromProgramDay,
  reorderLiftInProgramDay,
  splitBalancer,
} from '../../domain';
import type { CanonicalMuscleId, ProgramDay, TrainingProgram } from '../../domain/types';
import {
  MachinedCard,
  RecessedWell,
  SafeScreen,
  ScrubbableRail,
  SwipeableRow,
  TactileButton,
  useBottomDockClearance,
} from '../../kit';
import { useScrollStringHandler } from '../../motion';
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
  formatProgramExerciseSubtitle,
  shortDayCalendarLabel,
} from '../shared/phase6Helpers';

type ProgramSubTab = 'split' | 'balance' | 'library';

const PROGRAM_SUBTABS = [
  { value: 'split', label: 'Weekly Split' },
  { value: 'balance', label: 'Split Balance' },
  { value: 'library', label: 'Exercises' },
] as const;

const MON_FIRST_KEYS = ['1', '2', '3', '4', '5', '6', '0'] as const;
const MON_FIRST_LETTERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const LIBRARY_PAGE_SIZE = 20;

export interface ProgramsScreenProps {
  readonly hasMiniBar?: boolean;
}

export function ProgramsScreen({
  hasMiniBar = false,
}: ProgramsScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const dockClearance = useBottomDockClearance(hasMiniBar);
  const scrollHandler = useScrollStringHandler();
  const { openPhase5Sheet, openFullscreenOverlay } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);

  const program = profile?.program ?? null;
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const [subTab, setSubTab] = useState<ProgramSubTab>('split');
  const [selectedDayId, setSelectedDayId] = useState<string | null>(
    program?.days[0]?.id ?? null
  );

  // Split Balance Undo state (6s window)
  const [undoSnapshot, setUndoSnapshot] = useState<{
    readonly prevProgram: TrainingProgram;
    readonly label: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lift Library state
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryMuscle, setLibraryMuscle] = useState<CanonicalMuscleId | 'all'>('all');
  const [libraryVisibleCount, setLibraryVisibleCount] = useState<number>(LIBRARY_PAGE_SIZE);

  useEffect(() => {
    if (!program) {
      setSelectedDayId(null);
      return;
    }
    if (!selectedDayId || !program.days.some((d) => d.id === selectedDayId)) {
      setSelectedDayId(program.days[0]?.id ?? null);
    }
  }, [program, selectedDayId]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const trainingDaysCount = useMemo(
    () => getProgramTrainingDaysCount(program),
    [program]
  );
  const restDaysCount = Math.max(0, 7 - trainingDaysCount);

  const activeDay: ProgramDay | null = useMemo(() => {
    if (!program) return null;
    return program.days.find((d) => d.id === selectedDayId) ?? program.days[0] ?? null;
  }, [program, selectedDayId]);

  const philosophyCoverage = useMemo(() => {
    if (!program) return null;
    return splitBalancer.computePhilosophySplitCoverage({
      program,
      workouts,
      volumeLandmarkPreset,
      customExercises,
    });
  }, [program, workouts, volumeLandmarkPreset, customExercises]);

  const libraryResults = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    return all.filter((ex) => {
      if (libraryMuscle !== 'all' && ex.primaryMuscle !== libraryMuscle) {
        return false;
      }
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.primaryMuscle.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
      );
    });
  }, [libraryQuery, libraryMuscle, customExercises]);

  const handleStartDay = (day: ProgramDay) => {
    haptics.light();
    if (activeSession) {
      openPhase5Sheet({
        id: 'overwrite_active_confirm',
        title: 'Workout Already Active',
        message: `You have "${activeSession.name}" in progress. Replace it and preview "${day.title}"?`,
        confirmLabel: 'Replace & Preview',
        onConfirm: async () => {
          await discardWorkout();
          openPhase5Sheet({ id: 'pre_workout_preview', day });
        },
      });
      return;
    }
    openPhase5Sheet({ id: 'pre_workout_preview', day });
  };

  const handleOpenBalanceSplit = () => {
    if (!program) return;
    haptics.light();
    const snapshotBefore = program;
    openPhase5Sheet({
      id: 'split_balance_diff',
      program,
      onApprove: async (updatedProgram, summaryLabel) => {
        await updateProgram(updatedProgram);
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setUndoSnapshot({ prevProgram: snapshotBefore, label: summaryLabel });
        undoTimerRef.current = setTimeout(() => {
          setUndoSnapshot(null);
          undoTimerRef.current = null;
        }, 6500);
      },
    });
  };

  const handleUndoBalance = async () => {
    if (!undoSnapshot) return;
    haptics.light();
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const prev = undoSnapshot.prevProgram;
    setUndoSnapshot(null);
    await updateProgram(prev);
  };

  const handleReorderLift = async (dayId: string, fromIdx: number, toIdx: number) => {
    if (!program || toIdx === fromIdx) return;
    haptics.tick();
    const dir: -1 | 1 = toIdx < fromIdx ? -1 : 1;
    const updated = reorderLiftInProgramDay(program, dayId, fromIdx, dir);
    await updateProgram(updated);
  };

  const handleRemoveLift = async (dayId: string, liftIndex: number) => {
    if (!program) return;
    haptics.medium();
    const updated = removeLiftFromProgramDay(program, dayId, liftIndex);
    await updateProgram(updated);
  };

  return (
    <SafeScreen>
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: dockClearance + 24 },
        ]}
      >
        {/* Header — Stacked Eyebrow + Full-Width Title Above Contained Action Row (Zero 320dp Clipping) */}
        <View style={styles.headerBlock}>
          <Text style={[styles.eyebrow, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
            {trainingDaysCount} WORKOUT {trainingDaysCount === 1 ? 'DAY' : 'DAYS'} · {restDaysCount} REST {restDaysCount === 1 ? 'DAY' : 'DAYS'}
          </Text>
          <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
            {program?.name ?? 'Training Program'}
          </Text>

          <View style={styles.headerActionRow}>
            <Pressable
              onPress={() => {
                haptics.tick();
                openFullscreenOverlay({ id: 'smart_import', initialMode: 'history' });
              }}
              accessibilityRole="button"
              accessibilityLabel="Import workouts"
              style={[
                styles.headerPillBtn,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <FileUp size={14} strokeWidth={2} color={palette.textSecondary} />
              <Text style={[styles.headerPillText, { color: palette.textPrimary }]}>
                Import
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                haptics.tick();
                openPhase5Sheet({ id: 'change_split' });
              }}
              accessibilityRole="button"
              accessibilityLabel="Change Split"
              style={[
                styles.headerPillBtn,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.borderStrong,
                },
              ]}
            >
              <Text style={[styles.headerPillText, { color: palette.textPrimary }]}>
                Change Split
              </Text>
            </Pressable>
          </View>
        </View>

        {/* 6s Undo Banner after Balance My Split commit */}
        {undoSnapshot ? (
          <View
            style={[
              styles.undoBanner,
              {
                backgroundColor: palette.elevated,
                borderColor: palette.accentBorder,
              },
            ]}
          >
            <Text
              style={[styles.undoText, { color: palette.textPrimary }]}
              numberOfLines={2}
            >
              Split balanced ({undoSnapshot.label})
            </Text>
            <Pressable
              onPress={() => void handleUndoBalance()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Undo split balance"
              style={[
                styles.undoBtn,
                { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder },
              ]}
            >
              <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
              <Text style={[styles.undoBtnText, { color: palette.accentBright }]}>Undo</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Sub-Tab Rail */}
        <ScrubbableRail
          options={PROGRAM_SUBTABS}
          value={subTab}
          onChange={(v) => setSubTab(v as ProgramSubTab)}
        />

        {/* SUB-TAB 1: WEEKLY SPLIT */}
        {subTab === 'split' && program ? (
          <View style={styles.sectionStack}>
            {/* Readable 7-Day Weekday Strip */}
            <RecessedWell radius={16} padding={8}>
              <View style={styles.weekRow}>
                {MON_FIRST_KEYS.map((dayKey, idx) => {
                  const slot = program.weekSchedule[dayKey];
                  const mappedDay =
                    slot && !slot.rest && slot.dayId
                      ? program.days.find((d) => d.id === slot.dayId) ?? null
                      : null;
                  const isSelected = Boolean(mappedDay && mappedDay.id === activeDay?.id);
                  const chipLabel = mappedDay ? shortDayCalendarLabel(mappedDay) : 'Rest';

                  return (
                    <Pressable
                      key={dayKey}
                      disabled={!mappedDay}
                      onPress={() => {
                        if (!mappedDay) return;
                        haptics.tick();
                        setSelectedDayId(mappedDay.id);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${MON_FIRST_LETTERS[idx]} ${chipLabel}`}
                      style={[
                        styles.dayChip,
                        {
                          backgroundColor: isSelected
                            ? palette.elevated
                            : mappedDay
                              ? palette.surface
                              : 'transparent',
                          borderColor: isSelected
                            ? palette.accentBorder
                            : mappedDay
                              ? palette.border
                              : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayChipWeekday,
                          {
                            color: isSelected
                              ? palette.accentBright
                              : palette.textMuted,
                          },
                        ]}
                      >
                        {MON_FIRST_LETTERS[idx]}
                      </Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        style={[
                          styles.dayChipName,
                          {
                            color: mappedDay
                              ? palette.textPrimary
                              : palette.textDisabled,
                          },
                        ]}
                      >
                        {chipLabel}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </RecessedWell>

            {/* Selected Day Detail Card */}
            {activeDay ? (
              <MachinedCard elevation="L1" padding={16} radius={20}>
                <View style={styles.dayDetailHeader}>
                  <View style={styles.flexMin}>
                    <Text style={[styles.dayDetailTitle, { color: palette.textPrimary }]}>
                      {activeDay.title}
                    </Text>
                    <Text
                      style={[
                        styles.dayDetailMeta,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textMuted },
                      ]}
                    >
                      {formatExerciseCountLabel(activeDay.lifts.length)} · ~
                      {splitBalancer.estimateProgramDayDurationMinutes(activeDay.lifts)} min
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => {
                      haptics.tick();
                      openPhase5Sheet({ id: 'add_program_exercise', dayId: activeDay.id });
                    }}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Add exercise to ${activeDay.title}`}
                    style={[
                      styles.addExBtn,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Plus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    <Text style={[styles.addExText, { color: palette.textSecondary }]}>
                      Add
                    </Text>
                  </Pressable>
                </View>

                {/* Exercise Rows */}
                <View style={styles.liftList}>
                  {activeDay.lifts.map((lift, idx) => {
                    const def = getExerciseById(lift.exerciseId, customExercises);
                    const exName = def?.name ?? lift.exerciseId;
                    const canRemove = activeDay.lifts.length > 1;
                    return (
                      <SwipeableRow
                        key={`${activeDay.id}-${lift.exerciseId}-${idx}`}
                        deleteLabel="Remove"
                        disabled={!canRemove}
                        radius={13}
                        onDelete={() => void handleRemoveLift(activeDay.id, idx)}
                      >
                        <View
                          style={[
                            styles.liftRowCard,
                            {
                              backgroundColor: palette.well,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <Pressable
                            onPress={() => {
                              haptics.tick();
                              openPhase5Sheet({
                                id: 'lift_dossier',
                                exerciseId: lift.exerciseId,
                              });
                            }}
                            style={styles.liftRowBody}
                          >
                            <Text
                              style={[styles.liftRowTitle, { color: palette.textPrimary }]}
                              numberOfLines={2}
                            >
                              {exName}
                            </Text>
                            <Text
                              style={[
                                styles.liftRowSub,
                                TABULAR_NUMS_STYLE,
                                { color: palette.textMuted },
                              ]}
                            >
                              {formatProgramExerciseSubtitle(lift)}
                            </Text>
                          </Pressable>

                          <View style={styles.reorderCol}>
                            <Pressable
                              disabled={idx === 0}
                              onPress={() => void handleReorderLift(activeDay.id, idx, idx - 1)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${exName} up`}
                              style={[
                                styles.reorderBtn,
                                {
                                  opacity: idx === 0 ? 0.3 : 1,
                                  backgroundColor: palette.surface,
                                  borderColor: palette.border,
                                },
                              ]}
                            >
                              <ChevronUp size={13} strokeWidth={2.2} color={palette.textSecondary} />
                            </Pressable>
                            <Pressable
                              disabled={idx === activeDay.lifts.length - 1}
                              onPress={() => void handleReorderLift(activeDay.id, idx, idx + 1)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Move ${exName} down`}
                              style={[
                                styles.reorderBtn,
                                {
                                  opacity: idx === activeDay.lifts.length - 1 ? 0.3 : 1,
                                  backgroundColor: palette.surface,
                                  borderColor: palette.border,
                                },
                              ]}
                            >
                              <ChevronDown size={13} strokeWidth={2.2} color={palette.textSecondary} />
                            </Pressable>
                          </View>
                        </View>
                      </SwipeableRow>
                    );
                  })}
                </View>

                {/* Single Tier-1 Primary CTA */}
                <View style={styles.dayCtaWrap}>
                  <TactileButton
                    label={`Start ${activeDay.title}`}
                    variant="primary"
                    size="lg"
                    fullWidth
                    leftIcon={<Play size={15} strokeWidth={2.4} color={palette.ctaText} />}
                    onPress={() => handleStartDay(activeDay)}
                  />
                </View>
              </MachinedCard>
            ) : null}
          </View>
        ) : null}

        {/* SUB-TAB 2: SPLIT BALANCE */}
        {subTab === 'balance' && program && philosophyCoverage ? (
          <View style={styles.sectionStack}>
            <MachinedCard elevation="L1" padding={16} radius={20}>
              <View style={styles.balanceHeroRow}>
                <View style={styles.flexMin}>
                  <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                    WEEKLY COVERAGE · {philosophyCoverage.philosophy.shortLabel.toUpperCase()}
                  </Text>
                  <Text
                    style={[
                      styles.balanceScore,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {philosophyCoverage.muscles.filter((m) => m.status === 'optimal').length}/
                    {philosophyCoverage.totalGroups}
                  </Text>
                  <Text style={[styles.balanceDesc, { color: palette.textSecondary }]}>
                    Muscles sitting in a steady weekly set range for your training style.
                  </Text>
                </View>
              </View>

              <View style={styles.balanceCtaWrap}>
                <TactileButton
                  label="Balance My Split"
                  variant="primary"
                  size="lg"
                  fullWidth
                  leftIcon={<Sparkles size={15} strokeWidth={2.2} color={palette.ctaText} />}
                  onPress={handleOpenBalanceSplit}
                />
              </View>
            </MachinedCard>

            <MachinedCard elevation="L1" padding={16} radius={20}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                WEEKLY SETS BY MUSCLE
              </Text>
              <View style={styles.muscleBarList}>
                {philosophyCoverage.muscles.map((row) => {
                  const pct = Math.min(
                    100,
                    Math.round((row.sets / Math.max(1, row.maxTarget)) * 100)
                  );
                  const barColor =
                    row.status === 'optimal'
                      ? palette.accentBright
                      : row.status === 'low'
                        ? '#D48754'
                        : '#DE505B';
                  const statusLabel =
                    row.status === 'optimal'
                      ? 'On target'
                      : row.status === 'low'
                        ? 'Light'
                        : 'High';
                  return (
                    <View key={row.muscle} style={styles.muscleRow}>
                      <View style={styles.muscleRowTop}>
                        <Text style={[styles.muscleName, { color: palette.textPrimary }]}>
                          {formatMuscleLabel(row.muscle)}
                        </Text>
                        <Text
                          style={[
                            styles.muscleSets,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textSecondary },
                          ]}
                        >
                          {row.sets.toFixed(1)} sets · {statusLabel}
                        </Text>
                      </View>
                      <View style={[styles.barTrack, { backgroundColor: palette.well }]}>
                        <View
                          style={[
                            styles.barFill,
                            { width: `${Math.max(4, pct)}%`, backgroundColor: barColor },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </MachinedCard>
          </View>
        ) : null}

        {/* SUB-TAB 3: LIFT LIBRARY */}
        {subTab === 'library' ? (
          <View style={styles.sectionStack}>
            <View
              style={[
                styles.librarySearchBox,
                { backgroundColor: palette.well, borderColor: palette.border },
              ]}
            >
              <Search size={15} strokeWidth={2} color={palette.textMuted} />
              <TextInput
                value={libraryQuery}
                onChangeText={(txt) => {
                  setLibraryQuery(txt);
                  setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
                }}
                placeholder="Search exercises or equipment..."
                placeholderTextColor={palette.textMuted}
                style={[styles.librarySearchInput, { color: palette.textPrimary }]}
              />
            </View>

            {/* Horizontal Muscle Filter Chips with Soft Right-Edge Fade */}
            <View style={styles.filterStripWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsRow}
              >
                <Pressable
                  onPress={() => {
                    haptics.tick();
                    setLibraryMuscle('all');
                    setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor:
                        libraryMuscle === 'all' ? palette.elevated : palette.surface,
                      borderColor:
                        libraryMuscle === 'all' ? palette.accentBorder : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      {
                        color:
                          libraryMuscle === 'all'
                            ? palette.accentBright
                            : palette.textSecondary,
                      },
                    ]}
                  >
                    All
                  </Text>
                </Pressable>

                {CANONICAL_MUSCLE_ORDER.map((m) => {
                  const active = libraryMuscle === m;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => {
                        haptics.tick();
                        setLibraryMuscle(m);
                        setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
                      }}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: active ? palette.elevated : palette.surface,
                          borderColor: active ? palette.accentBorder : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          {
                            color: active ? palette.accentBright : palette.textSecondary,
                          },
                        ]}
                      >
                        {formatMuscleLabel(m)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <LinearGradient
                colors={['rgba(0,0,0,0)', palette.bg]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                pointerEvents="none"
                style={styles.filterRightFade}
              />
            </View>

            <View style={styles.libraryList}>
              {libraryResults.slice(0, libraryVisibleCount).map((ex) => (
                <Pressable
                  key={ex.id}
                  onPress={() => {
                    haptics.tick();
                    openPhase5Sheet({ id: 'lift_dossier', exerciseId: ex.id });
                  }}
                  style={[
                    styles.libraryRow,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.flexMin}>
                    <Text
                      style={[styles.liftRowTitle, { color: palette.textPrimary }]}
                      numberOfLines={1}
                    >
                      {ex.name}
                    </Text>
                    <Text
                      style={[styles.liftRowSub, { color: palette.textMuted }]}
                      numberOfLines={1}
                    >
                      {formatMuscleLabel(ex.primaryMuscle)} · {ex.equipment} · {ex.reps} reps
                    </Text>
                  </View>
                </Pressable>
              ))}

              {libraryVisibleCount < libraryResults.length ? (
                <TactileButton
                  label={`Show More (${libraryResults.length - libraryVisibleCount} remaining)`}
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    haptics.tick();
                    void audio.playCue('tick');
                    setLibraryVisibleCount((c) => c + LIBRARY_PAGE_SIZE);
                  }}
                />
              ) : null}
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
    gap: 16,
  },
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  headerBlock: {
    gap: 6,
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
  },
  headerActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  headerPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  headerPillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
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
    minWidth: 0,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  undoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  undoBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  sectionStack: {
    gap: 14,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 4,
  },
  dayChip: {
    flex: 1,
    minWidth: 0,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 2,
    alignItems: 'center',
    gap: 3,
  },
  dayChipWeekday: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
  },
  dayChipName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  dayDetailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  dayDetailTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 20,
    lineHeight: 25,
  },
  dayDetailMeta: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 12,
    marginTop: 2,
  },
  addExBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    flexShrink: 0,
  },
  addExText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  liftList: {
    gap: 8,
  },
  liftRowCard: {
    borderRadius: 13,
    borderWidth: 1,
    paddingLeft: 13,
    paddingRight: 8,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liftRowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  liftRowTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 14,
    lineHeight: 19,
  },
  liftRowSub: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11.5,
  },
  reorderCol: {
    flexDirection: 'row',
    gap: 5,
    flexShrink: 0,
  },
  reorderBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCtaWrap: {
    marginTop: 14,
  },
  balanceHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceScore: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 32,
    marginTop: 4,
  },
  balanceDesc: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
    lineHeight: 18.5,
    marginTop: 4,
  },
  balanceCtaWrap: {
    marginTop: 14,
  },
  muscleBarList: {
    marginTop: 12,
    gap: 11,
  },
  muscleRow: {
    gap: 5,
  },
  muscleRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  muscleName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  muscleSets: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11.5,
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 3,
  },
  librarySearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
  },
  librarySearchInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    paddingVertical: 0,
  },
  filterStripWrap: {
    position: 'relative',
  },
  filterChipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 28,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  filterChipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  filterRightFade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 28,
  },
  libraryList: {
    gap: 8,
  },
  libraryRow: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
});
