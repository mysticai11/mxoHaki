import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  Dumbbell,
  Monitor,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import { planVaultRestore } from '../../domain/backup/importer';
import type { VolumeLandmarkPreset } from '../../domain/fatigue';
import { kgToUnit, unitToKg } from '../../domain/formatters';
import {
  createProgramFromPreset,
  getLocalDateKey,
  SPLIT_PRESETS,
  type SplitPresetId,
} from '../../domain/program';
import type { ImportMode } from '../../domain/textImport';
import type { GymSetup, ProfileGoal, WeightGoal } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  DUR,
  emitImpulse,
  FlywheelStepper,
  haptic,
  IMPULSE,
  parseSanitizedNumber,
  prefersReducedMotion,
  ScrubbableRail,
  SPRING,
  TactilePress,
  TINT,
} from '../motion';

interface OnboardingViewProps {
  readonly onComplete: () => void;
  readonly onOpenImport: (mode?: ImportMode) => void;
}

const UNIT_OPTIONS = [
  { id: 'kg', label: 'Kilograms (KG)' },
  { id: 'lb', label: 'Pounds (LB)' },
] as const;

const GOAL_DIRECTION_OPTIONS = [
  { id: 'maintain', label: 'Maintain' },
  { id: 'gain', label: 'Build Muscle' },
  { id: 'lose', label: 'Lean Out' },
] as const;

const EXPERIENCE_OPTIONS: readonly {
  readonly id: VolumeLandmarkPreset;
  readonly label: string;
  readonly setsHint: string;
  readonly detail: string;
}[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    setsHint: '8–10 sets per week',
    detail: 'Learning form and building a steady habit',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    setsHint: '12–16 sets per week',
    detail: 'Training regularly and tracking progressive overload',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    setsHint: '16–20 sets per week',
    detail: 'High weekly volume and specialized recovery',
  },
];

const FOCUS_OPTIONS: readonly { readonly id: ProfileGoal; readonly label: string }[] = [
  { id: 'Hypertrophy', label: 'Build Muscle' },
  { id: 'Strength', label: 'Strength' },
  { id: 'General', label: 'Balanced' },
];

const GYM_OPTIONS: readonly {
  readonly id: GymSetup;
  readonly label: string;
  readonly detail: string;
}[] = [
  { id: 'full_gym', label: 'Full Gym', detail: 'Machines, cables, barbells, dumbbells' },
  { id: 'barbell_db', label: 'Barbell & Dumbbells', detail: 'Rack, bench, free weights' },
  { id: 'home_db', label: 'Home Dumbbells', detail: 'Dumbbells & bodyweight' },
];

// weekSchedule keys use JS weekday indices: '0' (Sun) .. '6' (Sat). Ordered Mon -> Sun.
const DAY_KEYS = ['1', '2', '3', '4', '5', '6', '0'] as const;
const DAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

const BUILD_MILESTONES = [
  'Building weekly schedule',
  'Setting recovery targets',
  'Saving your plan on this device',
] as const;

