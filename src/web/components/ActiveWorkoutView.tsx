import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  Reorder,
  useDragControls,
  useMotionValue,
  useSpring,
} from 'motion/react';
import {
  ArrowLeftRight,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Flame,
  GripVertical,
  ListOrdered,
  Lock,
  MoreHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Timer,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { KineticEquipmentRig } from '../../components/logger/KineticEquipmentRig';
import { computeLoadMassFactor } from '../../domain/equipmentRig';
import { EXERCISE_CATALOG, getExerciseById } from '../../domain/exercises/catalog';
import {
  formatElapsedClock,
  formatPrevSet,
} from '../../domain/formatters';
import { isBarbellExercise } from '../../domain/plates';
import { getLocalDateKey } from '../../domain/program';
import { evaluateExerciseProgression } from '../../domain/progression';
import { rankSwapCandidates } from '../../domain/swap';
import { computeTop3EquivalentSwaps } from '../../domain/textImport';
import { computeSessionElapsedSeconds } from '../../domain/timers';
import type { ActiveSession, SetType, WorkoutSet } from '../../domain/types';
import {
  evaluateForgottenSessionGuard,
  getPreviousExerciseSets,
  isWarmupRampEligible,
  resolveSplitDayGhostTarget,
} from '../../domain/workout';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  cardSurfacePhysics,
  concentricRadius,
  displayLoadToKg,
  DUR,
  emitImpulse,
  FlywheelStepper,
  formatClockMMSS,
  formatInlineLoad,
  haptic,
  HelpHint,
  IMPULSE,
  kgToDisplayLoad,
  OdometerNumber,
  parseSanitizedNumber,
  PhysicsSheet,
  pluralize,
  prefersReducedMotion,
  rubberBand,
  ScrubbableRail,
  SlideToLogBar,
  SPRING,
  stepLoadInDisplayUnit,
  SwipeableRow,
  TactilePress,
  TINT,
  useRestTimer,
} from '../motion';

interface QueueReorderRowProps {
  readonly exercise: import('../../domain/types').WorkoutExercise;
  readonly index: number;
  readonly isCurrent: boolean;
  readonly palette: ReturnType<typeof useTheme>['palette'];
  readonly onSelect: () => void;
  readonly onRemove: () => void;
}

interface MachinedSetChipProps {
  readonly setId: string;
  readonly isFocused: boolean;
  readonly isDone: boolean;
  readonly justLogged: boolean;
  readonly chipTag: string;
  readonly chipLoad: string;
  readonly reps: number;
  readonly mode: 'dark' | 'light';
  readonly reduced: boolean;
  readonly palette: ReturnType<typeof useTheme>['palette'];
  readonly registerRef: (el: HTMLButtonElement | null) => void;
  readonly onSelect: () => void;
}

/**
 * Machined Set Chip — True Z-axis depression (+1.6px), shadow collapse, asymmetric
 * 2-stage spring, dual-phase switch audio, and 1px perimeter specular rim (NO dot matrix).
 */
