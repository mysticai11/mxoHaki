/**
 * HAKI Native 4-Step Onboarding Setup Studio
 *
 * Guarantees:
 * - Auto-launches on first boot when `onboardingCompleted === false`, OR opens with
 *   `allowDismiss={true}` & `onCancel` when re-run from Settings (`UX-021`).
 * - Registers centralized Android `BackHandler` sub-step handler:
 *   - Step 2..4 -> decrements to previous step (`return true`)
 *   - Step 1 first-boot (`!allowDismiss`) -> consumes (`return true`, never exits mid-setup)
 *   - Step 1 re-run (`allowDismiss`) -> calls `onCancel?.()` (`return true`)
 * - Wrapped in `<KeyboardAvoidingView>` with `try/catch/finally` inline error banner on finish.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronLeft, FileText, Sparkles } from 'lucide-react-native';
import { getLocalDateKey, kgToUnit, unitToKg } from '../../domain';
import type { VolumeLandmarkPreset } from '../../domain/fatigue';
import { createProgramFromTemplate, PROGRAM_TEMPLATES } from '../../domain/programs/library';
import type { GymSetup, ProfileGoal, WeightUnit } from '../../domain/types';
import {
  FlywheelStepper,
  MachinedCard,
  RecessedWell,
  TactileButton,
  TactilePressable,
} from '../../kit';
import { tactile } from '../../native/tactile';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import {
  NATIVE_FONT_FAMILY,
  SPACING,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../../theme';

export interface OnboardingScreenProps {
  readonly onComplete: () => void;
  readonly onOpenSmartImport: () => void;
  readonly allowDismiss?: boolean;
  readonly onCancel?: () => void;
}

const WEEKDAY_COLUMNS: readonly { readonly jsKey: string; readonly letter: string }[] = [
  { jsKey: '1', letter: 'M' },
  { jsKey: '2', letter: 'T' },
  { jsKey: '3', letter: 'W' },
  { jsKey: '4', letter: 'T' },
  { jsKey: '5', letter: 'F' },
  { jsKey: '6', letter: 'S' },
  { jsKey: '0', letter: 'S' },
];

const GOAL_CARDS: readonly {
  readonly id: ProfileGoal;
  readonly title: string;
  readonly desc: string;
}[] = [
  { id: 'Hypertrophy', title: 'Build Muscle', desc: 'Balanced volume and steady progression' },
  { id: 'Strength', title: 'Get Stronger', desc: 'Heavier compound sets with longer rest' },
  { id: 'Recomp', title: 'Maintain & Lean Out', desc: 'Hold strength while managing fatigue' },
  { id: 'General', title: 'General Fitness', desc: 'Consistent, sustainable weekly cadence' },
];

const EXPERIENCE_CARDS: readonly {
  readonly id: VolumeLandmarkPreset;
  readonly title: string;
  readonly desc: string;
}[] = [
  {
    id: 'beginner',
    title: 'Starter',
    desc: 'New to structured lifting or returning after time off',
  },
  {
    id: 'intermediate',
    title: 'Balanced',
    desc: 'Training consistently and ready for moderate weekly sets',
  },
  {
    id: 'advanced',
    title: 'High Volume',
    desc: 'Experienced lifter handling higher weekly training loads',
  },
];

const EQUIPMENT_CARDS: readonly {
  readonly id: GymSetup;
  readonly title: string;
  readonly desc: string;
}[] = [
  { id: 'full_gym', title: 'Full Gym', desc: 'Barbells, dumbbells, cables, and machines' },
  { id: 'barbell_db', title: 'Barbell & Dumbbells', desc: 'Rack, bench, barbell, and dumbbells' },
  { id: 'home_db', title: 'Home Dumbbells', desc: 'Dumbbells and bodyweight movements' },
];

export function OnboardingScreen({
  onComplete,
  onOpenSmartImport,
  allowDismiss = false,
  onCancel,
}: OnboardingScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { registerOverlayBackHandler } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const setProfileDisplayName = useActiveSessionStore((s) => s.setProfileDisplayName);
  const setProfileGoal = useActiveSessionStore((s) => s.setProfileGoal);
  const setGymSetup = useActiveSessionStore((s) => s.setGymSetup);
  const setVolumeLandmarkPreset = useActiveSessionStore((s) => s.setVolumeLandmarkPreset);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);
  const setOnboardingCompleted = useActiveSessionStore((s) => s.setOnboardingCompleted);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState<string>(profile?.name ?? '');
  const [unit, setUnit] = useState<WeightUnit>(profile?.unit ?? 'kg');
  const [weightDisplay, setWeightDisplay] = useState<number>(unit === 'lb' ? 160 : 72);
  const [goal, setGoal] = useState<ProfileGoal>('Hypertrophy');
  const [experience, setExperience] = useState<VolumeLandmarkPreset>('intermediate');
  const [equipment, setEquipment] = useState<GymSetup>('full_gym');
  const [templateId, setTemplateId] = useState<string>('prime_hypertrophy_5');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollRef = React.useRef<ScrollView | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  const selectedTemplate = useMemo(
    () => PROGRAM_TEMPLATES.find((t) => t.id === templateId) ?? PROGRAM_TEMPLATES[0]!,
    [templateId]
  );

  const handleToggleUnit = useCallback(
    (nextUnit: WeightUnit) => {
      if (nextUnit === unit) return;
      const kgVal = unitToKg(weightDisplay, unit);
      const converted = Math.round(kgToUnit(kgVal, nextUnit));
      setUnit(nextUnit);
      setWeightDisplay(converted);
      tactile.navTap();
    },
    [unit, weightDisplay]
  );

  const handleFinishSetup = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const cleanName = name.trim() || 'Athlete';
      const todayKey = getLocalDateKey(Date.now());
      const weightKg = unitToKg(weightDisplay, unit);

      await setProfileDisplayName(cleanName);
      await updateProfile({
        name: cleanName,
        unit,
        hasCompletedSetup: true,
      });
      await setProfileGoal(goal);
      await setGymSetup(equipment);
      await setVolumeLandmarkPreset(experience);

      if (Number.isFinite(weightKg) && weightKg >= 30 && weightKg <= 250) {
        await logWeightEntry({ weightKg, dateKey: todayKey });
      }

      const builtProgram = createProgramFromTemplate(
        templateId,
        todayKey,
        profile?.customExercises ?? []
      );
      if (builtProgram) {
        await updateProgram(builtProgram);
      }

      await setOnboardingCompleted(true);
      tactile.setLatch(1.0, false);
      onComplete();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to save your studio setup. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  }, [
    equipment,
    experience,
    goal,
    logWeightEntry,
    name,
    onComplete,
    profile?.customExercises,
    saving,
    setGymSetup,
    setOnboardingCompleted,
    setProfileDisplayName,
    setProfileGoal,
    setVolumeLandmarkPreset,
    templateId,
    unit,
    updateProfile,
    updateProgram,
    weightDisplay,
  ]);

  const handleNext = useCallback(() => {
    tactile.navTap();
    if (step === 1) setStep(2);
    else if (step === 2) setStep(3);
    else if (step === 3) setStep(4);
    else void handleFinishSetup();
  }, [handleFinishSetup, step]);

  const handleBack = useCallback(() => {
    tactile.navTap();
    if (step === 2) setStep(1);
    else if (step === 3) setStep(2);
    else if (step === 4) setStep(3);
  }, [step]);

  // Register centralized Android BackHandler step navigation (`UX-004`, `UX-021`)
  useEffect(() => {
    registerOverlayBackHandler(() => {
      if (step > 1) {
        tactile.navTap();
        setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1));
        return true;
      }
      if (allowDismiss && onCancel) {
        tactile.navTap();
        onCancel();
        return true;
      }
      // First-boot Step 1: consume back press so user never exits mid-setup
      return true;
    });
    return () => registerOverlayBackHandler(null);
  }, [allowDismiss, onCancel, registerOverlayBackHandler, step]);

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      {/* Top Progress Bar */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: Math.max(insets.top + 10, 20),
            backgroundColor: palette.bg,
          },
        ]}
      >
        <View style={styles.topRow}>
          {step > 1 ? (
            <TactilePressable
              onPress={handleBack}
              hitSlop={8}
              pressedScale={0.94}
              accessibilityRole="button"
              accessibilityLabel="Previous step"
              contentStyle={[
                styles.backBtn,
                { backgroundColor: palette.elevated, borderColor: palette.hairline },
              ]}
            >
              <ChevronLeft size={19} color={palette.textPrimary} strokeWidth={2.2} />
            </TactilePressable>
          ) : (
            <Text style={[styles.brandMark, { color: palette.textPrimary }]}>HAKI</Text>
          )}
          <View style={styles.topRightRow}>
            <Text
              style={[styles.stepCounter, TABULAR_NUMS_STYLE, { color: palette.textMuted }]}
            >
              Step {step} of 4
            </Text>
            {allowDismiss && onCancel ? (
              <TactilePressable
                onPress={() => {
                  tactile.navTap();
                  onCancel();
                }}
                hitSlop={8}
                pressedScale={0.96}
                accessibilityRole="button"
                accessibilityLabel="Cancel setup"
                contentStyle={[
                  styles.cancelBtn,
                  { backgroundColor: palette.elevated, borderColor: palette.hairline },
                ]}
              >
                <Text style={[styles.cancelBtnText, { color: palette.textSecondary }]}>
                  Cancel
                </Text>
              </TactilePressable>
            ) : null}
          </View>
        </View>

        <View style={styles.progressTrackRow}>
          {([1, 2, 3, 4] as const).map((idx) => (
            <View
              key={idx}
              style={[
                styles.progressSeg,
                {
                  backgroundColor: idx <= step ? palette.textPrimary : palette.hairline,
                },
              ]}
            />
          ))}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.scroll}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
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

          {/* STEP 1: PROFILE, UNITS & BODYWEIGHT */}
          {step === 1 ? (
            <View style={styles.stepStack}>
              <View style={styles.heroBlock}>
                <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
                  Set up your training studio
                </Text>
                <Text style={[styles.heroSubtitle, { color: palette.textSecondary }]}>
                  Everything starts with smart defaults—adjust anything now or later in Settings.
                </Text>
              </View>

              <MachinedCard radius={18} padding={16}>
                <View style={styles.cardStack}>
                  <View style={styles.fieldBlock}>
                    <Text style={[styles.eyebrow, { color: palette.textMuted }]}>YOUR NAME</Text>
                    <TextInput
                      value={name}
                      onChangeText={setName}
                      placeholder="Athlete"
                      placeholderTextColor={palette.textDisabled}
                      accessibilityLabel="Your name"
                      returnKeyType="done"
                      style={[
                        styles.nameInput,
                        {
                          color: palette.textPrimary,
                          backgroundColor: palette.well,
                          borderColor: palette.hairline,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={[styles.eyebrow, { color: palette.textMuted }]}>WEIGHT UNIT</Text>
                    <View style={styles.unitRow}>
                      {(
                        [
                          { id: 'kg' as const, label: 'Kilograms (kg)' },
                          { id: 'lb' as const, label: 'Pounds (lb)' },
                        ] as const
                      ).map((opt) => {
                        const active = unit === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active, checked: active }}
                            onPress={() => handleToggleUnit(opt.id)}
                            style={[
                              styles.unitBtn,
                              {
                                backgroundColor: active ? palette.textPrimary : palette.well,
                                borderColor: active ? palette.textPrimary : palette.hairline,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.unitBtnText,
                                { color: active ? palette.bg : palette.textPrimary },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={styles.fieldBlock}>
                    <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                      CURRENT BODYWEIGHT
                    </Text>
                    <FlywheelStepper
                      value={weightDisplay}
                      step={unit === 'lb' ? 1 : 0.5}
                      min={unit === 'lb' ? 70 : 35}
                      max={unit === 'lb' ? 450 : 200}
                      unit={unit}
                      decimals={unit === 'lb' ? 0 : 1}
                      onChange={setWeightDisplay}
                    />
                  </View>
                </View>
              </MachinedCard>

              <View style={styles.goalSection}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>PRIMARY GOAL</Text>
                <View style={styles.optionList}>
                  {GOAL_CARDS.map((opt) => {
                    const active = goal === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          setGoal(opt.id);
                          tactile.navTap();
                        }}
                        style={[
                          styles.optionCard,
                          {
                            backgroundColor: active ? palette.copperSoft : palette.elevated,
                            borderColor: active ? palette.copper : palette.border,
                          },
                        ]}
                      >
                        <View style={styles.optionTextCol}>
                          <Text style={[styles.optionTitle, { color: palette.textPrimary }]}>
                            {opt.title}
                          </Text>
                          <Text style={[styles.optionDesc, { color: palette.textMuted }]}>
                            {opt.desc}
                          </Text>
                        </View>
                        {active ? (
                          <Check size={17} color={palette.accentBright} strokeWidth={2.5} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Pressable
                onPress={() => {
                  tactile.navTap();
                  onOpenSmartImport();
                }}
                accessibilityRole="button"
                style={[
                  styles.importJumpCard,
                  { backgroundColor: palette.elevated, borderColor: palette.border },
                ]}
              >
                <FileText size={16} color={palette.copperText} strokeWidth={2} />
                <Text style={[styles.importJumpText, { color: palette.textPrimary }]}>
                  Already have workout notes or Strong/Hevy CSV? Import now
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* STEP 2: EXPERIENCE & EQUIPMENT */}
          {step === 2 ? (
            <View style={styles.stepStack}>
              <View style={styles.heroBlock}>
                <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
                  Experience & equipment
                </Text>
                <Text style={[styles.heroSubtitle, { color: palette.textSecondary }]}>
                  Tailors your weekly volume targets and 1-tap exercise swaps.
                </Text>
              </View>

              <View style={styles.goalSection}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>TRAINING LEVEL</Text>
                <View style={styles.optionList}>
                  {EXPERIENCE_CARDS.map((opt) => {
                    const active = experience === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          setExperience(opt.id);
                          tactile.navTap();
                        }}
                        style={[
                          styles.optionCard,
                          {
                            backgroundColor: active ? palette.copperSoft : palette.elevated,
                            borderColor: active ? palette.copper : palette.border,
                          },
                        ]}
                      >
                        <View style={styles.optionTextCol}>
                          <Text style={[styles.optionTitle, { color: palette.textPrimary }]}>
                            {opt.title}
                          </Text>
                          <Text style={[styles.optionDesc, { color: palette.textMuted }]}>
                            {opt.desc}
                          </Text>
                        </View>
                        {active ? (
                          <Check size={17} color={palette.accentBright} strokeWidth={2.5} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.goalSection}>
                <Text style={[styles.eyebrow, { color: palette.textMuted }]}>GYM EQUIPMENT</Text>
                <View style={styles.optionList}>
                  {EQUIPMENT_CARDS.map((opt) => {
                    const active = equipment === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          setEquipment(opt.id);
                          tactile.navTap();
                        }}
                        style={[
                          styles.optionCard,
                          {
                            backgroundColor: active ? palette.copperSoft : palette.elevated,
                            borderColor: active ? palette.copper : palette.border,
                          },
                        ]}
                      >
                        <View style={styles.optionTextCol}>
                          <Text style={[styles.optionTitle, { color: palette.textPrimary }]}>
                            {opt.title}
                          </Text>
                          <Text style={[styles.optionDesc, { color: palette.textMuted }]}>
                            {opt.desc}
                          </Text>
                        </View>
                        {active ? (
                          <Check size={17} color={palette.accentBright} strokeWidth={2.5} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}

          {/* STEP 3: CHOOSE YOUR SPLIT WITH ACCURATE M T W T F S S DOTS */}
          {step === 3 ? (
            <View style={styles.stepStack}>
              <View style={styles.heroBlock}>
                <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
                  Pick your weekly split
                </Text>
                <Text style={[styles.heroSubtitle, { color: palette.textSecondary }]}>
                  You can customize exercises, reorder days, or switch splits anytime.
                </Text>
              </View>

              <View style={styles.optionList}>
                {PROGRAM_TEMPLATES.map((tpl) => {
                  const active = templateId === tpl.id;
                  return (
                    <Pressable
                      key={tpl.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active, checked: active }}
                      onPress={() => {
                        setTemplateId(tpl.id);
                        tactile.navTap();
                      }}
                      style={[
                        styles.splitCard,
                        {
                          backgroundColor: active ? palette.copperSoft : palette.elevated,
                          borderColor: active ? palette.copper : palette.border,
                        },
                      ]}
                    >
                      <View style={styles.splitTopRow}>
                        <View style={styles.splitTitleCol}>
                          <Text style={[styles.splitTitle, { color: palette.textPrimary }]}>
                            {tpl.name}
                          </Text>
                          <Text style={[styles.splitMeta, { color: palette.textMuted }]}>
                            {tpl.daysPerWeek} workout days · {7 - tpl.daysPerWeek} rest days
                          </Text>
                        </View>
                        {active ? (
                          <Check size={18} color={palette.accentBright} strokeWidth={2.5} />
                        ) : null}
                      </View>

                      <Text style={[styles.splitSummary, { color: palette.textSecondary }]}>
                        {tpl.summary}
                      </Text>

                      <View style={styles.weekDotsRow}>
                        {WEEKDAY_COLUMNS.map((col, idx) => {
                          const slot = tpl.weekSchedule[col.jsKey];
                          const isTrain = Boolean(slot && !slot.rest && slot.dayId);
                          return (
                            <View key={`${tpl.id}-${idx}`} style={styles.weekDotCell}>
                              <Text style={[styles.weekDotLetter, { color: palette.textMuted }]}>
                                {col.letter}
                              </Text>
                              <View
                                style={[
                                  styles.weekDotPip,
                                  {
                                    backgroundColor: isTrain
                                      ? palette.accent
                                      : palette.borderStrong,
                                    opacity: isTrain ? 1 : 0.35,
                                  },
                                ]}
                              />
                            </View>
                          );
                        })}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* STEP 4: SUMMARY & LAUNCH */}
          {step === 4 ? (
            <View style={styles.stepStack}>
              <View style={styles.heroBlock}>
                <View
                  style={[
                    styles.readyBadge,
                    { backgroundColor: palette.accentSoft, borderColor: palette.accent },
                  ]}
                >
                  <Sparkles size={20} color={palette.accentBright} strokeWidth={2} />
                </View>
                <Text style={[styles.heroTitle, { color: palette.textPrimary }]}>
                  Your plan is ready
                </Text>
                <Text style={[styles.heroSubtitle, { color: palette.textSecondary }]}>
                  Review your starting setup below and head straight to today’s session.
                </Text>
              </View>

              <MachinedCard radius={20} padding={18}>
                <View style={styles.summaryList}>
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryKey, { color: palette.textMuted }]}>Athlete</Text>
                    <Text style={[styles.summaryVal, { color: palette.textPrimary }]}>
                      {name.trim() || 'Athlete'}
                    </Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryKey, { color: palette.textMuted }]}>
                      Starting Bodyweight
                    </Text>
                    <Text
                      style={[
                        styles.summaryVal,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {weightDisplay} {unit}
                    </Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryKey, { color: palette.textMuted }]}>Goal</Text>
                    <Text style={[styles.summaryVal, { color: palette.textPrimary }]}>{goal}</Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryKey, { color: palette.textMuted }]}>
                      Equipment
                    </Text>
                    <Text style={[styles.summaryVal, { color: palette.textPrimary }]}>
                      {EQUIPMENT_CARDS.find((e) => e.id === equipment)?.title ?? 'Full Gym'}
                    </Text>
                  </View>
                  <View style={[styles.summarySep, { backgroundColor: palette.hairline }]} />
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryKey, { color: palette.textMuted }]}>
                      Active Split
                    </Text>
                    <Text style={[styles.summaryVal, { color: palette.accentBright }]}>
                      {selectedTemplate.name}
                    </Text>
                  </View>
                </View>

                <View style={styles.readyDotsWrap}>
                  <RecessedWell radius={12} padding={10}>
                    <View style={styles.weekDotsRow}>
                      {WEEKDAY_COLUMNS.map((col, idx) => {
                        const slot = selectedTemplate.weekSchedule[col.jsKey];
                        const isTrain = Boolean(slot && !slot.rest && slot.dayId);
                        return (
                          <View key={`ready-${idx}`} style={styles.weekDotCell}>
                            <Text style={[styles.weekDotLetter, { color: palette.textMuted }]}>
                              {col.letter}
                            </Text>
                            <View
                              style={[
                                styles.weekDotPip,
                                {
                                  backgroundColor: isTrain
                                    ? palette.accent
                                    : palette.borderStrong,
                                  opacity: isTrain ? 1 : 0.35,
                                },
                              ]}
                            />
                          </View>
                        );
                      })}
                    </View>
                  </RecessedWell>
                </View>
              </MachinedCard>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Sticky Opaque Footer — Single Tier-1 CTA */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: palette.elevated,
            borderTopColor: palette.hairline,
            paddingBottom: Math.max(insets.bottom + 12, 18),
          },
        ]}
      >
        <TactileButton
          label={
            step < 4 ? 'Continue' : saving ? 'Building Your Studio…' : 'Start Training'
          }
          variant="primary"
          size="lg"
          fullWidth
          disabled={saving}
          onPress={handleNext}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: 12,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  cancelBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  brandMark: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 20,
    letterSpacing: 1.8,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCounter: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
  },
  progressTrackRow: {
    flexDirection: 'row',
    gap: 6,
  },
  progressSeg: {
    flex: 1,
    height: 4,
    borderRadius: 999,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 8,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  stepStack: {
    gap: 18,
  },
  heroBlock: {
    gap: 6,
  },
  readyBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 26,
    lineHeight: 32,
  },
  heroSubtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  cardStack: {
    gap: 16,
  },
  fieldBlock: {
    gap: 7,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  nameInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
  },
  unitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  unitBtn: {
    flexGrow: 1,
    minWidth: 120,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  unitBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  goalSection: {
    gap: 10,
  },
  optionList: {
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  optionTextCol: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  optionDesc: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  importJumpCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  importJumpText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  splitCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  splitTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  splitTitleCol: {
    flex: 1,
    gap: 2,
  },
  splitTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 17,
  },
  splitMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  splitSummary: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  weekDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  weekDotCell: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  weekDotLetter: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
  },
  weekDotPip: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  summaryList: {
    gap: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryKey: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  summaryVal: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  summarySep: {
    height: 1,
  },
  readyDotsWrap: {
    marginTop: 14,
  },
  stickyFooter: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