export function OnboardingView({ onComplete, onOpenImport }: OnboardingViewProps) {
  const { mode, preference, palette, setPreference } = useTheme();
  const reduced = prefersReducedMotion();

  const unit = usePreferencesStore((s) => s.unit);
  const setUnitLocal = usePreferencesStore((s) => s.setUnit);
  const setOnboardingLocal = usePreferencesStore((s) => s.setOnboardingCompleted);
  const setVolumePresetLocal = usePreferencesStore((s) => s.setVolumeLandmarkPreset);
  const setProfileGoalLocal = usePreferencesStore((s) => s.setProfileGoal);
  const setGymSetupLocal = usePreferencesStore((s) => s.setGymSetup);

  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const hydrate = useActiveSessionStore((s) => s.hydrate);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const updateProgram = useActiveSessionStore((s) => s.updateProgram);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);
  const setVolumePresetPersisted = useActiveSessionStore((s) => s.setVolumeLandmarkPreset);
  const setProfileGoalPersisted = useActiveSessionStore((s) => s.setProfileGoal);
  const setGymSetupPersisted = useActiveSessionStore((s) => s.setGymSetup);
  const setOnboardingPersisted = useActiveSessionStore((s) => s.setOnboardingCompleted);

  // Zero-friction pre-selected defaults on every step (Micro-Tuning #2)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [bodyweightVal, setBodyweightVal] = useState<number>(() =>
    unit === 'lb' ? 160.0 : 72.0
  );
  const [goalDirection, setGoalDirection] = useState<'maintain' | 'gain' | 'lose'>('maintain');
  const [experience, setExperience] = useState<VolumeLandmarkPreset>('intermediate');
  const [trainingFocus, setTrainingFocus] = useState<ProfileGoal>('General');
  const [gymSetup, setGymSetup] = useState<GymSetup>('full_gym');
  const [selectedPreset, setSelectedPreset] = useState<SplitPresetId>('prime_hypertrophy_5d');
  const [milestoneIdx, setMilestoneIdx] = useState(0);
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const sealRef = useRef<HTMLDivElement | null>(null);
  const preparingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const handleSelectUnit = (nextUnit: 'kg' | 'lb') => {
    if (nextUnit === unit) return;
    const currentKg = unitToKg(bodyweightVal, unit);
    const converted = Math.round(kgToUnit(currentKg, nextUnit) * 10) / 10;
    setBodyweightVal(converted);
    setUnitLocal(nextUnit);
    void updateProfile({ unit: nextUnit });
  };

  // Live 7-day schedule preview for the selected split
  const previewProgram = useMemo(
    () => createProgramFromPreset(selectedPreset),
    [selectedPreset]
  );

  const previewSummary = useMemo(() => {
    const trainingDays = DAY_KEYS.filter((k) => {
      const slot = previewProgram.weekSchedule[k];
      return Boolean(slot && !slot.rest && slot.dayId);
    }).length;
    const totalSets = previewProgram.days.reduce(
      (sum, d) => sum + d.lifts.reduce((ls, l) => ls + l.sets, 0),
      0
    );
    return { trainingDays, totalSets, dayCount: previewProgram.days.length };
  }, [previewProgram]);

  const handlePreparePlan = async () => {
    if (preparingRef.current) return;
    preparingRef.current = true;
    setStep(4);
    setMilestoneIdx(0);
    const startedAt = performance.now();

    const program = createProgramFromPreset(selectedPreset);
    const bwKg = unitToKg(bodyweightVal, unit);
    const weightGoal: WeightGoal = {
      targetWeightKg:
        goalDirection === 'gain'
          ? Math.round((bwKg + 4) * 10) / 10
          : goalDirection === 'lose'
            ? Math.round(Math.max(40, bwKg - 4) * 10) / 10
            : Math.round(bwKg * 10) / 10,
      direction: goalDirection,
    };

    // Persist real user baseline + training preferences + gym setup + program
    setVolumePresetLocal(experience);
    setProfileGoalLocal(trainingFocus);
    setGymSetupLocal(gymSetup);
    await Promise.all([
      updateProgram(program),
      updateProfile({ unit, weightGoal }),
      setVolumePresetPersisted(experience),
      setProfileGoalPersisted(trainingFocus),
      setGymSetupPersisted(gymSetup),
    ]);
    if (Number.isFinite(bwKg) && bwKg >= 25 && bwKg <= 300) {
      await logWeightEntry({
        weightKg: bwKg,
        dateKey: getLocalDateKey(),
        note: 'Starting weight',
      });
    }

    if (!mountedRef.current) return;
    const elapsed = performance.now() - startedAt;
    const floorMs = reduced ? 120 : Math.max(920, DUR.onboardingFloor);
    const remaining = Math.max(0, floorMs - elapsed);

    timersRef.current.push(
      window.setTimeout(() => {
        if (mountedRef.current) setMilestoneIdx(1);
      }, Math.round(remaining * 0.28)),
      window.setTimeout(() => {
        if (mountedRef.current) setMilestoneIdx(2);
      }, Math.round(remaining * 0.64)),
      window.setTimeout(async () => {
        if (!mountedRef.current) return;
        setMilestoneIdx(3);
        haptic.success();
        const rect = sealRef.current?.getBoundingClientRect();
        const cx = rect ? rect.left + rect.width * 0.5 : window.innerWidth * 0.5;
        const cy = rect ? rect.top + rect.height * 0.5 : window.innerHeight * 0.42;
        emitImpulse(cx, cy, 0.85, IMPULSE.WAVEFRONT, TINT.POSITIVE);

        setOnboardingLocal(true);
        await setOnboardingPersisted(true);
        if (!mountedRef.current) return;
        timersRef.current.push(
          window.setTimeout(() => {
            if (mountedRef.current) onComplete();
          }, reduced ? 40 : 480),
        );
      }, remaining),
    );
  };

  const handleLoadSampleVault = async () => {
    if (loadingSample || preparingRef.current) return;
    setLoadingSample(true);
    setSampleError(null);
    try {
      const repo = getRepository();
      if (!repo) throw new Error('Could not open local storage.');
      const resp = await fetch('/fixtures/sample-vault.json');
      if (!resp.ok) throw new Error('Sample workouts could not be loaded.');
      const bundle = (await resp.json()) as Record<string, unknown>;
      const currentBundle = await repo.exportVaultBundle();
      const plan = planVaultRestore(currentBundle, bundle, 'replace');
      await repo.commitRestore(plan);
      await hydrate({ forcePreferences: true });
      setOnboardingLocal(true);
      await setOnboardingPersisted(true);
      haptic.success();
      if (mountedRef.current) onComplete();
    } catch (err) {
      if (mountedRef.current) {
        setSampleError(err instanceof Error ? err.message : 'Could not load sample workouts.');
      }
    } finally {
      if (mountedRef.current) setLoadingSample(false);
    }
  };

  useEffect(() => {
    setSampleError(null);
  }, [step]);

  return (
    <div
      className="min-h-dvh flex flex-col justify-center px-5 py-6"
      style={{
        paddingTop: 'max(18px, env(safe-area-inset-top))',
        paddingBottom: 'max(18px, env(safe-area-inset-bottom))',
      }}
    >
      <div
        className="w-full rounded-[24px] border p-5"
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.hairlineStrong,
          boxShadow:
            mode === 'dark'
              ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 24px 60px rgba(0,0,0,0.52)'
              : '0 14px 40px rgba(20,21,24,0.1)',
        }}
      >
        {/* Top Wordmark + 4-Step Progress Bar */}
        <div className="space-y-2.5 mb-5">
          <div className="flex items-center justify-between">
            <span
              className="font-display text-[24px] font-medium tracking-tight"
              style={{ color: palette.inkPrimary }}
            >
              HAKI
            </span>
            <span className="font-mono-num text-[11.5px]" style={{ color: palette.inkTertiary }}>
              Step {step} of 4
            </span>
          </div>

          <div
            className="h-1.5 w-full rounded-full overflow-hidden"
            style={{ backgroundColor: palette.well }}
          >
            <motion.div
              animate={{ width: `${(step / 4) * 100}%` }}
              transition={SPRING.settle}
              className="h-full rounded-full"
              style={{ backgroundColor: palette.inkPrimary }}
            />
          </div>
        </div>

        {/* STEP 1: LOOK & BASELINE */}
        {step === 1 && (
          <motion.div
            key="step-1"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-4"
          >
              <div>
                <h1
                  className="font-display text-[27px] font-medium leading-[1.12] tracking-tight"
                  style={{ color: palette.inkPrimary }}
                >
                  Set up your training studio.
                </h1>
                <p className="text-[13.5px] mt-1.5 leading-relaxed" style={{ color: palette.inkSecondary }}>
                  Everything is pre-configured so you can jump straight in, or tune it to your exact baseline.
                </p>
              </div>

              {/* Canonical 3-Way Theme Selector: System · Daylight Paper · Dark Carbon */}
              <div className="space-y-2">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Appearance
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <TactilePress
                    surfaceVariant="card"
                    showSpecularRim
                    switchAudio
                    tiltMax={1.6}
                    scrollSafe={false}
                    onPress={(origin) => setPreference('system', origin)}
                    className="min-w-0 rounded-[12px] p-2.5 text-left border transition-colors"
                    style={{
                      backgroundColor: palette.surfaceElevated,
                      borderColor:
                        preference === 'system' ? palette.inkPrimary : palette.hairlineStrong,
                      boxShadow:
                        preference === 'system' ? `0 0 0 1px ${palette.inkPrimary}` : 'none',
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Monitor
                        className="w-4 h-4 shrink-0"
                        style={{ color: palette.inkPrimary }}
                        strokeWidth={1.85}
                      />
                      <span
                        className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          borderColor:
                            preference === 'system' ? palette.inkPrimary : palette.hairlineStrong,
                          backgroundColor:
                            preference === 'system' ? palette.inkPrimary : 'transparent',
                        }}
                      >
                        {preference === 'system' && (
                          <Check
                            className="w-2.5 h-2.5"
                            style={{ color: palette.ground }}
                            strokeWidth={2.8}
                          />
                        )}
                      </span>
                    </div>
                    <div
                      className="text-[12px] font-semibold leading-tight break-words"
                      style={{ color: palette.inkPrimary }}
                    >
                      System
                    </div>
                    <div
                      className="text-[10.5px] mt-0.5 leading-tight break-words"
                      style={{ color: palette.inkTertiary }}
                    >
                      Auto match
                    </div>
                  </TactilePress>

                  <TactilePress
                    surfaceVariant="card"
                    showSpecularRim
                    switchAudio
                    tiltMax={1.6}
                    scrollSafe={false}
                    onPress={(origin) => setPreference('light', origin)}
                    className="min-w-0 rounded-[12px] p-2.5 text-left border transition-colors"
                    style={{
                      backgroundColor: '#FAF8F4',
                      borderColor: preference === 'light' ? '#141518' : 'rgba(20,21,24,0.18)',
                      boxShadow: preference === 'light' ? '0 0 0 1px #141518' : 'none',
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Sun className="w-4 h-4 text-[#141518] shrink-0" strokeWidth={1.85} />
                      <span
                        className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          borderColor: preference === 'light' ? '#141518' : 'rgba(20,21,24,0.25)',
                          backgroundColor: preference === 'light' ? '#141518' : 'transparent',
                        }}
                      >
                        {preference === 'light' && (
                          <Check className="w-2.5 h-2.5 text-[#FAF8F4]" strokeWidth={2.8} />
                        )}
                      </span>
                    </div>
                    <div className="text-[12px] font-semibold leading-tight break-words text-[#141518]">
                      Daylight Paper
                    </div>
                    <div className="text-[10.5px] text-[#5C5952] mt-0.5 leading-tight break-words">
                      Warm ink
                    </div>
                  </TactilePress>

                  <TactilePress
                    surfaceVariant="card"
                    showSpecularRim
                    switchAudio
                    tiltMax={1.6}
                    scrollSafe={false}
                    onPress={(origin) => setPreference('dark', origin)}
                    className="min-w-0 rounded-[12px] p-2.5 text-left border transition-colors"
                    style={{
                      backgroundColor: '#151619',
                      borderColor: preference === 'dark' ? '#F3F1EA' : 'rgba(243,241,234,0.16)',
                      boxShadow: preference === 'dark' ? '0 0 0 1px #F3F1EA' : 'none',
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Moon className="w-4 h-4 text-[#F3F1EA] shrink-0" strokeWidth={1.85} />
                      <span
                        className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          borderColor: preference === 'dark' ? '#F3F1EA' : 'rgba(243,241,234,0.25)',
                          backgroundColor: preference === 'dark' ? '#F3F1EA' : 'transparent',
                        }}
                      >
                        {preference === 'dark' && (
                          <Check className="w-2.5 h-2.5 text-[#0E0F11]" strokeWidth={2.8} />
                        )}
                      </span>
                    </div>
                    <div className="text-[12px] font-semibold leading-tight break-words text-[#F3F1EA]">
                      Dark Carbon
                    </div>
                    <div className="text-[10.5px] text-[#9A9891] mt-0.5 leading-tight break-words">
                      Matte dark
                    </div>
                  </TactilePress>
                </div>
              </div>

              {/* Weight Unit */}
              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Weight Unit
                </p>
                <ScrubbableRail
                  ariaLabel="Weight unit"
                  size="sm"
                  outerRadius={13}
                  padding={3}
                  options={UNIT_OPTIONS}
                  value={unit}
                  onChange={handleSelectUnit}
                />
              </div>

              {/* Starting Bodyweight Dial */}
              <FlywheelStepper
                label="Starting Bodyweight"
                displayValue={bodyweightVal.toFixed(1)}
                unitLabel={unit}
                numericValueForInput={bodyweightVal}
                subtitle={unit === 'kg' ? '±0.5 kg' : '±1.0 lb'}
                onStep={(dir) => {
                  const inc = unit === 'kg' ? 0.5 : 1.0;
                  const minBw = unit === 'lb' ? 55 : 25;
                  const maxBw = unit === 'lb' ? 660 : 300;
                  setBodyweightVal((prev) =>
                    Math.max(minBw, Math.min(maxBw, Math.round((prev + dir * inc) * 10) / 10))
                  );
                }}
                onDirectInput={(raw) => {
                  const minBw = unit === 'lb' ? 55 : 25;
                  const maxBw = unit === 'lb' ? 660 : 300;
                  const num = parseSanitizedNumber(raw, { min: minBw, max: maxBw, decimals: 1 });
                  if (num !== null) {
                    setBodyweightVal(num);
                  }
                }}
              />

              {/* Weight Direction */}
              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Bodyweight Goal
                </p>
                <ScrubbableRail
                  ariaLabel="Bodyweight goal"
                  size="sm"
                  outerRadius={13}
                  padding={3}
                  options={GOAL_DIRECTION_OPTIONS}
                  value={goalDirection}
                  onChange={setGoalDirection}
                />
              </div>

              {/* Primary CTA + Quiet Sample/Import */}
              <div className="space-y-2 pt-1">
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  switchAudio
                  hapticFeedback="light"
                  onPress={() => setStep(2)}
                  className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
                  style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                >
                  <span>Continue</span>
                  <ArrowRight className="w-4 h-4" />
                </TactilePress>

                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 pt-0.5">
                  <button
                    type="button"
                    disabled={loadingSample}
                    onClick={() => void handleLoadSampleVault()}
                    className="min-h-[40px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer hover:underline disabled:opacity-50"
                    style={{ color: palette.inkSecondary }}
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>{loadingSample ? 'Loading sample…' : 'Load Sample Workouts'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      onOpenImport('baseline');
                    }}
                    className="min-h-[40px] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer hover:underline"
                    style={{ color: palette.inkTertiary }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Notes / CSV</span>
                  </button>
                </div>
                {sampleError && (
                  <p className="text-[12px] text-center" style={{ color: palette.danger }}>
                    {sampleError}
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {/* STEP 2: TRAINING PROFILE */}
          {step === 2 && (
            <motion.div
              key="step-2"
              initial={reduced ? false : { opacity: 0.01 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              className="space-y-4"
            >
              <div>
                <h1
                  className="font-display text-[26px] font-medium leading-[1.14] tracking-tight"
                  style={{ color: palette.inkPrimary }}
                >
                  Your training profile.
                </h1>
                <p className="text-[13.5px] mt-1 leading-relaxed" style={{ color: palette.inkSecondary }}>
                  Sets your weekly muscle targets and recovery curve automatically.
                </p>
              </div>

              {/* Experience Level */}
              <div className="space-y-2">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Experience Level
                </p>
                <div className="space-y-2">
                  {EXPERIENCE_OPTIONS.map((opt) => {
                    const active = experience === opt.id;
                    return (
                      <TactilePress
                        key={opt.id}
                        hapticFeedback="tick"
                        onPress={() => setExperience(opt.id)}
                        className="w-full text-left rounded-[12px] px-3.5 py-3 border flex items-center justify-between gap-3"
                        style={{
                          backgroundColor: active ? palette.surfaceElevated : palette.well,
                          borderColor: active ? palette.inkPrimary : palette.wellBorder,
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="text-[14px] font-semibold"
                              style={{ color: palette.inkPrimary }}
                            >
                              {opt.label}
                            </span>
                            <span
                              className="font-mono-num text-[11px]"
                              style={{ color: palette.inkTertiary }}
                            >
                              · {opt.setsHint}
                            </span>
                          </div>
                          <p className="text-[12px] mt-0.5" style={{ color: palette.inkSecondary }}>
                            {opt.detail}
                          </p>
                        </div>
                        <span
                          className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
                          style={{
                            borderColor: active ? palette.inkPrimary : palette.hairlineStrong,
                            backgroundColor: active ? palette.inkPrimary : 'transparent',
                          }}
                        >
                          {active && (
                            <Check
                              className="w-3 h-3"
                              style={{ color: palette.ctaInk }}
                              strokeWidth={2.8}
                            />
                          )}
                        </span>
                      </TactilePress>
                    );
                  })}
                </div>
              </div>

              {/* Primary Focus */}
              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Primary Focus
                </p>
                <ScrubbableRail
                  ariaLabel="Primary training focus"
                  size="sm"
                  outerRadius={13}
                  padding={3}
                  options={FOCUS_OPTIONS}
                  value={trainingFocus}
                  onChange={setTrainingFocus}
                />
              </div>

              {/* Gym Setup */}
              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Gym Setup
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {GYM_OPTIONS.map((g) => {
                    const active = gymSetup === g.id;
                    return (
                      <TactilePress
                        key={g.id}
                        hapticFeedback="tick"
                        onPress={() => setGymSetup(g.id)}
                        className="min-w-0 rounded-[12px] px-2.5 py-2.5 border text-left"
                        style={{
                          backgroundColor: active ? palette.surfaceElevated : palette.well,
                          borderColor: active ? palette.inkPrimary : palette.wellBorder,
                        }}
                      >
                        <Dumbbell
                          className="w-3.5 h-3.5 mb-1.5 shrink-0"
                          style={{ color: active ? palette.inkPrimary : palette.inkTertiary }}
                          strokeWidth={1.85}
                        />
                        <div
                          className="text-[11.5px] font-semibold leading-tight break-words line-clamp-2"
                          style={{ color: palette.inkPrimary }}
                        >
                          {g.label}
                        </div>
                      </TactilePress>
                    );
                  })}
                </div>
              </div>

              {/* Action Row */}
              <div className="flex items-center gap-2.5 pt-1">
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => setStep(1)}
                  className="h-[52px] px-4 rounded-full border text-[14px] font-medium flex items-center gap-1.5 shrink-0"
                  style={{
                    borderColor: palette.hairlineStrong,
                    color: palette.inkPrimary,
                    backgroundColor: 'transparent',
                  }}
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </TactilePress>
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  switchAudio
                  hapticFeedback="light"
                  onPress={() => setStep(3)}
                  className="flex-1 h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
                  style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                >
                  <span>Choose Split</span>
                  <ArrowRight className="w-4 h-4" />
                </TactilePress>
              </div>
            </motion.div>
          )}

          {/* STEP 3: WEEKLY SPLIT & LIVE 7-DAY PREVIEW */}
          {step === 3 && (
            <motion.div
              key="step-3"
              initial={reduced ? false : { opacity: 0.01 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              className="space-y-3.5"
            >
              <div>
                <h1
                  className="font-display text-[26px] font-medium leading-[1.14] tracking-tight"
                  style={{ color: palette.inkPrimary }}
                >
                  Pick your weekly split.
                </h1>
                <p className="text-[13px] mt-1 leading-relaxed" style={{ color: palette.inkSecondary }}>
                  You can swap any exercise or edit days anytime inside Programs.
                </p>
              </div>

              {/* Live 7-Day Schedule Preview Strip */}
              <div
                className="rounded-[12px] border px-3.5 py-3 space-y-2"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11.5px]">
                  <span className="font-semibold" style={{ color: palette.inkPrimary }}>
                    Live Week Preview
                  </span>
                  <span className="font-mono-num" style={{ color: palette.inkTertiary }}>
                    {previewSummary.trainingDays} lift days · {previewSummary.totalSets} sets per week
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {DAY_KEYS.map((dayKey, i) => {
                    const slot = previewProgram.weekSchedule[dayKey];
                    const activeDay = Boolean(slot && !slot.rest && slot.dayId);
                    return (
                      <div
                        key={dayKey}
                        className="rounded-[10px] py-1.5 text-center border"
                        style={{
                          backgroundColor: activeDay ? palette.surfaceElevated : 'transparent',
                          borderColor: activeDay ? palette.hairlineStrong : palette.hairline,
                        }}
                      >
                        <div
                          className="font-mono-num text-[10.5px] font-bold"
                          style={{ color: activeDay ? palette.inkPrimary : palette.inkMuted }}
                        >
                          {DAY_SHORT[i]}
                        </div>
                        <div
                          className="w-1.5 h-1.5 rounded-full mx-auto mt-1"
                          style={{
                            backgroundColor: activeDay ? palette.sage : palette.hairlineStrong,
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Split Cards — Consistent Right-Aligned Radio Indicators on ALL cards (Audit Point 13) */}
              <div className="relative">
                <div className="max-h-[38dvh] overflow-y-auto space-y-2 pr-0.5 pb-6">
                  {SPLIT_PRESETS.map((preset) => {
                    const active = selectedPreset === preset.id;
                    return (
                      <TactilePress
                        key={preset.id}
                        surfaceVariant="card"
                        showSpecularRim
                        switchAudio
                        tiltMax={0}
                        scrollSafe
                        hapticFeedback="tick"
                        onPress={() => setSelectedPreset(preset.id)}
                        className="w-full text-left rounded-[12px] px-3.5 py-3 border flex items-center justify-between gap-3"
                        style={{
                          backgroundColor: active ? palette.surfaceElevated : palette.well,
                          borderColor: active ? palette.inkPrimary : palette.wellBorder,
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className="text-[14px] font-semibold leading-snug"
                              style={{ color: palette.inkPrimary }}
                            >
                              {preset.name}
                            </span>
                            <span
                              className="font-mono-num text-[11px]"
                              style={{ color: palette.inkTertiary }}
                            >
                              · {preset.frequencyLabel}
                            </span>
                          </div>
                          <p
                            className="text-[12px] mt-0.5 leading-snug"
                            style={{ color: palette.inkSecondary }}
                          >
                            {preset.tagline}
                          </p>
                        </div>

                        <span
                          className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
                          style={{
                            borderColor: active ? palette.inkPrimary : palette.hairlineStrong,
                            backgroundColor: active ? palette.inkPrimary : 'transparent',
                          }}
                        >
                          {active && (
                            <Check
                              className="w-3 h-3"
                              style={{ color: palette.ctaInk }}
                              strokeWidth={2.8}
                            />
                          )}
                        </span>
                      </TactilePress>
                    );
                  })}
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-7"
                  style={{
                    background: `linear-gradient(180deg, transparent 0%, ${palette.surface} 100%)`,
                  }}
                />
              </div>

              {/* Step 3 CTA labeled "Prepare My Plan" (Audit Point 04 — never "Finish" before Step 4) */}
              <div className="flex items-center gap-2.5 pt-0.5">
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => setStep(2)}
                  className="h-[52px] px-4 rounded-full border text-[14px] font-medium flex items-center gap-1.5 shrink-0"
                  style={{
                    borderColor: palette.hairlineStrong,
                    color: palette.inkPrimary,
                    backgroundColor: 'transparent',
                  }}
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </TactilePress>
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  switchAudio
                  sakugaCommit
                  hapticFeedback="light"
                  onPress={() => void handlePreparePlan()}
                  className="flex-1 h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
                  style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                >
                  <span>Prepare My Plan</span>
                  <ArrowRight className="w-4 h-4" />
                </TactilePress>
              </div>
            </motion.div>
          )}

          {/* STEP 4: PLAN BUILD CHRONOMETER */}
          {step === 4 && (
            <motion.div
              key="step-4"
              initial={reduced ? false : { opacity: 0.01 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              className="py-5 text-center space-y-6"
            >
              <div
                ref={sealRef}
                className="relative w-28 h-28 mx-auto flex items-center justify-center"
              >
                <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke={palette.wellBorder}
                    strokeWidth="4.5"
                  />
                  <motion.circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke={palette.sage}
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={264}
                    initial={{ strokeDashoffset: 264 }}
                    animate={{ strokeDashoffset: 264 - (milestoneIdx / 3) * 264 }}
                    transition={reduced ? { duration: 0.1 } : SPRING.chronometer}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  {milestoneIdx >= 3 ? (
                    <motion.div
                      initial={reduced ? false : { scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={SPRING.pop}
                    >
                      <Check className="w-9 h-9" style={{ color: palette.sage }} strokeWidth={2.6} />
                    </motion.div>
                  ) : (
                    <span
                      className="font-mono-num text-[19px] font-bold"
                      style={{ color: palette.inkPrimary }}
                    >
                      {Math.min(100, Math.round((milestoneIdx / 3) * 100))}%
                    </span>
                  )}
                </div>
              </div>

              <div>
                <h2
                  className="font-display text-[26px] font-medium leading-tight"
                  style={{ color: palette.inkPrimary }}
                >
                  {milestoneIdx >= 3 ? 'Your studio is ready.' : 'Preparing your plan…'}
                </h2>
                <p className="text-[13px] mt-1" style={{ color: palette.inkTertiary }}>
                  {SPLIT_PRESETS.find((p) => p.id === selectedPreset)?.name} ·{' '}
                  {experience.charAt(0).toUpperCase() + experience.slice(1)}
                </p>
              </div>

              <div className="max-w-[290px] mx-auto space-y-2.5 text-left">
                {BUILD_MILESTONES.map((label, i) => {
                  const done = milestoneIdx > i;
                  return (
                    <motion.div
                      key={label}
                      animate={{ x: done && !reduced ? 2 : 0 }}
                      transition={SPRING.pop}
                      className="flex items-center gap-2.5 text-[13px]"
                    >
                      <span
                        className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors"
                        style={{
                          backgroundColor: done ? palette.sageSoft : 'transparent',
                          borderColor: done ? palette.sage : palette.hairlineStrong,
                          color: palette.sage,
                        }}
                      >
                        {done && <Check className="w-3 h-3" strokeWidth={2.8} />}
                      </span>
                      <span style={{ color: done ? palette.inkPrimary : palette.inkTertiary }}>
                        {label}
                      </span>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}
      </div>
    </div>
  );
}