function MachinedSetChip({
  setId,
  isFocused,
  isDone,
  justLogged,
  chipTag,
  chipLoad,
  reps,
  mode,
  reduced,
  palette,
  registerRef,
  onSelect,
}: MachinedSetChipProps) {
  const isDark = mode === 'dark';
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [pressed, setPressed] = useState(false);
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const cancelledRef = useRef(false);

  const pressY = useMotionValue(0);
  const scaleY = useMotionValue(1);
  const scaleX = useMotionValue(1);

  useEffect(() => {
    const el = btnRef.current;
    if (!el) return;
    return cardSurfacePhysics.register(el, {
      mode: 'keycap',
      maxTiltDeg: 0,
      zTravelPx: 0,
      scrollSafe: true,
      driveTransform: false,
    });
  }, []);

  useEffect(() => {
    if (reduced) return;
    if (justLogged) {
      animate(scaleX, 1.04, SPRING.pop);
      animate(scaleY, 1.04, SPRING.pop);
    } else if (!pressed) {
      animate(scaleX, 1, SPRING.pressRelease);
      animate(scaleY, 1, SPRING.pressRelease);
    }
  }, [justLogged, pressed, reduced, scaleX, scaleY]);

  const releaseChip = (cancelled: boolean) => {
    if (!pressed && !downPosRef.current) return;
    downPosRef.current = null;
    setPressed(false);
    if (!reduced) {
      animate(pressY, 0, SPRING.pressRelease);
      animate(scaleY, justLogged ? 1.04 : 1, SPRING.pressRelease);
      animate(scaleX, justLogged ? 1.04 : 1, SPRING.pressRelease);
    }
    if (btnRef.current) {
      cardSurfacePhysics.pointerUp(btnRef.current, cancelled);
    }
  };

  const restShadow = isDark
    ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 2px 5px rgba(0,0,0,0.32)'
    : 'inset 0 1px 0 rgba(255,255,255,0.85), 0 1.5px 4px rgba(20,21,24,0.06)';
  const pressedShadow = isDark
    ? 'inset 0 1.5px 3px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.035), 0 1px 2px rgba(0,0,0,0.3)'
    : 'inset 0 1.5px 3px rgba(20,21,24,0.12), inset 0 1px 0 rgba(255,255,255,0.42), 0 1px 2px rgba(20,21,24,0.04)';

  return (
    <motion.button
      ref={(el) => {
        btnRef.current = el;
        registerRef(el);
      }}
      type="button"
      onPointerDown={(e) => {
        cancelledRef.current = false;
        downPosRef.current = { x: e.clientX, y: e.clientY };
        setPressed(true);
        haptic.pressDown();
        if (btnRef.current) {
          cardSurfacePhysics.pointerDown(btnRef.current, e.clientX, e.clientY, {
            mode: 'keycap',
            maxTiltDeg: 0,
            zTravelPx: 0,
            scrollSafe: true,
            driveTransform: false,
          });
        }
        if (!reduced) {
          animate(pressY, 1.6, SPRING.pressDown);
          animate(scaleY, 0.974, SPRING.pressDown);
          animate(scaleX, 1.008, SPRING.pressDown);
        }
      }}
      onPointerMove={(e) => {
        if (!downPosRef.current) return;
        if (Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y) > 10) {
          cancelledRef.current = true;
          releaseChip(true);
          return;
        }
        if (btnRef.current) {
          cardSurfacePhysics.pointerMove(btnRef.current, e.clientX, e.clientY);
        }
      }}
      onPointerUp={() => releaseChip(false)}
      onPointerCancel={() => {
        cancelledRef.current = true;
        releaseChip(true);
      }}
      onPointerLeave={() => {
        if (downPosRef.current) releaseChip(true);
      }}
      onClick={() => {
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        haptic.releaseClick();
        onSelect();
      }}
      className="relative shrink-0 min-h-[44px] px-3 rounded-[12px] border overflow-visible flex items-center gap-1.5 cursor-pointer select-none"
      style={{
        y: reduced ? 0 : pressY,
        scaleY: reduced ? 1 : scaleY,
        scaleX: reduced ? 1 : scaleX,
        backgroundColor: isFocused ? palette.surfaceElevated : palette.surface,
        borderColor: isDone && !isFocused ? palette.sage : palette.hairline,
        boxShadow: pressed && !reduced ? pressedShadow : restShadow,
        transition: 'box-shadow 85ms ease-out',
      }}
    >
      {/* 1px Anisotropic Milled-Bevel Perimeter Glint (0.00 at rest, zero circular spotlight) */}
      {!reduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
          style={{
            padding: '1px',
            opacity: 'var(--surf-int, 0)',
            background: isDark
              ? 'linear-gradient(var(--bevel-deg, 135deg), transparent 14%, rgba(243,241,234,0.34) 48%, transparent 82%)'
              : 'linear-gradient(var(--bevel-deg, 135deg), transparent 14%, rgba(20,21,24,0.22) 48%, transparent 82%)',
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            maskComposite: 'exclude',
          }}
        />
      )}

      {/* Tight Hairline Echo Outline Hugging Chip Edge on Completion (scale 1 -> 1.07, 240ms, zero spill) */}
      <AnimatePresence>
        {justLogged && !reduced && (
          <motion.span
            key={`echo-${setId}`}
            aria-hidden="true"
            initial={{ scale: 1, opacity: 0.45 }}
            animate={{ scale: 1.07, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute -inset-[1px] rounded-[12px]"
            style={{ border: `1px solid ${palette.sage}` }}
          />
        )}
      </AnimatePresence>

      {/* Shared Gliding Focus Halo */}
      {isFocused && (
        <motion.span
          layoutId="active-set-halo"
          transition={SPRING.thumb}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[12px]"
          style={{
            border: `2px solid ${isDone ? palette.sage : palette.inkPrimary}`,
          }}
        />
      )}

      {/* Strictly Clipped Left-to-right Emerald Fill Sweep */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        <motion.span
          initial={false}
          animate={{ scaleX: isDone ? 1 : 0 }}
          transition={{
            duration: reduced ? 0 : DUR.chipFill / 1000,
            ease: [0.22, 1, 0.36, 1],
          }}
          style={{
            transformOrigin: 'left center',
            backgroundColor: palette.sageSoft,
          }}
          className="pointer-events-none absolute inset-0"
        />
      </span>

      <span className="relative z-10 flex items-center gap-1.5 font-mono-num text-[12.5px]">
        {isDone ? (
          <DrawnCheckmark size={13} strokeWidth={2.7} color={palette.sage} />
        ) : (
          <span
            className="font-bold"
            style={{ color: isFocused ? palette.inkPrimary : palette.inkTertiary }}
          >
            {chipTag}
          </span>
        )}
        <span
          className="font-semibold whitespace-nowrap"
          style={{ color: isDone || isFocused ? palette.inkPrimary : palette.inkSecondary }}
        >
          {chipLoad === '—' ? `— × ${reps}` : `${chipLoad}×${reps}`}
        </span>
      </span>
    </motion.button>
  );
}

/**
 * Guardrail #3: Scroll-safe Reorder.Item (dragListener={false}) with 48x48
 * touch-action: none grip handle + deadzone-locked SwipeableRow for swipe-to-remove.
 */
function QueueReorderRow({
  exercise,
  index,
  isCurrent,
  palette,
  onSelect,
  onRemove,
}: QueueReorderRowProps) {
  const dragControls = useDragControls();
  const doneCount = exercise.sets.filter((s) => s.isCompleted).length;
  const allDone = exercise.sets.length > 0 && doneCount === exercise.sets.length;

  return (
    <Reorder.Item
      value={exercise.id}
      dragListener={false}
      dragControls={dragControls}
      as="div"
      className="list-none"
    >
      <SwipeableRow
        deleteLabel="Remove"
        onDelete={onRemove}
        borderRadius={15}
      >
        <div
          className="rounded-[15px] border flex items-center gap-1 pr-3"
          style={{
            backgroundColor: isCurrent ? palette.surfaceElevated : palette.well,
            borderColor: isCurrent ? palette.inkPrimary : palette.hairline,
          }}
        >
          {/* Dedicated 48x48 drag grip handle — touch-action: none strictly here */}
          <div
            data-drag-handle="true"
            role="button"
            tabIndex={0}
            aria-label={`Drag to reorder ${exercise.name}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              haptic.tick();
              dragControls.start(e);
            }}
            style={{ touchAction: 'none', color: palette.inkTertiary }}
            className="w-[48px] h-[56px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <GripVertical className="w-4 h-4" />
          </div>

          <button
            type="button"
            onClick={onSelect}
            className="min-w-0 flex-1 py-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span
                className="font-mono-num text-[11.5px] font-bold w-4 text-center shrink-0"
                style={{ color: allDone ? palette.sage : palette.inkTertiary }}
              >
                {allDone ? '✓' : index + 1}
              </span>
              <span
                className="text-[14px] font-semibold leading-snug line-clamp-2"
                style={{ color: palette.inkPrimary }}
              >
                {exercise.name}
              </span>
            </div>
            <div
              className="font-mono-num text-[11.5px] pl-6 mt-0.5 capitalize"
              style={{ color: palette.inkTertiary }}
            >
              {doneCount}/{exercise.sets.length} sets ·{' '}
              {(exercise.primaryMuscle ?? 'strength').replace('_', ' ')}
            </div>
          </button>
        </div>
      </SwipeableRow>
    </Reorder.Item>
  );
}

interface ActiveWorkoutViewProps {
  readonly onMinimize: () => void;
  readonly onWorkoutFinished: (workoutId: string) => void;
  readonly onOpenPoster: (workoutId: string) => void;
}

const SET_TYPES: readonly { id: SetType; short: string; label: string }[] = [
  { id: 'working', short: 'S', label: 'Normal' },
  { id: 'warmup', short: 'W', label: 'Warm-up' },
  { id: 'drop', short: 'D', label: 'Drop' },
  { id: 'failure', short: 'F', label: 'Failure' },
];

const EFFORT_OPTIONS = [
  { id: 'none', label: 'Skip' },
  { id: '0', label: '0 Fail' },
  { id: '1', label: '1' },
  { id: '2', label: '2' },
  { id: '3', label: '3' },
  { id: '4', label: '4+' },
] as const;

interface PendingAutoNextExercise {
  readonly completedName: string;
  readonly targetIndex: number;
  readonly targetName: string;
  readonly key: number;
}

function estimateE1RM(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  return weightKg * (1 + reps / 30);
}

function friendlyEffortLabel(rir: number | null | undefined): string {
  if (rir === null || rir === undefined) return 'Reps Left: Not set';
  if (rir === 0) return 'Reps Left: 0 (Failure)';
  if (rir >= 4) return 'Reps Left: 4+';
  return `Reps Left: ${rir}`;
}

function friendlySetTypeLabel(setType: SetType): string {
  const base = SET_TYPES.find((t) => t.id === setType)?.label ?? 'Normal';
  return `${base} Set`;
}

function DrawnCheckmark({
  size = 16,
  strokeWidth = 2.5,
  color = 'currentColor',
}: {
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const reduced = prefersReducedMotion();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <motion.path
        d="M3.5 9.5L7.3 13.2L14.8 5.2"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduced ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

function RestProgressRing({
  progressPct,
  isExpired,
  isUrgent,
  accentColor,
  trackColor,
  urgentColor,
}: {
  progressPct: number;
  isExpired: boolean;
  isUrgent: boolean;
  accentColor: string;
  trackColor: string;
  urgentColor: string;
}) {
  const r = 13;
  const circ = 2 * Math.PI * r;
  const remainingRatio = Math.max(0, Math.min(1, 1 - progressPct));
  const strokeDashoffset = circ * (1 - remainingRatio);
  const strokeColor = isExpired ? accentColor : isUrgent ? urgentColor : accentColor;

  return (
    <svg width="32" height="32" viewBox="0 0 32 32" className="shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="16" cy="16" r={r} fill="none" stroke={trackColor} strokeWidth="2.8" />
      <circle
        cx="16"
        cy="16"
        r={r}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={isExpired ? 0 : strokeDashoffset}
        style={{ transition: 'stroke-dashoffset 220ms linear, stroke 200ms ease' }}
      />
    </svg>
  );
}


const ActiveElapsedClock = React.memo(function ActiveElapsedClock({
  session,
}: {
  readonly session: ActiveSession;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (session.isPaused) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session.isPaused, session.id]);

  return <>{formatElapsedClock(computeSessionElapsedSeconds(session, nowMs))}</>;
});

export function ActiveWorkoutView({
  onMinimize,
  onWorkoutFinished,
  onOpenPoster,
}: ActiveWorkoutViewProps) {
  const { palette, mode } = useTheme();
  const reduced = prefersReducedMotion();

  const unit = usePreferencesStore((s) => s.unit);
  const barWeightKg = usePreferencesStore((s) => s.barWeightKg);
  const availablePlatesKg = usePreferencesStore((s) => s.availablePlatesKg);
  const weightIncrementKg = usePreferencesStore((s) => s.weightIncrementKg);
  const weightIncrementLb = usePreferencesStore((s) => s.weightIncrementLb);
  const autoAdvanceEnabled = usePreferencesStore((s) => s.autoAdvanceExercise);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const lastDeletedSet = useActiveSessionStore((s) => s.lastDeletedSet);
  const lastLoggedSetCursor = useActiveSessionStore((s) => s.lastLoggedSetCursor);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const exerciseSetupPins = useActiveSessionStore((s) => s.exerciseSetupPins);
  const exerciseBaselines = useActiveSessionStore((s) => s.exerciseBaselines);
  const focusedExerciseIndex = useActiveSessionStore((s) => s.focusedExerciseIndex);
  const focusedSetIndex = useActiveSessionStore((s) => s.focusedSetIndex);

  const setActiveFocusCursor = useActiveSessionStore((s) => s.setActiveFocusCursor);
  const setAutoAdvanceExercise = useActiveSessionStore((s) => s.setAutoAdvanceExercise);
  const logSet = useActiveSessionStore((s) => s.logSet);
  const updateSetValues = useActiveSessionStore((s) => s.updateSetValues);
  const updateSetType = useActiveSessionStore((s) => s.updateSetType);
  const applyExercisePrescription = useActiveSessionStore((s) => s.applyExercisePrescription);
  const setManualExerciseBaseline = useActiveSessionStore((s) => s.setManualExerciseBaseline);
  const addSetToExercise = useActiveSessionStore((s) => s.addSetToExercise);
  const duplicateSet = useActiveSessionStore((s) => s.duplicateSet);
  const deleteSet = useActiveSessionStore((s) => s.deleteSet);
  const undoDeleteSet = useActiveSessionStore((s) => s.undoDeleteSet);
  const unlogLastCompletedSet = useActiveSessionStore((s) => s.unlogLastCompletedSet);
  const insertWarmupRamp = useActiveSessionStore((s) => s.insertWarmupRamp);
  const swapExercise = useActiveSessionStore((s) => s.swapExercise);
  const swapExerciseWithLoad = useActiveSessionStore((s) => s.swapExerciseWithLoad);
  const saveExerciseSetupPin = useActiveSessionStore((s) => s.saveExerciseSetupPin);
  const moveExercise = useActiveSessionStore((s) => s.moveExercise);
  const addExerciseToSession = useActiveSessionStore((s) => s.addExerciseToSession);
  const removeExercise = useActiveSessionStore((s) => s.removeExercise);
  const pauseSession = useActiveSessionStore((s) => s.pauseSession);
  const resumeSession = useActiveSessionStore((s) => s.resumeSession);
  const startRest = useActiveSessionStore((s) => s.startRest);
  const finishWorkout = useActiveSessionStore((s) => s.finishWorkout);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);
  const clearCompletedSummary = useActiveSessionStore((s) => s.clearCompletedSummary);

  const rest = useRestTimer();

  const [slideDir, setSlideDir] = useState(1);
  const [recoilKey, setRecoilKey] = useState(0);
  const [ctaConfirmText, setCtaConfirmText] = useState<string | null>(null);
  const [justLoggedSetId, setJustLoggedSetId] = useState<string | null>(null);
  const [justCompletedLiftId, setJustCompletedLiftId] = useState<string | null>(null);
  const [prBannerText, setPrBannerText] = useState<string | null>(null);

  // Clean above-the-fold collapsible secondary controls drawer
  const [showEffortDrawer, setShowEffortDrawer] = useState(false);

  // Guardrail #6: Compact inline Setup Pin editor
  const [editingSetupPin, setEditingSetupPin] = useState(false);
  const [setupPinDraft, setSetupPinDraft] = useState('');

  // Guardrail #4: Ephemeral in-memory Pocket Guard lock (never persisted)
  const [pocketGuardLocked, setPocketGuardLocked] = useState(false);
  const [pocketSlideProgress, setPocketSlideProgress] = useState(0);
  const pocketTrackRef = useRef<HTMLDivElement | null>(null);
  const pocketDragRef = useRef<{ active: boolean; startX: number; trackWidth: number }>({
    active: false,
    startX: 0,
    trackWidth: 240,
  });

  // Interruptible next-exercise banner
  const [pendingNextEx, setPendingNextEx] = useState<PendingAutoNextExercise | null>(null);
  const [allExercisesDoneBanner, setAllExercisesDoneBanner] = useState(false);
  const [dirtySetId, setDirtySetId] = useState<string | null>(null);
  const [weightWarning, setWeightWarning] = useState<string | null>(null);
  const [weightErrorShakeKey, setWeightErrorShakeKey] = useState<number>(0);
  const [undoToastText, setUndoToastText] = useState<string | null>(null);

  // PhysicsSheets
  const [queueOpen, setQueueOpen] = useState(false);
  const [addExerciseOpen, setAddExerciseOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [liftMenuOpen, setLiftMenuOpen] = useState(false);
  const [finishSheetOpen, setFinishSheetOpen] = useState(false);
  const [discardConfirmArmed, setDiscardConfirmArmed] = useState(false);
  const [sessionNotes, setSessionNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [swapSearchQuery, setSwapSearchQuery] = useState('');

  // Guardrail #5 & Pillar 6: Finish Completion-Time, Duration & Forgotten-Session Guard state
  const [finishOpenedAtMs, setFinishOpenedAtMs] = useState<number>(() => Date.now());
  const [finishCompletedAtMs, setFinishCompletedAtMs] = useState<number>(() => Date.now());
  const [finishDurationMin, setFinishDurationMin] = useState<number>(45);
  const [showFinishTimeEditor, setShowFinishTimeEditor] = useState(false);
  const [trimmedToLastSet, setTrimmedToLastSet] = useState(false);
  const [baselineSavedNotice, setBaselineSavedNotice] = useState(false);

  // Horizontal swipe-to-switch exercise motion values
  const swipeXRaw = useMotionValue(0);
  const swipeX = useSpring(swipeXRaw, SPRING.settle);
  const swipeGestureRef = useRef<{
    active: boolean;
    locked: 'none' | 'horizontal' | 'vertical';
    startX: number;
    startY: number;
  }>({ active: false, locked: 'none', startX: 0, startY: 0 });

  const dockPillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const setChipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ctaTimerRef = useRef<number | null>(null);
  const prTimerRef = useRef<number | null>(null);
  const undoToastTimerRef = useRef<number | null>(null);
  const weightWarnTimerRef = useRef<number | null>(null);
  const autoNextSetTimerRef = useRef<number | null>(null);
  const autoNextExTimerRef = useRef<number | null>(null);
  const loggingLockRef = useRef<boolean>(false);
  const finishingLockRef = useRef<boolean>(false);

  const clearAutoTimers = useCallback(() => {
    if (autoNextSetTimerRef.current) {
      window.clearTimeout(autoNextSetTimerRef.current);
      autoNextSetTimerRef.current = null;
    }
    if (autoNextExTimerRef.current) {
      window.clearTimeout(autoNextExTimerRef.current);
      autoNextExTimerRef.current = null;
    }
  }, []);

  const cancelAutoNext = useCallback(() => {
    clearAutoTimers();
    setPendingNextEx(null);
  }, [clearAutoTimers]);

  // Guardrail #4: Global pointercancel / blur / visibilitychange teardown for Pocket Guard slider
  useEffect(() => {
    if (!pocketGuardLocked) return;
    const resetPocketSlide = () => {
      if (pocketDragRef.current.active) {
        pocketDragRef.current.active = false;
        setPocketSlideProgress(0);
      }
    };
    window.addEventListener('blur', resetPocketSlide);
    window.addEventListener('pointercancel', resetPocketSlide);
    document.addEventListener('visibilitychange', resetPocketSlide);
    return () => {
      window.removeEventListener('blur', resetPocketSlide);
      window.removeEventListener('pointercancel', resetPocketSlide);
      document.removeEventListener('visibilitychange', resetPocketSlide);
    };
  }, [pocketGuardLocked]);

  // Audit Point 22: Screen Wake Lock while active workout logger is mounted
  useEffect(() => {
    if (!activeSession || typeof navigator === 'undefined') return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let disposed = false;

    const acquire = async () => {
      try {
        const wl = (navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        }).wakeLock;
        if (!wl || disposed || document.visibilityState !== 'visible') return;
        sentinel = await wl.request('screen');
      } catch {
        // Silently ignore if browser blocks Wake Lock in preview iframe
      }
    };

    void acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) {
        void sentinel.release().catch(() => undefined);
      }
    };
  }, [activeSession?.id]);

  useEffect(() => {
    return () => {
      if (ctaTimerRef.current) window.clearTimeout(ctaTimerRef.current);
      if (prTimerRef.current) window.clearTimeout(prTimerRef.current);
      if (undoToastTimerRef.current) window.clearTimeout(undoToastTimerRef.current);
      if (weightWarnTimerRef.current) window.clearTimeout(weightWarnTimerRef.current);
      clearAutoTimers();
    };
  }, [clearAutoTimers]);

  useEffect(() => {
    if (!justLoggedSetId) return;
    const id = window.setTimeout(() => setJustLoggedSetId(null), 270);
    return () => window.clearTimeout(id);
  }, [justLoggedSetId]);

  useEffect(() => {
    if (!justCompletedLiftId) return;
    const id = window.setTimeout(() => setJustCompletedLiftId(null), 200);
    return () => window.clearTimeout(id);
  }, [justCompletedLiftId]);

  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);

  const exercisesCount = activeSession?.exercises.length ?? 0;
  const safeExIdx = exercisesCount > 0 ? Math.min(focusedExerciseIndex, exercisesCount - 1) : 0;
  const focusedExercise = activeSession?.exercises[safeExIdx] ?? null;
  const focusedDef = focusedExercise
    ? getExerciseById(focusedExercise.exerciseId, customExercises)
    : null;

  const isBodyweightLift = Boolean(focusedExercise?.bodyweight || focusedDef?.bodyweight);
  const setsCount = focusedExercise?.sets.length ?? 0;
  const safeSetIdx = setsCount > 0 ? Math.min(focusedSetIndex, setsCount - 1) : 0;
  const focusedSet: WorkoutSet | null = focusedExercise?.sets[safeSetIdx] ?? null;

  // Smoothly center active dock pill & active set chip whenever focus changes
  useEffect(() => {
    if (!focusedExercise) return;
    const pillEl = dockPillRefs.current[focusedExercise.id];
    if (pillEl && typeof pillEl.scrollIntoView === 'function') {
      pillEl.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [focusedExercise?.id, reduced]);

  useEffect(() => {
    if (!focusedSet) return;
    const chipEl = setChipRefs.current[focusedSet.id];
    if (chipEl && typeof chipEl.scrollIntoView === 'function') {
      chipEl.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [focusedSet?.id, reduced]);

  // Reset Pocket Guard slider cleanly on window blur (Guardrail #4)
  useEffect(() => {
    if (!pocketGuardLocked) return;
    const resetDrag = () => {
      pocketDragRef.current.active = false;
      setPocketSlideProgress(0);
    };
    window.addEventListener('blur', resetDrag);
    return () => window.removeEventListener('blur', resetDrag);
  }, [pocketGuardLocked]);

  // Close inline Setup Pin editor whenever focused exercise changes
  useEffect(() => {
    setEditingSetupPin(false);
  }, [focusedExercise?.exerciseId]);

  const switchToExercise = useCallback(
    (nextIdx: number) => {
      if (!activeSession || nextIdx < 0 || nextIdx >= activeSession.exercises.length) return;
      if (nextIdx === safeExIdx) return;
      clearAutoTimers();
      setPendingNextEx(null);
      setAllExercisesDoneBanner(false);
      setDirtySetId(null);
      setShowEffortDrawer(false);
      setEditingSetupPin(false);
      setSlideDir(nextIdx > safeExIdx ? 1 : -1);
      haptic.tick();
      const targetEx = activeSession.exercises[nextIdx];
      const firstIncomplete = targetEx?.sets.findIndex((s) => !s.isCompleted) ?? -1;
      const targetSetIdx =
        firstIncomplete >= 0 ? firstIncomplete : Math.max(0, (targetEx?.sets.length ?? 1) - 1);
      setActiveFocusCursor(nextIdx, targetSetIdx);
    },
    [activeSession, safeExIdx, setActiveFocusCursor, clearAutoTimers],
  );

  // Horizontal swipe gesture on the lift stage to switch exercises seamlessly (Audit Point 21: never fights steppers/rails/horizontal strips)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'button, input, textarea, select, [role="tablist"], [role="radiogroup"], [role="slider"], [role="spinbutton"], [data-no-stage-swipe="true"], .rail, .lift-tray-scroll, .wheel-zone, .rig-card',
      )
    ) {
      return;
    }
    swipeGestureRef.current = {
      active: true,
      locked: 'none',
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = swipeGestureRef.current;
    if (!g.active || exercisesCount <= 1) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.locked === 'none') {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        g.locked = 'horizontal';
      } else if (Math.abs(dy) > 12) {
        g.locked = 'vertical';
        return;
      }
    }
    if (g.locked === 'horizontal' && !reduced) {
      const atStart = safeExIdx === 0 && dx > 0;
      const atEnd = safeExIdx === exercisesCount - 1 && dx < 0;
      swipeXRaw.set(atStart || atEnd ? rubberBand(dx, 56, 0.45) : Math.max(-96, Math.min(96, dx * 0.58)));
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = swipeGestureRef.current;
    if (!g.active) return;
    g.active = false;
    const dx = e.clientX - g.startX;
    swipeXRaw.set(0);

    if (g.locked === 'horizontal' && Math.abs(dx) > 58) {
      if (dx < 0 && safeExIdx < exercisesCount - 1) {
        switchToExercise(safeExIdx + 1);
      } else if (dx > 0 && safeExIdx > 0) {
        switchToExercise(safeExIdx - 1);
      }
    }
    g.locked = 'none';
  };

  const previousSets = useMemo(() => {
    if (!focusedExercise) return [];
    return getPreviousExerciseSets(workouts, focusedExercise.exerciseId, customExercises);
  }, [workouts, focusedExercise, customExercises]);

  const historicalBestE1RM = useMemo(() => {
    if (!focusedExercise) return 0;
    let best = 0;
    for (const w of workouts) {
      for (const ex of w.exercises) {
        if (ex.exerciseId !== focusedExercise.exerciseId) continue;
        for (const s of ex.sets) {
          if (s.isCompleted && s.setType !== 'warmup' && s.weightKg && s.weightKg > 0 && s.reps > 0) {
            const e = estimateE1RM(s.weightKg, s.reps);
            if (e > best) best = e;
          }
        }
      }
    }
    return best;
  }, [workouts, focusedExercise]);

  const prescription = useMemo(() => {
    if (!focusedExercise) return null;
    return evaluateExerciseProgression({
      exercise: focusedExercise,
      workouts,
      customExercises,
      availablePlatesKg,
      unit,
    });
  }, [focusedExercise, workouts, customExercises, availablePlatesKg, unit]);

  // Pillar 6: Split-Day Ghost Target Precedence (same-split > global history > baseline)
  const ghostTarget = useMemo(() => {
    if (!focusedExercise) return null;
    const workingIndex =
      focusedExercise.sets
        .slice(0, safeSetIdx + 1)
        .filter((s) => s.setType !== 'warmup').length - 1;
    const resolved = resolveSplitDayGhostTarget({
      workouts,
      exerciseId: focusedExercise.exerciseId,
      programDayId: activeSession?.programDayId ?? null,
      baselines: exerciseBaselines,
      customExercises,
      setIndex: Math.max(0, workingIndex),
    });
    if (resolved.source === 'none') return null;
    const prefix = resolved.source === 'baseline' ? 'TARGET' : 'LAST';
    const label =
      resolved.weightKg !== null && resolved.weightKg > 0 && resolved.reps && resolved.reps > 0
        ? `${prefix}: ${formatInlineLoad(resolved.weightKg, unit)} × ${resolved.reps}`
        : resolved.reps && resolved.reps > 0
          ? `${prefix}: ${resolved.reps} reps`
          : null;
    if (!label) return null;
    return {
      ...resolved,
      label,
    };
  }, [
    focusedExercise,
    safeSetIdx,
    workouts,
    activeSession?.programDayId,
    exerciseBaselines,
    customExercises,
    unit,
  ]);

  const warmupReferenceKg = focusedSet?.weightKg ?? ghostTarget?.weightKg ?? prescription?.targetKg ?? null;
  const canAddWarmupRamp = useMemo(
    () => (focusedExercise ? isWarmupRampEligible(focusedExercise, warmupReferenceKg) : false),
    [focusedExercise, warmupReferenceKg],
  );

  const forgottenGuard = useMemo(
    () => (finishSheetOpen && activeSession ? evaluateForgottenSessionGuard(activeSession, finishOpenedAtMs) : null),
    [finishSheetOpen, activeSession, finishOpenedAtMs],
  );

  const top3EquivalentSwaps = useMemo(() => {
    if (!swapOpen || !focusedExercise) return [];
    const existingIds = activeSession?.exercises.map((e) => e.exerciseId) ?? [];
    const refKg = focusedSet?.weightKg ?? prescription?.targetKg ?? 0;
    const refReps = focusedSet?.reps && focusedSet.reps > 0 ? focusedSet.reps : 8;
    const latestBw = profile?.weights?.[0]?.weightKg ?? null;
    return computeTop3EquivalentSwaps({
      fromExerciseId: focusedExercise.exerciseId,
      fromWorkingKg: refKg,
      fromReps: refReps,
      gymSetup,
      nowDateKey: getLocalDateKey(Date.now()),
      excludeIds: existingIds,
      workouts,
      customExercises,
      bodyweightKg: latestBw,
    });
  }, [swapOpen, focusedExercise, activeSession, focusedSet, prescription, gymSetup, workouts, customExercises, profile?.weights]);

  const swapCandidates = useMemo(() => {
    if (!swapOpen || !focusedExercise) return [];
    const existingIds = activeSession?.exercises.map((e) => e.exerciseId) ?? [];
    const topIds = new Set(top3EquivalentSwaps.map((t) => t.exerciseId));
    return rankSwapCandidates({
      exerciseId: focusedExercise.exerciseId,
      excludeIds: existingIds,
      customExercises,
      limit: 10,
    }).filter((c) => !topIds.has(c.exerciseId));
  }, [swapOpen, focusedExercise, activeSession, customExercises, top3EquivalentSwaps]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const all = [...EXERCISE_CATALOG, ...customExercises];
    if (!q) return all.slice(0, 36);
    return all
      .filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [searchQuery, customExercises]);

  const activeWeightKg = focusedSet?.weightKg ?? null;
  const isBarbell = Boolean(focusedDef && isBarbellExercise(focusedDef.equipment));
  const activeLoadMassFactor = useMemo(
    () => computeLoadMassFactor(activeWeightKg),
    [activeWeightKg],
  );

  const activeWeightStep = unit === 'lb' ? weightIncrementLb : weightIncrementKg;

  const handleStepWeight = (deltaSteps: number) => {
    if (!focusedSet) return;
    cancelAutoNext();
    setWeightWarning(null);
    if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
    if (focusedSet.weightKg === null) {
      if (deltaSteps < 0) return;
      const startKg = isBodyweightLift
        ? displayLoadToKg(activeWeightStep, unit)
        : isBarbell
          ? barWeightKg
          : displayLoadToKg(unit === 'lb' ? 20 : 10, unit);
      void updateSetValues(safeExIdx, safeSetIdx, { weightKg: startKg });
      return;
    }
    const nextKg = stepLoadInDisplayUnit(focusedSet.weightKg, deltaSteps, unit, activeWeightStep);
    void updateSetValues(safeExIdx, safeSetIdx, { weightKg: nextKg });
  };

  const handleDirectWeight = (raw: string) => {
    if (!focusedSet) return;
    cancelAutoNext();
    setWeightWarning(null);
    const maxDisplay = unit === 'lb' ? 2200 : 1000;
    const parsed = parseSanitizedNumber(raw, { min: 0, max: maxDisplay, decimals: 2 });
    if (parsed === null) return;
    if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
    void updateSetValues(safeExIdx, safeSetIdx, { weightKg: displayLoadToKg(parsed, unit) });
  };

  const handleStepReps = (deltaSteps: number) => {
    if (!focusedSet) return;
    cancelAutoNext();
    if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
    const currentReps = focusedSet.reps && focusedSet.reps >= 1 ? focusedSet.reps : 1;
    const nextReps = Math.max(1, Math.min(200, currentReps + deltaSteps));
    void updateSetValues(safeExIdx, safeSetIdx, { reps: nextReps });
  };

  const handleDirectReps = (raw: string) => {
    if (!focusedSet) return;
    cancelAutoNext();
    const parsed = parseSanitizedNumber(raw, { min: 1, max: 200, decimals: 0 });
    if (parsed === null) return;
    if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
    void updateSetValues(safeExIdx, safeSetIdx, { reps: Math.max(1, Math.round(parsed)) });
  };

  const handleLogOrUpdateSet = async (origin?: { x: number; y: number }) => {
    const resolvedOrigin = origin ?? {
      x: typeof window !== 'undefined' ? window.innerWidth * 0.5 : 200,
      y: typeof window !== 'undefined' ? window.innerHeight * 0.76 : 600,
    };
    if (!focusedExercise || !focusedSet) return;
    // Audit Point 07: Double-tap guard on Log Set
    if (loggingLockRef.current) return;

    clearAutoTimers();
    setPendingNextEx(null);

    const wasAlreadyCompleted = focusedSet.isCompleted;
    if (!wasAlreadyCompleted) {
      setAllExercisesDoneBanner(false);
    }
    const effectiveWeightKg =
      focusedSet.weightKg !== null
        ? focusedSet.weightKg
        : isBodyweightLift
          ? 0
          : prescription?.targetKg ?? null;

    // Weighted non-BW lifts must never silently log BW when load is empty ("—")
    if (!isBodyweightLift && (effectiveWeightKg === null || effectiveWeightKg <= 0)) {
      haptic.error();
      setWeightErrorShakeKey((k) => k + 1);
      setWeightWarning(`Enter a weight in ${unit} before logging this set.`);
      if (weightWarnTimerRef.current) window.clearTimeout(weightWarnTimerRef.current);
      weightWarnTimerRef.current = window.setTimeout(() => setWeightWarning(null), 2600);
      return;
    }

    loggingLockRef.current = true;
    window.setTimeout(() => {
      loggingLockRef.current = false;
    }, 320);
    setWeightWarning(null);

    const effectiveReps = focusedSet.reps > 0 ? focusedSet.reps : prescription?.targetReps ?? 8;

    const wasAlreadyAllComplete =
      focusedExercise.sets.length > 0 && focusedExercise.sets.every((s) => s.isCompleted);

    // Check genuine New Personal Best
    const isWorkingSet = focusedSet.setType !== 'warmup';
    const currentE1RM =
      effectiveWeightKg && effectiveWeightKg > 0 ? estimateE1RM(effectiveWeightKg, effectiveReps) : 0;
    const isNewPR =
      !wasAlreadyCompleted &&
      isWorkingSet &&
      historicalBestE1RM > 0 &&
      currentE1RM > historicalBestE1RM * 1.005;

    // 1. Immediate unmistakable tactile feedback: CTA morph + stepper recoil + chip pop
    setCtaConfirmText(wasAlreadyCompleted ? 'Set Updated' : `Set ${focusedSet.setNumber} Logged`);
    setRecoilKey((k) => k + 1);
    setJustLoggedSetId(focusedSet.id);

    if (!wasAlreadyCompleted) {
      setUndoToastText(`Set ${focusedSet.setNumber} logged`);
      if (undoToastTimerRef.current) window.clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = window.setTimeout(() => setUndoToastText(null), 4000);
    }

    if (ctaTimerRef.current) window.clearTimeout(ctaTimerRef.current);
    ctaTimerRef.current = window.setTimeout(() => {
      setCtaConfirmText(null);
    }, DUR.ctaCheckMorph + 220);

    // 2. Emit restrained acoustic wavefront on earned moments (PR or Set Log)
    if (isNewPR) {
      haptic.success();
      emitImpulse(resolvedOrigin.x, resolvedOrigin.y, 1.0, IMPULSE.WAVEFRONT, TINT.GOLD);
      setPrBannerText(
        `New Personal Best · ${formatInlineLoad(effectiveWeightKg ?? 0, unit)} × ${effectiveReps}`
      );
      if (prTimerRef.current) window.clearTimeout(prTimerRef.current);
      prTimerRef.current = window.setTimeout(() => setPrBannerText(null), 3200);
    } else {
      haptic.light();
      emitImpulse(resolvedOrigin.x, resolvedOrigin.y, 0.72, IMPULSE.WAVEFRONT, TINT.POSITIVE);
    }

    await logSet({
      exerciseIndex: safeExIdx,
      setIndex: safeSetIdx,
      weightKg: effectiveWeightKg,
      reps: effectiveReps,
      rir: focusedSet.rir,
      setType: focusedSet.setType,
      nowMs: Date.now(),
      autoStartRest: !wasAlreadyCompleted,
    });

    setDirtySetId(null);

    const latestSession = useActiveSessionStore.getState().activeSession;
    const updatedEx = latestSession?.exercises[safeExIdx];
    if (!latestSession || !updatedEx) return;

    const latestAllDone =
      latestSession.exercises.length > 0 &&
      latestSession.exercises.every(
        (ex) => ex.sets.length > 0 && ex.sets.every((s) => s.isCompleted),
      );

    // If user was only editing a previously logged set, stay cleanly in place (and preserve all-done banner if entire workout is done)
    if (wasAlreadyCompleted) {
      if (latestAllDone) setAllExercisesDoneBanner(true);
      return;
    }

    const nowAllComplete =
      updatedEx.sets.length > 0 && updatedEx.sets.every((s) => s.isCompleted);

    if (!wasAlreadyAllComplete && nowAllComplete) {
      setJustCompletedLiftId(updatedEx.id);
    }

    // 3. Choreographed Auto-Next Set (380ms) OR Non-Ambush Interruptible Auto-Next Exercise (Guardrail #6)
    if (!autoAdvanceEnabled) return;

    const nextUnfinishedInLift = updatedEx.sets.findIndex(
      (s, idx) => idx > safeSetIdx && !s.isCompleted
    );
    const anyUnfinishedInLift =
      nextUnfinishedInLift >= 0
        ? nextUnfinishedInLift
        : updatedEx.sets.findIndex((s) => !s.isCompleted);

    if (anyUnfinishedInLift >= 0) {
      autoNextSetTimerRef.current = window.setTimeout(() => {
        setActiveFocusCursor(safeExIdx, anyUnfinishedInLift);
      }, reduced ? 40 : DUR.autoNextSet);
      return;
    }

    // Current exercise is 100% finished! Auto-advance smoothly to the next incomplete exercise
    // and keep a 6-second cross-exercise Undo pill so zero manual tapping is required.
    const nextIncompleteExIdx = (() => {
      for (let i = safeExIdx + 1; i < latestSession.exercises.length; i++) {
        if (latestSession.exercises[i].sets.some((s) => !s.isCompleted)) return i;
      }
      for (let i = 0; i < safeExIdx; i++) {
        if (latestSession.exercises[i].sets.some((s) => !s.isCompleted)) return i;
      }
      return -1;
    })();

    if (nextIncompleteExIdx >= 0) {
      const targetEx = latestSession.exercises[nextIncompleteExIdx];
      setUndoToastText(`Logged ${updatedEx.name} · Set ${focusedSet.setNumber}`);
      if (undoToastTimerRef.current) window.clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = window.setTimeout(() => setUndoToastText(null), 6000);

      autoNextExTimerRef.current = window.setTimeout(() => {
        setPendingNextEx(null);
        setShowEffortDrawer(false);
        setSlideDir(nextIncompleteExIdx > safeExIdx ? 1 : -1);
        const firstIncomplete = targetEx.sets.findIndex((s) => !s.isCompleted);
        haptic.tick();
        setActiveFocusCursor(nextIncompleteExIdx, Math.max(0, firstIncomplete));
      }, reduced ? 80 : 420);
    } else {
      setAllExercisesDoneBanner(true);
    }
  };

  const openFinishSheet = () => {
    const now = Date.now();
    const elapsedSec = activeSession ? computeSessionElapsedSeconds(activeSession, now) : 0;
    setFinishOpenedAtMs(now);
    setFinishCompletedAtMs(now);
    setFinishDurationMin(Math.max(1, Math.min(360, Math.round(elapsedSec / 60) || 1)));
    setShowFinishTimeEditor(false);
    setTrimmedToLastSet(false);
    setDiscardConfirmArmed(false);
    setFinishSheetOpen(true);
  };

  const handleFinishSession = async (origin: { x: number; y: number }) => {
    if (finishingLockRef.current) return;
    finishingLockRef.current = true;
    window.setTimeout(() => {
      finishingLockRef.current = false;
    }, 350);

    clearAutoTimers();
    setPendingNextEx(null);
    setAllExercisesDoneBanner(false);
    const now = Date.now();
    const clampedEndMs = Math.min(now, finishCompletedAtMs);
    const clampedDuration = Math.max(1, Math.min(360, Math.round(finishDurationMin) || 1));
    const res = await finishWorkout({
      overrideDurationMinutes: clampedDuration,
      overrideCompletedAtMs: clampedEndMs,
      notes: sessionNotes.trim() || undefined,
      nowMs: now,
    });
    setFinishSheetOpen(false);
    setDiscardConfirmArmed(false);
    if (res) {
      haptic.success();
      emitImpulse(origin.x, origin.y, 1.0, IMPULSE.WAVEFRONT, TINT.GOLD);
    }
  };

  // Next unfinished set in this lift or next unfinished exercise in this workout (must stay above early returns!)
  const nextUnfinishedSetIdx = useMemo(() => {
    if (!focusedExercise) return -1;
    const after = focusedExercise.sets.findIndex((s, idx) => idx > safeSetIdx && !s.isCompleted);
    if (after >= 0) return after;
    return focusedExercise.sets.findIndex((s) => !s.isCompleted);
  }, [focusedExercise, safeSetIdx]);

  const nextIncompleteExercise = useMemo(() => {
    if (!activeSession) return null;
    for (let i = safeExIdx + 1; i < activeSession.exercises.length; i++) {
      if (activeSession.exercises[i].sets.some((s) => !s.isCompleted)) {
        return { index: i, name: activeSession.exercises[i].name };
      }
    }
    for (let i = 0; i < safeExIdx; i++) {
      if (activeSession.exercises[i].sets.some((s) => !s.isCompleted)) {
        return { index: i, name: activeSession.exercises[i].name };
      }
    }
    return null;
  }, [activeSession, safeExIdx]);

  // Completed Workout Celebration Summary
  if (!activeSession && lastCompletedSummary) {
    const totalLogged = lastCompletedSummary.workout.exercises.reduce(
      (sum, e) => sum + e.sets.filter((s) => s.isCompleted).length,
      0,
    );
    return (
      <div className="min-h-dvh flex items-center justify-center px-4 py-8">
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 18, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={SPRING.settle}
          className="w-full rounded-[24px] border p-6 text-center space-y-5"
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.hairlineStrong,
            boxShadow:
              mode === 'dark'
                ? 'inset 0 1px 0 rgba(255,255,255,0.08), 0 20px 50px rgba(0,0,0,0.58)'
                : '0 12px 32px rgba(20,21,24,0.12)',
          }}
        >
          <div className="flex justify-center">
            <motion.div
              initial={reduced ? false : { scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={SPRING.pop}
              className="w-16 h-16 rounded-full border-2 flex items-center justify-center"
              style={{
                backgroundColor: palette.sageSoft,
                borderColor: palette.sage,
              }}
            >
              <DrawnCheckmark size={30} strokeWidth={2.6} color={palette.sage} />
            </motion.div>
          </div>

          <div>
            <p className="text-[12px] font-semibold" style={{ color: palette.sage }}>
              Workout Saved!
            </p>
            <h2
              className="font-display text-[28px] font-medium leading-tight mt-1"
              style={{ color: palette.inkPrimary }}
            >
              {lastCompletedSummary.workout.name}
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div
              className="rounded-[15px] p-3 border"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="font-mono-num text-[19px] font-bold" style={{ color: palette.inkPrimary }}>
                {lastCompletedSummary.workout.durationMinutes}&nbsp;min
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: palette.inkTertiary }}>
                Duration
              </div>
            </div>
            <div
              className="rounded-[15px] p-3 border"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="font-mono-num text-[19px] font-bold" style={{ color: palette.inkPrimary }}>
                {totalLogged}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: palette.inkTertiary }}>
                {totalLogged === 1 ? 'Set Done' : 'Sets Done'}
              </div>
            </div>
            <div
              className="rounded-[15px] p-3 border"
              style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
            >
              <div className="font-mono-num text-[19px] font-bold" style={{ color: palette.sage }}>
                {lastCompletedSummary.prCount}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: palette.inkTertiary }}>
                {lastCompletedSummary.prCount === 1 ? 'New Best' : 'New Bests'}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <TactilePress
              hapticFeedback="light"
              onPress={() => {
                const wId = lastCompletedSummary.workout.id;
                clearCompletedSummary();
                onWorkoutFinished(wId);
              }}
              className="w-full h-[54px] rounded-full text-[15px] font-semibold"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              Back to Home
            </TactilePress>
            <TactilePress
              hapticFeedback="tick"
              onPress={() => {
                const wId = lastCompletedSummary.workout.id;
                clearCompletedSummary();
                onOpenPoster(wId);
              }}
              className="w-full h-[46px] rounded-[14px] border text-[13.5px] font-medium"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
                color: palette.inkPrimary,
              }}
            >
              Create Share Card
            </TactilePress>
          </div>
        </motion.div>
      </div>
    );
  }

  if (!activeSession) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-4">
        <TactilePress
          hapticFeedback="tick"
          onPress={() => onMinimize()}
          className="h-[46px] px-5 rounded-full border text-sm font-medium"
          style={{
            borderColor: palette.hairlineStrong,
            backgroundColor: palette.surface,
            color: palette.inkPrimary,
          }}
        >
          Back to Home
        </TactilePress>
      </div>
    );
  }

  const completedSetsTotal = activeSession.exercises.reduce(
    (sum, ex) => sum + ex.sets.filter((s) => s.isCompleted).length,
    0,
  );
  const totalSetsCount = activeSession.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
  const sessionProgressPct =
    totalSetsCount > 0 ? Math.round((completedSetsTotal / totalSetsCount) * 100) : 0;

  const weightDisplayStr = (() => {
    if (!focusedSet) return '—';
    if (isBodyweightLift && (focusedSet.weightKg === null || focusedSet.weightKg === 0)) {
      return 'Bodyweight';
    }
    if (focusedSet.weightKg === null) return '—';
    const val = kgToDisplayLoad(focusedSet.weightKg, unit);
    return Number.isInteger(val) ? String(val) : val.toFixed(1);
  })();

  const weightNumericForInput =
    focusedSet && focusedSet.weightKg !== null ? kgToDisplayLoad(focusedSet.weightKg, unit) : null;

  const prevSetForFocused = previousSets[safeSetIdx] ?? previousSets[previousSets.length - 1] ?? null;
  const canUndo =
    Boolean(lastDeletedSet || lastLoggedSetCursor) &&
    (completedSetsTotal > 0 || Boolean(lastDeletedSet));

  const focusedEffortValue =
    focusedSet?.rir === null || focusedSet?.rir === undefined
      ? 'none'
      : focusedSet.rir >= 4
        ? '4'
        : String(focusedSet.rir);

  const dockOuterRadius = 22;
  const dockPadding = 5;
  const dockInnerRadius = concentricRadius(dockOuterRadius, dockPadding);
  const isRestUrgent = rest.isActive && !rest.isExpired && rest.remainingSeconds <= 5;
  const isEverySetCompleted = totalSetsCount > 0 && completedSetsTotal === totalSetsCount;
  const isFocusedSetDirty = Boolean(focusedSet && dirtySetId === focusedSet.id);

  const heroCtaMode: 'log' | 'update' | 'nextSet' | 'nextExercise' | 'finish' = !focusedSet
    ? 'log'
    : !focusedSet.isCompleted
      ? 'log'
      : isFocusedSetDirty
        ? 'update'
        : isEverySetCompleted
          ? 'finish'
          : nextUnfinishedSetIdx >= 0
            ? 'nextSet'
            : nextIncompleteExercise
              ? 'nextExercise'
              : 'finish';

  return (
    <div className="min-h-dvh pb-[176px]">
      {/* Opaque Matte Sticky Header + Progress Hairline + Slim 38px Rest Bar */}
      <header
        className="sticky top-0 z-30 border-b"
        style={{
          paddingTop: 'max(8px, env(safe-area-inset-top))',
          backgroundColor: palette.canvas,
          borderColor: palette.hairline,
        }}
      >
        <div className="px-4 pb-1.5 space-y-1">
          {/* Row 1: Compact Controls + Single-Line Workout Title (zero orphan letters) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <TactilePress
                hapticFeedback="tick"
                onPress={() => onMinimize()}
                aria-label="Minimize workout"
                className="w-[36px] h-[36px] rounded-[11px] border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                  color: palette.inkSecondary,
                }}
              >
                <ChevronDown className="w-4 h-4" strokeWidth={2} />
              </TactilePress>
              <div
                className="font-display text-[16px] font-medium leading-tight tracking-tight min-w-0 flex-1 whitespace-nowrap truncate"
                style={{ color: palette.inkPrimary }}
              >
                {activeSession.name}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <TactilePress
                hapticFeedback="tick"
                onPress={() => {
                  setPocketSlideProgress(0);
                  setPocketGuardLocked(true);
                }}
                aria-label="Engage Pocket Guard screen lock"
                className="w-[36px] h-[36px] rounded-[11px] border flex items-center justify-center"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                  color: palette.inkSecondary,
                }}
              >
                <Lock className="w-3.5 h-3.5" strokeWidth={2} />
              </TactilePress>
              <TactilePress
                hapticFeedback="tick"
                onPress={() => (activeSession.isPaused ? void resumeSession() : void pauseSession())}
                aria-label={activeSession.isPaused ? 'Resume workout timer' : 'Pause workout timer'}
                className="w-[36px] h-[36px] rounded-[11px] border flex items-center justify-center"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: activeSession.isPaused ? palette.inkPrimary : palette.hairline,
                  color: activeSession.isPaused ? palette.inkPrimary : palette.inkSecondary,
                }}
              >
                {activeSession.isPaused ? (
                  <Play className="w-3.5 h-3.5 fill-current" strokeWidth={1.9} />
                ) : (
                  <Pause className="w-3.5 h-3.5" strokeWidth={1.9} />
                )}
              </TactilePress>
              <TactilePress
                hapticFeedback="light"
                debounceMs={320}
                onPress={openFinishSheet}
                className="h-[36px] px-3 rounded-[11px] border text-[12.5px] font-semibold"
                style={{
                  backgroundColor:
                    allExercisesDoneBanner || isEverySetCompleted
                      ? palette.ctaFill
                      : palette.surfaceElevated,
                  borderColor:
                    allExercisesDoneBanner || isEverySetCompleted
                      ? palette.ctaFill
                      : palette.hairlineStrong,
                  color:
                    allExercisesDoneBanner || isEverySetCompleted
                      ? palette.ctaInk
                      : palette.inkPrimary,
                }}
              >
                Finish
              </TactilePress>
            </div>
          </div>

          {/* Row 2: Compact Metadata Ribbon */}
          <div
            className="flex items-center justify-between gap-2 pl-[44px] font-mono-num text-[11px] leading-tight"
            style={{ color: palette.inkTertiary }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="shrink-0">
                <ActiveElapsedClock session={activeSession} />
              </span>
              <span>·</span>
              <span className="whitespace-nowrap" style={{ color: completedSetsTotal > 0 ? palette.sage : palette.inkTertiary }}>
                {completedSetsTotal} of {totalSetsCount} sets
              </span>
            </div>
            {activeSession.isPaused && (
              <span className="font-sans text-[11px] font-semibold" style={{ color: palette.inkPrimary }}>
                Paused
              </span>
            )}
          </div>
        </div>

        {/* Live Workout Progress Ribbon */}
        <div className="h-[2.5px] w-full overflow-hidden" style={{ backgroundColor: palette.well }}>
          <motion.div
            animate={{ scaleX: Math.max(0.02, sessionProgressPct / 100) }}
            transition={SPRING.settle}
            className="h-full w-full"
            style={{
              transformOrigin: 'left center',
              backgroundColor: palette.sage,
            }}
          />
        </div>

        {/* Slim Single-Line Rest Timer Bar (keeps wheels + rig cleanly above the fold) */}
        <AnimatePresence initial={false}>
          {rest.isActive && (
            <motion.div
              key="rest-capsule"
              initial={reduced ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={reduced ? undefined : { height: 0, opacity: 0 }}
              transition={SPRING.settle}
              className="overflow-hidden border-t"
              style={{
                backgroundColor: rest.isExpired ? palette.sageSoft : palette.well,
                borderColor: palette.hairline,
              }}
            >
              <div className="px-4 h-[40px] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="scale-[0.76] origin-left -mr-1.5">
                    <RestProgressRing
                      progressPct={rest.progressPct}
                      isExpired={rest.isExpired}
                      isUrgent={isRestUrgent}
                      accentColor={palette.sage}
                      trackColor={palette.hairlineStrong}
                      urgentColor={palette.muscleLoaded}
                    />
                  </div>
                  <div
                    className="font-mono-num text-[13.5px] font-bold leading-none whitespace-nowrap"
                    style={{
                      color: rest.isExpired
                        ? palette.sage
                        : isRestUrgent
                          ? palette.muscleLoaded
                          : palette.inkPrimary,
                    }}
                  >
                    {rest.isExpired ? (
                      'Rest done — go!'
                    ) : (
                      <OdometerNumber value={formatClockMMSS(rest.remainingSeconds)} />
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!rest.isExpired && (
                    <>
                      <TactilePress
                        hapticFeedback="tick"
                        onPress={() => rest.adjust(-15)}
                        className="h-[28px] px-2.5 rounded-[8px] border font-mono-num text-[11px] font-semibold"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairline,
                          color: palette.inkSecondary,
                        }}
                      >
                        -15s
                      </TactilePress>
                      <TactilePress
                        hapticFeedback="tick"
                        onPress={() => rest.adjust(30)}
                        className="h-[28px] px-2.5 rounded-[8px] border font-mono-num text-[11px] font-semibold"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairline,
                          color: palette.inkPrimary,
                        }}
                      >
                        +30s
                      </TactilePress>
                    </>
                  )}
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={() => rest.dismiss()}
                    aria-label={rest.isExpired ? 'Dismiss completed rest timer' : 'Skip rest timer'}
                    className="w-[28px] h-[28px] rounded-[8px] border flex items-center justify-center"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairline,
                      color: rest.isExpired ? palette.sage : palette.inkTertiary,
                    }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </TactilePress>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Main Focused Lift Stage (Above-the-Fold Priority Layout + Horizontal Swipe) */}
      <main
        className="px-4 pt-2.5"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
      >
        {/* Personal Best Celebration Toast */}
        <AnimatePresence>
          {prBannerText && (
            <motion.div
              initial={reduced ? false : { opacity: 0, y: -10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? undefined : { opacity: 0, y: -8 }}
              transition={SPRING.pop}
              className="mb-2.5 rounded-[14px] border px-3.5 py-2 flex items-center gap-2"
              style={{
                backgroundColor: palette.sageSoft,
                borderColor: palette.sage,
                color: palette.sage,
              }}
            >
              <Award className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              <span className="text-[12.5px] font-semibold">{prBannerText}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Synchronous Single-Mount Lift Deck (Zero double-exposure rig/wheel overlap on auto-next) */}
        {focusedExercise && focusedSet ? (
          <div className="overflow-hidden">
            <motion.section
              key={focusedExercise.id}
              initial={reduced ? false : { opacity: 0, x: slideDir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={SPRING.deckSlide}
              style={{ x: reduced ? 0 : swipeX }}
              className="space-y-2.5"
            >
                {/* 1. High-Visibility Exercise Header & Clear Goal/Last-Time Line */}
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-[11.5px] font-medium capitalize"
                        style={{ color: palette.inkTertiary }}
                      >
                        Exercise {safeExIdx + 1} of {exercisesCount} ·{' '}
                        {(focusedDef?.equipment ?? focusedExercise.equipment ?? 'strength').replace('_', ' ')}
                      </p>
                      <h1
                        className="font-display text-[25px] font-medium leading-[1.15] tracking-tight mt-0.5 break-words line-clamp-2"
                        style={{ color: palette.inkPrimary }}
                      >
                        {focusedExercise.name}
                      </h1>
                    </div>

                    <TactilePress
                      hapticFeedback="tick"
                      onPress={() => setLiftMenuOpen(true)}
                      aria-label="Exercise options"
                      className="w-[42px] h-[42px] rounded-[12px] border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.hairline,
                        color: palette.inkSecondary,
                      }}
                    >
                      <MoreHorizontal className="w-5 h-5" />
                    </TactilePress>
                  </div>

                  {/* Guardrail #6: Compact ~22px 1-Line Inline Setup Pin (Zero above-the-fold push) */}
                  {(() => {
                    const currentPin = exerciseSetupPins[focusedExercise.exerciseId] ?? '';
                    if (editingSetupPin) {
                      return (
                        <form
                          data-no-stage-swipe="true"
                          onSubmit={(e) => {
                            e.preventDefault();
                            haptic.light();
                            void saveExerciseSetupPin(focusedExercise.exerciseId, setupPinDraft);
                            setEditingSetupPin(false);
                          }}
                          className="flex items-center gap-1.5 pt-0.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            maxLength={80}
                            value={setupPinDraft}
                            onChange={(e) => setSetupPinDraft(e.target.value)}
                            placeholder="Seat 4 · Pin 2 · Neutral grip"
                            className="flex-1 min-w-0 h-[32px] rounded-[9px] border px-2.5 text-[12.5px] outline-none"
                            style={{
                              backgroundColor: palette.well,
                              borderColor: palette.hairlineStrong,
                              color: palette.inkPrimary,
                            }}
                          />
                          <button
                            type="submit"
                            className="h-[32px] px-2.5 rounded-[9px] text-[11.5px] font-semibold shrink-0 cursor-pointer"
                            style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSetupPin(false)}
                            aria-label="Cancel setup pin"
                            className="w-[30px] h-[32px] rounded-[9px] flex items-center justify-center shrink-0 cursor-pointer"
                            style={{ color: palette.inkTertiary }}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      );
                    }
                    return (
                      <button
                        type="button"
                        data-no-stage-swipe="true"
                        onClick={() => {
                          haptic.tick();
                          setSetupPinDraft(currentPin);
                          setEditingSetupPin(true);
                        }}
                        className="inline-flex items-center gap-1.5 min-h-[22px] max-w-full text-[11.5px] leading-tight text-left cursor-pointer"
                        style={{ color: currentPin ? palette.inkSecondary : palette.inkTertiary }}
                      >
                        <Pin
                          className="w-3 h-3 shrink-0"
                          style={{ color: currentPin ? palette.sage : palette.inkMuted }}
                        />
                        <span className="break-words line-clamp-2">
                          {currentPin ? `Setup: ${currentPin}` : '+ Setup pin (seat, grip, peg)'}
                        </span>
                      </button>
                    );
                  })()}

                  {/* 1-Tap Clickable Split-Day Ghost Target Chip (Pillar 6) + Progression Goal */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {ghostTarget && (
                      <TactilePress
                        hapticFeedback="tick"
                        onPress={() => {
                          cancelAutoNext();
                          setWeightWarning(null);
                          if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
                          void updateSetValues(safeExIdx, safeSetIdx, {
                            ...(ghostTarget.weightKg !== null ? { weightKg: ghostTarget.weightKg } : {}),
                            ...(ghostTarget.reps && ghostTarget.reps > 0 ? { reps: ghostTarget.reps } : {}),
                          });
                        }}
                        aria-label={`Load ${ghostTarget.label} into active set`}
                        className="inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-[9px] border font-mono-num text-[11.5px] font-semibold"
                        style={{
                          backgroundColor:
                            ghostTarget.source === 'baseline' ? palette.copperSoft : palette.well,
                          borderColor:
                            ghostTarget.source === 'baseline' ? palette.copperBorder : palette.hairlineStrong,
                          color:
                            ghostTarget.source === 'baseline' ? palette.copper : palette.inkPrimary,
                        }}
                      >
                        <Zap className="w-3 h-3 shrink-0" />
                        <span>{ghostTarget.label}</span>
                      </TactilePress>
                    )}

                    {prescription && (prescription.targetKg !== null || prescription.targetReps > 0) ? (
                      <span className="font-mono-num text-[12px] font-semibold" style={{ color: palette.sage }}>
                        Goal:{' '}
                        {prescription.targetKg !== null
                          ? formatInlineLoad(prescription.targetKg, unit)
                          : isBodyweightLift
                            ? 'Bodyweight'
                            : 'Working weight'}{' '}
                        × {prescription.targetReps}
                      </span>
                    ) : !ghostTarget && focusedDef?.cue ? (
                      <span className="text-[12px]" style={{ color: palette.inkSecondary }}>
                        {focusedDef.cue}
                      </span>
                    ) : null}

                    {!ghostTarget && prevSetForFocused && (
                      <span className="font-mono-num text-[12px]" style={{ color: palette.inkTertiary }}>
                        Last: {formatPrevSet(prevSetForFocused, isBodyweightLift, unit)}
                      </span>
                    )}
                  </div>

                  {prescription &&
                    prescription.targetKg !== null &&
                    !focusedSet.isCompleted &&
                    focusedSet.weightKg !== prescription.targetKg && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          void applyExercisePrescription(safeExIdx, {
                            weightKg: prescription.targetKg,
                            reps: prescription.targetReps,
                            rir: prescription.targetRir ?? null,
                          });
                        }}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium underline underline-offset-4 pt-0.5 cursor-pointer"
                        style={{ color: palette.sage }}
                      >
                        <span>Fill goal for remaining sets</span>
                      </button>
                    )}
                </div>

                {/* 2. Set Strip with Gliding layoutId Focus Halo */}
                <div
                  data-no-stage-swipe="true"
                  className="flex items-center gap-2 overflow-x-auto py-1.5 no-scrollbar"
                >
                  {focusedExercise.sets.map((s, sIdx) => {
                    const isFocused = sIdx === safeSetIdx;
                    const isDone = s.isCompleted;
                    const justLogged = justLoggedSetId === s.id;
                    const chipTag =
                      s.setType === 'working'
                        ? `S${s.setNumber}`
                        : `${SET_TYPES.find((t) => t.id === s.setType)?.short ?? 'S'}${s.setNumber}`;
                    const chipLoad =
                      s.weightKg !== null
                        ? isBodyweightLift && s.weightKg === 0
                          ? 'Bodyweight'
                          : `${kgToDisplayLoad(s.weightKg, unit)}`
                        : isBodyweightLift
                          ? 'Bodyweight'
                          : '—';

                    return (
                      <MachinedSetChip
                        key={s.id}
                        setId={s.id}
                        isFocused={isFocused}
                        isDone={isDone}
                        justLogged={justLogged}
                        chipTag={chipTag}
                        chipLoad={chipLoad}
                        reps={s.reps}
                        mode={mode}
                        reduced={reduced}
                        palette={palette}
                        registerRef={(el) => {
                          setChipRefs.current[s.id] = el;
                        }}
                        onSelect={() => {
                          clearAutoTimers();
                          setPendingNextEx(null);
                          setDirtySetId(null);
                          setActiveFocusCursor(safeExIdx, sIdx);
                        }}
                      />
                    );
                  })}

                  <TactilePress
                    hapticFeedback="tick"
                    debounceMs={320}
                    onPress={() => {
                      cancelAutoNext();
                      void addSetToExercise(safeExIdx);
                    }}
                    aria-label="Add set"
                    className="shrink-0 w-[44px] h-[44px] rounded-[13px] border border-dashed flex items-center justify-center"
                    style={{
                      borderColor: palette.hairlineStrong,
                      color: palette.inkSecondary,
                      backgroundColor: 'transparent',
                    }}
                  >
                    <Plus className="w-4 h-4" />
                  </TactilePress>
                </div>

                {/* 3. Dedicated Calm Kinetic Equipment Rig Stage (Fault-Isolated Widget Boundary) */}
                <WidgetErrorBoundary
                  label="Equipment Preview"
                  fallbackHint="Use the weight and rep controls below to keep logging."
                  compact
                >
                  <KineticEquipmentRig
                    exercise={{
                      id: focusedExercise.exerciseId,
                      name: focusedExercise.name,
                      equipment: focusedDef?.equipment ?? focusedExercise.equipment,
                      bodyweight: isBodyweightLift,
                    }}
                    weightKg={focusedSet.weightKg}
                    unit={unit}
                    impulseKey={recoilKey}
                  />
                </WidgetErrorBoundary>

                {/* 4. Dual Draggable Mechanical Counter Wheel Cards (Weight includes horizontal knurled vernier scrub) */}
                <div className="grid grid-cols-2 gap-3">
                  <FlywheelStepper
                    label={`Weight (${unit})`}
                    displayValue={weightDisplayStr}
                    unitLabel={weightDisplayStr === 'Bodyweight' || weightDisplayStr === '—' ? undefined : unit}
                    numericValueForInput={weightNumericForInput}
                    placeholder={isBodyweightLift ? 'Bodyweight' : '—'}
                    subtitle={`±${activeWeightStep}\u00A0${unit}`}
                    massFactor={activeLoadMassFactor}
                    compact
                    showKnurledVernier
                    horizontalScrub
                    onStep={handleStepWeight}
                    onDirectInput={handleDirectWeight}
                    recoilKey={recoilKey}
                  />
                  <FlywheelStepper
                    label="Reps"
                    displayValue={String(Math.max(1, focusedSet.reps ?? 1))}
                    numericValueForInput={Math.max(1, focusedSet.reps ?? 1)}
                    minValue={1}
                    subtitle={focusedExercise.targetReps ? `Goal ${focusedExercise.targetReps}` : '±1 rep'}
                    compact
                    onStep={handleStepReps}
                    onDirectInput={handleDirectReps}
                    recoilKey={recoilKey}
                  />
                </div>

                {/* Inline validation warning when trying to log an empty weighted set */}
                <AnimatePresence>
                  {weightWarning && (
                    <motion.p
                      initial={reduced ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reduced ? undefined : { opacity: 0 }}
                      transition={SPRING.pop}
                      role="alert"
                      className="text-[12px] font-medium px-1"
                      style={{ color: palette.danger }}
                    >
                      {weightWarning}
                    </motion.p>
                  )}
                </AnimatePresence>

                {/* 6. Informative Collapsible Secondary Controls Drawer (Guardrail #5: live summary visible in 1 line, expands in 1 tap) */}
                <div
                  className="rounded-[20px] border overflow-hidden"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: showEffortDrawer ? palette.hairlineStrong : palette.hairline,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      cancelAutoNext();
                      haptic.tick();
                      setShowEffortDrawer((v) => !v);
                    }}
                    aria-expanded={showEffortDrawer}
                    className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
                      <SlidersHorizontal
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: palette.inkTertiary }}
                        strokeWidth={2}
                      />
                      <span className="font-medium" style={{ color: palette.inkPrimary }}>
                        {friendlyEffortLabel(focusedSet.rir)}
                      </span>
                      <span style={{ color: palette.inkMuted }}>·</span>
                      <span style={{ color: palette.inkSecondary }}>
                        {friendlySetTypeLabel(focusedSet.setType)}
                      </span>
                    </div>
                    <span
                      className="text-[12px] font-medium flex items-center gap-0.5 shrink-0"
                      style={{ color: palette.inkTertiary }}
                    >
                      <span>{showEffortDrawer ? 'Hide' : 'Options'}</span>
                      <ChevronRight
                        className="w-3.5 h-3.5 transition-transform duration-200"
                        style={{ transform: showEffortDrawer ? 'rotate(90deg)' : 'rotate(0deg)' }}
                      />
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {showEffortDrawer && (
                      <motion.div
                        initial={reduced ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={reduced ? undefined : { height: 0, opacity: 0 }}
                        transition={SPRING.settle}
                        className="overflow-hidden border-t"
                        style={{ borderColor: palette.hairline }}
                      >
                        <div className="p-4 space-y-4">
                          {/* Effort: Reps Left in Tank */}
                          <div className="space-y-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="text-[12px] font-semibold"
                                style={{ color: palette.inkPrimary }}
                              >
                                Reps Left in Tank
                              </span>
                              <HelpHint
                                label="Reps Left in Tank"
                                text="How many more reps could you have completed with clean form? 0 means all-out max effort; 2 is a strong, productive working set."
                              />
                            </div>

                            <ScrubbableRail
                              ariaLabel="Reps left in tank"
                              size="sm"
                              outerRadius={12}
                              padding={3}
                              options={EFFORT_OPTIONS}
                              value={focusedEffortValue}
                              onChange={(nextVal) => {
                                cancelAutoNext();
                                if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
                                void updateSetValues(safeExIdx, safeSetIdx, {
                                  rir: nextVal === 'none' ? null : Number(nextVal),
                                });
                              }}
                            />
                          </div>

                          {/* Set Type */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                              Set Type
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              {SET_TYPES.map((st) => {
                                const active = focusedSet.setType === st.id;
                                return (
                                  <button
                                    key={st.id}
                                    type="button"
                                    onClick={() => {
                                      haptic.tick();
                                      if (focusedSet.isCompleted) setDirtySetId(focusedSet.id);
                                      void updateSetType(safeExIdx, safeSetIdx, st.id);
                                    }}
                                    className="min-h-[38px] px-3 rounded-[10px] text-[12px] font-medium transition-colors cursor-pointer"
                                    style={{
                                      backgroundColor: active ? palette.surfaceElevated : 'transparent',
                                      color: active ? palette.inkPrimary : palette.inkTertiary,
                                      border: active
                                        ? `1px solid ${palette.hairlineStrong}`
                                        : '1px solid transparent',
                                    }}
                                  >
                                    {st.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Clean 2x2 Utility Actions */}
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t" style={{ borderColor: palette.hairline }}>
                            <TactilePress
                              disabled={!canUndo}
                              hapticFeedback="tick"
                              onPress={() => {
                                clearAutoTimers();
                                setPendingNextEx(null);
                                setAllExercisesDoneBanner(false);
                                setDirtySetId(null);
                                if (lastDeletedSet) void undoDeleteSet();
                                else if (lastLoggedSetCursor) void unlogLastCompletedSet();
                              }}
                              className="h-[44px] rounded-[13px] border text-[12.5px] font-medium flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.9} />
                              <span>Undo Last Set</span>
                            </TactilePress>

                            <TactilePress
                              hapticFeedback="tick"
                              debounceMs={320}
                              onPress={() => {
                                clearAutoTimers();
                                setPendingNextEx(null);
                                setAllExercisesDoneBanner(false);
                                void addSetToExercise(safeExIdx);
                              }}
                              className="h-[44px] rounded-[13px] border text-[12.5px] font-medium flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <Plus className="w-3.5 h-3.5" strokeWidth={1.9} />
                              <span>Add Set</span>
                            </TactilePress>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => setSwapOpen(true)}
                              className="h-[44px] rounded-[13px] border text-[12.5px] font-medium flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.9} />
                              <span>Swap Exercise</span>
                            </TactilePress>

                            <TactilePress
                              hapticFeedback="tick"
                              onPress={() => {
                                if (canAddWarmupRamp && warmupReferenceKg !== null) {
                                  void insertWarmupRamp(safeExIdx, warmupReferenceKg);
                                } else {
                                  void startRest(
                                    focusedExercise.restSeconds ?? profile?.defaultRestSeconds ?? 90,
                                    focusedExercise.name,
                                  );
                                }
                              }}
                              className="h-[44px] rounded-[13px] border text-[12.5px] font-medium flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkSecondary,
                              }}
                            >
                              {canAddWarmupRamp ? (
                                <>
                                  <Flame className="w-3.5 h-3.5" strokeWidth={1.9} />
                                  <span>Warm-Up Ramp</span>
                                </>
                              ) : (
                                <>
                                  <Timer className="w-3.5 h-3.5" strokeWidth={1.9} />
                                  <span>Start Rest</span>
                                </>
                              )}
                            </TactilePress>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.section>
          </div>
        ) : (
          <div
            className="rounded-[20px] border p-8 text-center space-y-4"
            style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
          >
            <p className="text-[14px]" style={{ color: palette.inkSecondary }}>
              No exercises added to this workout yet.
            </p>
            <TactilePress
              hapticFeedback="light"
              onPress={() => {
                setSearchQuery('');
                setAddExerciseOpen(true);
              }}
              className="h-[52px] px-6 rounded-full text-[14.5px] font-semibold"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              Add First Exercise
            </TactilePress>
          </div>
        )}
      </main>

      {/* Mutually Exclusive Floating Banners strictly ABOVE Unified Pinned Dock (Zero CTA/Toast/Auto-Next Collision) */}
      <AnimatePresence>
        {pendingNextEx && (
          <motion.div
            key={pendingNextEx.key}
            initial={reduced ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING.pop}
            className="fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[406px]"
            style={{ bottom: 'calc(140px + env(safe-area-inset-bottom))' }}
          >
            <div
              className="relative rounded-[18px] border p-2.5 overflow-hidden"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
                boxShadow:
                  mode === 'dark'
                    ? '0 14px 36px rgba(0,0,0,0.68)'
                    : '0 10px 28px rgba(20,21,24,0.18)',
              }}
            >
              {/* Smooth 3.2s Linear Countdown Drain */}
              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{
                  duration: reduced ? 0.15 : DUR.autoNextExercise / 1000,
                  ease: 'linear',
                }}
                style={{ transformOrigin: 'left center', backgroundColor: palette.sage }}
                className="absolute bottom-0 inset-x-0 h-[3px]"
              />

              <div className="flex items-center justify-between gap-2">
                <TactilePress
                  hapticFeedback="light"
                  onPress={() => switchToExercise(pendingNextEx.targetIndex)}
                  aria-label={`Advance now to ${pendingNextEx.targetName}`}
                  className="min-w-0 flex-1 rounded-[12px] px-2.5 py-1.5 text-left flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: palette.ctaFill,
                    color: palette.ctaInk,
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 text-[10.5px] font-medium opacity-75 leading-snug">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{pendingNextEx.completedName} done</span>
                    </div>
                    <div className="text-[13px] font-semibold mt-0.5 leading-snug truncate">
                      Next: {pendingNextEx.targetName}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                </TactilePress>

                <TactilePress
                  hapticFeedback="tick"
                  onPress={cancelAutoNext}
                  aria-label="Stay on current exercise"
                  className="h-[44px] px-3.5 rounded-[12px] border text-[12.5px] font-semibold shrink-0 flex items-center justify-center"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: palette.hairlineStrong,
                    color: palette.inkPrimary,
                  }}
                >
                  Stay
                </TactilePress>
              </div>
            </div>
          </motion.div>
        )}

        {!pendingNextEx && !allExercisesDoneBanner && undoToastText && canUndo && (
          <motion.div
            key="undo-toast"
            initial={reduced ? false : { opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 8 }}
            transition={SPRING.pop}
            className="fixed left-1/2 -translate-x-1/2 z-40"
            style={{ bottom: 'calc(140px + env(safe-area-inset-bottom))' }}
          >
            <div
              className="rounded-full border pl-4 pr-1.5 py-1 flex items-center gap-2.5 shadow-lg"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
              }}
            >
              <span className="text-[12.5px] font-medium whitespace-nowrap" style={{ color: palette.inkPrimary }}>
                {undoToastText}
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic.tick();
                  setUndoToastText(null);
                  cancelAutoNext();
                  if (lastDeletedSet) void undoDeleteSet();
                  else if (lastLoggedSetCursor) void unlogLastCompletedSet();
                }}
                className="h-[34px] px-3.5 rounded-full text-[12px] font-semibold cursor-pointer active:scale-95 transition-transform"
                style={{ backgroundColor: palette.well, color: palette.inkPrimary }}
              >
                Undo
              </button>
            </div>
          </motion.div>
        )}

        {!pendingNextEx && allExercisesDoneBanner && (
          <motion.div
            key="all-done-banner"
            initial={reduced ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING.pop}
            className="fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[406px]"
            style={{ bottom: 'calc(140px + env(safe-area-inset-bottom))' }}
          >
            <div
              className="rounded-[18px] border p-3 flex items-center justify-between gap-3"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
                boxShadow:
                  mode === 'dark'
                    ? '0 14px 36px rgba(0,0,0,0.68)'
                    : '0 10px 28px rgba(20,21,24,0.18)',
              }}
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold" style={{ color: palette.sage }}>
                  All exercises finished!
                </div>
                <div className="text-[12px]" style={{ color: palette.inkSecondary }}>
                  Great work — ready to save?
                </div>
              </div>
              <TactilePress
                hapticFeedback="light"
                onPress={openFinishSheet}
                className="h-[38px] px-4 rounded-full text-[13px] font-semibold shrink-0"
                style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
              >
                Finish
              </TactilePress>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Unified Pinned Opaque Bottom Dock: Tier-1 Log Set CTA + Concentric Quick-Lift Switcher */}
      <div
        data-no-stage-swipe="true"
        className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-[430px] border-t"
        style={{
          paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
          backgroundColor: palette.canvas,
          borderColor: palette.hairline,
        }}
      >
        <div className="px-3 pt-2.5 space-y-2">
          {/* Tier-1 Pinned Hero CTA: Dual-Mode Tap + Slide-Right Log Set Bar (or honest Update / Next / Finish CTA) */}
          {focusedExercise && focusedSet && (
            <motion.div
              key={weightErrorShakeKey > 0 ? `cta-shake-${weightErrorShakeKey}` : 'cta-steady'}
              animate={
                weightErrorShakeKey > 0 && !reduced
                  ? { x: [0, -5, 5, -4, 4, 0] }
                  : { x: 0 }
              }
              transition={{ duration: 0.28, ease: 'easeOut' }}
            >
              {heroCtaMode === 'log' || heroCtaMode === 'update' ? (
                <SlideToLogBar
                  label={
                    ctaConfirmText
                      ? ctaConfirmText
                      : heroCtaMode === 'update'
                        ? `UPDATE SET ${focusedSet.setNumber}`
                        : `LOG SET ${focusedSet.setNumber}`
                  }
                  sublabel={
                    heroCtaMode === 'update'
                      ? 'TAP TO SAVE CHANGES'
                      : 'TAP OR SLIDE RIGHT TO LOG'
                  }
                  isUpdateMode={heroCtaMode === 'update'}
                  onCommit={() => void handleLogOrUpdateSet()}
                />
              ) : (
                <TactilePress
                  surfaceVariant="keycap"
                  zTravelPx={1.8}
                  pressScale={0.974}
                  massFactor={activeLoadMassFactor}
                  debounceMs={320}
                  showSpecularRim
                  switchAudio
                  sakugaCommit
                  onPress={() => {
                    if (heroCtaMode === 'finish') {
                      clearAutoTimers();
                      setPendingNextEx(null);
                      openFinishSheet();
                      return;
                    }
                    if (heroCtaMode === 'nextSet' && nextUnfinishedSetIdx >= 0) {
                      clearAutoTimers();
                      setDirtySetId(null);
                      haptic.tick();
                      setActiveFocusCursor(safeExIdx, nextUnfinishedSetIdx);
                      return;
                    }
                    if (heroCtaMode === 'nextExercise' && nextIncompleteExercise) {
                      switchToExercise(nextIncompleteExercise.index);
                    }
                  }}
                  className="w-full h-[54px] rounded-[16px] text-[15px] font-semibold flex items-center justify-center gap-2 shadow-md transition-colors duration-200 px-5"
                  style={{
                    backgroundColor:
                      ctaConfirmText || heroCtaMode === 'finish' ? palette.sage : palette.ctaFill,
                    color:
                      ctaConfirmText || heroCtaMode === 'finish' ? palette.ground : palette.ctaInk,
                  }}
                >
                  {ctaConfirmText ? (
                    <motion.span
                      key="logged-check"
                      initial={reduced ? false : { opacity: 0.01, scale: 0.88 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: DUR.ctaCheckMorph / 1000, ease: 'easeOut' }}
                      className="inline-flex items-center gap-2"
                    >
                      <DrawnCheckmark size={18} strokeWidth={2.9} color={palette.ground} />
                      <span>{ctaConfirmText}</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key={`cta-${heroCtaMode}-${focusedSet.id}-${nextUnfinishedSetIdx}-${nextIncompleteExercise?.index ?? -1}`}
                      initial={reduced ? false : { opacity: 0.01 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.14, ease: 'easeOut' }}
                      className="inline-flex items-center justify-center gap-2 text-center leading-snug truncate"
                    >
                      {heroCtaMode === 'finish' ? (
                        <>
                          <CheckCircle2 className="w-[17px] h-[17px] shrink-0" strokeWidth={2.4} />
                          <span>Finish &amp; Save Workout</span>
                        </>
                      ) : heroCtaMode === 'nextSet' ? (
                        <>
                          <span>Next: Set {(focusedExercise.sets[nextUnfinishedSetIdx]?.setNumber ?? nextUnfinishedSetIdx + 1)}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                        </>
                      ) : (
                        <>
                          <span className="truncate">Next: {nextIncompleteExercise?.name}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                        </>
                      )}
                    </motion.span>
                  )}
                </TactilePress>
              )}
            </motion.div>
          )}

          {/* Concentric Quick-Lift Switcher */}
          <div
            className="border flex items-center gap-1.5"
            style={{
              borderRadius: `${dockOuterRadius}px`,
              padding: `${dockPadding}px`,
              backgroundColor: palette.well,
              borderColor: palette.hairlineStrong,
            }}
          >
            {/* Horizontally Scrollable Natural-Width Exercise Pills with Soft Right-Edge Fade (Zero mid-word truncation) */}
            <div className="relative flex-1 min-w-0">
              <div className="lift-tray-scroll flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth pr-7">
                {activeSession.exercises.map((ex, idx) => {
                  const doneCount = ex.sets.filter((s) => s.isCompleted).length;
                  const allDone = ex.sets.length > 0 && doneCount === ex.sets.length;
                  const isActive = idx === safeExIdx;
                  const justCompleted = justCompletedLiftId === ex.id;

                  return (
                    <motion.button
                      key={ex.id}
                      ref={(el) => {
                        dockPillRefs.current[ex.id] = el;
                      }}
                      type="button"
                      onClick={() => switchToExercise(idx)}
                      whileTap={reduced ? undefined : { scale: 0.94 }}
                      animate={{
                        scale: justCompleted && !reduced ? 1.08 : 1,
                      }}
                      transition={SPRING.pop}
                      className="shrink-0 h-[46px] px-3.5 border flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={{
                        borderRadius: `${dockInnerRadius}px`,
                        backgroundColor: allDone
                          ? palette.sageSoft
                          : isActive
                            ? palette.surfaceElevated
                            : 'transparent',
                        borderColor: allDone
                          ? palette.sage
                          : isActive
                            ? palette.hairlineStrong
                            : 'transparent',
                      }}
                    >
                      {allDone ? (
                        <DrawnCheckmark size={14} strokeWidth={2.7} color={palette.sage} />
                      ) : (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: isActive
                              ? palette.inkPrimary
                              : doneCount > 0
                                ? palette.inkSecondary
                                : palette.hairlineStrong,
                          }}
                        />
                      )}
                      <span
                        className="text-[12px] font-semibold whitespace-nowrap"
                        style={{
                          color: allDone
                            ? palette.sage
                            : isActive
                              ? palette.inkPrimary
                              : palette.inkSecondary,
                        }}
                      >
                        {ex.name}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 bottom-0 w-7"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${palette.well} 92%)`,
                }}
              />
            </div>

            {/* Pinned Right Counter "1/6" Opening Exercise Queue Sheet */}
            <TactilePress
              hapticFeedback="tick"
              onPress={() => setQueueOpen(true)}
              aria-label={`Open exercise list (${safeExIdx + 1} of ${exercisesCount})`}
              className="shrink-0 h-[40px] px-3 border flex items-center gap-1.5"
              style={{
                borderRadius: `${dockInnerRadius}px`,
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
                color: palette.inkPrimary,
              }}
            >
              <ListOrdered className="w-3.5 h-3.5 shrink-0" style={{ color: palette.inkTertiary }} />
              <span className="font-mono-num text-[12px] font-bold flex items-center gap-0.5">
                <OdometerNumber value={exercisesCount > 0 ? safeExIdx + 1 : 0} />
                <span style={{ color: palette.inkMuted }}>/</span>
                <span>{exercisesCount}</span>
              </span>
            </TactilePress>
          </div>
        </div>
      </div>

      {/* Exercise Queue & Reorder Sheet */}
      <PhysicsSheet
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        title="Workout Exercises"
        subtitle={`${pluralize(exercisesCount, 'exercise')} · ${completedSetsTotal}/${totalSetsCount} sets done`}
        headerAction={
          <TactilePress
            hapticFeedback="tick"
            onPress={() => {
              setQueueOpen(false);
              setSearchQuery('');
              setAddExerciseOpen(true);
            }}
            className="h-[36px] px-3 rounded-full border text-[12px] font-semibold flex items-center gap-1"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </TactilePress>
        }
      >
        <div className="space-y-2 pb-2">
          <p className="text-[11.5px] px-0.5" style={{ color: palette.inkTertiary }}>
            Drag handle to reorder · Swipe left to remove
          </p>
          <Reorder.Group
            axis="y"
            values={activeSession.exercises.map((e) => e.id)}
            onReorder={(nextOrderIds) => {
              const currentIds = activeSession.exercises.map((e) => e.id);
              const movedId = nextOrderIds.find((id, i) => currentIds[i] !== id);
              if (!movedId) return;
              const fromIdx = currentIds.indexOf(movedId);
              const toIdx = nextOrderIds.indexOf(movedId);
              if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
                haptic.tick();
                void moveExercise(fromIdx, toIdx);
                if (safeExIdx === fromIdx) {
                  setActiveFocusCursor(toIdx, safeSetIdx);
                }
              }
            }}
            as="div"
            className="space-y-2"
          >
            {activeSession.exercises.map((ex, idx) => (
              <QueueReorderRow
                key={ex.id}
                exercise={ex}
                index={idx}
                isCurrent={idx === safeExIdx}
                palette={palette}
                onSelect={() => {
                  switchToExercise(idx);
                  setQueueOpen(false);
                }}
                onRemove={() => {
                  haptic.medium();
                  clearAutoTimers();
                  setPendingNextEx(null);
                  setDirtySetId(null);
                  const nextLen = Math.max(0, activeSession.exercises.length - 1);
                  if (safeExIdx >= nextLen) {
                    setActiveFocusCursor(Math.max(0, nextLen - 1), 0);
                  }
                  void removeExercise(idx);
                }}
              />
            ))}
          </Reorder.Group>
        </div>
      </PhysicsSheet>

      {/* Exercise Options Sheet (Includes Auto-Advance Toggle) */}
      <PhysicsSheet
        open={liftMenuOpen && Boolean(focusedExercise)}
        onClose={() => setLiftMenuOpen(false)}
        title={focusedExercise?.name ?? 'Exercise Options'}
        subtitle={
          focusedExercise
            ? `${(focusedExercise.primaryMuscle ?? 'strength').replace('_', ' ')} · Set & flow controls`
            : undefined
        }
      >
        {focusedExercise && focusedSet && (
          <div className="space-y-2.5 pb-2">
            <TactilePress
              hapticFeedback="tick"
              onPress={() => void setAutoAdvanceExercise(!autoAdvanceEnabled)}
              className="w-full min-h-[52px] px-4 rounded-[12px] border flex items-center justify-between gap-3 text-left"
              style={{
                backgroundColor: palette.surface,
                borderColor: autoAdvanceEnabled ? palette.hairlineStrong : palette.hairline,
              }}
            >
              <div>
                <div className="text-[14px] font-semibold" style={{ color: palette.inkPrimary }}>
                  Auto-Next Set &amp; Exercise
                </div>
                <div className="text-[11.5px]" style={{ color: palette.inkTertiary }}>
                  Automatically moves to the next set or exercise after logging
                </div>
              </div>
              <span
                className="font-mono-num text-[11.5px] font-bold px-2.5 py-1 rounded-full shrink-0"
                style={{
                  backgroundColor: autoAdvanceEnabled ? palette.sageSoft : palette.well,
                  color: autoAdvanceEnabled ? palette.sage : palette.inkMuted,
                }}
              >
                {autoAdvanceEnabled ? 'ON' : 'OFF'}
              </span>
            </TactilePress>

            <TactilePress
              hapticFeedback="tick"
              onPress={() => {
                void duplicateSet(safeExIdx, safeSetIdx);
                setLiftMenuOpen(false);
              }}
              className="w-full min-h-[48px] px-4 rounded-[14px] border flex items-center gap-2.5 text-[14px] font-medium"
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.hairline,
                color: palette.inkPrimary,
              }}
            >
              <Copy className="w-4 h-4" style={{ color: palette.inkTertiary }} />
              <span>Copy Set {focusedSet.setNumber}</span>
            </TactilePress>

            {activeWeightKg !== null && activeWeightKg > 0 && (
              <TactilePress
                hapticFeedback="light"
                onPress={async () => {
                  await setManualExerciseBaseline({
                    exerciseId: focusedExercise.exerciseId,
                    weightKg: activeWeightKg,
                    reps: focusedSet.reps > 0 ? focusedSet.reps : 8,
                  });
                  setBaselineSavedNotice(true);
                  window.setTimeout(() => setBaselineSavedNotice(false), 1800);
                }}
                className="w-full min-h-[48px] px-4 rounded-[14px] border flex items-center justify-between gap-2.5 text-[14px] font-medium"
                style={{
                  backgroundColor: baselineSavedNotice ? palette.copperSoft : palette.surface,
                  borderColor: baselineSavedNotice ? palette.copperBorder : palette.hairline,
                  color: baselineSavedNotice ? palette.copper : palette.inkPrimary,
                }}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Zap className="w-4 h-4" style={{ color: palette.copper }} />
                  <span>
                    {baselineSavedNotice
                      ? 'Saved as working baseline'
                      : `Save ${formatInlineLoad(activeWeightKg, unit)} × ${focusedSet.reps} as baseline`}
                  </span>
                </span>
              </TactilePress>
            )}

            <TactilePress
              hapticFeedback="tick"
              onPress={() => {
                void startRest(
                  focusedExercise.restSeconds ?? profile?.defaultRestSeconds ?? 90,
                  focusedExercise.name,
                );
                setLiftMenuOpen(false);
              }}
              className="w-full min-h-[48px] px-4 rounded-[14px] border flex items-center gap-2.5 text-[14px] font-medium"
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.hairline,
                color: palette.inkPrimary,
              }}
            >
              <Timer className="w-4 h-4" style={{ color: palette.inkTertiary }} />
              <span>Start Rest Timer ({focusedExercise.restSeconds ?? profile?.defaultRestSeconds ?? 90}s)</span>
            </TactilePress>

            {focusedExercise.sets.length > 1 && (
              <TactilePress
                hapticFeedback="medium"
                onPress={() => {
                  void deleteSet(safeExIdx, safeSetIdx);
                  setActiveFocusCursor(safeExIdx, Math.max(0, safeSetIdx - 1));
                  setLiftMenuOpen(false);
                }}
                className="w-full min-h-[48px] px-4 rounded-[14px] border flex items-center gap-2.5 text-[14px] font-medium"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                  color: palette.danger,
                }}
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Set {focusedSet.setNumber}</span>
              </TactilePress>
            )}

            <TactilePress
              hapticFeedback="medium"
              onPress={() => {
                clearAutoTimers();
                setPendingNextEx(null);
                setDirtySetId(null);
                const nextLen = Math.max(0, activeSession.exercises.length - 1);
                setActiveFocusCursor(Math.max(0, Math.min(safeExIdx, nextLen - 1)), 0);
                void removeExercise(safeExIdx);
                setLiftMenuOpen(false);
              }}
              className="w-full min-h-[48px] px-4 rounded-[14px] border flex items-center gap-2.5 text-[14px] font-medium"
              style={{
                backgroundColor: palette.dangerSoft,
                borderColor: palette.danger,
                color: palette.danger,
              }}
            >
              <Trash2 className="w-4 h-4" />
              <span>Remove Exercise From Workout</span>
            </TactilePress>
          </div>
        )}
      </PhysicsSheet>

      {/* Swap Exercise Sheet (Pinned Library Search + Top-3 Equivalents + Auto-Converted Load) */}
      <PhysicsSheet
        open={swapOpen && Boolean(focusedExercise)}
        onClose={() => {
          setSwapOpen(false);
          setSwapSearchQuery('');
        }}
        title="Swap Exercise"
        subtitle={focusedExercise ? `Best alternatives for ${focusedExercise.name}` : undefined}
      >
        <div className="space-y-4 pb-2">
          {/* Pinned Search Input at Top */}
          <div
            className="flex items-center gap-2 rounded-[14px] border px-3.5 h-[46px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              value={swapSearchQuery}
              onChange={(e) => setSwapSearchQuery(e.target.value)}
              placeholder="Search full exercise library…"
              className="w-full bg-transparent text-[15px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
            {swapSearchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSwapSearchQuery('')}
                aria-label="Clear swap search"
                className="w-8 h-8 -mr-1.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                style={{ color: palette.inkTertiary }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {swapSearchQuery.trim().length > 0 ? (
            <div className="space-y-1.5">
              {EXERCISE_CATALOG.filter((ex) => {
                if (ex.id === focusedExercise?.exerciseId) return false;
                const q = swapSearchQuery.trim().toLowerCase();
                return (
                  ex.name.toLowerCase().includes(q) ||
                  ex.primaryMuscle.toLowerCase().includes(q) ||
                  ex.equipment.toLowerCase().includes(q)
                );
              })
                .slice(0, 24)
                .map((ex) => (
                  <TactilePress
                    key={ex.id}
                    hapticFeedback="light"
                    onPress={async () => {
                      await swapExercise(safeExIdx, ex.id);
                      setSwapSearchQuery('');
                      setSwapOpen(false);
                    }}
                    className="w-full text-left rounded-[14px] px-3.5 py-3 border flex items-center justify-between gap-3"
                    style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                        {ex.name}
                      </div>
                      <div className="text-[11.5px] capitalize mt-0.5" style={{ color: palette.inkTertiary }}>
                        {ex.equipment} · {ex.primaryMuscle.replace('_', ' ')}
                      </div>
                    </div>
                    <ArrowLeftRight className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
                  </TactilePress>
                ))}
            </div>
          ) : (
            <>
              {top3EquivalentSwaps.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11.5px] font-semibold" style={{ color: palette.sage }}>
                    Top 3 Equivalents · Auto-Converted Load
                  </p>
                  {top3EquivalentSwaps.map((opt) => (
                    <TactilePress
                      key={opt.exerciseId}
                      hapticFeedback="light"
                      onPress={async () => {
                        await swapExerciseWithLoad(
                          safeExIdx,
                          opt.exerciseId,
                          opt.convertedWeightKg,
                          opt.perSide
                        );
                        setSwapOpen(false);
                      }}
                      className="w-full text-left rounded-[15px] border p-3.5 space-y-1.5"
                      style={{
                        backgroundColor: palette.surfaceElevated,
                        borderColor: palette.hairlineStrong,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                            {opt.name}
                          </div>
                          <div className="text-[11.5px] mt-0.5 capitalize" style={{ color: palette.inkTertiary }}>
                            {opt.equipment}
                            {opt.reasons.length > 0 ? ` · ${opt.reasons.slice(0, 2).join(' · ')}` : ''}
                          </div>
                        </div>
                        <span className="font-mono-num text-[12px] font-bold shrink-0" style={{ color: palette.sage }}>
                          {opt.convertedWeightKg !== null
                            ? `${formatInlineLoad(opt.convertedWeightKg, unit)}${opt.perSide ? ' / hand' : ''}`
                            : 'Bodyweight'}
                        </span>
                      </div>
                      <div className="text-[11px]" style={{ color: palette.inkSecondary }}>
                        {opt.loadNote}
                      </div>
                    </TactilePress>
                  ))}
                </div>
              )}

              {swapCandidates.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11.5px] font-semibold" style={{ color: palette.inkTertiary }}>
                    More Alternatives
                  </p>
                  {swapCandidates.map((cand) => (
                    <TactilePress
                      key={cand.exerciseId}
                      hapticFeedback="light"
                      onPress={async () => {
                        await swapExercise(safeExIdx, cand.exerciseId);
                        setSwapOpen(false);
                      }}
                      className="w-full text-left rounded-[15px] border p-3.5 flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.hairline,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                          {cand.name}
                        </div>
                        <div className="text-[12px] mt-0.5 leading-snug capitalize" style={{ color: palette.inkTertiary }}>
                          {cand.equipment} {cand.reasons.length > 0 ? `· ${cand.reasons[0]}` : ''}
                        </div>
                      </div>
                      <span className="font-mono-num text-[12px] font-bold shrink-0" style={{ color: palette.sage }}>
                        {Math.round(cand.score)}% match
                      </span>
                    </TactilePress>
                  ))}
                </div>
              )}

              {top3EquivalentSwaps.length === 0 && swapCandidates.length === 0 && (
                <p className="text-[13px] py-4 text-center" style={{ color: palette.inkTertiary }}>
                  No similar exercises found right now.
                </p>
              )}
            </>
          )}
        </div>
      </PhysicsSheet>

      {/* Add Exercise Sheet */}
      <PhysicsSheet
        open={addExerciseOpen}
        onClose={() => setAddExerciseOpen(false)}
        title="Add Exercise"
        subtitle="Pick any exercise to add to today's workout"
      >
        <div className="space-y-3 pb-2">
          <div
            className="flex items-center gap-2 rounded-[14px] border px-3.5 h-[48px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bench, squat, cable, back…"
              className="w-full bg-transparent text-[16px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="w-8 h-8 -mr-1.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                style={{ color: palette.inkTertiary }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {filteredCatalog.length === 0 ? (
              <div
                className="rounded-[14px] border p-6 text-center space-y-2"
                style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
              >
                <p className="text-[13.5px] font-medium" style={{ color: palette.inkSecondary }}>
                  No exercises matched &ldquo;{searchQuery.trim()}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-[12.5px] font-semibold underline underline-offset-4 cursor-pointer"
                  style={{ color: palette.sage }}
                >
                  Clear search
                </button>
              </div>
            ) : (
              filteredCatalog.map((ex) => (
                <TactilePress
                  key={ex.id}
                  hapticFeedback="light"
                  onPress={async () => {
                    const nextIdx = activeSession.exercises.length;
                    await addExerciseToSession(ex.id);
                    setSlideDir(1);
                    setActiveFocusCursor(nextIdx, 0);
                    setAddExerciseOpen(false);
                  }}
                  className="w-full text-left rounded-[14px] px-3.5 py-3 border flex items-center justify-between gap-3"
                  style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                      {ex.name}
                    </div>
                    <div className="text-[11.5px] capitalize mt-0.5" style={{ color: palette.inkTertiary }}>
                      {ex.primaryMuscle.replace('_', ' ')} · {ex.equipment}
                    </div>
                  </div>
                  <Plus className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
                </TactilePress>
              ))
            )}
          </div>
        </div>
      </PhysicsSheet>

      {/* Finish / Discard Workout Sheet (Includes Guardrail #5 Completion-Time & Duration Editor) */}
      <PhysicsSheet
        open={finishSheetOpen}
        onClose={() => {
          setFinishSheetOpen(false);
          setDiscardConfirmArmed(false);
        }}
        title="Finish Workout"
        subtitle={`${finishDurationMin} min · ${pluralize(completedSetsTotal, 'set')} completed`}
      >
        <div className="space-y-4 pb-2">
          {/* Completion Time & Duration Summary + Editor */}
          {(() => {
            const endDt = new Date(finishCompletedAtMs);
            const hhmm = `${String(endDt.getHours()).padStart(2, '0')}:${String(endDt.getMinutes()).padStart(2, '0')}`;
            const friendlyTime = endDt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            const shiftMinutes = (deltaMin: number) => {
              haptic.tick();
              const now = Date.now();
              const nextEnd = Math.min(now, finishCompletedAtMs + deltaMin * 60_000);
              setFinishCompletedAtMs(nextEnd);
              setFinishDurationMin((prev) => Math.max(1, Math.min(360, prev + deltaMin)));
            };
            return (
              <div
                className="rounded-[15px] border p-3.5 space-y-2.5"
                style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
              >
                {forgottenGuard?.isSuspicious && !trimmedToLastSet && (
                  <div
                    className="rounded-[12px] border p-2.5 space-y-2"
                    style={{
                      backgroundColor: palette.copperSoft,
                      borderColor: palette.copperBorder,
                    }}
                  >
                    <p className="text-[12px] leading-snug" style={{ color: palette.inkPrimary }}>
                      {forgottenGuard.lastSetCompletedAtMs !== null && forgottenGuard.idleMinutes > 20
                        ? `Last set was logged ${forgottenGuard.idleMinutes} min ago.`
                        : `Session timer has been running for ${forgottenGuard.elapsedMinutes} min.`}
                    </p>
                    <TactilePress
                      hapticFeedback="tick"
                      onPress={() => {
                        setFinishDurationMin(
                          Math.max(1, Math.min(360, forgottenGuard.suggestedDurationMinutes)),
                        );
                        setFinishCompletedAtMs(
                          Math.min(Date.now(), forgottenGuard.suggestedCompletedAtMs),
                        );
                        setTrimmedToLastSet(true);
                      }}
                      className="h-[34px] px-3 rounded-[9px] border font-mono-num text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                      style={{
                        backgroundColor: palette.surface,
                        borderColor: palette.copperBorder,
                        color: palette.copper,
                      }}
                    >
                      <Timer className="w-3.5 h-3.5" />
                      <span>Trim to last set ({forgottenGuard.suggestedDurationMinutes} min)</span>
                    </TactilePress>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px]" style={{ color: palette.inkTertiary }}>
                      Finished at · Duration
                    </div>
                    <div className="font-mono-num text-[14px] font-bold" style={{ color: palette.inkPrimary }}>
                      {friendlyTime} · {finishDurationMin} min
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setShowFinishTimeEditor((v) => !v);
                    }}
                    className="h-[34px] px-3 rounded-[10px] border text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    {showFinishTimeEditor ? 'Done' : 'Edit Time'}
                  </button>
                </div>

                {showFinishTimeEditor && (
                  <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: palette.hairline }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium" style={{ color: palette.inkTertiary }}>
                        Adjust Duration
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          const now = Date.now();
                          const elSec = computeSessionElapsedSeconds(activeSession, now);
                          setFinishCompletedAtMs(now);
                          setFinishDurationMin(Math.max(1, Math.min(360, Math.round(elSec / 60) || 1)));
                        }}
                        className="text-[11.5px] font-semibold cursor-pointer"
                        style={{ color: palette.sage }}
                      >
                        Set to Now
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { label: '-15m', delta: -15 },
                        { label: '-5m', delta: -5 },
                        { label: '+5m', delta: 5 },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => shiftMinutes(btn.delta)}
                          className="h-[34px] rounded-[9px] border font-mono-num text-[12px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.hairline,
                            color: palette.inkPrimary,
                          }}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <label
                          htmlFor="finish-time-input"
                          className="block text-[11px] mb-1"
                          style={{ color: palette.inkTertiary }}
                        >
                          Completion Time
                        </label>
                        <input
                          id="finish-time-input"
                          type="time"
                          value={hhmm}
                          onChange={(e) => {
                            const [hStr, mStr] = e.target.value.split(':');
                            const h = Number(hStr);
                            const m = Number(mStr);
                            if (!Number.isFinite(h) || !Number.isFinite(m)) return;
                            const d = new Date(finishCompletedAtMs);
                            d.setHours(h, m, 0, 0);
                            setFinishCompletedAtMs(Math.min(Date.now(), d.getTime()));
                          }}
                          className="w-full min-w-0 h-[38px] rounded-[10px] border px-2.5 font-mono-num text-[13px] outline-none"
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.hairline,
                            color: palette.inkPrimary,
                          }}
                        />
                      </div>
                      <div className="min-w-0">
                        <label
                          htmlFor="finish-duration-input"
                          className="block text-[11px] mb-1"
                          style={{ color: palette.inkTertiary }}
                        >
                          Duration (1–360 min)
                        </label>
                        <input
                          id="finish-duration-input"
                          type="number"
                          min={1}
                          max={360}
                          value={finishDurationMin}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (!Number.isFinite(n)) return;
                            setFinishDurationMin(Math.max(1, Math.min(360, Math.round(n))));
                          }}
                          className="w-full min-w-0 h-[38px] rounded-[10px] border px-2.5 font-mono-num text-[13px] outline-none"
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.hairline,
                            color: palette.inkPrimary,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <div>
            <label
              htmlFor="session-notes-input"
              className="block text-[12px] font-semibold mb-1.5"
              style={{ color: palette.inkSecondary }}
            >
              Workout Notes (Optional)
            </label>
            <textarea
              id="session-notes-input"
              rows={3}
              value={sessionNotes}
              onChange={(e) => setSessionNotes(e.target.value)}
              placeholder="How did it feel? Any notes for next time…"
              className="w-full rounded-[14px] border p-3 text-[16px] bg-transparent outline-none resize-none"
              style={{
                backgroundColor: palette.well,
                borderColor: palette.hairline,
                color: palette.inkPrimary,
              }}
            />
          </div>

          <TactilePress
            disabled={completedSetsTotal === 0}
            surfaceVariant="keycap"
            debounceMs={320}
            showSpecularRim
            switchAudio
            sakugaCommit
            onPress={(origin) => void handleFinishSession(origin)}
            className="w-full h-[54px] rounded-full text-[15px] font-semibold shadow-lg"
            style={{
              backgroundColor: palette.ctaFill,
              color: palette.ctaInk,
            }}
          >
            {completedSetsTotal === 0 ? 'Log at least 1 set to save' : 'Save Workout'}
          </TactilePress>

          <div className="pt-3 border-t" style={{ borderColor: palette.hairline }}>
            {!discardConfirmArmed ? (
              <button
                type="button"
                onClick={() => {
                  haptic.medium();
                  setDiscardConfirmArmed(true);
                }}
                className="w-full h-[44px] rounded-[12px] text-[13px] font-medium cursor-pointer"
                style={{ color: palette.danger }}
              >
                Cancel &amp; Discard Workout
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-[12.5px] text-center" style={{ color: palette.inkTertiary }}>
                  Erase all sets from this workout? You can&apos;t undo this.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={() => setDiscardConfirmArmed(false)}
                    className="h-[44px] rounded-[12px] border text-[13px] font-medium"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    Keep Going
                  </TactilePress>
                  <TactilePress
                    hapticFeedback="medium"
                    onPress={async () => {
                      await discardWorkout();
                      setFinishSheetOpen(false);
                      setDiscardConfirmArmed(false);
                      onMinimize();
                    }}
                    className="h-[44px] rounded-[12px] text-[13px] font-semibold"
                    style={{
                      backgroundColor: palette.danger,
                      color: mode === 'dark' ? palette.inkPrimary : palette.ground,
                    }}
                  >
                    Yes, Discard
                  </TactilePress>
                </div>
              </div>
            )}
          </div>
        </div>
      </PhysicsSheet>

      {/* Guardrail #4: Escape-Proof, Accessible Pocket Guard Rest Lock Overlay (Strictly Ephemeral) */}
      <AnimatePresence>
        {pocketGuardLocked && (
          <motion.div
            key="pocket-guard-overlay"
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-label="Pocket Guard screen lock"
            className="fixed inset-0 z-[90] flex flex-col items-center justify-between px-6 py-10"
            style={{
              backgroundColor: palette.canvas,
              paddingTop: 'max(40px, env(safe-area-inset-top))',
              paddingBottom: 'max(36px, env(safe-area-inset-bottom))',
            }}
          >
            <div className="text-center space-y-1">
              <div
                className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
                style={{ color: palette.inkTertiary }}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Pocket Guard Active</span>
              </div>
              <div className="font-display text-[20px] font-medium" style={{ color: palette.inkPrimary }}>
                {activeSession.name}
              </div>
            </div>

            <div
              className="w-full max-w-[360px] rounded-[24px] border p-7 text-center space-y-3"
              style={{
                backgroundColor: palette.surface,
                borderColor: rest.isActive && rest.isExpired ? palette.sage : palette.hairlineStrong,
              }}
            >
              <div className="text-[12px] font-semibold" style={{ color: rest.isActive && rest.isExpired ? palette.sage : palette.inkTertiary }}>
                {rest.isActive
                  ? rest.isExpired
                    ? 'Rest Complete — Next Set Ready'
                    : 'Rest Countdown'
                  : 'Session Elapsed'}
              </div>
              <div
                className="font-mono-num text-[52px] font-bold leading-none tracking-tight"
                style={{
                  color: rest.isActive && rest.isExpired ? palette.sage : palette.inkPrimary,
                }}
              >
                {rest.isActive
                  ? rest.isExpired
                    ? '00:00'
                    : formatClockMMSS(rest.remainingSeconds)
                  : <ActiveElapsedClock session={activeSession} />}
              </div>
              {focusedExercise && focusedSet && (
                <div className="text-[13.5px] pt-1 break-words line-clamp-2" style={{ color: palette.inkSecondary }}>
                  {focusedExercise.name} · Set {focusedSet.setNumber}
                </div>
              )}
            </div>

            <div className="w-full max-w-[340px] space-y-3">
              {/* Horizontal Slide-to-Unlock Track */}
              <div
                ref={pocketTrackRef}
                onPointerDown={(e) => {
                  const rect = pocketTrackRef.current?.getBoundingClientRect();
                  const trackW = Math.max(120, (rect?.width ?? 280) - 56);
                  pocketDragRef.current = {
                    active: true,
                    startX: e.clientX,
                    trackWidth: trackW,
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!pocketDragRef.current.active) return;
                  const dx = Math.max(0, e.clientX - pocketDragRef.current.startX);
                  const pct = Math.min(1, dx / pocketDragRef.current.trackWidth);
                  setPocketSlideProgress(pct);
                }}
                onPointerUp={() => {
                  if (!pocketDragRef.current.active) return;
                  pocketDragRef.current.active = false;
                  if (pocketSlideProgress >= 0.82) {
                    haptic.light();
                    setPocketGuardLocked(false);
                    setPocketSlideProgress(0);
                  } else {
                    setPocketSlideProgress(0);
                  }
                }}
                onPointerCancel={() => {
                  pocketDragRef.current.active = false;
                  setPocketSlideProgress(0);
                }}
                className="relative h-[56px] rounded-full border p-1 flex items-center select-none overflow-hidden"
                style={{
                  touchAction: 'none',
                  backgroundColor: palette.well,
                  borderColor:
                    rest.isActive && rest.isExpired ? palette.sage : palette.hairlineStrong,
                  boxShadow:
                    rest.isActive && rest.isExpired
                      ? `0 0 0 2px ${palette.sageSoft}`
                      : undefined,
                }}
              >
                <div
                  className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold pointer-events-none"
                  style={{
                    color: rest.isActive && rest.isExpired ? palette.sage : palette.inkTertiary,
                    opacity: Math.max(0.15, 1 - pocketSlideProgress * 1.4),
                  }}
                >
                  Slide to unlock
                </div>
                <div
                  className="w-[46px] h-[46px] rounded-full flex items-center justify-center shrink-0 transition-transform"
                  style={{
                    backgroundColor: palette.ctaFill,
                    color: palette.ctaInk,
                    transform: `translateX(${Math.round(pocketSlideProgress * (pocketDragRef.current.trackWidth))}px)`,
                    transitionDuration: pocketDragRef.current.active ? '0ms' : '180ms',
                  }}
                >
                  <Unlock className="w-4 h-4" />
                </div>
              </div>

              {/* Accessible Keyboard & Screen-Reader Unlock Button (Guardrail #4) */}
              <button
                type="button"
                aria-label="Unlock Pocket Guard"
                onClick={() => {
                  haptic.light();
                  setPocketGuardLocked(false);
                  setPocketSlideProgress(0);
                }}
                className="w-full h-[40px] rounded-full text-[12.5px] font-medium cursor-pointer"
                style={{ color: palette.inkSecondary }}
              >
                Tap here to unlock (accessible)
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
