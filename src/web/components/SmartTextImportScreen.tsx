import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  FileText,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { EXERCISE_CATALOG, getExerciseById } from '../../domain/exercises/catalog';
import { unitToKg } from '../../domain/formatters';
import { getLocalDateKey } from '../../domain/program';
import {
  parseWorkoutTextOffline,
  type ImportMode,
  type ParsedExerciseBlock,
  type ParsedSession,
  type ParsedSet,
} from '../../domain/textImport';
import type { ExerciseDefinition, SetType, WeightUnit } from '../../domain/types';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import {
  CardSurface,
  haptic,
  PhysicsSheet,
  pluralize,
  prefersReducedMotion,
  SPRING,
  TactilePress,
} from '../motion';

export interface SmartTextImportScreenProps {
  readonly initialMode?: ImportMode;
  readonly onBack: () => void;
  readonly onImported?: (mode: ImportMode) => void;
}

interface SavedImportSummary {
  readonly batchId: string;
  readonly workoutsAdded: number;
  readonly baselinesUpdated: number;
  readonly undone: boolean;
}

type ImportFlowPhase =
  | { readonly kind: 'input' }
  | { readonly kind: 'preview_edit' }
  | { readonly kind: 'committing' }
  | { readonly kind: 'committed'; readonly summary: SavedImportSummary };

const MODE_OPTIONS: readonly {
  readonly id: ImportMode;
  readonly title: string;
  readonly subtitle: string;
}[] = [
  {
    id: 'baseline',
    title: 'Starting Baselines',
    subtitle: 'Prefills your starting weights without touching history, streaks, or fatigue.',
  },
  {
    id: 'history',
    title: 'Past History',
    subtitle: 'Adds past workout notes or CSV exports to your Timeline, Stats, and Personal Bests.',
  },
  {
    id: 'retro_session',
    title: 'Forgot My Phone',
    subtitle: 'Quickly logs a session you already finished today or earlier this week.',
  },
];

const SET_TYPE_CHOICES: readonly { readonly id: SetType; readonly label: string }[] = [
  { id: 'working', label: 'Normal' },
  { id: 'warmup', label: 'Warm-up' },
  { id: 'drop', label: 'Drop' },
  { id: 'failure', label: 'Failure' },
];

const EXAMPLE_SNIPPETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly sample: string;
}[] = [
  {
    id: 'messy',
    label: 'Gym Notes',
    sample: `Push Day - 55m
bench 80kg 3x8 rir 2
incline db press 32.5 10, 9, 8
lat raises 12kg x15, x14, x12
tricep pushdown 35kg 3x12`,
  },
  {
    id: 'whatsapp',
    label: 'Multi-Day Chat Log',
    sample: `2026-04-02 Pull Day
pullups bw x10, +10kg x8, +10kg x7
barbell row 75kg 3x8
face pull 25kg 3x15

2026-04-04 Legs
squat 110kg 3x5
rdl 95kg 3x8
leg curl 45kg 3x12`,
  },
  {
    id: 'csv',
    label: 'Strong CSV',
    sample: `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,RPE,Notes
2026-04-01 18:10:00,Upper A,52m,Bench Press (Barbell),1,82.5,8,8,Felt crisp
2026-04-01 18:10:00,Upper A,52m,Bench Press (Barbell),2,82.5,8,8.5,
2026-04-01 18:10:00,Upper A,52m,Lat Pulldown (Cable),1,65,10,8,`,
  },
];

function currentLocalHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function SmartTextImportScreen({
  initialMode = 'history',
  onBack,
  onImported,
}: SmartTextImportScreenProps) {
  const { palette } = useTheme();
  const reduced = prefersReducedMotion();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const commitSmartImport = useActiveSessionStore((s) => s.commitSmartImport);
  const undoImportBatch = useActiveSessionStore((s) => s.undoImportBatch);

  const todayKey = getLocalDateKey(Date.now());
  const customExercises = useMemo(() => profile?.customExercises ?? [], [profile?.customExercises]);
  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);

  const todayScheduledDay = useMemo(() => {
    const prog = profile?.program;
    if (!prog) return null;
    const slot = prog.weekSchedule[String(new Date().getDay())];
    if (!slot || slot.rest || !slot.dayId) return null;
    return prog.days.find((d) => d.id === slot.dayId) ?? null;
  }, [profile?.program]);

  const [mode, setMode] = useState<ImportMode>(initialMode);
  const [flowPhase, setFlowPhase] = useState<ImportFlowPhase>({ kind: 'input' });

  const isPreview = flowPhase.kind === 'preview_edit' || flowPhase.kind === 'committing';
  const isSaving = flowPhase.kind === 'committing';
  const savedSummary = flowPhase.kind === 'committed' ? flowPhase.summary : null;

  // Step 1 Input state
  const [rawText, setRawText] = useState('');
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [showExamples, setShowExamples] = useState(false);
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [dateCalendarOpen, setDateCalendarOpen] = useState(false);
  const [calYear, setCalYear] = useState(() => Number(todayKey.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(todayKey.slice(5, 7)) - 1);
  const [retroTime, setRetroTime] = useState(currentLocalHHMM);
  const [markTodayComplete, setMarkTodayComplete] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const shiftDateKey = (dateKey: string, deltaDays: number): string => {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y || 2026, (m || 1) - 1, (d || 1) + deltaDays);
    return getLocalDateKey(dt.getTime());
  };

  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const setClampedDateKey = (nextKey: string) => {
    const clamped = nextKey > todayKey ? todayKey : nextKey;
    setSelectedDateKey(clamped);
    const y = Number(clamped.slice(0, 4));
    const m = Number(clamped.slice(5, 7)) - 1;
    if (Number.isFinite(y) && Number.isFinite(m)) {
      setCalYear(y);
      setCalMonth(m);
    }
  };

  const formatSessionDateLabel = (dateKey: string): string => {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
    const short = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (dateKey === todayKey) return `Today · ${short}`;
    if (dateKey === yesterdayKey) return `Yesterday · ${short}`;
    const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' });
    return `${weekday}, ${short}`;
  };

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(calYear, calMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{ readonly key: string; readonly day: number | null; readonly dateKey: string | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ key: `pad-${i}`, day: null, dateKey: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dk = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ key: dk, day: d, dateKey: dk });
    }
    return cells;
  }, [calYear, calMonth]);

  const calendarMonthLabel = useMemo(() => {
    return new Date(calYear, calMonth, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [calYear, calMonth]);

  const evaluateDuplicateForDate = (
    dateKey: string,
    exerciseIds: readonly (string | null)[]
  ): { readonly isDuplicate: boolean; readonly duplicateReason: string | null } => {
    const sameDay = workouts.filter((w) => w.dateKey === dateKey);
    if (sameDay.length === 0) {
      return { isDuplicate: false, duplicateReason: null };
    }
    const validIds = new Set(exerciseIds.filter((id): id is string => Boolean(id)));
    for (const existing of sameDay) {
      const existingIds = new Set(existing.exercises.map((e) => e.exerciseId));
      let overlap = 0;
      for (const id of validIds) {
        if (existingIds.has(id)) overlap += 1;
      }
      if (overlap >= 2 || (validIds.size === 1 && overlap === 1)) {
        return {
          isDuplicate: true,
          duplicateReason: `Matches "${existing.name}" already saved on ${dateKey}.`,
        };
      }
    }
    return { isDuplicate: false, duplicateReason: null };
  };

  // Step 2 Preview state
  const [detectedFormat, setDetectedFormat] = useState<string>('freeform');
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [sessions, setSessions] = useState<ParsedSession[]>([]);
  const [seedPR, setSeedPR] = useState(false);

  // Picker modal for changing or adding an exercise
  const [pickerTarget, setPickerTarget] = useState<
    | { readonly kind: 'replace'; readonly sessionId: string; readonly blockId: string }
    | { readonly kind: 'add'; readonly sessionId: string }
    | null
  >(null);
  const [pickerQuery, setPickerQuery] = useState('');

  const allCatalog = useMemo(
    () => [...EXERCISE_CATALOG, ...customExercises],
    [customExercises]
  );

  const filteredPickerExercises = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return allCatalog.slice(0, 45);
    return allCatalog
      .filter(
        (ex) =>
          ex.name.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [allCatalog, pickerQuery]);

  const handlePasteClipboard = async () => {
    haptic.tick();
    setClipboardNotice(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        setClipboardNotice('Tap inside the text box and paste directly.');
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setClipboardNotice('Clipboard is empty right now.');
        return;
      }
      setRawText((prev) => (prev.trim() ? `${prev.trim()}\n\n${clip.trim()}` : clip.trim()));
      haptic.light();
    } catch {
      setClipboardNotice('Clipboard access blocked here — paste directly into the box below.');
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      if (content.trim()) {
        setRawText(content);
        setClipboardNotice(`Loaded ${file.name}`);
        haptic.light();
      }
    } catch {
      setClipboardNotice('Could not read that file. Try pasting its text instead.');
    }
  };

  const handleParse = () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setClipboardNotice('Paste or type at least one exercise line first.');
      return;
    }
    haptic.light();
    const res = parseWorkoutTextOffline({
      rawText: trimmed,
      defaultUnit: unit,
      anchorDateKey: mode === 'baseline' ? todayKey : selectedDateKey,
      existingWorkouts: workouts,
      customExercises,
    });

    const patchedSessions = res.sessions.map((s) =>
      mode === 'retro_session'
        ? {
            ...s,
            dateKey: selectedDateKey,
            completedTime: retroTime,
            title:
              s.title === 'Imported Workout' && markTodayComplete && todayScheduledDay
                ? todayScheduledDay.title
                : s.title,
          }
        : s
    );

    setDetectedFormat(res.detectedFormat);
    setWarnings(res.warnings);
    setSessions(patchedSessions);
    setFlowPhase({ kind: 'preview_edit' });
  };

  const updateSession = (sessionId: string, updater: (s: ParsedSession) => ParsedSession) => {
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? updater(s) : s)));
  };

  const updateBlock = (
    sessionId: string,
    blockId: string,
    updater: (b: ParsedExerciseBlock) => ParsedExerciseBlock
  ) => {
    updateSession(sessionId, (s) => ({
      ...s,
      exercises: s.exercises.map((b) => (b.id === blockId ? updater(b) : b)),
    }));
  };

  const updateSet = (
    sessionId: string,
    blockId: string,
    setId: string,
    updater: (st: ParsedSet) => ParsedSet
  ) => {
    updateBlock(sessionId, blockId, (b) => ({
      ...b,
      sets: b.sets.map((st) => (st.id === setId ? updater(st) : st)),
    }));
  };

  const convertAllUnits = (targetUnit: WeightUnit) => {
    haptic.tick();
    setSessions((prev) =>
      prev.map((sess) => ({
        ...sess,
        exercises: sess.exercises.map((blk) => ({
          ...blk,
          sets: blk.sets.map((st) => {
            if (st.displayWeight === null) return { ...st, unit: targetUnit };
            const newKg = unitToKg(st.displayWeight, targetUnit);
            return {
              ...st,
              unit: targetUnit,
              weightKg: Math.round(newKg * 100) / 100,
            };
          }),
        })),
      }))
    );
  };

  const totalActiveSessions = useMemo(
    () =>
      sessions.filter(
        (s) => !s.skipDuplicate && s.exercises.some((ex) => ex.sets.length > 0)
      ).length,
    [sessions]
  );

  const totalActiveSets = useMemo(
    () =>
      sessions
        .filter((s) => !s.skipDuplicate)
        .reduce(
          (acc, s) => acc + s.exercises.reduce((eSum, ex) => eSum + ex.sets.length, 0),
          0
        ),
    [sessions]
  );

  const handleApproveAndSave = async () => {
    if (flowPhase.kind !== 'preview_edit' || totalActiveSets === 0) return;
    setFlowPhase({ kind: 'committing' });
    try {
      const newCustomExercises: ExerciseDefinition[] = [];
      const customIdByBlockId: Record<string, string> = {};
      const existingByName = new Map<string, string>();
      for (const ex of allCatalog) {
        existingByName.set(ex.name.trim().toLowerCase(), ex.id);
      }

      for (const sess of sessions) {
        if (sess.skipDuplicate) continue;
        for (const blk of sess.exercises) {
          if (blk.sets.length === 0) continue;
          if (blk.isCustomFallback || !blk.match.exerciseId) {
            const cleanName = (blk.customName || blk.rawName || 'Custom Exercise').trim();
            const key = cleanName.toLowerCase();
            const existingId = existingByName.get(key);
            if (existingId) {
              customIdByBlockId[blk.id] = existingId;
            } else {
              const newId = `custom_imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
              existingByName.set(key, newId);
              customIdByBlockId[blk.id] = newId;
              newCustomExercises.push({
                id: newId,
                name: cleanName,
                primaryMuscle: 'other',
                secondaryMuscle: null,
                equipment: blk.match.detectedEquipmentHint ?? 'barbell',
                movementPattern: 'isolation',
                swapGroup: 'custom',
                sets: Math.max(1, blk.sets.length),
                reps: `${blk.sets[0]?.reps ?? 8}-${blk.sets[0]?.reps ?? 12}`,
                bodyweight: blk.match.detectedEquipmentHint === 'bodyweight',
                rest: 90,
                cue: 'Imported custom movement',
              });
            }
          }
        }
      }

      const result = await commitSmartImport({
        mode,
        sessions,
        newCustomExercises,
        customIdByBlockId,
        seedPR: mode === 'baseline' ? seedPR : false,
        markTodayComplete: mode === 'retro_session' ? markTodayComplete : false,
        programId:
          mode === 'retro_session' && markTodayComplete ? profile?.program?.id ?? null : null,
        programDayId:
          mode === 'retro_session' && markTodayComplete ? todayScheduledDay?.id ?? null : null,
        nowIso: new Date().toISOString(),
      });

      haptic.success();
      setFlowPhase({
        kind: 'committed',
        summary: {
          batchId: result.batchId,
          workoutsAdded: result.workoutsAdded,
          baselinesUpdated: result.baselinesUpdated,
          undone: false,
        },
      });
      onImported?.(mode);
    } catch {
      setFlowPhase({ kind: 'preview_edit' });
    }
  };

  const handleUndoSavedImport = async () => {
    if (flowPhase.kind !== 'committed' || flowPhase.summary.undone) return;
    haptic.medium();
    const ok = await undoImportBatch(flowPhase.summary.batchId);
    if (ok) {
      setFlowPhase({
        kind: 'committed',
        summary: { ...flowPhase.summary, undone: true },
      });
    }
  };

  const formatLabel =
    detectedFormat === 'strong_csv'
      ? 'Strong CSV'
      : detectedFormat === 'hevy_csv'
        ? 'Hevy CSV'
        : detectedFormat === 'fitnotes_csv'
          ? 'FitNotes CSV'
          : 'Freeform Notes';

  return (
    <div
      className="min-h-dvh pb-28 px-5 w-full max-w-lg mx-auto"
      style={{
        paddingTop: 'max(16px, env(safe-area-inset-top))',
      }}
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3 pb-4 px-0.5">
        <TactilePress
          hapticFeedback="tick"
          onPress={() => {
            if (isPreview) {
              if (!isSaving) setFlowPhase({ kind: 'input' });
              return;
            }
            onBack();
          }}
          aria-label={isPreview ? 'Back to text input' : 'Close Smart Import'}
          className="h-[42px] px-3.5 rounded-[12px] border flex items-center gap-1.5 text-[13px] font-medium shrink-0"
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.hairline,
            color: palette.inkPrimary,
          }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isPreview ? 'Edit Text' : 'Back'}</span>
        </TactilePress>

        <span
          className="font-mono-num text-[11.5px] font-semibold whitespace-nowrap shrink-0 pr-0.5"
          style={{ color: palette.inkSecondary }}
        >
          {flowPhase.kind === 'input'
            ? 'Step 1 of 2'
            : isPreview
              ? 'Step 2 of 2 · Review'
              : 'Saved'}
        </span>
      </header>

      {/* STEP 1: INPUT */}
      {flowPhase.kind === 'input' && (
        <motion.div
          key="import-step-input"
          initial={reduced ? false : { opacity: 0.01 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          className="space-y-6"
        >
          <div>
            <h1
              className="font-display text-[30px] font-medium leading-[1.12] tracking-tight"
              style={{ color: palette.inkPrimary }}
            >
              Smart Text &amp; CSV Import
            </h1>
            <p className="text-[13.5px] mt-1.5 leading-relaxed" style={{ color: palette.inkSecondary }}>
              Paste notes, WhatsApp logs, or Strong, Hevy, and FitNotes CSV exports. Everything stays private on this device.
            </p>
          </div>

            {/* 3-Mode Selector */}
            <div className="space-y-2">
              <p className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                How should HAKI save this import?
              </p>
              <div className="space-y-2">
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <TactilePress
                      key={opt.id}
                      hapticFeedback="tick"
                      onPress={() => setMode(opt.id)}
                      className="w-full rounded-[16px] border p-3.5 text-left flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: active ? palette.surfaceElevated : palette.surface,
                        borderColor: active ? palette.inkPrimary : palette.hairline,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[14px] font-semibold leading-snug"
                          style={{ color: palette.inkPrimary }}
                        >
                          {opt.title}
                        </div>
                        <p
                          className="text-[12.5px] mt-0.5 leading-relaxed"
                          style={{ color: palette.inkSecondary }}
                        >
                          {opt.subtitle}
                        </p>
                      </div>
                      <div
                        className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: active ? palette.ctaFill : 'transparent',
                          borderColor: active ? palette.ctaFill : palette.hairlineStrong,
                          color: palette.ctaInk,
                        }}
                      >
                        {active && <Check className="w-3 h-3" strokeWidth={2.8} />}
                      </div>
                    </TactilePress>
                  );
                })}
              </div>
            </div>

            {/* Compact Session Date Picker Bar (History & Forgot My Phone modes) */}
            {(mode === 'history' || mode === 'retro_session') && (
              <CardSurface className="rounded-[18px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className="text-[10.5px] font-semibold uppercase tracking-[0.06em]"
                      style={{ color: palette.inkTertiary }}
                    >
                      Session Date
                    </div>
                    <div
                      className="font-mono-num text-[14px] font-semibold leading-tight mt-0.5"
                      style={{ color: palette.inkPrimary }}
                    >
                      {formatSessionDateLabel(selectedDateKey)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        setClampedDateKey(todayKey);
                      }}
                      className="h-[30px] px-2.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor:
                          selectedDateKey === todayKey ? palette.ctaFill : palette.well,
                        borderColor:
                          selectedDateKey === todayKey ? palette.ctaFill : palette.wellBorder,
                        color: selectedDateKey === todayKey ? palette.ctaInk : palette.inkSecondary,
                      }}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        setClampedDateKey(yesterdayKey);
                      }}
                      className="h-[30px] px-2.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor:
                          selectedDateKey === yesterdayKey ? palette.ctaFill : palette.well,
                        borderColor:
                          selectedDateKey === yesterdayKey ? palette.ctaFill : palette.wellBorder,
                        color:
                          selectedDateKey === yesterdayKey ? palette.ctaInk : palette.inkSecondary,
                      }}
                    >
                      Yesterday
                    </button>
                    <button
                      type="button"
                      aria-label="Previous day"
                      onClick={() => {
                        haptic.tick();
                        setClampedDateKey(shiftDateKey(selectedDateKey, -1));
                      }}
                      className="w-[30px] h-[30px] rounded-[8px] border flex items-center justify-center cursor-pointer"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.wellBorder,
                        color: palette.inkPrimary,
                      }}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next day"
                      disabled={selectedDateKey >= todayKey}
                      onClick={() => {
                        haptic.tick();
                        setClampedDateKey(shiftDateKey(selectedDateKey, 1));
                      }}
                      className="w-[30px] h-[30px] rounded-[8px] border flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.wellBorder,
                        color: palette.inkPrimary,
                      }}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle date calendar"
                      aria-expanded={dateCalendarOpen}
                      onClick={() => {
                        haptic.tick();
                        setDateCalendarOpen((v) => !v);
                      }}
                      className="w-[30px] h-[30px] rounded-[8px] border flex items-center justify-center cursor-pointer"
                      style={{
                        backgroundColor: dateCalendarOpen ? palette.accentSoft : palette.well,
                        borderColor: dateCalendarOpen ? palette.accent : palette.wellBorder,
                        color: dateCalendarOpen ? palette.accent : palette.inkPrimary,
                      }}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Compact Toggleable Calendar Grid (capped <= todayKey) */}
                {dateCalendarOpen && (
                  <div
                    className="rounded-[12px] border p-2.5 space-y-2"
                    style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-label="Previous month"
                        onClick={() => {
                          haptic.tick();
                          if (calMonth === 0) {
                            setCalYear((y) => y - 1);
                            setCalMonth(11);
                          } else {
                            setCalMonth((m) => m - 1);
                          }
                        }}
                        className="w-7 h-7 rounded-[8px] border flex items-center justify-center cursor-pointer"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairline,
                          color: palette.inkPrimary,
                        }}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span
                        className="text-[12px] font-semibold"
                        style={{ color: palette.inkPrimary }}
                      >
                        {calendarMonthLabel}
                      </span>
                      <button
                        type="button"
                        aria-label="Next month"
                        disabled={
                          calYear > Number(todayKey.slice(0, 4)) ||
                          (calYear === Number(todayKey.slice(0, 4)) &&
                            calMonth >= Number(todayKey.slice(5, 7)) - 1)
                        }
                        onClick={() => {
                          haptic.tick();
                          if (calMonth === 11) {
                            setCalYear((y) => y + 1);
                            setCalMonth(0);
                          } else {
                            setCalMonth((m) => m + 1);
                          }
                        }}
                        className="w-7 h-7 rounded-[8px] border flex items-center justify-center cursor-pointer disabled:opacity-35"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.hairline,
                          color: palette.inkPrimary,
                        }}
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-center">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((wd, i) => (
                        <div
                          key={`${wd}-${i}`}
                          className="text-[10px] font-semibold py-0.5"
                          style={{ color: palette.inkMuted }}
                        >
                          {wd}
                        </div>
                      ))}
                      {calendarCells.map((cell) => {
                        if (!cell.dateKey || cell.day === null) {
                          return <div key={cell.key} className="h-7" />;
                        }
                        const isFuture = cell.dateKey > todayKey;
                        const isSelected = cell.dateKey === selectedDateKey;
                        const isToday = cell.dateKey === todayKey;
                        return (
                          <button
                            key={cell.key}
                            type="button"
                            disabled={isFuture}
                            onClick={() => {
                              haptic.tick();
                              setClampedDateKey(cell.dateKey!);
                              setDateCalendarOpen(false);
                            }}
                            className="h-7 rounded-[7px] font-mono-num text-[11.5px] font-medium flex items-center justify-center cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: isSelected
                                ? palette.accent
                                : isToday
                                  ? palette.surface
                                  : 'transparent',
                              color: isSelected
                                ? '#FFFFFF'
                                : isToday
                                  ? palette.inkPrimary
                                  : palette.inkSecondary,
                              border:
                                isToday && !isSelected
                                  ? `1px solid ${palette.hairlineStrong}`
                                  : '1px solid transparent',
                            }}
                          >
                            {cell.day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Retro-session extra controls: Finished At + Mark planned workout complete */}
                {mode === 'retro_session' && (
                  <div
                    className="pt-2.5 border-t space-y-2.5"
                    style={{ borderColor: palette.hairline }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <label
                        htmlFor="retro-time-input"
                        className="text-[12px] font-medium"
                        style={{ color: palette.inkSecondary }}
                      >
                        Finished At
                      </label>
                      <input
                        id="retro-time-input"
                        type="time"
                        value={retroTime}
                        onChange={(e) => setRetroTime(e.target.value || currentLocalHHMM())}
                        className="h-[36px] rounded-[9px] border px-2.5 font-mono-num text-[13px] outline-none"
                        style={{
                          backgroundColor: palette.well,
                          borderColor: palette.hairline,
                          color: palette.inkPrimary,
                        }}
                      />
                    </div>

                    {todayScheduledDay && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          setMarkTodayComplete((v) => !v);
                        }}
                        className="w-full flex items-center justify-between gap-2 pt-2 border-t text-left cursor-pointer"
                        style={{ borderColor: palette.hairline }}
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium" style={{ color: palette.inkPrimary }}>
                            Mark today&apos;s planned workout complete
                          </div>
                          <div className="text-[11.5px]" style={{ color: palette.inkTertiary }}>
                            Links to {todayScheduledDay.title}
                          </div>
                        </div>
                        <span
                          className="font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                          style={{
                            backgroundColor: markTodayComplete ? palette.sageSoft : palette.well,
                            color: markTodayComplete ? palette.sage : palette.inkMuted,
                          }}
                        >
                          {markTodayComplete ? 'YES' : 'NO'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </CardSurface>
            )}

            {/* Text Input + Paste & Upload */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <label
                  htmlFor="smart-import-textarea"
                  className="text-[12px] font-semibold"
                  style={{ color: palette.inkSecondary }}
                >
                  Workout Notes or CSV
                </label>
                <div className="flex items-center gap-1.5">
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={() => void handlePasteClipboard()}
                    className="h-[34px] px-3 rounded-[10px] border text-[12px] font-medium flex items-center gap-1.5"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                    <span>Paste</span>
                  </TactilePress>
                  <TactilePress
                    hapticFeedback="tick"
                    onPress={() => fileInputRef.current?.click()}
                    className="h-[34px] px-3 rounded-[10px] border text-[12px] font-medium flex items-center gap-1.5"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    <Upload className="w-3.5 h-3.5" style={{ color: palette.inkTertiary }} />
                    <span>.txt / .csv</span>
                  </TactilePress>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.csv,text/plain,text/csv"
                    className="hidden"
                    onChange={(e) => void handleFileSelected(e)}
                  />
                </div>
              </div>

              <textarea
                id="smart-import-textarea"
                rows={7}
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  if (clipboardNotice) setClipboardNotice(null);
                }}
                placeholder={`Example:\nBench Press 80kg 3x8 rir 2\nIncline DB 32.5 10, 9, 8\nPullups bw x10, +10kg x8`}
                className="w-full rounded-[16px] border p-3.5 text-[14.5px] leading-relaxed font-mono-num outline-none resize-y"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              />

              {clipboardNotice && (
                <p className="text-[12px] px-1" style={{ color: palette.inkSecondary }}>
                  {clipboardNotice}
                </p>
              )}
            </div>

            {/* Collapsible Example Formats Drawer */}
            <div
              className="rounded-[16px] border overflow-hidden"
              style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
            >
              <button
                type="button"
                onClick={() => {
                  haptic.tick();
                  setShowExamples((v) => !v);
                }}
                aria-expanded={showExamples}
                className="w-full min-h-[46px] px-4 py-2.5 flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: palette.inkPrimary }}>
                  <FileText className="w-4 h-4" style={{ color: palette.inkTertiary }} />
                  <span>Example Formats</span>
                </div>
                <ChevronDown
                  className="w-4 h-4 transition-transform"
                  style={{
                    color: palette.inkTertiary,
                    transform: showExamples ? 'rotate(180deg)' : 'rotate(0deg)',
                  }}
                />
              </button>

              {showExamples && (
                <div
                  className="px-4 pb-4 pt-2 border-t space-y-2.5"
                  style={{ borderColor: palette.hairline }}
                >
                  {EXAMPLE_SNIPPETS.map((ex) => (
                    <div
                      key={ex.id}
                      className="rounded-[12px] border p-3 space-y-2"
                      style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <span className="text-[12px] font-semibold" style={{ color: palette.inkPrimary }}>
                          {ex.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            haptic.tick();
                            setRawText(ex.sample);
                            setShowExamples(false);
                          }}
                          className="text-[12px] font-semibold underline underline-offset-4 cursor-pointer"
                          style={{ color: palette.sage }}
                        >
                          Use example
                        </button>
                      </div>
                      <pre
                        className="text-[11px] font-mono-num whitespace-pre-wrap leading-snug"
                        style={{ color: palette.inkTertiary }}
                      >
                        {ex.sample}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Primary CTA */}
            <TactilePress
              surfaceVariant="keycap"
              showSpecularRim
              disabled={!rawText.trim()}
              onPress={handleParse}
              className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
              style={{
                backgroundColor: palette.ctaFill,
                color: palette.ctaInk,
              }}
            >
              <Sparkles className="w-4 h-4" />
              <span>Parse &amp; Preview</span>
            </TactilePress>
          </motion.div>
        )}

        {/* STEP 2: FULL MANUAL EDIT PREVIEW */}
        {isPreview && (
          <motion.div
            key="import-step-preview"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="space-y-5"
          >
            <div>
              <h1
                className="font-display text-[28px] font-medium leading-[1.12] tracking-tight"
                style={{ color: palette.inkPrimary }}
              >
                Review Before Saving
              </h1>
              <p className="text-[13px] mt-1 leading-relaxed" style={{ color: palette.inkSecondary }}>
                Detected {formatLabel} · {pluralize(totalActiveSessions, 'session')} ·{' '}
                {pluralize(totalActiveSets, 'set')}. Edit any lift, weight, or rep before approving.
              </p>
            </div>

            {/* Global Quick Controls — hidden when 0 sets were parsed */}
            {totalActiveSets > 0 && (
              <CardSurface className="rounded-[18px] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold" style={{ color: palette.inkSecondary }}>
                    Interpret numbers as
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => convertAllUnits('kg')}
                      className="h-[32px] px-3 rounded-[9px] border font-mono-num text-[12px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairlineStrong,
                        color: palette.inkPrimary,
                      }}
                    >
                      All kg
                    </button>
                    <button
                      type="button"
                      onClick={() => convertAllUnits('lb')}
                      className="h-[32px] px-3 rounded-[9px] border font-mono-num text-[12px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairlineStrong,
                        color: palette.inkPrimary,
                      }}
                    >
                      All lb
                    </button>
                  </div>
                </div>

                {mode === 'baseline' && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setSeedPR((v) => !v);
                    }}
                    className="w-full pt-2.5 border-t flex items-center justify-between gap-2 text-left cursor-pointer"
                    style={{ borderColor: palette.hairline }}
                  >
                    <div>
                      <div className="text-[13px] font-medium" style={{ color: palette.inkPrimary }}>
                        Seed starting Personal Bests
                      </div>
                      <div className="text-[11.5px]" style={{ color: palette.inkTertiary }}>
                        Optional · keeps History timeline clean
                      </div>
                    </div>
                    <span
                      className="font-mono-num text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                      style={{
                        backgroundColor: seedPR ? palette.sageSoft : palette.well,
                        color: seedPR ? palette.sage : palette.inkMuted,
                      }}
                    >
                      {seedPR ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}
              </CardSurface>
            )}

            {/* Parser Warnings — only shown when partial sets parsed; never duplicated on 0-set failure */}
            {sessions.length > 0 && warnings.length > 0 && (
              <div
                className="rounded-[15px] border p-3.5 space-y-1"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.hairlineStrong,
                }}
              >
                <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: palette.inkPrimary }}>
                  <AlertTriangle className="w-3.5 h-3.5" style={{ color: palette.muscleLoaded }} />
                  <span>Heads up</span>
                </div>
                {warnings.map((w, i) => (
                  <p key={i} className="text-[12px] leading-snug" style={{ color: palette.inkSecondary }}>
                    {w}
                  </p>
                ))}
              </div>
            )}

            {/* Empty Parse State */}
            {sessions.length === 0 ? (
              <CardSurface className="rounded-[20px] p-6 text-center space-y-3">
                <p className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  No sets could be parsed from that text.
                </p>
                <p className="text-[12.5px]" style={{ color: palette.inkSecondary }}>
                  Try putting each exercise on its own line with weights and reps, like &ldquo;Bench Press 80kg 3x8&rdquo;.
                </p>
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => setFlowPhase({ kind: 'input' })}
                  className="h-[42px] px-5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center"
                  style={{
                    backgroundColor: palette.surfaceElevated,
                    borderColor: palette.hairlineStrong,
                    color: palette.inkPrimary,
                  }}
                >
                  Back to Edit Text
                </TactilePress>
              </CardSurface>
            ) : (
              <div className="space-y-4">
                {sessions.map((sess) => (
                  <CardSurface
                    key={sess.id}
                    className="rounded-[20px] p-4 space-y-4"
                    style={{ opacity: sess.skipDuplicate ? 0.62 : 1 }}
                  >
                    {/* Session Metadata Header */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <input
                          type="text"
                          value={sess.title}
                          onChange={(e) =>
                            updateSession(sess.id, (cur) => ({ ...cur, title: e.target.value }))
                          }
                          aria-label="Workout title"
                          className="flex-1 min-w-0 font-display text-[20px] font-medium bg-transparent border-b pb-0.5 outline-none"
                          style={{
                            color: palette.inkPrimary,
                            borderColor: palette.hairline,
                          }}
                        />
                        {sessions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              haptic.tick();
                              setSessions((prev) => prev.filter((item) => item.id !== sess.id));
                            }}
                            aria-label="Remove session"
                            className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 cursor-pointer"
                            style={{ color: palette.inkTertiary }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {mode !== 'baseline' && (
                        <div className="grid grid-cols-3 gap-2">
                          <div className="min-w-0">
                            <span className="block text-[10.5px] leading-tight mb-0.5" style={{ color: palette.inkTertiary }}>
                              Date
                            </span>
                            <input
                              type="date"
                              max={todayKey}
                              value={sess.dateKey}
                              onChange={(e) => {
                                const rawNext = e.target.value || sess.dateKey;
                                const nextDateKey = rawNext > todayKey ? todayKey : rawNext;
                                updateSession(sess.id, (cur) => {
                                  const dup = evaluateDuplicateForDate(
                                    nextDateKey,
                                    cur.exercises.map((b) => b.match.exerciseId)
                                  );
                                  return {
                                    ...cur,
                                    dateKey: nextDateKey,
                                    isDuplicate: dup.isDuplicate,
                                    duplicateReason: dup.duplicateReason,
                                    skipDuplicate: dup.isDuplicate,
                                  };
                                });
                              }}
                              className="w-full min-w-0 h-[36px] rounded-[9px] border px-1.5 font-mono-num text-[11.5px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkPrimary,
                              }}
                            />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[10.5px] leading-tight mb-0.5" style={{ color: palette.inkTertiary }}>
                              Finished At
                            </span>
                            <input
                              type="time"
                              value={sess.completedTime}
                              onChange={(e) =>
                                updateSession(sess.id, (cur) => ({
                                  ...cur,
                                  completedTime: e.target.value || cur.completedTime,
                                }))
                              }
                              className="w-full min-w-0 h-[36px] rounded-[9px] border px-1.5 font-mono-num text-[11.5px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkPrimary,
                              }}
                            />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[10.5px] leading-tight mb-0.5" style={{ color: palette.inkTertiary }}>
                              Minutes
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={360}
                              value={sess.durationMinutes}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                updateSession(sess.id, (cur) => ({
                                  ...cur,
                                  durationMinutes: Number.isFinite(v)
                                    ? Math.max(1, Math.min(360, Math.round(v)))
                                    : 45,
                                }));
                              }}
                              className="w-full min-w-0 h-[36px] rounded-[9px] border px-2 font-mono-num text-[12px] outline-none"
                              style={{
                                backgroundColor: palette.well,
                                borderColor: palette.hairline,
                                color: palette.inkPrimary,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {sess.isDuplicate && mode !== 'baseline' && (
                        <div
                          className="rounded-[12px] border px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                          style={{
                            backgroundColor: palette.well,
                            borderColor: palette.muscleLoaded,
                          }}
                        >
                          <span style={{ color: palette.inkPrimary }}>
                            {sess.duplicateReason ?? 'Possible duplicate session detected.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              haptic.tick();
                              updateSession(sess.id, (cur) => ({
                                ...cur,
                                skipDuplicate: !cur.skipDuplicate,
                              }));
                            }}
                            className="font-semibold underline underline-offset-4 shrink-0 cursor-pointer"
                            style={{ color: palette.sage }}
                          >
                            {sess.skipDuplicate ? 'Import anyway' : 'Skip duplicate'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Exercise Blocks */}
                    <div className="space-y-3">
                      {sess.exercises.map((blk) => {
                        const isDumbbell =
                          blk.match.equipment === 'dumbbell' ||
                          blk.match.detectedEquipmentHint === 'dumbbell';
                        return (
                          <div
                            key={blk.id}
                            className="rounded-[15px] border p-3.5 space-y-2.5"
                            style={{
                              backgroundColor: palette.well,
                              borderColor: palette.wellBorder,
                            }}
                          >
                            {/* Exercise Header */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className="text-[14px] font-semibold leading-snug break-words line-clamp-2"
                                    style={{ color: palette.inkPrimary }}
                                  >
                                    {blk.isCustomFallback
                                      ? blk.customName || blk.rawName
                                      : blk.match.exerciseName}
                                  </span>
                                  <span
                                    className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full"
                                    style={{
                                      backgroundColor: blk.isCustomFallback
                                        ? palette.surface
                                        : blk.match.confidence === 'high'
                                          ? palette.sageSoft
                                          : palette.surface,
                                      color: blk.isCustomFallback
                                        ? palette.inkSecondary
                                        : blk.match.confidence === 'high'
                                          ? palette.sage
                                          : palette.muscleLoaded,
                                    }}
                                  >
                                    {blk.isCustomFallback
                                      ? 'Custom'
                                      : blk.match.confidence === 'high'
                                        ? 'Matched'
                                        : 'Check match'}
                                  </span>
                                </div>
                                {blk.rawName.toLowerCase() !==
                                  (blk.isCustomFallback
                                    ? blk.customName
                                    : blk.match.exerciseName
                                  ).toLowerCase() && (
                                  <div className="text-[11px] mt-0.5" style={{ color: palette.inkTertiary }}>
                                    From: &ldquo;{blk.rawName}&rdquo;
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  haptic.tick();
                                  updateSession(sess.id, (cur) => ({
                                    ...cur,
                                    exercises: cur.exercises.filter((item) => item.id !== blk.id),
                                  }));
                                }}
                                aria-label="Remove exercise"
                                className="w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 cursor-pointer"
                                style={{ color: palette.inkTertiary }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Custom Name Editor when fallback active */}
                            {blk.isCustomFallback && (
                              <input
                                type="text"
                                value={blk.customName}
                                onChange={(e) =>
                                  updateBlock(sess.id, blk.id, (cur) => ({
                                    ...cur,
                                    customName: e.target.value,
                                  }))
                                }
                                placeholder="Custom exercise name"
                                className="w-full h-[36px] rounded-[9px] border px-2.5 text-[13px] outline-none"
                                style={{
                                  backgroundColor: palette.surface,
                                  borderColor: palette.hairlineStrong,
                                  color: palette.inkPrimary,
                                }}
                              />
                            )}

                            {/* Top-3 Fuzzy Suggestion Chips + Change Lift / Custom Toggle */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {blk.match.candidates.slice(0, 3).map((cand) => {
                                const isChosen =
                                  !blk.isCustomFallback && blk.match.exerciseId === cand.exerciseId;
                                return (
                                  <button
                                    key={cand.exerciseId}
                                    type="button"
                                    onClick={() => {
                                      haptic.tick();
                                      updateBlock(sess.id, blk.id, (cur) => ({
                                        ...cur,
                                        isCustomFallback: false,
                                        match: {
                                          ...cur.match,
                                          exerciseId: cand.exerciseId,
                                          exerciseName: cand.name,
                                          equipment: cand.equipment,
                                          confidence: 'high',
                                        },
                                      }));
                                    }}
                                    className="px-2.5 py-1 rounded-[9px] border text-[11.5px] font-medium cursor-pointer"
                                    style={{
                                      backgroundColor: isChosen
                                        ? palette.surfaceElevated
                                        : palette.surface,
                                      borderColor: isChosen
                                        ? palette.inkPrimary
                                        : palette.hairline,
                                      color: isChosen ? palette.inkPrimary : palette.inkSecondary,
                                    }}
                                  >
                                    {cand.name}
                                  </button>
                                );
                              })}

                              <button
                                type="button"
                                onClick={() => {
                                  haptic.tick();
                                  setPickerQuery('');
                                  setPickerTarget({
                                    kind: 'replace',
                                    sessionId: sess.id,
                                    blockId: blk.id,
                                  });
                                }}
                                className="px-2.5 py-1 rounded-[9px] border text-[11.5px] font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: palette.surface,
                                  borderColor: palette.hairlineStrong,
                                  color: palette.inkPrimary,
                                }}
                              >
                                Change Lift
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  haptic.tick();
                                  updateBlock(sess.id, blk.id, (cur) => ({
                                    ...cur,
                                    isCustomFallback: !cur.isCustomFallback,
                                    customName: cur.customName || cur.rawName,
                                  }));
                                }}
                                className="px-2.5 py-1 rounded-[9px] text-[11.5px] font-medium underline underline-offset-4 cursor-pointer"
                                style={{ color: palette.inkTertiary }}
                              >
                                {blk.isCustomFallback ? 'Use Catalog Match' : 'Keep as Custom'}
                              </button>
                            </div>

                            {/* Dumbbell Pair-Halving Toggle */}
                            {isDumbbell && (
                              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                <span style={{ color: palette.inkTertiary }}>
                                  Dumbbell weight entry:
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    haptic.tick();
                                    updateBlock(sess.id, blk.id, (cur) => ({
                                      ...cur,
                                      dumbbellPairHalved: !cur.dumbbellPairHalved,
                                    }));
                                  }}
                                  className="font-semibold underline underline-offset-4 cursor-pointer"
                                  style={{ color: palette.sage }}
                                >
                                  {blk.dumbbellPairHalved
                                    ? 'Halving pair total (per hand)'
                                    : 'Already per hand'}
                                </button>
                              </div>
                            )}

                            {/* Editable Set Rows */}
                            <div className="space-y-1.5 pt-1">
                              {blk.sets.map((st, setIdx) => (
                                <div
                                  key={st.id}
                                  className="rounded-[11px] border px-2.5 py-2 flex flex-wrap items-center gap-1.5"
                                  style={{
                                    backgroundColor: palette.surface,
                                    borderColor: palette.hairline,
                                  }}
                                >
                                  <span
                                    className="font-mono-num text-[11px] font-semibold w-5 shrink-0"
                                    style={{ color: palette.inkTertiary }}
                                  >
                                    {setIdx + 1}
                                  </span>

                                  <div className="flex items-center gap-1">
                                    <input
                                      type="number"
                                      step="any"
                                      min={0}
                                      max={2200}
                                      value={st.displayWeight ?? ''}
                                      placeholder="BW"
                                      aria-label={`Set ${setIdx + 1} weight`}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (raw.trim() === '') {
                                          updateSet(sess.id, blk.id, st.id, (cur) => ({
                                            ...cur,
                                            displayWeight: null,
                                            weightKg: null,
                                          }));
                                          return;
                                        }
                                        const n = Number(raw);
                                        if (!Number.isFinite(n) || n < 0) return;
                                        const clamped = Math.min(2200, n);
                                        updateSet(sess.id, blk.id, st.id, (cur) => ({
                                          ...cur,
                                          displayWeight: clamped,
                                          weightKg:
                                            Math.round(unitToKg(clamped, cur.unit) * 100) / 100,
                                        }));
                                      }}
                                      className="w-[62px] h-[32px] rounded-[8px] border px-2 font-mono-num text-[12.5px] outline-none"
                                      style={{
                                        backgroundColor: palette.well,
                                        borderColor: palette.hairline,
                                        color: palette.inkPrimary,
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        haptic.tick();
                                        updateSet(sess.id, blk.id, st.id, (cur) => {
                                          const nextU: WeightUnit = cur.unit === 'kg' ? 'lb' : 'kg';
                                          return {
                                            ...cur,
                                            unit: nextU,
                                            weightKg:
                                              cur.displayWeight !== null
                                                ? Math.round(unitToKg(cur.displayWeight, nextU) * 100) /
                                                  100
                                                : null,
                                          };
                                        });
                                      }}
                                      className="font-mono-num text-[11px] font-semibold px-1.5 py-1 rounded-[6px] cursor-pointer"
                                      style={{
                                        backgroundColor: palette.well,
                                        color: palette.inkSecondary,
                                      }}
                                    >
                                      {st.unit}
                                    </button>
                                  </div>

                                  <span className="text-[11px]" style={{ color: palette.inkMuted }}>
                                    ×
                                  </span>

                                  <input
                                    type="number"
                                    min={1}
                                    max={200}
                                    value={st.reps}
                                    aria-label={`Set ${setIdx + 1} reps`}
                                    onChange={(e) => {
                                      const n = Number(e.target.value);
                                      if (!Number.isFinite(n)) return;
                                      updateSet(sess.id, blk.id, st.id, (cur) => ({
                                        ...cur,
                                        reps: Math.max(1, Math.min(200, Math.round(n))),
                                      }));
                                    }}
                                    className="w-[50px] h-[32px] rounded-[8px] border px-2 font-mono-num text-[12.5px] outline-none"
                                    style={{
                                      backgroundColor: palette.well,
                                      borderColor: palette.hairline,
                                      color: palette.inkPrimary,
                                    }}
                                  />

                                  <select
                                    value={st.setType}
                                    aria-label={`Set ${setIdx + 1} type`}
                                    onChange={(e) =>
                                      updateSet(sess.id, blk.id, st.id, (cur) => ({
                                        ...cur,
                                        setType: e.target.value as SetType,
                                      }))
                                    }
                                    className="h-[32px] rounded-[8px] border px-1.5 text-[11.5px] outline-none"
                                    style={{
                                      backgroundColor: palette.well,
                                      borderColor: palette.hairline,
                                      color: palette.inkSecondary,
                                    }}
                                  >
                                    {SET_TYPE_CHOICES.map((choice) => (
                                      <option key={choice.id} value={choice.id}>
                                        {choice.label}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    value={st.rir === null ? '' : String(st.rir)}
                                    aria-label={`Set ${setIdx + 1} reps left`}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateSet(sess.id, blk.id, st.id, (cur) => ({
                                        ...cur,
                                        rir: val === '' ? null : Number(val),
                                      }));
                                    }}
                                    className="h-[32px] rounded-[8px] border px-1.5 font-mono-num text-[11px] outline-none"
                                    style={{
                                      backgroundColor: palette.well,
                                      borderColor: palette.hairline,
                                      color: palette.inkSecondary,
                                    }}
                                  >
                                    <option value="">Reps Left —</option>
                                    <option value="0">0 left</option>
                                    <option value="1">1 left</option>
                                    <option value="2">2 left</option>
                                    <option value="3">3 left</option>
                                    <option value="4">4+ left</option>
                                  </select>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      haptic.tick();
                                      updateBlock(sess.id, blk.id, (cur) => ({
                                        ...cur,
                                        sets: cur.sets.filter((item) => item.id !== st.id),
                                      }));
                                    }}
                                    aria-label="Delete set"
                                    className="ml-auto w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer"
                                    style={{ color: palette.inkTertiary }}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                haptic.tick();
                                const prev = blk.sets[blk.sets.length - 1];
                                const nextSet: ParsedSet = {
                                  id: makeUid('pset'),
                                  weightKg: prev?.weightKg ?? null,
                                  displayWeight: prev?.displayWeight ?? null,
                                  unit: prev?.unit ?? unit,
                                  reps: prev?.reps ?? 8,
                                  setType: 'working',
                                  loadMode: prev?.loadMode ?? null,
                                  rir: prev?.rir ?? null,
                                  rawText: 'Manual set',
                                };
                                updateBlock(sess.id, blk.id, (cur) => ({
                                  ...cur,
                                  sets: [...cur.sets, nextSet],
                                }));
                              }}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer pt-0.5"
                              style={{ color: palette.sage }}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Set</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        haptic.tick();
                        setPickerQuery('');
                        setPickerTarget({ kind: 'add', sessionId: sess.id });
                      }}
                      className="w-full h-[42px] rounded-[12px] border border-dashed text-[12.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      style={{
                        borderColor: palette.hairlineStrong,
                        color: palette.inkSecondary,
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Exercise to Session</span>
                    </button>
                  </CardSurface>
                ))}
              </div>
            )}

            {/* Single Tier-1 Approve & Save CTA */}
            {sessions.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  switchAudio
                  sakugaCommit
                  disabled={isSaving || totalActiveSets === 0}
                  onPress={() => void handleApproveAndSave()}
                  className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
                  style={{
                    backgroundColor: palette.ctaFill,
                    color: palette.ctaInk,
                  }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? 'Saving…'
                      : mode === 'baseline'
                        ? 'Approve & Save Baselines'
                        : `Approve & Save ${pluralize(totalActiveSessions, 'Session')}`}
                  </span>
                </TactilePress>
                <button
                  type="button"
                  onClick={onBack}
                  className="w-full h-[40px] text-[13px] font-medium cursor-pointer"
                  style={{ color: palette.inkTertiary }}
                >
                  Cancel without saving
                </button>
              </div>
            )}
          </motion.div>
        )}

        {/* STEP 3: SAVED CONFIRMATION + LOSSLESS UNDO */}
        {flowPhase.kind === 'committed' && savedSummary && (
          <motion.div
            key="import-step-saved"
            initial={reduced ? false : { opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="pt-8"
          >
            <CardSurface className="rounded-[24px] p-6 text-center space-y-5">
              <div className="flex justify-center">
                <div
                  className="w-14 h-14 rounded-full border-2 flex items-center justify-center"
                  style={{
                    backgroundColor: savedSummary.undone ? palette.well : palette.sageSoft,
                    borderColor: savedSummary.undone ? palette.hairlineStrong : palette.sage,
                    color: savedSummary.undone ? palette.inkSecondary : palette.sage,
                  }}
                >
                  {savedSummary.undone ? (
                    <RotateCcw className="w-6 h-6" />
                  ) : (
                    <CheckCircle2 className="w-7 h-7" />
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <h2
                  className="font-display text-[26px] font-medium leading-tight"
                  style={{ color: palette.inkPrimary }}
                >
                  {savedSummary.undone ? 'Import Undone' : 'Import Saved'}
                </h2>
                <p className="text-[13.5px] leading-relaxed" style={{ color: palette.inkSecondary }}>
                  {savedSummary.undone
                    ? 'Your previous baselines and history have been cleanly restored.'
                    : mode === 'baseline'
                      ? `Updated ${pluralize(savedSummary.baselinesUpdated, 'starting baseline')}. Future sessions will prefill these weights automatically.`
                      : `Added ${pluralize(savedSummary.workoutsAdded, 'workout')} and updated ${pluralize(savedSummary.baselinesUpdated, 'exercise baseline')}.`}
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <TactilePress
                  surfaceVariant="keycap"
                  showSpecularRim
                  onPress={onBack}
                  className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center"
                  style={{
                    backgroundColor: palette.ctaFill,
                    color: palette.ctaInk,
                  }}
                >
                  Done
                </TactilePress>

                {!savedSummary.undone && (
                  <TactilePress
                    hapticFeedback="medium"
                    onPress={() => void handleUndoSavedImport()}
                    className="w-full h-[46px] rounded-full border text-[13.5px] font-semibold flex items-center justify-center gap-1.5"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Undo Import</span>
                  </TactilePress>
                )}
              </div>
            </CardSurface>
          </motion.div>
        )}

      {/* Catalog Exercise Picker Sheet */}
      <PhysicsSheet
        open={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        title={pickerTarget?.kind === 'add' ? 'Add Exercise' : 'Choose Exercise'}
        subtitle="Select from your HAKI lift library"
      >
        <div className="space-y-3 pb-3">
          <div
            className="flex items-center gap-2 rounded-[13px] border px-3 h-[46px]"
            style={{ backgroundColor: palette.well, borderColor: palette.hairline }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
            <input
              type="text"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Search bench, squat, cable, row…"
              className="w-full bg-transparent text-[15px] outline-none"
              style={{ color: palette.inkPrimary }}
            />
            {pickerQuery && (
              <button
                type="button"
                onClick={() => setPickerQuery('')}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                style={{ color: palette.inkTertiary }}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-[52vh] overflow-y-auto">
            {filteredPickerExercises.map((ex) => (
              <TactilePress
                key={ex.id}
                hapticFeedback="tick"
                onPress={() => {
                  if (!pickerTarget) return;
                  if (pickerTarget.kind === 'replace') {
                    updateBlock(pickerTarget.sessionId, pickerTarget.blockId, (cur) => ({
                      ...cur,
                      isCustomFallback: false,
                      match: {
                        ...cur.match,
                        exerciseId: ex.id,
                        exerciseName: ex.name,
                        equipment: ex.equipment,
                        confidence: 'high',
                      },
                    }));
                  } else {
                    const def = getExerciseById(ex.id, customExercises) ?? ex;
                    const defaultDisplay = def.bodyweight ? null : unit === 'lb' ? 45 : 20;
                    const newBlk: ParsedExerciseBlock = {
                      id: makeUid('blk'),
                      rawName: def.name,
                      match: {
                        exerciseId: def.id,
                        exerciseName: def.name,
                        equipment: def.equipment,
                        confidence: 'high',
                        score: 1,
                        candidates: [
                          {
                            exerciseId: def.id,
                            name: def.name,
                            equipment: def.equipment,
                            score: 1,
                          },
                        ],
                        detectedEquipmentHint: def.equipment,
                      },
                      isCustomFallback: false,
                      customName: def.name,
                      dumbbellPairHalved: false,
                      sets: [
                        {
                          id: makeUid('pset'),
                          weightKg:
                            defaultDisplay !== null
                              ? Math.round(unitToKg(defaultDisplay, unit) * 100) / 100
                              : null,
                          displayWeight: defaultDisplay,
                          unit,
                          reps: 8,
                          setType: 'working',
                          loadMode: def.bodyweight ? 'bw' : null,
                          rir: null,
                          rawText: 'Added manually',
                        },
                      ],
                    };
                    updateSession(pickerTarget.sessionId, (cur) => ({
                      ...cur,
                      exercises: [...cur.exercises, newBlk],
                    }));
                  }
                  setPickerTarget(null);
                }}
                className="w-full rounded-[13px] border px-3.5 py-2.5 text-left flex items-center justify-between gap-2"
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.hairline,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                    {ex.name}
                  </div>
                  <div className="text-[11.5px] capitalize" style={{ color: palette.inkTertiary }}>
                    {ex.primaryMuscle.replace('_', ' ')} · {ex.equipment}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.inkMuted }} />
              </TactilePress>
            ))}
          </div>
        </div>
      </PhysicsSheet>
    </div>
  );
}
