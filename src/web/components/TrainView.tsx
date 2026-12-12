import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  ChevronRight,
  Flame,
  Play,
  Plus,
  Scale,
} from 'lucide-react';
import { resolveCanonicalBodyweightKg } from '../../domain/analytics';
import { EXERCISE_CATALOG } from '../../domain/exercises/catalog';
import { isTrapTargetedExercise } from '../../domain/exercises/extendedPack';
import { computeAnatomy14Recovery, type FatigueRegionId } from '../../domain/fatigue';
import {
  formatElapsedClock,
  kgToUnit,
  unitToKg,
} from '../../domain/formatters';
import { getLocalDateKey } from '../../domain/program';
import { selectTodayDashboardModel } from '../../domain/selectors/today';
import { computeSessionElapsedSeconds } from '../../domain/timers';
import type { ActiveSession, ProgramDay } from '../../domain/types';
import {
  type AnatomyRegionSpec,
  type AnatomySide,
} from '../../graphics/anatomy/anatomyVectors';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  AnatomyFigureMotion,
  CardSurface,
  FlywheelStepper,
  formatBodyweightOneDecimal,
  haptic,
  parseSanitizedNumber,
  PhysicsSheet,
  pluralize,
  SPRING,
  TactilePress,
} from '../motion';
import { PreWorkoutPreviewSheet } from './PreWorkoutPreviewSheet';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';

interface TrainViewProps {
  readonly onStartWorkout: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenHistory: () => void;
  readonly onOpenLiftDossier: (exerciseId: string) => void;
}

