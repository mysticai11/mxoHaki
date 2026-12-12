/**
 * HAKI Phase 5 Root-Portal Sheet Bodies for Train Home:
 * - `LogWeightSheetBody` (canonical single-source bodyweight logger via `useSheetStore`)
 * - `MuscleDetailSheetBody` (14-region recovery detail + genuine targeted exercises)
 * - `QuickProfileSheetBody` (compact profile & preferences sheet before Phase 6 full Settings)
 *
 * Every scrollable form uses `keyboardShouldPersistTaps="handled"` so action
 * buttons fire on the very first tap while the native keyboard is open.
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
import { Check, Moon, Smartphone, Sun, Volume2, VolumeX, Vibrate } from 'lucide-react-native';
import {
  compareWeightEntriesChrono,
  computeAnatomy14Recovery,
  EXERCISE_CATALOG,
  formatBodyweight,
  formatDateShort,
  formatMuscleLabel,
  formatRecoveryHours,
  getLocalDateKey,
  kgToUnit,
  resolveBodyweightKgAt,
  unitToKg,
} from '../../domain';
import type { GymSetup, WeightUnit } from '../../domain/types';
import {
  ANATOMY_REGIONS,
  type AnatomyRegionId,
} from '../../graphics/anatomy/anatomyVectors';
import { RecessedWell, ScrubbableRail, TactileButton } from '../../kit';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { useForegroundClock } from '../../state/useForegroundClock';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useSheetStore } from '../../state/sheetStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import { filterTargetedExercisesForRegion } from '../workout/workoutHelpers';

/* ───────────────────────────────────────────────────────────────────────────
 * 1. Canonical Bodyweight Log Sheet (`weight_log` via useSheetStore)
 * ─────────────────────────────────────────────────────────────────────────── */

