/**
 * HAKI Native Program Support Sheets (Root-Portal Layer 9998)
 *
 * - `ChangeSplitSheetBody`: Preset split picker with accurate M T W T F S S dots.
 * - `AddProgramExerciseSheetBody`: Searchable exercise catalog to append to a program day.
 * - `LiftDossierSheetBody`: Compact exercise dossier (equipment, muscles, PR, recent history).
 */

import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Plus, Search } from 'lucide-react-native';
import {
  addLiftToProgramDay,
  createProgramFromPreset,
  detectSplitPresetId,
  EXERCISE_CATALOG,
  formatDateShort,
  formatE1RM,
  formatLoadWithUnit,
  formatMuscleLabel,
  getExerciseById,
  getExerciseHistorySeries,
  SPLIT_PRESETS,
  type SplitPresetId,
} from '../../domain';
import { RecessedWell, TactileButton } from '../../kit';
import { audio } from '../../native/audio';
import { haptics } from '../../native/haptics';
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
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);

  const currentPresetId = useMemo(
    () => detectSplitPresetId(profile?.program ?? null),
    [profile?.program]
  );

  const [selectedId, setSelectedId] = useState<SplitPresetId>(currentPresetId);
  const [applying, setApplying] = useState(false);

  const handleApply = async () => {
    if (applying) return;
    setApplying(true);
    haptics.success();
    void audio.playCue('success');
    const nextProgram = createProgramFromPreset(selectedId);
    await updateProgram(nextProgram);
    setApplying(false);
    onClose();
  };

  return (
    <View style={styles.flexOne}>
      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {SPLIT_PRESETS.map((preset) => {
          const isSelected = preset.id === selectedId;
          const previewProg = createProgramFromPreset(preset.id);
          return (
            <Pressable
              key={preset.id}
              onPress={() => {
                haptics.tick();
                setSelectedId(preset.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              style={[
                styles.presetCard,
                {
                  backgroundColor: isSelected ? palette.elevated : palette.surface,
                  borderColor: isSelected ? palette.accentBorder : palette.border,
                },
              ]}
            >
              <View style={styles.presetHeader}>
                <View style={styles.flexMin}>
                  <Text
                    style={[styles.presetTitle, { color: palette.textPrimary }]}
                    numberOfLines={2}
                  >
                    {preset.name}
                  </Text>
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

              <View style={styles.dotsRow}>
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
            </Pressable>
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
          onPress={handleApply}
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
    if (!prog) return;
    haptics.light();
    const updated = addLiftToProgramDay(prog, dayId, exerciseId);
    await updateProgram(updated);
    onClose();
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
            style={[styles.searchInput, { color: palette.textPrimary }]}
          />
        </View>
      </View>

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={styles.scrollPad}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {filtered.map((ex) => (
          <Pressable
            key={ex.id}
            onPress={() => void handleAdd(ex.id)}
            accessibilityRole="button"
            accessibilityLabel={`Add ${ex.name}`}
            style={[
              styles.exRow,
              { backgroundColor: palette.surface, borderColor: palette.border },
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
        ))}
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
  const profile = useActiveSessionStore((s) => s.profile);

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

  return (
    <ScrollView
      contentContainerStyle={styles.dossierScroll}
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

      {series.length > 0 ? (
        <View style={styles.historyBlock}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            RECENT SESSIONS
          </Text>
          {series
            .slice(-6)
            .reverse()
            .map((pt, idx) => (
              <View
                key={`${pt.dateKey}-${idx}`}
                style={[
                  styles.historyRow,
                  { backgroundColor: palette.surface, borderColor: palette.border },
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
      ) : (
        <Text style={[styles.emptyDossier, { color: palette.textMuted }]}>
          No logged sets for this exercise yet. Start a workout to establish your baseline.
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
  presetTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 16.5,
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
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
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
  exRow: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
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
  historyBlock: {
    gap: 8,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  historyRow: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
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
});