function getProfileMonogram(displayName: string): string {
  const cleaned = displayName.trim();
  if (!cleaned) return 'AT';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

/**
 * Isolated 1-second session elapsed clock so TrainView never recomputes
 * anatomy recovery or weekly dashboard memos every second.
 */
function ActiveSessionElapsed({ session }: { readonly session: ActiveSession }) {
  const [elapsed, setElapsed] = useState(() =>
    computeSessionElapsedSeconds(session, Date.now())
  );

  useEffect(() => {
    setElapsed(computeSessionElapsedSeconds(session, Date.now()));
    const id = window.setInterval(() => {
      setElapsed(computeSessionElapsedSeconds(session, Date.now()));
    }, 1000);
    return () => window.clearInterval(id);
  }, [session]);

  return <>{formatElapsedClock(elapsed)}</>;
}

export function TrainView({
  onStartWorkout,
  onOpenSettings,
  onOpenHistory,
  onOpenLiftDossier,
}: TrainViewProps) {
  const { palette, mode } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const availablePlatesKg = usePreferencesStore((s) => s.availablePlatesKg);
  const profileDisplayName = usePreferencesStore((s) => s.profileDisplayName);
  const profileAvatarUri = usePreferencesStore((s) => s.profileAvatarUri);

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const startEmptySession = useActiveSessionStore((s) => s.startEmptySession);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);

  const [side, setSide] = useState<AnatomySide>('front');
  const [selectedRegionId, setSelectedRegionId] = useState<string>('chest');
  const [inspectRegion, setInspectRegion] = useState<AnatomyRegionSpec | null>(null);
  const [weighInOpen, setWeighInOpen] = useState(false);
  const [weighInDisplayVal, setWeighInDisplayVal] = useState<number>(72.0);
  const [weighInNote, setWeighInNote] = useState('');
  const [previewDay, setPreviewDay] = useState<ProgramDay | null>(null);
  const [pendingOverwriteEmpty, setPendingOverwriteEmpty] = useState(false);

  // Minute-resolution timestamp so anatomy recovery & dashboard stay accurate
  // across midnight/hours without running heavy fatigue math every second.
  const [clockMinuteMs, setClockMinuteMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClockMinuteMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = getLocalDateKey(clockMinuteMs);
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);

  const dashboard = useMemo(() => {
    if (!profile) return null;
    return selectTodayDashboardModel({
      profile,
      activeSession,
      todayKey,
      nowMs: clockMinuteMs,
      unit,
      volumeLandmarkPreset,
      availablePlatesKg,
    });
  }, [profile, activeSession, todayKey, clockMinuteMs, unit, volumeLandmarkPreset, availablePlatesKg]);

  const recoveryMap = useMemo(
    () => computeAnatomy14Recovery({ workouts, nowMs: clockMinuteMs, customExercises }),
    [workouts, clockMinuteMs, customExercises]
  );

  const actionLockRef = useRef<boolean>(false);

  const handleHeroPrimaryPress = async () => {
    if (actionLockRef.current) return;
    if (activeSession) {
      onStartWorkout();
      return;
    }
    if (dashboard?.nextDay) {
      // Decision 1: Always open Pre-Workout Preview first when starting a planned workout
      setPreviewDay(dashboard.nextDay);
      return;
    }
    actionLockRef.current = true;
    try {
      await startEmptySession('Open Workout', todayKey, Date.now());
      onStartWorkout();
    } finally {
      actionLockRef.current = false;
    }
  };

  const executeStartEmpty = async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      setPendingOverwriteEmpty(false);
      await startEmptySession('Empty Workout', todayKey, Date.now());
      onStartWorkout();
    } finally {
      actionLockRef.current = false;
    }
  };

  const requestStartEmpty = () => {
    if (activeSession) {
      setPendingOverwriteEmpty(true);
      return;
    }
    void executeStartEmpty();
  };

  const latestWeight = useMemo(
    () => resolveCanonicalBodyweightKg(profile?.weights ?? []),
    [profile?.weights],
  );

  const openWeighIn = () => {
    if (latestWeight) {
      setWeighInDisplayVal(Math.round(kgToUnit(latestWeight, unit) * 10) / 10);
    } else {
      setWeighInDisplayVal(unit === 'kg' ? 72.0 : 160.0);
    }
    setWeighInNote('');
    setWeighInOpen(true);
  };

  const handleSaveWeighIn = async () => {
    if (actionLockRef.current) return;
    const minBw = unit === 'lb' ? 55 : 25;
    const maxBw = unit === 'lb' ? 660 : 300;
    if (!Number.isFinite(weighInDisplayVal) || weighInDisplayVal < minBw || weighInDisplayVal > maxBw) return;
    actionLockRef.current = true;
    try {
      const weightKg = unitToKg(weighInDisplayVal, unit);
      await logWeightEntry({
        weightKg,
        dateKey: todayKey,
        note: weighInNote.trim() || undefined,
      });
      haptic.light();
      setWeighInOpen(false);
    } finally {
      actionLockRef.current = false;
    }
  };

  const regionExercises = useMemo(() => {
    if (!inspectRegion) return [];
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (inspectRegion.id === 'traps') {
      return all.filter((ex) => isTrapTargetedExercise(ex)).slice(0, 8);
    }
    return all
      .filter((ex) => ex.primaryMuscle === inspectRegion.canonicalMuscle)
      .slice(0, 8);
  }, [inspectRegion, customExercises]);

  const weeklyCompletedSets = useMemo(() => {
    if (!dashboard) return 0;
    return Math.round(
      dashboard.muscleTiles.reduce((sum, tile) => sum + tile.completed, 0)
    );
  }, [dashboard]);

  if (!dashboard) return null;

  return (
    <div className="space-y-5 pb-28">
      {/* Clean Minimal Header — Zero decorative dots */}
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/assets/brand/icon.png"
            alt=""
            aria-hidden="true"
            className="w-6 h-6 rounded-[7px] shrink-0 object-cover border"
            style={{ borderColor: palette.hairlineStrong }}
          />
          <div className="flex items-baseline gap-2 min-w-0">
            <span
              className="font-display text-[26px] leading-none font-medium tracking-tight"
              style={{ color: palette.inkPrimary }}
            >
              HAKI
            </span>
            <span
              className="text-[12px] font-medium whitespace-nowrap"
              style={{ color: palette.inkTertiary }}
            >
              Week {dashboard.programWeek}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <TactilePress
            hapticFeedback="tick"
            onPress={openWeighIn}
            aria-label="Log bodyweight"
            className="h-[40px] px-3 rounded-full border flex items-center gap-1.5 text-[12px]"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.hairline,
              color: palette.inkPrimary,
            }}
          >
            <Scale
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: palette.inkTertiary }}
              strokeWidth={1.85}
            />
            <span className="font-mono-num font-semibold whitespace-nowrap">
              {latestWeight ? formatBodyweightOneDecimal(latestWeight, unit) : 'Weigh In'}
            </span>
          </TactilePress>

          <TactilePress
            hapticFeedback="tick"
            onPress={() => onOpenSettings()}
            aria-label="Profile and Settings"
            className="w-[36px] h-[36px] rounded-full border overflow-hidden flex items-center justify-center shrink-0"
            style={{
              backgroundColor: palette.surfaceElevated,
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
              boxShadow:
                mode === 'dark'
                  ? 'inset 0 1px 0 rgba(255,255,255,0.14)'
                  : 'inset 0 1px 0 rgba(255,255,255,0.9)',
            }}
          >
            {profileAvatarUri ? (
              <img
                src={profileAvatarUri}
                alt={profileDisplayName || 'Athlete'}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-mono-num text-[11.5px] font-semibold tracking-wider">
                {getProfileMonogram(profileDisplayName || profile?.name || 'Athlete')}
              </span>
            )}
          </TactilePress>
        </div>
      </header>

      {/* Single Dominant Hero Focus Card (Strict 3-Tier Hierarchy — Audit Point 02) */}
      <CardSurface
        as="section"
        elevated
        maxTiltDeg={1.4}
        scrollSafe
        className="rounded-[24px] border p-5"
        contentClassName="space-y-4"
        style={{
          borderColor: activeSession ? palette.hairlineStrong : palette.hairline,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p
              className="text-[11.5px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: activeSession ? palette.sage : palette.inkTertiary }}
            >
              {activeSession ? 'Session Active' : 'Today’s Session'}
            </p>
            <h1
              className="font-display text-[28px] font-medium leading-[1.12] tracking-tight mt-0.5 break-words line-clamp-2"
              style={{ color: palette.inkPrimary }}
            >
              {activeSession
                ? activeSession.name
                : dashboard.nextDay
                  ? dashboard.nextDay.title
                  : 'Rest & Open Gym'}
            </h1>
          </div>

          {(() => {
            const pct = Math.round(dashboard.readinessPct);
            const readinessLabel = pct >= 85 ? 'Rested' : pct >= 60 ? 'Ready' : 'Recovering';
            const readinessColor =
              pct >= 85 ? palette.sage : pct >= 60 ? palette.inkPrimary : palette.muscleLoaded;
            return (
              <div
                className="px-3 py-1.5 rounded-[12px] border text-right shrink-0"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.wellBorder,
                }}
              >
                <div
                  className="font-mono-num text-[14px] font-bold"
                  style={{ color: readinessColor }}
                >
                  {pct}%
                </div>
                <div className="text-[10.5px] font-medium" style={{ color: palette.inkTertiary }}>
                  {readinessLabel}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Active Progress OR Clean Lift Preview */}
        {activeSession && dashboard.activeSessionProgress ? (
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-2 text-[12.5px]">
              <span className="leading-snug" style={{ color: palette.inkSecondary }}>
                {dashboard.activeSessionProgress.preview}
              </span>
              <span
                className="font-mono-num font-semibold shrink-0"
                style={{ color: palette.inkPrimary }}
              >
                {dashboard.activeSessionProgress.completed}/{dashboard.activeSessionProgress.total}{' '}
                sets
              </span>
            </div>
            <div
              className="h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: palette.well }}
            >
              <motion.div
                initial={false}
                animate={{ width: `${Math.max(4, dashboard.activeSessionProgress.pct)}%` }}
                transition={SPRING.settle}
                className="h-full rounded-full"
                style={{ backgroundColor: palette.sage }}
              />
            </div>
          </div>
        ) : dashboard.heroLiftPreviewNames.length > 0 ? (
          <p className="text-[13.5px] leading-relaxed" style={{ color: palette.inkSecondary }}>
            {dashboard.heroLiftPreviewNames.join(' · ')}
            {dashboard.heroLiftOverflow > 0 ? ` · +${dashboard.heroLiftOverflow} more` : ''}
          </p>
        ) : (
          <p className="text-[13.5px] leading-relaxed" style={{ color: palette.inkSecondary }}>
            Rest day on your schedule. Start an empty session whenever you feel ready to train.
          </p>
        )}

        {/* Tier-1 Single Solid Primary CTA (Locked single-row active pill — zero wrap) */}
        <TactilePress
          surfaceVariant="keycap"
          showSpecularRim
          sakugaCommit
          hapticFeedback="light"
          onPress={() => void handleHeroPrimaryPress()}
          className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center px-4 min-[360px]:px-5 shadow-lg"
          style={{
            backgroundColor: palette.ctaFill,
            color: palette.ctaInk,
          }}
        >
          {activeSession && dashboard.activeSessionProgress ? (
            <span className="w-full min-w-0 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 min-w-0">
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="whitespace-nowrap">Resume Workout</span>
              </span>
              <span className="font-mono-num text-[12px] min-[360px]:text-[12.5px] opacity-80 shrink-0 whitespace-nowrap">
                <ActiveSessionElapsed session={activeSession} /> ·{' '}
                {dashboard.activeSessionProgress.completed}/{dashboard.activeSessionProgress.total}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 min-w-0">
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="whitespace-nowrap">{dashboard.nextDay ? 'Preview & Start' : 'Start Open Workout'}</span>
            </span>
          )}
        </TactilePress>

        {/* Quiet Ghost Secondary Action — Serene Home Hierarchy */}
        <div className="pt-0.5 flex justify-center">
          <TactilePress
            hapticFeedback="tick"
            onPress={requestStartEmpty}
            className="h-[40px] px-4 rounded-full text-[13px] font-medium flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: 'transparent',
              color: palette.inkSecondary,
            }}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: palette.inkTertiary }} strokeWidth={2} />
            <span className="whitespace-nowrap">Empty Workout</span>
          </TactilePress>
        </div>
      </CardSurface>

      {/* Real Studio Anatomical Recovery Stage (Fault-Isolated Widget Boundary) */}
      <WidgetErrorBoundary
        label="Muscle Recovery Map"
        fallbackHint="Your workout plan and history remain ready."
      >
        <AnatomyFigureMotion
          side={side}
          onChangeSide={setSide}
          selectedRegionId={selectedRegionId}
          onSelectRegion={(region) => setSelectedRegionId(region.id)}
          onInspectRegion={(region) => {
            setSelectedRegionId(region.id);
            setInspectRegion(region);
          }}
          recoveryMap={recoveryMap}
        />
      </WidgetErrorBoundary>

      {/* Weekly Progress Card — Weekday M T W T F S S Dots + Honest Active-Week / Streak Copy */}
      <TactilePress
        surfaceVariant="card"
        showSpecularRim
        tiltMax={0}
        scrollSafe
        hapticFeedback="tick"
        onPress={() => onOpenHistory()}
        className="w-full rounded-[20px] border px-4 py-3.5 text-left space-y-3"
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.hairline,
          boxShadow:
            mode === 'dark'
              ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 6px 18px rgba(0,0,0,0.32)'
              : 'inset 0 1px 0 rgba(255,255,255,0.85), 0 4px 14px rgba(20,21,24,0.05)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[13px] leading-snug flex-wrap">
              <Flame
                className="w-3.5 h-3.5 shrink-0"
                style={{
                  color:
                    dashboard.streakWeeks >= 1 || dashboard.weeklySessionCount >= 1
                      ? palette.sage
                      : palette.inkMuted,
                }}
                strokeWidth={2}
              />
              <span className="font-semibold" style={{ color: palette.inkPrimary }}>
                {dashboard.streakWeeks >= 1
                  ? `${pluralize(dashboard.streakWeeks, 'week')} streak`
                  : dashboard.weeklySessionCount >= 1
                    ? `Week ${dashboard.programWeek} active`
                    : 'Start your week'}
              </span>
              <span style={{ color: palette.hairlineStrong }}>·</span>
              <span className="font-mono-num" style={{ color: palette.inkSecondary }}>
                <strong style={{ color: palette.inkPrimary }}>{dashboard.weeklySessionCount}</strong>
                {` of ${dashboard.weeklySessionTarget} workouts`}
              </span>
            </div>
            <div className="text-[12px] leading-snug" style={{ color: palette.inkTertiary }}>
              {pluralize(weeklyCompletedSets, 'working set')} logged this week
            </div>
          </div>

          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.inkMuted }} />
        </div>

        {/* Exact Weekday M T W T F S S Activity Strip */}
        <div className="grid grid-cols-7 gap-1 pt-2 border-t" style={{ borderColor: palette.hairline }} aria-label="This week's workouts">
          {dashboard.cadenceDays.map((slot) => (
            <div key={slot.dateKey} className="flex flex-col items-center gap-1.5">
              <span
                className="font-mono-num text-[10.5px] font-semibold"
                style={{
                  color: slot.isToday
                    ? palette.inkPrimary
                    : slot.isCompleted
                      ? palette.inkSecondary
                      : palette.inkMuted,
                }}
              >
                {slot.letter}
              </span>
              <span
                className="w-2.5 h-2.5 rounded-full border transition-colors"
                style={{
                  backgroundColor: slot.isCompleted
                    ? palette.sage
                    : slot.isActive
                      ? palette.sageSoft
                      : 'transparent',
                  borderColor: slot.isCompleted
                    ? palette.sage
                    : slot.isToday
                      ? palette.inkPrimary
                      : palette.hairlineStrong,
                }}
              />
            </div>
          ))}
        </div>
      </TactilePress>

      {/* Active-Session Overwrite Confirmation Sheet */}
      <PhysicsSheet
        open={pendingOverwriteEmpty}
        onClose={() => setPendingOverwriteEmpty(false)}
        title="Replace active workout?"
        subtitle={
          activeSession
            ? `You currently have "${activeSession.name}" in progress. Starting an empty session will replace it.`
            : undefined
        }
      >
        <div className="space-y-2.5 pb-2">
          <TactilePress
            hapticFeedback="light"
            onPress={() => void executeStartEmpty()}
            className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center"
            style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
          >
            Start Empty Workout
          </TactilePress>
          <TactilePress
            hapticFeedback="tick"
            onPress={() => {
              setPendingOverwriteEmpty(false);
              onStartWorkout();
            }}
            className="w-full h-[48px] rounded-full border text-[14px] font-medium flex items-center justify-center"
            style={{
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
              backgroundColor: 'transparent',
            }}
          >
            Resume Current Session
          </TactilePress>
        </div>
      </PhysicsSheet>

      {/* Pre-Workout Session Preview Sheet (Decision 1) */}
      <PreWorkoutPreviewSheet
        open={Boolean(previewDay)}
        onClose={() => setPreviewDay(null)}
        day={previewDay}
        dateKey={todayKey}
        onBeganWorkout={onStartWorkout}
      />

      {/* Muscle Details Sheet */}
      <PhysicsSheet
        open={Boolean(inspectRegion)}
        onClose={() => setInspectRegion(null)}
        title={inspectRegion?.label ?? 'Muscle Details'}
        subtitle={
          inspectRegion
            ? `${inspectRegion.side === 'front' ? 'Front view' : 'Back view'} · Recovery status`
            : undefined
        }
      >
        {inspectRegion &&
          (() => {
            const rec = recoveryMap[inspectRegion.id as FatigueRegionId];
            const freshness = Math.round(rec?.freshnessPct ?? 100);
            const tile = dashboard.muscleTiles.find(
              (t) => t.muscle === inspectRegion.canonicalMuscle
            );
            return (
              <div className="space-y-4 pb-2">
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-[12px] p-3.5 border"
                    style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                  >
                    <div
                      className="text-[11.5px] font-medium"
                      style={{ color: palette.inkTertiary }}
                    >
                      Recovery
                    </div>
                    <div
                      className="font-mono-num text-[26px] font-bold mt-0.5"
                      style={{
                        color:
                          freshness >= 85
                            ? palette.sage
                            : freshness >= 50
                              ? mode === 'dark'
                                ? '#D08452'
                                : '#C97A4A'
                              : mode === 'dark'
                                ? '#D64C56'
                                : '#B83B44',
                      }}
                    >
                      {freshness}%
                    </div>
                  </div>
                  <div
                    className="rounded-[12px] p-3.5 border"
                    style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                  >
                    <div
                      className="text-[11.5px] font-medium"
                      style={{ color: palette.inkTertiary }}
                    >
                      Sets This Week
                    </div>
                    <div
                      className="font-mono-num text-[26px] font-bold mt-0.5"
                      style={{ color: palette.inkPrimary }}
                    >
                      {tile ? `${Math.round(tile.completed)}/${tile.target}` : '0'}
                    </div>
                  </div>
                </div>

                <div>
                  <p
                    className="text-[12.5px] font-semibold mb-2"
                    style={{ color: palette.inkSecondary }}
                  >
                    Exercises for {inspectRegion.label}
                  </p>
                  <div className="space-y-1.5">
                    {regionExercises.map((ex) => (
                      <TactilePress
                        key={ex.id}
                        hapticFeedback="tick"
                        onPress={() => {
                          setInspectRegion(null);
                          onOpenLiftDossier(ex.id);
                        }}
                        className="w-full text-left rounded-[12px] px-3.5 py-3 border flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairline,
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[14px] font-medium leading-snug"
                            style={{ color: palette.inkPrimary }}
                          >
                            {ex.name}
                          </div>
                          <div
                            className="text-[11.5px] capitalize mt-0.5"
                            style={{ color: palette.inkTertiary }}
                          >
                            {ex.equipment} · {(ex.movementPattern ?? 'strength').replace(/_/g, ' ')}
                          </div>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 shrink-0"
                          style={{ color: palette.inkMuted }}
                        />
                      </TactilePress>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}
      </PhysicsSheet>

      {/* Weigh-In Sheet */}
      <PhysicsSheet
        open={weighInOpen}
        onClose={() => setWeighInOpen(false)}
        title="Log Your Weight"
        subtitle={`Saved in ${unit} · Updates your Weight Trend`}
      >
        <div className="space-y-4 pb-2">
          <FlywheelStepper
            label={`Bodyweight (${unit})`}
            displayValue={weighInDisplayVal.toFixed(1)}
            unitLabel={unit}
            numericValueForInput={weighInDisplayVal}
            subtitle={unit === 'kg' ? '±0.1\u00A0kg' : '±0.2\u00A0lb'}
            onStep={(dir) => {
              const inc = unit === 'kg' ? 0.1 : 0.2;
              const minBw = unit === 'lb' ? 55 : 25;
              const maxBw = unit === 'lb' ? 660 : 300;
              setWeighInDisplayVal((prev) =>
                Math.max(minBw, Math.min(maxBw, Math.round((prev + dir * inc) * 10) / 10))
              );
            }}
            onDirectInput={(raw) => {
              const minBw = unit === 'lb' ? 55 : 25;
              const maxBw = unit === 'lb' ? 660 : 300;
              const num = parseSanitizedNumber(raw, { min: minBw, max: maxBw, decimals: 1 });
              if (num !== null) {
                setWeighInDisplayVal(num);
              }
            }}
          />

          <div>
            <label
              htmlFor="weigh-in-note"
              className="block text-[12px] font-semibold mb-1.5"
              style={{ color: palette.inkSecondary }}
            >
              Note (Optional)
            </label>
            <input
              id="weigh-in-note"
              type="text"
              enterKeyHint="done"
              value={weighInNote}
              onChange={(e) => setWeighInNote(e.target.value)}
              placeholder="e.g. Morning before breakfast"
              className="w-full h-[46px] rounded-[14px] border px-3.5 text-[16px] outline-none"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.hairline,
                color: palette.inkPrimary,
              }}
            />
          </div>

          <TactilePress
            onPress={() => void handleSaveWeighIn()}
            className="w-full h-[54px] rounded-full text-[15px] font-semibold shadow-lg"
            style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
          >
            Save Weight
          </TactilePress>
        </div>
      </PhysicsSheet>
    </div>
  );
}
