/**
 * HAKI Native Program Support Sheets (Root-Portal Layer 9998)
 *
 * - `ChangeSplitSheetBody`: Preset split picker with accurate M T W T F S S dots.
 * - `AddProgramExerciseSheetBody`: Searchable exercise catalog to append to a program day.
 * - `LiftDossierSheetBody`: Compact exercise dossier (equipment, muscles, PR, recent history).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Minus, Plus, Search } from 'lucide-react-native';
import {
  addLiftToProgramDay,
  createProgramFromPreset,
  detectSplitPresetId,
  EXERCISE_CATALOG,
  formatDateShort,
  formatE1RM,
  formatLoadNumber,
  formatLoadWithUnit,
  formatMuscleLabel,
  getExerciseById,
  getExerciseHistorySeries,
  getProgramTrainingDaysCount,
  kgToUnit,
  SPLIT_PRESETS,
  unitToKg,
  type SplitPresetId,
} from '../../domain';
import { RecessedWell, TactileButton, TactilePressable } from '../../kit';
import { tactile } from '../../native/tactile';
import { capturePreDestructiveVaultSnapshot } from '../../native/vaultBackupService';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';

const MON_FIRST_KEYS = ['1', '2', '3', '4', '5', '6', '0'] as const;
const MON_FIRST_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

/* ───────────────────────────────────────────────────────────────────────────
 * 1. Change Split Preset Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export function ChangeSplitSheetBody({
  onClose,
  onApplied,
}: {
  readonly onClose: () => void;
  readonly onApplied?: (prevProgram: import('../../domain').TrainingProgram, nextLabel: string) => void;
}): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);

  const currentPresetId = useMemo(
    () => detectSplitPresetId(profile?.program ?? null),
    [profile?.program]
  );

  // Memoize split preset previews once instead of rebuilding on every render (UX-032)
  const presetPreviews = useMemo(
    () =>
      SPLIT_PRESETS.map((preset) => ({
        preset,
        previewProg: createProgramFromPreset(preset.id),
      })),
    []
  );

  const [selectedId, setSelectedId] = useState<SplitPresetId>(currentPresetId);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleApply = async () => {
    if (applying) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      // Silently capture a rolling pre-destructive safety snapshot before replacing split (R4.1)
      await capturePreDestructiveVaultSnapshot(getRepository());
      const prevProgram = profile?.program ?? null;
      const nextProgram = createProgramFromPreset(selectedId);
      await updateProgram(nextProgram);
      if (prevProgram) {
        onApplied?.(prevProgram, nextProgram.name);
      }
      tactile.setLatch(0.65, false);
      onClose();
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not update your split. Please try again.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <View style={styles.flexOne}>
      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.scrollPad}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {errorMsg ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {presetPreviews.map(({ preset, previewProg }) => {
          const isSelected = preset.id === selectedId;
          const dayCount = getProgramTrainingDaysCount(previewProg);
          return (
            <TactilePressable
              key={preset.id}
              pressedScale={0.98}
              onPress={() => {
                tactile.navTap();
                setErrorMsg(null);
                setSelectedId(preset.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected, checked: isSelected }}
              contentStyle={[
                styles.presetCard,
                {
                  backgroundColor: isSelected ? palette.elevated : palette.surface,
                  borderColor: isSelected ? palette.accentBorder : palette.hairline,
                },
              ]}
            >
              <View style={styles.presetHeader}>
                <View style={styles.flexMin}>
                  <View style={styles.presetTitleRow}>
                    <Text
                      style={[styles.presetTitle, { color: palette.textPrimary }]}
                      numberOfLines={2}
                    >
                      {preset.name}
                    </Text>
                    <View
                      style={[
                        styles.dayCountBadge,
                        {
                          backgroundColor: isSelected ? palette.accentSoft : palette.well,
                          borderColor: isSelected ? palette.accentBorder : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayCountBadgeText,
                          TABULAR_NUMS_STYLE,
                          { color: isSelected ? palette.accentBright : palette.textSecondary },
                        ]}
                      >
                        {dayCount}-Day
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.presetDesc, { color: palette.textSecondary }]}>
                    {preset.tagline}
                  </Text>
                </View>
                <View
                  style={[
                    styles.radioDot,
                    {
                      backgroundColor: isSelected ? palette.accentBright : palette.well,
                      borderColor: isSelected ? palette.accentBright : palette.borderStrong,
                    },
                  ]}
                >
                  {isSelected ? (
                    <Check size={13} strokeWidth={2.6} color={palette.accentInk} />
                  ) : null}
                </View>
              </View>

              <View style={[styles.dotsRow, { borderTopColor: palette.hairline }]}>
                {MON_FIRST_KEYS.map((dayKey, idx) => {
                  const slot = previewProg.weekSchedule[dayKey];
                  const isTrain = Boolean(slot && !slot.rest && slot.dayId);
                  return (
                    <View key={dayKey} style={styles.dotCol}>
                      <View
                        style={[
                          styles.dotCircle,
                          {
                            backgroundColor: isTrain
                              ? palette.accentBright
                              : palette.well,
                            borderColor: isTrain
                              ? palette.accentBright
                              : palette.border,
                          },
                        ]}
                      />
                      <Text style={[styles.dotLetter, { color: palette.textMuted }]}>
                        {MON_FIRST_LETTERS[idx]}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </TactilePressable>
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
          label={applying ? 'Updating Split…' : 'Use Selected Split'}
          variant="primary"
          size="lg"
          fullWidth
          disabled={applying}
          onPress={() => void handleApply()}
        />
      </View>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 2. Add Exercise to Program Day Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export function AddProgramExerciseSheetBody({
  dayId,
  onClose,
}: {
  readonly dayId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (!q) return all.slice(0, 40);
    return all
      .filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
      )
      .slice(0, 45);
  }, [query, customExercises]);

  const handleAdd = async (exerciseId: string) => {
    const prog = profile?.program;
    if (!prog || savingId) return;
    setSavingId(exerciseId);
    setErrorMsg(null);
    try {
      const updated = addLiftToProgramDay(prog, dayId, exerciseId);
      await updateProgram(updated);
      tactile.magneticSnap();
      onClose();
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not add this exercise. Please try again.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <View style={styles.flexOne}>
      <View style={styles.searchWrap}>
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
            placeholder="Search exercises, muscle, or equipment..."
            placeholderTextColor={palette.textMuted}
            accessibilityLabel="Search exercises"
            style={[styles.searchInput, { color: palette.textPrimary }]}
          />
        </View>
      </View>

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.scrollPad}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {errorMsg ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBanner,
              { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {filtered.length === 0 ? (
          <View
            style={[
              styles.emptySearchCard,
              { backgroundColor: palette.well, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.emptySearchTitle, { color: palette.textPrimary }]}>
              No exercises matched "{query.trim()}"
            </Text>
            <Text style={[styles.emptySearchSub, { color: palette.textMuted }]}>
              Try another muscle group, equipment type, or clear your search.
            </Text>
            <Pressable
              onPress={() => {
                tactile.navTap();
                setQuery('');
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={[
                styles.clearSearchBtn,
                { backgroundColor: palette.surface, borderColor: palette.borderStrong },
              ]}
            >
              <Text style={[styles.clearSearchText, { color: palette.textPrimary }]}>
                Clear search
              </Text>
            </Pressable>
          </View>
        ) : (
          <View
            style={[
              styles.exGroup,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {filtered.map((ex, idx) => {
              const isLast = idx === filtered.length - 1;
              return (
                <Pressable
                  key={ex.id}
                  disabled={savingId !== null}
                  onPress={() => void handleAdd(ex.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${ex.name}`}
                  style={[
                    styles.exRow,
                    !isLast && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: palette.hairline,
                    },
                  ]}
                >
                  <View style={styles.flexMin}>
                    <Text style={[styles.exName, { color: palette.textPrimary }]} numberOfLines={1}>
                      {ex.name}
                    </Text>
                    <Text style={[styles.exMeta, { color: palette.textMuted }]} numberOfLines={1}>
                      {formatMuscleLabel(ex.primaryMuscle)} · {ex.equipment} · {ex.reps} reps
                    </Text>
                  </View>
                  <Plus size={16} strokeWidth={2.2} color={palette.accentBright} />
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 3. Exercise Dossier Sheet
 * ─────────────────────────────────────────────────────────────────────────── */

