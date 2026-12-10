/**
 * HAKI Phase 3 Distributed Interactive Kit Showcase Tabs
 *
 * Distributes live interactive Phase 3 primitives across all three tabs (`Train`,
 * `Programs`, `History`) so every surface, spring, gesture, theme reveal, and
 * root-portal bottom sheet can be tested end-to-end before Phases 4–6 build the
 * full workout, program, and analytics screens.
 */

import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  Check,
  Layers,
  Moon,
  Play,
  RotateCcw,
  Smartphone,
  Square,
  Sun,
  Zap,
} from 'lucide-react-native';
import Animated from 'react-native-reanimated';
import type { EquipmentRigType } from '../domain/equipmentRig';
import {
  FATIGUE_REGION_IDS,
  type FatigueRegionId,
  type RegionRecoveryState,
} from '../domain/fatigue';
import type { WeightUnit } from '../domain/types';
import type { AnatomyRegionId } from '../graphics/anatomy/anatomyVectors';
import { KineticEquipmentRig, SculptedAnatomyStage } from '../instruments';
import {
  FlywheelStepper,
  MachinedCard,
  OdometerNumber,
  RecessedWell,
  SafeScreen,
  ScrubbableRail,
  SwipeableRow,
  TactileButton,
  useBottomDockClearance,
  WidgetErrorBoundary,
} from '../kit';
import { useScrollStringHandler } from '../motion';
import { useSheetStore } from '../state/sheetStore';
import { NATIVE_FONT_FAMILY, SPACING, TABULAR_NUMS_STYLE, useTheme } from '../theme';

function buildShowcaseRecoveryMap(
  mode: 'neutral' | 'midweek'
): Readonly<Record<FatigueRegionId, RegionRecoveryState>> {
  const presets: Partial<
    Record<FatigueRegionId, { pct: number; sets: number; hoursRem: number }>
  > =
    mode === 'neutral'
      ? {}
      : {
          chest: { pct: 28, sets: 8, hoursRem: 34 },
          front_delts: { pct: 42, sets: 6, hoursRem: 22 },
          triceps: { pct: 36, sets: 6, hoursRem: 26 },
          quads: { pct: 44, sets: 7, hoursRem: 20 },
          lats: { pct: 62, sets: 5, hoursRem: 14 },
          biceps: { pct: 68, sets: 4, hoursRem: 10 },
          lower_back: { pct: 72, sets: 3, hoursRem: 8 },
          hamstrings: { pct: 58, sets: 5, hoursRem: 16 },
        };

  const map = {} as Record<FatigueRegionId, RegionRecoveryState>;
  for (const regionId of FATIGUE_REGION_IDS) {
    const p = presets[regionId];
    const pct = p ? p.pct : 100;
    map[regionId] = {
      regionId,
      canonicalMuscle: 'chest',
      freshnessPct: pct,
      status: pct >= 80 ? 'fresh' : pct >= 40 ? 'recovering' : 'fatigued',
      hoursSinceStimulus: p ? 14 : null,
      hoursRemaining: p ? p.hoursRem : 0,
      stimulusSets: p ? p.sets : 0,
    };
  }
  return map;
}

const RIG_SHOWCASE_PRESETS: readonly {
  readonly archetype: EquipmentRigType;
  readonly label: string;
  readonly defaultKg: number;
  readonly maxKg: number;
}[] = [
  { archetype: 'barbell', label: 'Barbell', defaultKg: 100, maxKg: 420 },
  { archetype: 'cable_stack', label: 'Stack', defaultKg: 62.5, maxKg: 150 },
  { archetype: 'dumbbell', label: 'Dumbbell', defaultKg: 32, maxKg: 120 },
  { archetype: 'plate_sled', label: 'Sled', defaultKg: 180, maxKg: 420 },
  { archetype: 'weighted_belt', label: 'Belt', defaultKg: 25, maxKg: 120 },
  { archetype: 'kettlebell', label: 'Kettlebell', defaultKg: 24, maxKg: 64 },
];