export function LogWeightSheetBody(): React.ReactElement {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);
  const closeSheet = useSheetStore((s) => s.closeSheet);

  const todayKey = useMemo(() => getLocalDateKey(Date.now()), []);
  const latestKg = useMemo(
    () => resolveBodyweightKgAt(profile?.weights, todayKey),
    [profile?.weights, todayKey]
  );

  const initialDisplay = latestKg
    ? (Math.round(kgToUnit(latestKg, unit) * 10) / 10).toFixed(1)
    : unit === 'lb'
      ? '165.0'
      : '75.0';

  const [weightText, setWeightText] = useState<string>(initialDisplay);
  const [noteText, setNoteText] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedValue = Number(weightText.replace(',', '.').trim());
  const isValid = Number.isFinite(parsedValue) && parsedValue > 20 && parsedValue < 500;

  const recentEntries = useMemo(() => {
    const list = [...(profile?.weights ?? [])];
    list.sort((a, b) => compareWeightEntriesChrono(b, a));
    return list.slice(0, 4);
  }, [profile?.weights]);

  const handleStep = (deltaDisplay: number) => {
    tactile.navTap();
    const base = Number.isFinite(parsedValue) ? parsedValue : Number(initialDisplay);
    const next = Math.max(20, Math.min(450, Math.round((base + deltaDisplay) * 10) / 10));
    setWeightText(next.toFixed(1));
  };

  const handleSave = async () => {
    if (!isValid || saving) {
      tactile.validationReject();
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    Keyboard.dismiss();
    try {
      const kg = Math.round(unitToKg(parsedValue, unit) * 100) / 100;
      await logWeightEntry({
        weightKg: kg,
        dateKey: todayKey,
        note: noteText.trim() || undefined,
      });
      tactile.setLatch(1.0, false);
      closeSheet();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save weigh-in. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.sheetScrollBody}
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
      <RecessedWell radius={16} padding={14}>
        <View style={styles.weightInputRow}>
          <TactileButton
            label={unit === 'lb' ? '−0.5' : '−0.1'}
            variant="secondary"
            size="sm"
            onPress={() => handleStep(unit === 'lb' ? -0.5 : -0.1)}
          />
          <View style={styles.weightCenterInput}>
            <TextInput
              value={weightText}
              onChangeText={setWeightText}
              keyboardType="decimal-pad"
              returnKeyType="done"
              selectTextOnFocus
              onSubmitEditing={handleSave}
              style={[
                styles.weightBigInput,
                TABULAR_NUMS_STYLE,
                { color: palette.textPrimary },
              ]}
              accessibilityLabel={`Bodyweight in ${unit}`}
            />
            <Text style={[styles.weightUnitTag, { color: palette.textMuted }]}>{unit}</Text>
          </View>
          <TactileButton
            label={unit === 'lb' ? '+0.5' : '+0.1'}
            variant="secondary"
            size="sm"
            onPress={() => handleStep(unit === 'lb' ? 0.5 : 0.1)}
          />
        </View>
      </RecessedWell>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
          Optional note
        </Text>
        <TextInput
          value={noteText}
          onChangeText={setNoteText}
          placeholder="Morning fasted, post-training..."
          placeholderTextColor={palette.textMuted}
          maxLength={80}
          style={[
            styles.textField,
            {
              backgroundColor: palette.well,
              borderColor: palette.border,
              color: palette.textPrimary,
            },
          ]}
        />
      </View>

      <TactileButton
        label={saving ? 'Saving...' : `Save ${isValid ? `${parsedValue.toFixed(1)} ${unit}` : 'Weight'}`}
        variant="primary"
        size="lg"
        fullWidth
        disabled={!isValid || saving}
        onPress={handleSave}
      />

      {recentEntries.length > 0 ? (
        <View style={styles.recentSection}>
          <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
            RECENT CHECK-INS
          </Text>
          <View style={styles.recentList}>
            {recentEntries.map((entry) => (
              <View
                key={entry.id}
                style={[styles.recentRow, { borderColor: palette.hairline }]}
              >
                <Text style={[styles.recentDate, { color: palette.textSecondary }]}>
                  {formatDateShort(entry.dateKey)}
                </Text>
                <Text
                  style={[
                    styles.recentWeight,
                    TABULAR_NUMS_STYLE,
                    { color: palette.textPrimary },
                  ]}
                >
                  {formatBodyweight(entry.weightKg, unit)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 2. Muscle Detail Sheet (`muscle_detail` via Phase5OverlayHost)
 * ─────────────────────────────────────────────────────────────────────────── */

export interface MuscleDetailSheetBodyProps {
  readonly regionId: AnatomyRegionId;
}

export function MuscleDetailSheetBody({
  regionId,
}: MuscleDetailSheetBodyProps): React.ReactElement {
  const { palette } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const { nowMs } = useForegroundClock();

  const regionSpec = useMemo(
    () => ANATOMY_REGIONS.find((r) => r.id === regionId) ?? ANATOMY_REGIONS[0]!,
    [regionId]
  );

  const recovery = useMemo(() => {
    const map = computeAnatomy14Recovery({
      workouts: profile?.workouts ?? [],
      nowMs,
      customExercises: profile?.customExercises ?? [],
    });
    return map[regionId];
  }, [nowMs, profile?.workouts, profile?.customExercises, regionId]);

  const targetedExercises = useMemo(() => {
    const all = [...EXERCISE_CATALOG, ...(profile?.customExercises ?? [])];
    return filterTargetedExercisesForRegion(regionId, all, gymSetup, 6);
  }, [regionId, profile?.customExercises, gymSetup]);

  const pct = Math.round(recovery?.freshnessPct ?? 100);
  const sets = recovery?.stimulusSets ?? 0;
  const isFresh = sets <= 0 || pct >= 85;
  const isRecovering = !isFresh && pct >= 50;

  const statusLabel = isFresh ? 'Fresh' : isRecovering ? 'Recovering' : 'Fatigued';
  const statusColor = isFresh
    ? palette.accentBright
    : isRecovering
      ? palette.warningText
      : palette.dangerText;

  const horizonText = isFresh
    ? 'Ready to train now'
    : formatRecoveryHours(recovery?.hoursRemaining ?? 0);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.sheetScrollBodyPadded}
    >
      {/* Recovery Metrics Well */}
      <RecessedWell radius={16} padding={14}>
        <View style={styles.metricRow}>
          <View style={styles.metricCol}>
            <Text style={[styles.metricLabel, { color: palette.textMuted }]}>Recovery</Text>
            <Text style={[styles.metricBig, TABULAR_NUMS_STYLE, { color: statusColor }]}>
              {pct}%
            </Text>
            <Text style={[styles.metricSub, { color: palette.textSecondary }]}>
              {statusLabel}
            </Text>
          </View>
          <View style={[styles.metricSep, { backgroundColor: palette.hairline }]} />
          <View style={styles.metricCol}>
            <Text style={[styles.metricLabel, { color: palette.textMuted }]}>Ready Horizon</Text>
            <Text
              style={[
                styles.metricValue,
                TABULAR_NUMS_STYLE,
                { color: palette.textPrimary },
              ]}
            >
              {horizonText}
            </Text>
            <Text style={[styles.metricSub, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}>
              {sets} {sets === 1 ? 'set' : 'sets'} recent stimulus
            </Text>
          </View>
        </View>
      </RecessedWell>

      {/* Genuine Targeted Exercises */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
          TARGETED {regionSpec.shortLabel} EXERCISES
        </Text>
        <View
          style={[
            styles.targetedGroup,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          {targetedExercises.map((ex, idx) => {
            const isLast = idx === targetedExercises.length - 1;
            return (
              <View
                key={ex.id}
                style={[
                  styles.targetedRow,
                  !isLast && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: palette.hairline,
                  },
                ]}
              >
                <View style={styles.targetedMain}>
                  <Text
                    numberOfLines={1}
                    style={[styles.targetedName, { color: palette.textPrimary }]}
                  >
                    {ex.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.targetedMeta, { color: palette.textMuted }]}
                  >
                    {formatMuscleLabel(ex.primaryMuscle)} · {ex.equipment} · {ex.reps} reps
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 3. Compact Quick Profile & Preferences Sheet (`quick_profile`)
 * ─────────────────────────────────────────────────────────────────────────── */

export interface QuickProfileSheetBodyProps {
  readonly onClose: () => void;
}

export function QuickProfileSheetBody({
  onClose,
}: QuickProfileSheetBodyProps): React.ReactElement {
  const { palette, preference, setThemePreference } = useTheme();
  const displayName = usePreferencesStore((s) => s.profileDisplayName);
  const unit = usePreferencesStore((s) => s.unit);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const defaultRestSeconds = usePreferencesStore((s) => s.defaultRestSeconds);
  const hapticsEnabled = usePreferencesStore((s) => s.hapticsEnabled);
  const soundEnabled = usePreferencesStore((s) => s.soundEnabled);

  const setProfileDisplayName = useActiveSessionStore((s) => s.setProfileDisplayName);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const setGymSetup = useActiveSessionStore((s) => s.setGymSetup);
  const setSoundLevel = useActiveSessionStore((s) => s.setSoundLevel);

  const [nameDraft, setNameDraft] = useState<string>(displayName);

  const commitName = () => {
    const clean = nameDraft.trim();
    if (clean.length > 0 && clean !== displayName) {
      void setProfileDisplayName(clean);
    }
  };

  const handleUnitChange = (next: WeightUnit) => {
    void updateProfile({ unit: next });
  };

  const handleGymSetupChange = (next: GymSetup) => {
    void setGymSetup(next);
  };

  const handleRestChange = (nextStr: '60' | '90' | '120' | '150') => {
    void updateProfile({ defaultRestSeconds: Number(nextStr) });
  };

  const restValue: '60' | '90' | '120' | '150' =
    defaultRestSeconds <= 75
      ? '60'
      : defaultRestSeconds <= 105
        ? '90'
        : defaultRestSeconds <= 135
          ? '120'
          : '150';

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.sheetScrollBodyPadded}
    >
      {/* Display Name */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>DISPLAY NAME</Text>
        <TextInput
          value={nameDraft}
          onChangeText={setNameDraft}
          onBlur={commitName}
          onSubmitEditing={commitName}
          placeholder="Athlete"
          placeholderTextColor={palette.textMuted}
          maxLength={32}
          returnKeyType="done"
          style={[
            styles.textField,
            {
              backgroundColor: palette.well,
              borderColor: palette.border,
              color: palette.textPrimary,
            },
          ]}
        />
      </View>

      {/* Weight Unit */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>WEIGHT UNIT</Text>
        <ScrubbableRail
          accessibilityLabel="Weight unit"
          value={unit}
          onChange={handleUnitChange}
          options={[
            { value: 'kg', label: 'Kilograms (kg)' },
            { value: 'lb', label: 'Pounds (lb)' },
          ]}
        />
      </View>

      {/* Gym Equipment Setup */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>GYM EQUIPMENT</Text>
        <ScrubbableRail
          accessibilityLabel="Gym equipment setup"
          value={gymSetup}
          onChange={handleGymSetupChange}
          options={[
            { value: 'full_gym', label: 'Full Gym' },
            { value: 'barbell_db', label: 'Barbell + DB' },
            { value: 'home_db', label: 'Home DB' },
          ]}
        />
      </View>

      {/* Default Rest Timer */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>DEFAULT REST</Text>
        <ScrubbableRail
          accessibilityLabel="Default rest timer"
          value={restValue}
          onChange={handleRestChange}
          options={[
            { value: '60', label: '1:00' },
            { value: '90', label: '1:30' },
            { value: '120', label: '2:00' },
            { value: '150', label: '2:30' },
          ]}
        />
      </View>

      {/* Appearance with Wavefront Reveal */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>APPEARANCE</Text>
        <View style={styles.chipWrapRow}>
          <TactileButton
            label="Dark"
            variant="chip"
            selected={preference === 'dark'}
            leftIcon={
              <Moon
                size={13}
                strokeWidth={2}
                color={preference === 'dark' ? palette.accentBright : palette.textSecondary}
              />
            }
            onPress={(origin) => setThemePreference('dark', origin)}
          />
          <TactileButton
            label="Light"
            variant="chip"
            selected={preference === 'light'}
            leftIcon={
              <Sun
                size={13}
                strokeWidth={2}
                color={preference === 'light' ? palette.accentBright : palette.textSecondary}
              />
            }
            onPress={(origin) => setThemePreference('light', origin)}
          />
          <TactileButton
            label="System"
            variant="chip"
            selected={preference === 'system'}
            leftIcon={
              <Smartphone
                size={13}
                strokeWidth={2}
                color={preference === 'system' ? palette.accentBright : palette.textSecondary}
              />
            }
            onPress={(origin) => setThemePreference('system', origin)}
          />
        </View>
      </View>

      {/* Haptics & Audio */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>FEEDBACK</Text>
        <View style={styles.chipWrapRow}>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: hapticsEnabled }}
            onPress={() => {
              const next = !hapticsEnabled;
              void updateProfile({ hapticsEnabled: next });
              if (next) tactile.magneticSnap();
            }}
            style={[
              styles.toggleChip,
              {
                backgroundColor: hapticsEnabled ? palette.accentSoft : palette.surface,
                borderColor: hapticsEnabled ? palette.accent : palette.border,
              },
            ]}
          >
            <Vibrate
              size={14}
              strokeWidth={2}
              color={hapticsEnabled ? palette.accentBright : palette.textMuted}
            />
            <Text
              style={[
                styles.toggleChipText,
                { color: hapticsEnabled ? palette.textPrimary : palette.textSecondary },
              ]}
            >
              Haptics {hapticsEnabled ? 'On' : 'Off'}
            </Text>
            {hapticsEnabled ? <Check size={13} strokeWidth={2.2} color={palette.accentBright} /> : null}
          </Pressable>

          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: soundEnabled }}
            onPress={() => {
              const nextLevel = soundEnabled ? 'off' : 'subtle';
              void setSoundLevel(nextLevel);
              if (nextLevel !== 'off') void tactile.previewSoundLevel(nextLevel);
            }}
            style={[
              styles.toggleChip,
              {
                backgroundColor: soundEnabled ? palette.accentSoft : palette.surface,
                borderColor: soundEnabled ? palette.accent : palette.border,
              },
            ]}
          >
            {soundEnabled ? (
              <Volume2 size={14} strokeWidth={2} color={palette.accentBright} />
            ) : (
              <VolumeX size={14} strokeWidth={2} color={palette.textMuted} />
            )}
            <Text
              style={[
                styles.toggleChipText,
                { color: soundEnabled ? palette.textPrimary : palette.textSecondary },
              ]}
            >
              Audio {soundEnabled ? 'On' : 'Off'}
            </Text>
          </Pressable>
        </View>
      </View>

      <TactileButton
        label="Done"
        variant="primary"
        size="md"
        fullWidth
        onPress={() => {
          commitName();
          Keyboard.dismiss();
          onClose();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheetScrollBody: {
    gap: 16,
    paddingBottom: 12,
  },
  sheetScrollBodyPadded: {
    gap: 16,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
  },
  weightInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  weightCenterInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 5,
  },
  weightBigInput: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 30,
    minWidth: 94,
    textAlign: 'center',
    paddingVertical: 4,
  },
  weightUnitTag: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 14,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
  },
  sectionEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  textField: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14.5,
  },
  recentSection: {
    gap: 8,
    paddingTop: 4,
  },
  recentList: {
    gap: 4,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  recentDate: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
  },
  recentWeight: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 13.5,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  metricCol: {
    flex: 1,
    gap: 2,
  },
  metricSep: {
    width: 1,
    height: 46,
  },
  metricLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11.5,
  },
  metricBig: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 24,
    lineHeight: 28,
  },
  metricValue: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 16,
    lineHeight: 22,
  },
  metricSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  targetedGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  targetedRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  targetedMain: {
    gap: 2,
  },
  targetedName: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  targetedMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  chipWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggleChipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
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
});