export function LiftDossierSheetBody({
  exerciseId,
}: {
  readonly exerciseId: string;
}): React.ReactElement {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const weightIncrementKg = usePreferencesStore((s) => s.weightIncrementKg);
  const weightIncrementLb = usePreferencesStore((s) => s.weightIncrementLb);
  const profile = useActiveSessionStore((s) => s.profile);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const setManualExerciseBaseline = useActiveSessionStore((s) => s.setManualExerciseBaseline);
  const clearExerciseBaseline = useActiveSessionStore((s) => s.clearExerciseBaseline);

  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);

  const def = useMemo(
    () => getExerciseById(exerciseId, customExercises),
    [exerciseId, customExercises]
  );
  const series = useMemo(
    () => getExerciseHistorySeries(workouts, exerciseId),
    [workouts, exerciseId]
  );

  const bestPoint = useMemo(() => {
    if (series.length === 0) return null;
    return series.reduce((best, cur) =>
      (cur.bestE1rmKg ?? 0) > (best.bestE1rmKg ?? 0) ? cur : best
    );
  }, [series]);

  const savedBaseline = exerciseBaselines[exerciseId] ?? null;
  const stepUnit = unit === 'lb' ? Math.max(1, weightIncrementLb || 5) : Math.max(0.5, weightIncrementKg || 2.5);

  const [weightText, setWeightText] = useState<string>(() => {
    const kg = savedBaseline?.workingWeightKg;
    return kg && kg > 0 ? formatLoadNumber(kgToUnit(kg, unit)) : '';
  });
  const [repsDraft, setRepsDraft] = useState<number>(() => savedBaseline?.workingReps ?? 8);
  const [savingBaseline, setSavingBaseline] = useState<boolean>(false);
  const [baselineNotice, setBaselineNotice] = useState<string | null>(null);

  useEffect(() => {
    const kg = savedBaseline?.workingWeightKg;
    setWeightText(kg && kg > 0 ? formatLoadNumber(kgToUnit(kg, unit)) : '');
    setRepsDraft(savedBaseline?.workingReps ?? 8);
    setBaselineNotice(null);
  }, [exerciseId, savedBaseline?.workingWeightKg, savedBaseline?.workingReps, unit]);

  const parsedWeightUnit = useMemo(() => {
    const n = Number(weightText.replace(',', '.').trim());
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [weightText]);

  const stepWeight = (dir: -1 | 1) => {
    const current = parsedWeightUnit;
    const next = Math.max(0, Math.round((current + dir * stepUnit) * 10) / 10);
    setWeightText(next > 0 ? formatLoadNumber(next) : '');
    setBaselineNotice(null);
    tactile.navTap();
  };

  const stepReps = (dir: -1 | 1) => {
    setRepsDraft((r) => Math.max(1, Math.min(50, r + dir)));
    setBaselineNotice(null);
    tactile.navTap();
  };

  const handleSaveBaseline = async () => {
    if (savingBaseline || parsedWeightUnit <= 0) {
      tactile.validationReject();
      return;
    }
    Keyboard.dismiss();
    setSavingBaseline(true);
    try {
      const weightKg = unitToKg(parsedWeightUnit, unit);
      await setManualExerciseBaseline({
        exerciseId,
        weightKg,
        reps: repsDraft,
      });
      tactile.magneticSnap();
      setBaselineNotice('Baseline saved');
    } catch {
      tactile.validationReject();
    } finally {
      setSavingBaseline(false);
    }
  };

  const handleClearBaseline = async () => {
    if (savingBaseline || !savedBaseline) return;
    Keyboard.dismiss();
    setSavingBaseline(true);
    try {
      await clearExerciseBaseline(exerciseId);
      tactile.hydraulicRelease();
      setWeightText('');
      setRepsDraft(8);
      setBaselineNotice('Baseline cleared');
    } finally {
      setSavingBaseline(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.dossierScroll}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
    >
      <RecessedWell radius={15} padding={14}>
        <View style={styles.dossierGrid}>
          <View style={styles.dossierStat}>
            <Text style={[styles.dossierLabel, { color: palette.textMuted }]}>Primary</Text>
            <Text style={[styles.dossierValue, { color: palette.textPrimary }]}>
              {def ? formatMuscleLabel(def.primaryMuscle) : 'Full Body'}
            </Text>
          </View>
          <View style={[styles.dossierSep, { backgroundColor: palette.hairline }]} />
          <View style={styles.dossierStat}>
            <Text style={[styles.dossierLabel, { color: palette.textMuted }]}>Equipment</Text>
            <Text style={[styles.dossierValue, { color: palette.textPrimary }]}>
              {def?.equipment ?? 'Free weight'}
            </Text>
          </View>
          <View style={[styles.dossierSep, { backgroundColor: palette.hairline }]} />
          <View style={styles.dossierStat}>
            <Text style={[styles.dossierLabel, { color: palette.textMuted }]}>Est. 1RM</Text>
            <Text
              style={[
                styles.dossierValue,
                TABULAR_NUMS_STYLE,
                { color: palette.accentBright },
              ]}
            >
              {bestPoint?.bestE1rmKg ? formatE1RM(bestPoint.bestE1rmKg, unit) : '—'}
            </Text>
          </View>
        </View>
      </RecessedWell>

      {/* Working Baseline Editor */}
      {!def?.bodyweight ? (
        <View
          style={[
            styles.baselineCard,
            { backgroundColor: palette.surface, borderColor: palette.hairline },
          ]}
        >
          <View style={styles.baselineTopRow}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              WORKING BASELINE
            </Text>
            <Text
              style={[
                styles.baselineCurrentText,
                TABULAR_NUMS_STYLE,
                {
                  color: savedBaseline?.workingWeightKg
                    ? palette.accentBright
                    : palette.textMuted,
                },
              ]}
            >
              {savedBaseline?.workingWeightKg
                ? `${formatLoadWithUnit(savedBaseline.workingWeightKg, unit)} × ${savedBaseline.workingReps}`
                : 'Not set'}
            </Text>
          </View>

          <View style={styles.baselineControlsRow}>
            <View
              style={[
                styles.baselineStepperGroup,
                { backgroundColor: palette.well, borderColor: palette.hairline },
              ]}
            >
              <TactilePressable
                onPress={() => stepWeight(-1)}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel={`Decrease baseline weight by ${stepUnit} ${unit}`}
                contentStyle={styles.baselineStepBtn}
              >
                <Minus size={15} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>

              <TextInput
                value={weightText}
                onChangeText={(txt) => {
                  const cleaned = txt.replace(/[^0-9.,]/g, '');
                  setWeightText(cleaned);
                  setBaselineNotice(null);
                }}
                keyboardType="decimal-pad"
                returnKeyType="done"
                onSubmitEditing={() => Keyboard.dismiss()}
                placeholder="0"
                placeholderTextColor={palette.textDisabled}
                accessibilityLabel={`Baseline weight in ${unit}`}
                style={[
                  styles.baselineWeightInput,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textPrimary },
                ]}
              />
              <Text style={[styles.baselineUnitTag, { color: palette.textMuted }]}>{unit}</Text>

              <TactilePressable
                onPress={() => stepWeight(1)}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel={`Increase baseline weight by ${stepUnit} ${unit}`}
                contentStyle={styles.baselineStepBtn}
              >
                <Plus size={15} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>
            </View>

            <View
              style={[
                styles.baselineRepsGroup,
                { backgroundColor: palette.well, borderColor: palette.hairline },
              ]}
            >
              <TactilePressable
                onPress={() => stepReps(-1)}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Decrease baseline reps"
                contentStyle={styles.baselineStepBtnSm}
              >
                <Minus size={13} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>
              <Text
                style={[
                  styles.baselineRepsVal,
                  TABULAR_NUMS_STYLE,
                  { color: palette.textPrimary },
                ]}
              >
                {repsDraft}r
              </Text>
              <TactilePressable
                onPress={() => stepReps(1)}
                hitSlop={6}
                pressedScale={0.92}
                accessibilityRole="button"
                accessibilityLabel="Increase baseline reps"
                contentStyle={styles.baselineStepBtnSm}
              >
                <Plus size={13} strokeWidth={2.2} color={palette.textPrimary} />
              </TactilePressable>
            </View>
          </View>

          <View style={styles.baselineBtnRow}>
            <View style={styles.flexOne}>
              <TactileButton
                label="Save Baseline"
                variant="primary"
                size="sm"
                fullWidth
                disabled={savingBaseline || parsedWeightUnit <= 0}
                onPress={() => void handleSaveBaseline()}
              />
            </View>
            {savedBaseline ? (
              <TactileButton
                label="Clear"
                variant="secondary"
                size="sm"
                disabled={savingBaseline}
                onPress={() => void handleClearBaseline()}
              />
            ) : null}
          </View>

          {baselineNotice ? (
            <View style={styles.baselineNoticeRow}>
              <Check size={13} strokeWidth={2.4} color={palette.accentBright} />
              <Text style={[styles.baselineNoticeText, { color: palette.accentBright }]}>
                {baselineNotice}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {series.length > 0 ? (
        <View style={styles.historyBlock}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            RECENT SESSIONS
          </Text>
          <View
            style={[
              styles.historyGroup,
              { backgroundColor: palette.surface, borderColor: palette.hairline },
            ]}
          >
            {series
              .slice(-6)
              .reverse()
              .map((pt, idx, arr) => (
                <View
                  key={`${pt.dateKey}-${idx}`}
                  style={[
                    styles.historyRow,
                    idx < arr.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: palette.hairline,
                    },
                  ]}
                >
                  <Text style={[styles.historyDate, { color: palette.textSecondary }]}>
                    {formatDateShort(pt.dateKey)}
                  </Text>
                  <Text
                    style={[
                      styles.historyLoad,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {pt.topWeightKg > 0
                      ? `${formatLoadWithUnit(pt.topWeightKg, unit)} × ${pt.topReps}`
                      : `${pt.topReps} reps`}
                  </Text>
                </View>
              ))}
          </View>
        </View>
      ) : (
        <Text style={[styles.emptyDossier, { color: palette.textMuted }]}>
          No logged sets for this exercise yet. Set a working baseline above or start a workout to
          prefill future sessions.
        </Text>
      )}
    </ScrollView>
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
  scrollPad: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 10,
  },
  presetCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  presetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  presetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 16.5,
    flexShrink: 1,
  },
  dayCountBadge: {
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2,
    flexShrink: 0,
  },
  dayCountBadgeText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10.5,
  },
  presetDesc: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
    lineHeight: 17.5,
    marginTop: 3,
  },
  radioDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dotCol: {
    alignItems: 'center',
    gap: 4,
  },
  dotCircle: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
  },
  dotLetter: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10,
  },
  stickyFooter: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
    borderTopWidth: 1,
  },
  searchWrap: {
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  searchBox: {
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
  exGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  exRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  exName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 14,
  },
  exMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    marginTop: 2,
  },
  dossierScroll: {
    paddingBottom: 18,
    gap: 14,
  },
  dossierGrid: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dossierStat: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  dossierSep: {
    width: 1,
    height: 30,
  },
  dossierLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  dossierValue: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13.5,
    textTransform: 'capitalize',
  },
  baselineCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  baselineTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  baselineCurrentText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12.5,
  },
  baselineControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  baselineStepperGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 4,
  },
  baselineStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  baselineWeightInput: {
    flex: 1,
    minWidth: 44,
    textAlign: 'center',
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 15,
    paddingVertical: 0,
  },
  baselineUnitTag: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11.5,
    marginRight: 4,
  },
  baselineRepsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 3,
    gap: 2,
  },
  baselineStepBtnSm: {
    width: 30,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  baselineRepsVal: {
    minWidth: 30,
    textAlign: 'center',
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 13,
  },
  baselineBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  baselineNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  baselineNoticeText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  historyBlock: {
    gap: 8,
  },
  historyGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  historyRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyDate: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  historyLoad: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 13,
  },
  emptyDossier: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
    lineHeight: 19,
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
  clearSearchBtn: {
    marginTop: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  clearSearchText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
});