/* ───────────────────────────────────────────────────────────────────────────
 * Train Tab — SculptedAnatomyStage + MachinedCard & Tactile Controls
 * ─────────────────────────────────────────────────────────────────────────── */

export interface TrainShowcaseTabProps {
  readonly previewSessionActive: boolean;
  readonly onTogglePreviewSession: () => void;
}

export function TrainShowcaseTab({
  previewSessionActive,
  onTogglePreviewSession,
}: TrainShowcaseTabProps): React.ReactElement {
  const { palette } = useTheme();
  const scrollHandler = useScrollStringHandler();
  const bottomPad = useBottomDockClearance(false);

  const [barbellKg, setBarbellKg] = useState<number>(102.5);
  const [reps, setReps] = useState<number>(8);
  const [chipSelected, setChipSelected] = useState<boolean>(true);
  const [heroPressCount, setHeroPressCount] = useState<number>(0);
  const [anatomyScenario, setAnatomyScenario] = useState<'neutral' | 'midweek'>('neutral');
  const [selectedMuscle, setSelectedMuscle] = useState<AnatomyRegionId | null>(null);

  const recoveryMap = useMemo(
    () => buildShowcaseRecoveryMap(anatomyScenario),
    [anatomyScenario]
  );

  const estimatedVolume = Math.round(barbellKg * reps);

  return (
    <SafeScreen>
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomPad },
        ]}
      >
        <View style={styles.headerBlock}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            Phase 4 · Skia Studio Anatomy · Native Kit
          </Text>
          <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
            Train
          </Text>
        </View>

        {/* Phase 4 Flagship Instrument: 3-State Skia Alpha-Masked SculptedAnatomyStage */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Muscle Recovery Sculpture
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                Zero-paint Fresh baseline · Editorial 3-state fiber blend
              </Text>
            </View>

            <ScrubbableRail
              accessibilityLabel="Anatomy recovery scenario"
              value={anatomyScenario}
              onChange={setAnatomyScenario}
              options={[
                { value: 'neutral', label: '0 Workouts (Neutral)' },
                { value: 'midweek', label: 'Mid-Week Fatigue' },
              ]}
            />

            <SculptedAnatomyStage
              recoveryMap={recoveryMap}
              selectedMuscle={selectedMuscle}
              onSelectMuscle={setSelectedMuscle}
            />
          </View>
        </MachinedCard>

        {/* Interactive Hero MachinedCard with micro-tilt + 1dp top specular lip */}
        <MachinedCard
          variant="interactive"
          elevation="L1"
          allowTilt
          padding={18}
          onPress={() => setHeroPressCount((c) => c + 1)}
          accessibilityLabel="Interactive machined hero card"
        >
          <View style={styles.heroRow}>
            <View style={styles.heroLeft}>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Barbell Bench Press
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                Interactive L1 · Specular Lip · Tilt Guarded
              </Text>
            </View>
            <View style={styles.heroMetric}>
              <OdometerNumber
                value={estimatedVolume}
                decimals={0}
                suffix="kg"
                fontSize={24}
                color={palette.accentBright}
              />
              <Text style={[styles.metricCaption, { color: palette.textMuted }]}>
                Set Volume · {heroPressCount} taps
              </Text>
            </View>
          </View>
        </MachinedCard>

        {/* Load-Weighted FlywheelStepper + OdometerNumber */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <FlywheelStepper
              label="Working Load"
              value={barbellKg}
              onChange={setBarbellKg}
              step={2.5}
              min={20}
              max={320}
              decimals={1}
              unit="kg"
              massReference={220}
            />
            <FlywheelStepper
              label="Target Reps"
              value={reps}
              onChange={setReps}
              step={1}
              min={1}
              max={30}
              decimals={0}
              unit="reps"
              massReference={30}
            />
          </View>
        </MachinedCard>

        {/* TactileButton 6-Variant Hardware Gallery */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Hardware Controls
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                14–16dp radii · squashX · Specular sweep · Haptics + Audio
              </Text>
            </View>

            <TactileButton
              label={
                previewSessionActive
                  ? 'Stop Active Session Mini-Bar'
                  : 'Simulate Active Session Mini-Bar'
              }
              variant="primary"
              size="lg"
              fullWidth
              leftIcon={
                previewSessionActive ? (
                  <Square size={15} strokeWidth={2.2} color={palette.ctaText} />
                ) : (
                  <Play size={15} strokeWidth={2.2} color={palette.ctaText} />
                )
              }
              onPress={onTogglePreviewSession}
            />

            <View style={styles.buttonRow}>
              <TactileButton
                label="Secondary"
                variant="secondary"
                size="md"
                style={styles.flexBtn}
                onPress={() => setBarbellKg((v) => Math.min(320, v + 2.5))}
              />
              <TactileButton
                label="Danger"
                variant="danger"
                size="md"
                style={styles.flexBtn}
                onPress={() => setBarbellKg(100)}
              />
            </View>

            <View style={styles.buttonRowWrap}>
              <TactileButton
                label="Ghost"
                variant="ghost"
                size="sm"
                onPress={() => setReps(8)}
              />
              <TactileButton
                label={chipSelected ? 'RIR Tracked' : 'Track RIR'}
                variant="chip"
                selected={chipSelected}
                leftIcon={
                  chipSelected ? (
                    <Check size={14} strokeWidth={2.2} color={palette.accentBright} />
                  ) : undefined
                }
                onPress={() => setChipSelected((v) => !v)}
              />
              <TactileButton
                variant="icon"
                size="md"
                selected={previewSessionActive}
                accessibilityLabel="Toggle quick check"
                onPress={onTogglePreviewSession}
              >
                <Check
                  size={18}
                  strokeWidth={2}
                  color={previewSessionActive ? palette.accentBright : palette.textPrimary}
                />
              </TactileButton>
            </View>
          </View>
        </MachinedCard>
      </Animated.ScrollView>
    </SafeScreen>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * Programs Tab — ScrubbableRail, RecessedWell & Zero-Bleed SwipeableRow
 * ─────────────────────────────────────────────────────────────────────────── */

export interface ProgramsShowcaseTabProps {
  readonly hasMiniBar: boolean;
}

const INITIAL_SWIPE_ITEMS = [
  { id: 'ex-1', title: 'Incline Dumbbell Press', detail: '3 × 8–10 · Upper Chest' },
  { id: 'ex-2', title: 'Weighted Pull-Up', detail: '4 × 6–8 · Upper Back' },
  { id: 'ex-3', title: 'Romanian Deadlift', detail: '3 × 8 · Posterior Chain' },
] as const;

export function ProgramsShowcaseTab({
  hasMiniBar,
}: ProgramsShowcaseTabProps): React.ReactElement {
  const { palette } = useTheme();
  const scrollHandler = useScrollStringHandler();
  const bottomPad = useBottomDockClearance(hasMiniBar);

  const [splitMode, setSplitMode] = useState<'ppl' | 'upper_lower' | 'full'>('ppl');
  const [incrementMode, setIncrementMode] = useState<'1.25' | '2.5' | '5'>('2.5');
  const [rows, setRows] = useState<readonly (typeof INITIAL_SWIPE_ITEMS)[number][]>(
    INITIAL_SWIPE_ITEMS
  );

  // Phase 4 KineticEquipmentRig interactive sandbox state
  const [rigArchetype, setRigArchetype] = useState<EquipmentRigType>('barbell');
  const [rigUnit, setRigUnit] = useState<WeightUnit>('kg');
  const [rigWeight, setRigWeight] = useState<number>(100);
  const [logPulseKey, setLogPulseKey] = useState<number>(0);

  const activeRigPreset = useMemo(
    () =>
      RIG_SHOWCASE_PRESETS.find((p) => p.archetype === rigArchetype) ??
      RIG_SHOWCASE_PRESETS[0],
    [rigArchetype]
  );

  const handleSelectArchetype = (next: EquipmentRigType) => {
    setRigArchetype(next);
    const preset = RIG_SHOWCASE_PRESETS.find((p) => p.archetype === next);
    if (preset) {
      const converted =
        rigUnit === 'lb' ? Math.round((preset.defaultKg * 2.20462) / 5) * 5 : preset.defaultKg;
      setRigWeight(converted);
    }
  };

  const handleChangeUnit = (nextUnit: WeightUnit) => {
    if (nextUnit === rigUnit) return;
    setRigUnit(nextUnit);
    setRigWeight((prev) =>
      nextUnit === 'lb'
        ? Math.round((prev * 2.20462) / 5) * 5
        : Math.round((prev / 2.20462) / 2.5) * 2.5
    );
  };

  const maxLoadForUnit =
    rigUnit === 'lb'
      ? Math.round((activeRigPreset.maxKg * 2.20462) / 5) * 5
      : activeRigPreset.maxKg;

  return (
    <SafeScreen>
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomPad },
        ]}
      >
        <View style={styles.headerBlock}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            Phase 4 · 6 Coupled Hardware Rigs · Rails
          </Text>
          <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
            Programs
          </Text>
        </View>

        {/* Phase 4 Flagship Instrument: 6-Archetype Coupled-Physics KineticEquipmentRig */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Kinetic Equipment Rig
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                All 6 coupled-physics 2.5D hardware rigs · Live load & recoil
              </Text>
            </View>

            <View style={styles.buttonRowWrap}>
              {RIG_SHOWCASE_PRESETS.map((preset) => (
                <TactileButton
                  key={preset.archetype}
                  label={preset.label}
                  variant="chip"
                  size="sm"
                  selected={rigArchetype === preset.archetype}
                  onPress={() => handleSelectArchetype(preset.archetype)}
                />
              ))}
            </View>

            <KineticEquipmentRig
              forcedArchetype={rigArchetype}
              weightDisplay={rigWeight}
              unit={rigUnit}
              logPulseKey={logPulseKey}
            />

            <FlywheelStepper
              label="Rig Load"
              value={rigWeight}
              onChange={setRigWeight}
              step={rigUnit === 'lb' ? 5 : 2.5}
              min={0}
              max={maxLoadForUnit}
              decimals={rigUnit === 'lb' ? 0 : 1}
              unit={rigUnit}
              massReference={maxLoadForUnit}
            />

            <View style={styles.buttonRow}>
              <View style={styles.unitRailWrap}>
                <ScrubbableRail
                  accessibilityLabel="Equipment rig weight unit"
                  value={rigUnit}
                  onChange={handleChangeUnit}
                  options={[
                    { value: 'kg', label: 'kg' },
                    { value: 'lb', label: 'lb' },
                  ]}
                />
              </View>
              <TactileButton
                label="Simulate Log Set"
                variant="primary"
                size="md"
                leftIcon={<Zap size={14} strokeWidth={2.2} color={palette.ctaText} />}
                style={styles.flexBtn}
                onPress={() => setLogPulseKey((k) => k + 1)}
              />
            </View>
          </View>
        </MachinedCard>

        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                ScrubbableRail Controls
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                Track r=16 pad=4 → Thumb r=12 · Velocity snap · Rubber-band edges
              </Text>
            </View>

            <ScrubbableRail
              accessibilityLabel="Training split selector"
              value={splitMode}
              onChange={setSplitMode}
              options={[
                { value: 'ppl', label: 'Push · Pull · Legs' },
                { value: 'upper_lower', label: 'Upper · Lower' },
                { value: 'full', label: 'Full Body' },
              ]}
            />

            <ScrubbableRail
              accessibilityLabel="Micro-load step selector"
              value={incrementMode}
              onChange={setIncrementMode}
              options={[
                { value: '1.25', label: '1.25 kg' },
                { value: '2.5', label: '2.5 kg' },
                { value: '5', label: '5.0 kg' },
              ]}
            />

            {/* RecessedWell L3 Readout Strip */}
            <RecessedWell radius={14} padding={12}>
              <View style={styles.wellMetricRow}>
                <View style={styles.wellMetricCol}>
                  <Text style={[styles.wellMetricLabel, { color: palette.textMuted }]}>
                    Active Split
                  </Text>
                  <Text
                    style={[
                      styles.wellMetricValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.textPrimary },
                    ]}
                  >
                    {splitMode === 'ppl'
                      ? '6-Day PPL'
                      : splitMode === 'upper_lower'
                        ? '4-Day U/L'
                        : '3-Day Full'}
                  </Text>
                </View>
                <View style={[styles.wellDivider, { backgroundColor: palette.hairline }]} />
                <View style={styles.wellMetricCol}>
                  <Text style={[styles.wellMetricLabel, { color: palette.textMuted }]}>
                    Load Step
                  </Text>
                  <Text
                    style={[
                      styles.wellMetricValue,
                      TABULAR_NUMS_STYLE,
                      { color: palette.accentBright },
                    ]}
                  >
                    +{incrementMode} kg
                  </Text>
                </View>
              </View>
            </RecessedWell>
          </View>
        </MachinedCard>

        {/* Zero-Bleed SwipeableRow List */}
        <View style={styles.sectionHeaderRow}>
          <View>
            <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
              SwipeableRow Deck
            </Text>
            <Text style={[styles.metaLine, { color: palette.textMuted }]}>
              Swipe left past 12dp to reveal crimson Delete tray
            </Text>
          </View>
          {rows.length < INITIAL_SWIPE_ITEMS.length ? (
            <TactileButton
              label="Restore"
              variant="chip"
              leftIcon={<RotateCcw size={13} strokeWidth={2} color={palette.textSecondary} />}
              onPress={() => setRows(INITIAL_SWIPE_ITEMS)}
            />
          ) : null}
        </View>

        <View style={styles.rowsStack}>
          {rows.map((item) => (
            <SwipeableRow
              key={item.id}
              onDelete={() => setRows((prev) => prev.filter((r) => r.id !== item.id))}
            >
              <MachinedCard variant="static" elevation="L1" radius={18} padding={16}>
                <View style={styles.swipeRowBody}>
                  <Text style={[styles.cardTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={[styles.metaLine, { color: palette.textMuted }]} numberOfLines={1}>
                    {item.detail}
                  </Text>
                </View>
              </MachinedCard>
            </SwipeableRow>
          ))}
        </View>
      </Animated.ScrollView>
    </SafeScreen>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * History Tab — WavefrontThemeReveal, PhysicsSheet Portal & ErrorBoundaries
 * ─────────────────────────────────────────────────────────────────────────── */

function FaultyTestPanel({ shouldCrash }: { readonly shouldCrash: boolean }): React.ReactElement {
  const { palette } = useTheme();
  if (shouldCrash) {
    throw new Error('Simulated chart rendering fault for WidgetErrorBoundary check.');
  }
  return (
    <RecessedWell radius={14} padding={12}>
      <Text style={[styles.metaLine, { color: palette.accentBright }]}>
        Isolated analytics widget running cleanly.
      </Text>
    </RecessedWell>
  );
}

export interface HistoryShowcaseTabProps {
  readonly hasMiniBar: boolean;
}

export function HistoryShowcaseTab({
  hasMiniBar,
}: HistoryShowcaseTabProps): React.ReactElement {
  const { palette, preference, setThemePreference } = useTheme();
  const scrollHandler = useScrollStringHandler();
  const bottomPad = useBottomDockClearance(hasMiniBar);
  const openSheet = useSheetStore((s) => s.openSheet);

  const [triggerWidgetFault, setTriggerWidgetFault] = useState(false);

  return (
    <SafeScreen>
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomPad },
        ]}
      >
        <View style={styles.headerBlock}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            Wavefront Reveal · Root-Portal Sheets · Resilience
          </Text>
          <Text style={[styles.screenTitle, { color: palette.textPrimary }]}>
            History
          </Text>
        </View>

        {/* WavefrontThemeReveal Switcher */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Wavefront Theme Reveal
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                Circular Skia snapshot clip · Explicit SkImage.dispose · 200ms fallback
              </Text>
            </View>

            <View style={styles.buttonRowWrap}>
              <TactileButton
                label="Dark Carbon"
                variant="chip"
                selected={preference === 'dark'}
                leftIcon={
                  <Moon
                    size={14}
                    strokeWidth={2}
                    color={preference === 'dark' ? palette.accentBright : palette.textSecondary}
                  />
                }
                onPress={(origin) => setThemePreference('dark', origin)}
              />
              <TactileButton
                label="Daylight Paper"
                variant="chip"
                selected={preference === 'light'}
                leftIcon={
                  <Sun
                    size={14}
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
                    size={14}
                    strokeWidth={2}
                    color={preference === 'system' ? palette.accentBright : palette.textSecondary}
                  />
                }
                onPress={(origin) => setThemePreference('system', origin)}
              />
            </View>
          </View>
        </MachinedCard>

        {/* Unified Root-Portal PhysicsSheet Launcher */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View>
              <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                Root-Portal PhysicsSheet
              </Text>
              <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                Zero Android Modal · 0.976 Z-recession · Velocity swipe dismiss
              </Text>
            </View>

            <TactileButton
              label="Open Plate Calculator Sheet"
              variant="primary"
              fullWidth
              leftIcon={<Layers size={16} strokeWidth={2} color={palette.ctaText} />}
              onPress={() =>
                openSheet('plate_calculator', {
                  initialWeightKg: 102.5,
                  exerciseName: 'Barbell Bench Press',
                })
              }
            />

            <TactileButton
              label="Open Destructive Confirm Sheet"
              variant="secondary"
              fullWidth
              onPress={() =>
                openSheet('confirm_dialog', {
                  title: 'Discard Preview Draft',
                  message:
                    'Root-portal sheets intercept Android BackHandler and preserve full Gesture Handler responsiveness.',
                  confirmLabel: 'Confirm Action',
                  destructive: true,
                  onConfirmKey: 'custom',
                })
              }
            />
          </View>
        </MachinedCard>

        {/* WidgetErrorBoundary Inline Isolation Verification */}
        <MachinedCard variant="static" elevation="L1" padding={18}>
          <View style={styles.cardStack}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.heroLeft}>
                <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                  Widget Error Isolation
                </Text>
                <Text style={[styles.metaLine, { color: palette.textMuted }]}>
                  Inline retry card without interrupting navigation
                </Text>
              </View>
              <TactileButton
                label="Test Fault"
                variant="chip"
                leftIcon={<AlertTriangle size={13} strokeWidth={2} color={palette.danger} />}
                onPress={() => setTriggerWidgetFault(true)}
              />
            </View>

            <WidgetErrorBoundary
              title="Analytics Widget Paused"
              onReset={() => setTriggerWidgetFault(false)}
            >
              <FaultyTestPanel shouldCrash={triggerWidgetFault} />
            </WidgetErrorBoundary>
          </View>
        </MachinedCard>
      </Animated.ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 14,
    gap: 14,
  },
  headerBlock: {
    gap: 2,
    paddingBottom: 4,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  screenTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  cardStack: {
    gap: 14,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroLeft: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  heroMetric: {
    alignItems: 'flex-end',
    gap: 2,
  },
  cardTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.15,
  },
  metaLine: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  metricCaption: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  buttonRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  flexBtn: {
    flex: 1,
  },
  unitRailWrap: {
    width: 112,
  },
  wellMetricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  wellMetricCol: {
    flex: 1,
    gap: 2,
  },
  wellDivider: {
    width: 1,
    height: 28,
  },
  wellMetricLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  wellMetricValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 15,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowsStack: {
    gap: 10,
  },
  swipeRowBody: {
    gap: 3,
  },
});
