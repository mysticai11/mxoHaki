/**
 * HAKI Native Programs Screen — Weekly Split, Split Balance & Lift Library (Phase 7 Round 3)
 *
 * Guarantees:
 * - Zero right-edge bleed down to `320dp`: stacks eyebrow + full-width Fraunces title above
 *   contained `[Import]` & `[Change Split]` action row strictly inside the `20dp` horizontal gutter.
 * - 6.5s Undo banner covering `Balance My Split`, swipe-remove lift, and `Change Split`.
 * - Lazy `isActive && subTab === 'balance'` gating on `philosophyCoverage` (ENG-026).
 * - Virtualized `<Animated.FlatList>` on the Exercises library with `<EmptySearchState>` (UX-022 / UX-036)
 *   and theme-aware transparent right-edge gradient fade (zero muddy gray on Daylight Paper).
 * - All feedback routed exclusively through `tactile.ts`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ChevronRight,
  FileUp,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react-native';
import Animated from 'react-native-reanimated';
import {
  CANONICAL_MUSCLE_ORDER,
  EXERCISE_CATALOG,
  formatLoadWithUnit,
  formatMuscleLabel,
  getExerciseById,
  getProgramTrainingDaysCount,
  removeLiftFromProgramDay,
  reorderLiftInProgramDay,
  splitBalancer,
} from '../../domain';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  ProgramDay,
  TrainingProgram,
} from '../../domain/types';
import {
  DepthCard,
  DraggableReorderRow,
  EmptySearchState,
  MachinedCard,
  RecessedWell,
  SafeScreen,
  ScrubbableRail,
  SwipeableRow,
  TactileButton,
  TactilePressable,
  useBottomDockClearance,
} from '../../kit';
import { useScrollStringHandler } from '../../motion';
import { tactile } from '../../native/tactile';
import { capturePreDestructiveVaultSnapshot } from '../../native/vaultBackupService';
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
const LIBRARY_PAGE_SIZE = 24;

export interface ProgramsScreenProps {
  readonly hasMiniBar?: boolean;
  readonly isActive?: boolean;
}

export function ProgramsScreen({
  hasMiniBar = false,
  isActive = true,
}: ProgramsScreenProps): React.ReactElement {
  const { palette, isDark } = useTheme();
  const dockClearance = useBottomDockClearance(hasMiniBar);
  const scrollHandler = useScrollStringHandler();
  const { openPhase5Sheet, openFullscreenOverlay } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);
  const unit = usePreferencesStore((s) => s.unit);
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

  // Unified 6.5s Undo state (Balance My Split, Swipe-Remove Lift, Change Split)
  const [undoSnapshot, setUndoSnapshot] = useState<{
    readonly prevProgram: TrainingProgram;
    readonly message: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lift Library state
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryMuscle, setLibraryMuscle] = useState<CanonicalMuscleId | 'all'>('all');
  const [libraryVisibleCount, setLibraryVisibleCount] = useState<number>(LIBRARY_PAGE_SIZE);
  const splitScrollRef = useRef<any>(null);
  const libraryListRef = useRef<any>(null);

  useEffect(() => {
    if (!isActive) return;
    if (subTab === 'library') {
      libraryListRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    } else {
      splitScrollRef.current?.scrollTo?.({ y: 0, animated: false });
    }
  }, [isActive, subTab]);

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

  const pushUndoSnapshot = useCallback((prevProgram: TrainingProgram, message: string) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoSnapshot({ prevProgram, message });
    undoTimerRef.current = setTimeout(() => {
      setUndoSnapshot(null);
      undoTimerRef.current = null;
    }, 6500);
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

  // Lazy gated on active tab + balance sub-tab, caching last value when inactive so tab switches never flash blank
  const lastCoverageRef = useRef<ReturnType<typeof splitBalancer.computePhilosophySplitCoverage> | null>(null);
  const philosophyCoverage = useMemo(() => {
    if (!program) {
      lastCoverageRef.current = null;
      return null;
    }
    if (!isActive && lastCoverageRef.current) {
      return lastCoverageRef.current;
    }
    if (subTab !== 'balance') {
      return lastCoverageRef.current;
    }
    const next = splitBalancer.computePhilosophySplitCoverage({
      program,
      workouts,
      volumeLandmarkPreset,
      customExercises,
    });
    lastCoverageRef.current = next;
    return next;
  }, [isActive, subTab, program, workouts, volumeLandmarkPreset, customExercises]);

  const lastLibraryRef = useRef<ExerciseDefinition[]>([]);
  const libraryResults = useMemo(() => {
    if (!isActive && lastLibraryRef.current.length > 0) {
      return lastLibraryRef.current;
    }
    if (subTab !== 'library') {
      return lastLibraryRef.current;
    }
    const q = libraryQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    const next = all.filter((ex) => {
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
    lastLibraryRef.current = next;
    return next;
  }, [isActive, subTab, libraryQuery, libraryMuscle, customExercises]);

  const visibleLibraryItems = useMemo(
    () => libraryResults.slice(0, libraryVisibleCount),
    [libraryResults, libraryVisibleCount]
  );

  const handleStartDay = (day: ProgramDay) => {
    tactile.navTap();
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
    tactile.navTap();
    const snapshotBefore = program;
    openPhase5Sheet({
      id: 'split_balance_diff',
      program,
      onApprove: async (updatedProgram, summaryLabel) => {
        await capturePreDestructiveVaultSnapshot(getRepository());
        await updateProgram(updatedProgram);
        pushUndoSnapshot(snapshotBefore, `Split balanced (${summaryLabel})`);
      },
    });
  };

  const handleUndoProgramChange = async () => {
    if (!undoSnapshot) return;
    tactile.hydraulicRelease();
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const prev = undoSnapshot.prevProgram;
    setUndoSnapshot(null);
    await updateProgram(prev);
  };

  const handleReorderLift = async (dayId: string, fromIdx: number, toIdx: number) => {
    if (!program || toIdx === fromIdx) return;
    tactile.navTap();
    const dir: -1 | 1 = toIdx < fromIdx ? -1 : 1;
    const updated = reorderLiftInProgramDay(program, dayId, fromIdx, dir);
    await updateProgram(updated);
  };

  const handleRemoveLift = async (dayId: string, liftIndex: number, exerciseName: string) => {
    if (!program) return;
    tactile.hydraulicRelease();
    const prevProgram = program;
    const updated = removeLiftFromProgramDay(program, dayId, liftIndex);
    await updateProgram(updated);
    pushUndoSnapshot(prevProgram, `Removed ${exerciseName}`);
  };

  const headerAndControls = (
    <View style={styles.topStack}>
      {/* Header — Stacked Eyebrow + Full-Width Title Above Contained Action Row (Zero 320dp Clipping) */}
      <View style={styles.headerBlock}>
        <Text style={[styles.eyebrow, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
          {trainingDaysCount} WORKOUT {trainingDaysCount === 1 ? 'DAY' : 'DAYS'} · {restDaysCount} REST{' '}
          {restDaysCount === 1 ? 'DAY' : 'DAYS'}
        </Text>
        <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
          {program?.name ?? 'Training Program'}
        </Text>

        <View style={styles.headerActionRow}>
          <Pressable
            onPress={() => {
              tactile.navTap();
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
              tactile.navTap();
              openPhase5Sheet({
                id: 'change_split',
                onApplied: (prevProgram, nextLabel) => {
                  pushUndoSnapshot(prevProgram, `Switched split to ${nextLabel}`);
                },
              });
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

      {/* Unified 6.5s Undo Banner */}
      {undoSnapshot ? (
        <View
          accessibilityRole="alert"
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
            {undoSnapshot.message}
          </Text>
          <Pressable
            onPress={() => void handleUndoProgramChange()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Undo program change"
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
    </View>
  );

  const renderLibraryItem = useCallback(
    ({ item: ex }: { item: ExerciseDefinition }) => {
      const baseline = exerciseBaselines[ex.id];
      const baselineKg = baseline?.workingWeightKg;
      return (
        <TactilePressable
          pressedScale={0.985}
          pressedOpacity={0.82}
          onPress={() => {
            tactile.navTap();
            openPhase5Sheet({ id: 'lift_dossier', exerciseId: ex.id });
          }}
          accessibilityRole="button"
          accessibilityLabel={`${ex.name}, ${formatMuscleLabel(ex.primaryMuscle)}, ${ex.equipment}`}
          contentStyle={styles.libraryFlatRow}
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
          <View style={styles.libraryRightCol}>
            {baselineKg && baselineKg > 0 ? (
              <Text
                style={[
                  styles.libraryBaselineText,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textSecondary },
                ]}
              >
                {formatLoadWithUnit(baselineKg, unit)}
              </Text>
            ) : null}
            <ChevronRight size={15} strokeWidth={2} color={palette.textMuted} />
          </View>
        </TactilePressable>
      );
    },
    [exerciseBaselines, openPhase5Sheet, palette.textMuted, palette.textPrimary, palette.textSecondary, unit]
  );

  const renderLibrarySeparator = useCallback(
    () => <View style={[styles.libraryHairlineSep, { backgroundColor: palette.hairline }]} />,
    [palette.hairline]
  );

  // Virtualized Year-3 FlatList path for Exercises Library (flat hairline-divided list)
  if (subTab === 'library') {
    const fadeStart = isDark ? 'rgba(11,12,15,0)' : 'rgba(244,242,236,0)';
    return (
      <SafeScreen>
        <Animated.FlatList
          ref={libraryListRef}
          data={visibleLibraryItems}
          keyExtractor={(item) => item.id}
          renderItem={renderLibraryItem}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={14}
          maxToRenderPerBatch={12}
          windowSize={5}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: dockClearance + 24 },
          ]}
          ItemSeparatorComponent={renderLibrarySeparator}
          ListHeaderComponent={
            <View style={styles.libraryHeaderWrap}>
              {headerAndControls}

              <View style={styles.librarySearchRow}>
                <View
                  style={[
                    styles.librarySearchBox,
                    styles.flexMin,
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
                    accessibilityLabel="Search exercises or equipment"
                    style={[styles.librarySearchInput, { color: palette.textPrimary }]}
                  />
                </View>

                <Pressable
                  onPress={() => {
                    tactile.navTap();
                    openFullscreenOverlay({ id: 'exercise_baselines' });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Manage Exercise Baselines"
                  style={[
                    styles.baselinesQuickBtn,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <SlidersHorizontal size={14} strokeWidth={2} color={palette.copperText} />
                  <Text style={[styles.baselinesQuickBtnText, { color: palette.textPrimary }]}>
                    Baselines
                  </Text>
                </Pressable>
              </View>

              {/* Horizontal Muscle Filter Chips with Theme-Aware Soft Right-Edge Fade */}
              <View style={styles.filterStripWrap}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterChipsRow}
                >
                  <Pressable
                    onPress={() => {
                      tactile.navTap();
                      setLibraryMuscle('all');
                      setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: libraryMuscle === 'all' }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor:
                          libraryMuscle === 'all' ? palette.textPrimary : palette.surface,
                        borderColor:
                          libraryMuscle === 'all' ? palette.textPrimary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        {
                          color:
                            libraryMuscle === 'all'
                              ? palette.bg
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
                          tactile.navTap();
                          setLibraryMuscle(m);
                          setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? palette.textPrimary : palette.surface,
                            borderColor: active ? palette.textPrimary : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            {
                              color: active ? palette.bg : palette.textSecondary,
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
                  colors={[fadeStart, palette.bg]}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  pointerEvents="none"
                  style={styles.filterRightFade}
                />
              </View>
            </View>
          }
          ListEmptyComponent={
            <EmptySearchState
              query={libraryQuery || (libraryMuscle !== 'all' ? formatMuscleLabel(libraryMuscle) : '')}
              onClear={() => {
                setLibraryQuery('');
                setLibraryMuscle('all');
                setLibraryVisibleCount(LIBRARY_PAGE_SIZE);
              }}
            />
          }
          ListFooterComponent={
            libraryVisibleCount < libraryResults.length ? (
              <View style={styles.showMoreWrap}>
                <TactileButton
                  label={`Show More (${libraryResults.length - libraryVisibleCount} remaining)`}
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    tactile.navTap();
                    setLibraryVisibleCount((c) => c + LIBRARY_PAGE_SIZE);
                  }}
                />
              </View>
            ) : undefined
          }
        />
      </SafeScreen>
    );
  }

  return (
    <SafeScreen>
      <Animated.ScrollView
        ref={splitScrollRef}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: dockClearance + 24 },
        ]}
      >
        {headerAndControls}

        {/* Zero-Program Calm Empty State (R4.4) */}
        {!program ? (
          <DepthCard depthMultiplier={0.75} tiltEnabled padding={20} radius={20}>
            <View style={styles.emptyProgramStack}>
              <Text style={[styles.dayDetailTitle, { color: palette.textPrimary }]}>
                No weekly split configured yet
              </Text>
              <Text style={[styles.balanceDesc, { color: palette.textMuted }]}>
                Pick a structured training split to organize your weekly workout days and balance
                recovery.
              </Text>
              <View style={styles.dayCtaWrap}>
                <TactileButton
                  label="Choose a Split"
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={() => {
                    tactile.navTap();
                    openPhase5Sheet({
                      id: 'change_split',
                      onApplied: (prevProgram, nextLabel) => {
                        pushUndoSnapshot(prevProgram, `Switched split to ${nextLabel}`);
                      },
                    });
                  }}
                />
              </View>
            </View>
          </DepthCard>
        ) : null}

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
                        tactile.navTap();
                        setSelectedDayId(mappedDay.id);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected, disabled: !mappedDay }}
                      accessibilityLabel={`${MON_FIRST_LETTERS[idx]} ${chipLabel}`}
                      style={[
                        styles.dayChip,
                        {
                          backgroundColor: isSelected
                            ? palette.textPrimary
                            : mappedDay
                              ? palette.surface
                              : 'transparent',
                          borderColor: isSelected
                            ? palette.textPrimary
                            : mappedDay
                              ? palette.borderSubtle
                              : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayChipWeekday,
                          {
                            color: isSelected
                              ? palette.bg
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
                            color: isSelected
                              ? palette.bg
                              : mappedDay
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
              <DepthCard depthMultiplier={0.75} tiltEnabled padding={16} radius={20}>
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
                      tactile.navTap();
                      openPhase5Sheet({ id: 'add_program_exercise', dayId: activeDay.id });
                    }}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Add exercise to ${activeDay.title}`}
                    style={[
                      styles.addExBtn,
                      { backgroundColor: palette.well, borderColor: palette.borderSubtle },
                    ]}
                  >
                    <Plus size={14} strokeWidth={2.2} color={palette.textSecondary} />
                    <Text style={[styles.addExText, { color: palette.textSecondary }]}>
                      Add
                    </Text>
                  </Pressable>
                </View>

                {/* Exercise Rows — gesture-first drag reorder + swipe-to-remove */}
                <View style={[styles.liftList, { borderTopColor: palette.borderSubtle }]}>
                  {activeDay.lifts.map((lift, idx) => {
                    const def = getExerciseById(lift.exerciseId, customExercises);
                    const exName = def?.name ?? lift.exerciseId;
                    const canRemove = activeDay.lifts.length > 1;
                    const isLast = idx === activeDay.lifts.length - 1;
                    return (
                      <DraggableReorderRow
                        key={`${activeDay.id}-${lift.exerciseId}-${idx}`}
                        index={idx}
                        totalCount={activeDay.lifts.length}
                        estimatedRowHeight={62}
                        onReorder={(fromIdx, toIdx) => {
                          void handleReorderLift(activeDay.id, fromIdx, toIdx);
                        }}
                      >
                        {(dragHandle, isDragging) => (
                          <SwipeableRow
                            deleteLabel="Remove"
                            disabled={!canRemove || isDragging}
                            radius={10}
                            onDelete={() => void handleRemoveLift(activeDay.id, idx, exName)}
                          >
                            <View
                              style={[
                                styles.liftRowCard,
                                !isLast && styles.liftRowDivider,
                                {
                                  backgroundColor: isDragging
                                    ? palette.elevated
                                    : palette.surface,
                                  borderBottomColor: palette.borderSubtle,
                                },
                              ]}
                            >
                              {dragHandle}

                              <Pressable
                                onPress={() => {
                                  tactile.navTap();
                                  openPhase5Sheet({
                                    id: 'lift_dossier',
                                    exerciseId: lift.exerciseId,
                                  });
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={`${exName}, ${formatProgramExerciseSubtitle(lift)}`}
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

                              <ChevronRight
                                size={15}
                                strokeWidth={1.9}
                                color={palette.textMuted}
                              />
                            </View>
                          </SwipeableRow>
                        )}
                      </DraggableReorderRow>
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
              </DepthCard>
            ) : null}
          </View>
        ) : null}

        {/* SUB-TAB 2: SPLIT BALANCE */}
        {subTab === 'balance' && program && philosophyCoverage ? (
          <View style={styles.sectionStack}>
            <DepthCard depthMultiplier={0.75} tiltEnabled padding={16} radius={20}>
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
            </DepthCard>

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
                        ? palette.warning
                        : palette.danger;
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
  topStack: {
    gap: 14,
  },
  libraryHeaderWrap: {
    gap: 14,
    marginBottom: 12,
  },
  listGap8: {
    height: 8,
  },
  showMoreWrap: {
    marginTop: 12,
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
    minHeight: 38,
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
  emptyProgramStack: {
    gap: 6,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 4,
  },
  dayChip: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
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
    minHeight: 36,
    paddingHorizontal: 11,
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
    borderTopWidth: 1,
  },
  liftRowCard: {
    paddingLeft: 2,
    paddingRight: 2,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liftRowDivider: {
    borderBottomWidth: 1,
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
    width: 30,
    height: 30,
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
  librarySearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  baselinesQuickBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  baselinesQuickBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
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
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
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
  libraryFlatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 10,
  },
  libraryRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  libraryBaselineText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12.5,
  },
  libraryHairlineSep: {
    height: StyleSheet.hairlineWidth,
  },
});
