/**
 * HAKI Phase 6 — Dedicated Smart Text & CSV Import Screen
 *
 * Parses phone notes, Strong / Hevy / FitNotes CSV exports, and forgotten workouts completely
 * locally using `domain/textImport` (`parseWorkoutTextOffline`) with:
 * - Three modes: Starting Weights, Past History, Forgot My Phone
 * - Editable preview: swap catalog matches or keep as Custom Exercise, edit weights/reps, skip duplicates
 * - Conditional batch kg/lb unit toggle (strictly hidden when 0 sets parsed)
 * - Single inline error/notice banner (never duplicate error cards)
 * - Lossless Undo Import (`undoImportBatch`) restoring previous baselines & removing added sessions
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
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
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react-native';
import {
  EXERCISE_CATALOG,
  kgToUnit,
  textImport,
  unitToKg,
} from '../../domain';
import type {
  ImportMode,
  ParsedExerciseBlock,
  ParsedSession,
  ParseResult,
} from '../../domain/textImport';
import type { ExerciseDefinition, WeightUnit } from '../../domain/types';
import {
  ChoiceChip,
  MachinedCard,
  RecessedWell,
  TactileButton,
  TactilePressable,
} from '../../kit';
import { pickImportDocument } from '../../native/files';
import { tactile } from '../../native/tactile';
import { capturePreDestructiveVaultSnapshot } from '../../native/vaultBackupService';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { useForegroundClock } from '../../state/useForegroundClock';
import {
  NATIVE_FONT_FAMILY,
  SPACING,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../../theme';
import {
  buildMonthCalendarCells,
  formatExerciseCountLabel,
  formatSessionCountLabel,
  REAL_WORLD_PHONE_NOTE_FIXTURE,
} from '../shared/phase6Helpers';
import {
  clampDateKey,
  formatCalendarMonthHeading,
  formatImportDateLabel,
  isDateKeyAfter,
  overrideSessionDateAndRecheck,
  parseDateKeyParts,
  shiftDateKey,
} from './importDateHelpers';
import {
  parseDurationDraft,
  parseRepsDraft,
  parseWeightDraft,
  sanitizeDecimalInput,
  sanitizeIntegerInput,
} from './importDraftNumeric';

export interface SmartTextImportScreenProps {
  readonly initialMode?: ImportMode;
  readonly onBack: () => void;
  readonly onImported?: (mode: ImportMode) => void;
}

type ImportStep = 'input' | 'preview' | 'committed';

const MODE_OPTIONS: readonly {
  readonly id: ImportMode;
  readonly label: string;
  readonly desc: string;
}[] = [
  {
    id: 'baseline',
    label: 'Baselines',
    desc: 'Set your current working weights and reps for future sessions without cluttering History.',
  },
  {
    id: 'history',
    label: 'Past History',
    desc: 'Import past sessions from Apple Notes, Google Keep, Strong, Hevy, or FitNotes CSV.',
  },
  {
    id: 'retro_session',
    label: 'Forgot Phone',
    desc: 'Log a workout you already finished with its exact duration and completion time.',
  },
];

const QUICK_BASELINE_EXAMPLE = `Bench press 80kg x8
Incline dumbbell press 30kg x10
Barbell row 75kg x8
Squat 110kg x6`;

const QUICK_CSV_EXAMPLE = `Date,Workout Name,Exercise Name,Set Order,Weight,Reps
2026-04-02 18:00:00,Upper A,Bench Press (Barbell),1,80,8
2026-04-02 18:00:00,Upper A,Bench Press (Barbell),2,82.5,6
2026-04-02 18:00:00,Upper A,Lat Pulldown (Cable),1,65,10`;

function formatDetectedFormatLabel(fmt: ParseResult['detectedFormat']): string {
  switch (fmt) {
    case 'strong_csv':
      return 'Strong CSV';
    case 'hevy_csv':
      return 'Hevy CSV';
    case 'fitnotes_csv':
      return 'FitNotes CSV';
    default:
      return 'Freeform Notes';
  }
}

function formatFriendlyImportError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.trim();
  if (!msg) return fallback;
  if (/(?:SQLITE_|Error code \d+|UNIQUE constraint|FOREIGN KEY constraint|runAsync|execAsync)/i.test(msg)) {
    return fallback;
  }
  return msg;
}

export function SmartTextImportScreen({
  initialMode = 'history',
  onBack,
  onImported,
}: SmartTextImportScreenProps): React.ReactElement {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const { todayKey } = useForegroundClock();
  const { registerOverlayBackHandler } = usePhase5Overlay();
  const profile = useActiveSessionStore((s) => s.profile);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const commitSmartImport = useActiveSessionStore((s) => s.commitSmartImport);
  const undoImportBatch = useActiveSessionStore((s) => s.undoImportBatch);

  const defaultUnit: WeightUnit = profile?.unit ?? 'kg';
  const workouts = profile?.workouts ?? [];
  const customExercises = profile?.customExercises ?? [];

  const [mode, setMode] = useState<ImportMode>(initialMode);
  const [step, setStep] = useState<ImportStep>('input');
  const [rawText, setRawText] = useState<string>('');
  const [showExamples, setShowExamples] = useState<boolean>(false);
  const scrollRef = React.useRef<ScrollView | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step, mode]);
  const [selectedAnchorDateKey, setSelectedAnchorDateKey] = useState<string>(todayKey);
  const [inputCalendarOpen, setInputCalendarOpen] = useState<boolean>(false);
  const initialCalParts = parseDateKeyParts(todayKey);
  const [calYear, setCalYear] = useState<number>(initialCalParts.year);
  const [calMonth0, setCalMonth0] = useState<number>(initialCalParts.month0);
  const [previewCalendarSessionId, setPreviewCalendarSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ readonly tone: 'info' | 'err'; readonly text: string } | null>(
    null
  );

  const [detectedFormat, setDetectedFormat] = useState<ParseResult['detectedFormat']>('freeform');
  const [sessions, setSessions] = useState<ParsedSession[]>([]);
  const [unparsedNotes, setUnparsedNotes] = useState<string[]>([]);
  const [skippedExpanded, setSkippedExpanded] = useState<boolean>(false);
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({});
  const [repsDrafts, setRepsDrafts] = useState<Record<string, string>>({});
  const [durationDrafts, setDurationDrafts] = useState<Record<string, string>>({});
  const [batchUnit, setBatchUnit] = useState<WeightUnit>(defaultUnit);
  const [seedPR, setSeedPR] = useState<boolean>(false);
  const [markTodayComplete, setMarkTodayComplete] = useState<boolean>(true);
  const [pickingBlockKey, setPickingBlockKey] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [committing, setCommitting] = useState<boolean>(false);

  const [committedSummary, setCommittedSummary] = useState<{
    readonly batchId: string;
    readonly workoutsAdded: number;
    readonly baselinesUpdated: number;
  } | null>(null);
  const [undoing, setUndoing] = useState<boolean>(false);

  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);
  const todayParts = useMemo(() => parseDateKeyParts(todayKey), [todayKey]);
  const calendarCells = useMemo(
    () => buildMonthCalendarCells(calYear, calMonth0),
    [calYear, calMonth0]
  );
  const canStepCalendarNext =
    calYear < todayParts.year || (calYear === todayParts.year && calMonth0 < todayParts.month0);

  const syncCalendarToDateKey = useCallback((dk: string) => {
    const parts = parseDateKeyParts(dk);
    setCalYear(parts.year);
    setCalMonth0(parts.month0);
  }, []);

  const handleSelectAnchorDate = useCallback(
    (nextKey: string) => {
      const clamped = clampDateKey(nextKey, todayKey);
      setSelectedAnchorDateKey(clamped);
      syncCalendarToDateKey(clamped);
      tactile.navTap();
    },
    [syncCalendarToDateKey, todayKey]
  );

  const handleOverrideSessionDate = useCallback(
    (sessionId: string, nextDateKey: string) => {
      const clamped = clampDateKey(nextDateKey, todayKey);
      setSessions((prev) =>
        overrideSessionDateAndRecheck({
          sessions: prev,
          sessionId,
          nextDateKey: clamped,
          todayKey,
          existingWorkouts: workouts,
          customExercises,
        })
      );
      syncCalendarToDateKey(clamped);
      tactile.navTap();
    },
    [customExercises, syncCalendarToDateKey, todayKey, workouts]
  );

  const stepCalendarMonth = useCallback(
    (delta: -1 | 1) => {
      if (delta === 1 && !canStepCalendarNext) return;
      const d = new Date(calYear, calMonth0 + delta, 1, 12, 0, 0);
      setCalYear(d.getFullYear());
      setCalMonth0(d.getMonth());
      tactile.navTap();
    },
    [calMonth0, calYear, canStepCalendarNext]
  );

  // Back press in preview step returns to input step cleanly (`UX-013`)
  useEffect(() => {
    registerOverlayBackHandler(() => {
      if (step === 'preview') {
        tactile.navTap();
        setNotice(null);
        setPickingBlockKey(null);
        setStep('input');
        return true;
      }
      return false;
    });
    return () => registerOverlayBackHandler(null);
  }, [registerOverlayBackHandler, step]);

  const allCatalogExercises = useMemo(
    () => [...customExercises, ...EXERCISE_CATALOG],
    [customExercises]
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return allCatalogExercises.slice(0, 18);
    return allCatalogExercises
      .filter((e) => e.name.toLowerCase().includes(q) || e.primaryMuscle.toLowerCase().includes(q))
      .slice(0, 18);
  }, [allCatalogExercises, catalogSearch]);

  const activeTotals = useMemo(() => {
    let sessionCount = 0;
    let exerciseCount = 0;
    let setCount = 0;
    for (const s of sessions) {
      if (s.skipDuplicate) continue;
      const nonEmpty = s.exercises.filter((e) => e.sets.length > 0);
      if (nonEmpty.length === 0) continue;
      sessionCount += 1;
      exerciseCount += nonEmpty.length;
      for (const e of nonEmpty) {
        setCount += e.sets.length;
      }
    }
    return { sessionCount, exerciseCount, setCount };
  }, [sessions]);

  const handleLoadFile = useCallback(async () => {
    setNotice(null);
    const res = await pickImportDocument();
    if (res.status === 'picked' && res.text !== null) {
      setRawText(res.text);
      tactile.navTap();
      setNotice({
        tone: 'info',
        text: `Loaded ${res.name ?? 'file'}. Review or tap Preview & Edit.`,
      });
    } else if (res.status === 'unsupported_format' || res.status === 'failed') {
      tactile.validationReject();
      setNotice({ tone: 'err', text: res.message ?? 'Could not read that file.' });
    }
  }, []);

  const handleParse = useCallback(() => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: 'Paste your workout notes or load a CSV file first.',
      });
      return;
    }
    setNotice(null);
    const parsed = textImport.parseWorkoutTextOffline({
      rawText: trimmed,
      defaultUnit,
      anchorDateKey: clampDateKey(selectedAnchorDateKey, todayKey),
      customExercises,
      existingWorkouts: workouts,
    });
    const parsedSessions = parsed.sessions.map((s) => ({
      ...s,
      exercises: s.exercises.map((e) => ({ ...e, sets: [...e.sets] })),
    }));
    const totalParsedSets = parsedSessions.reduce(
      (sum, s) => sum + s.exercises.reduce((es, b) => es + b.sets.length, 0),
      0
    );
    if (parsedSessions.length === 0 || totalParsedSets === 0) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: 'No exercises with sets were recognized. Try adding weights and reps like "Bench press 80kg x8".',
      });
      return;
    }
    setDetectedFormat(parsed.detectedFormat);
    setSessions(parsedSessions);
    setUnparsedNotes(parsed.unparsedNotes.map((line) => line.trim()).filter(Boolean));
    setSkippedExpanded(false);
    setWeightDrafts({});
    setRepsDrafts({});
    setDurationDrafts({});
    setBatchUnit(defaultUnit);
    setPickingBlockKey(null);
    setPreviewCalendarSessionId(null);
    setInputCalendarOpen(false);
    setStep('preview');
    tactile.navTap();
  }, [customExercises, defaultUnit, rawText, selectedAnchorDateKey, todayKey, workouts]);

  const handleSwitchBatchUnit = useCallback(
    (nextUnit: WeightUnit) => {
      if (nextUnit === batchUnit) return;
      setBatchUnit(nextUnit);
      setWeightDrafts({});
      setSessions((prev) =>
        prev.map((sess) => ({
          ...sess,
          exercises: sess.exercises.map((block) => ({
            ...block,
            sets: block.sets.map((st) => {
              if (st.displayWeight === null) return { ...st, unit: nextUnit };
              const weightKg = unitToKg(st.displayWeight, nextUnit);
              return { ...st, unit: nextUnit, weightKg };
            }),
          })),
        }))
      );
      tactile.navTap();
    },
    [batchUnit]
  );

  const updateSession = useCallback(
    (sessionId: string, updater: (s: ParsedSession) => ParsedSession) => {
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updater(s) : s)));
    },
    []
  );

  const updateBlock = useCallback(
    (
      sessionId: string,
      blockId: string,
      updater: (b: ParsedExerciseBlock) => ParsedExerciseBlock
    ) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id !== sessionId
            ? s
            : {
                ...s,
                exercises: s.exercises.map((b) => (b.id === blockId ? updater(b) : b)),
              }
        )
      );
    },
    []
  );

  const handleCommit = useCallback(async () => {
    if (committing || activeTotals.setCount === 0) return;
    setCommitting(true);
    setNotice(null);
    try {
      const newCustomExercises: ExerciseDefinition[] = [];
      const customIdByBlockId: Record<string, string> = {};
      const existingCustomByName = new Map<string, string>(
        customExercises.map((c) => [c.name.toLowerCase(), c.id])
      );

      for (const s of sessions) {
        if (s.skipDuplicate) continue;
        for (const b of s.exercises) {
          if (b.sets.length === 0) continue;
          if (b.isCustomFallback || !b.match.exerciseId) {
            const cleanName = (b.customName || b.rawName).trim() || 'Custom Exercise';
            const existingId = existingCustomByName.get(cleanName.toLowerCase());
            if (existingId) {
              customIdByBlockId[b.id] = existingId;
            } else {
              const newId = `custom_imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              existingCustomByName.set(cleanName.toLowerCase(), newId);
              customIdByBlockId[b.id] = newId;
              newCustomExercises.push({
                id: newId,
                name: cleanName,
                primaryMuscle: 'other',
                secondaryMuscle: null,
                equipment: b.match.detectedEquipmentHint ?? 'barbell',
                bodyweight: false,
                swapGroup: 'custom',
                sets: Math.max(1, b.sets.length),
                reps: `${b.sets[0]?.reps ?? 8}-${b.sets[0]?.reps ?? 10}`,
                rest: 90,
                cue: 'Control the tempo and move through a full range of motion.',
                movementPattern: 'isolation',
                isCustom: true,
              });
            }
          }
        }
      }

      // Capture silent pre-destructive safety snapshot before committing bulk import (R4.1)
      await capturePreDestructiveVaultSnapshot(getRepository());

      const activeProgram = profile?.program ?? null;
      const result = await commitSmartImport({
        mode,
        sessions,
        newCustomExercises,
        customIdByBlockId,
        seedPR: mode === 'baseline' ? seedPR : false,
        markTodayComplete: mode === 'retro_session' ? markTodayComplete : false,
        programId: activeProgram?.id ?? null,
        programDayId: null,
      });
      setCommittedSummary(result);
      setStep('committed');
      tactile.setLatch(1.0, false);
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: formatFriendlyImportError(
          err,
          'Could not save your import right now. Please try again.'
        ),
      });
    } finally {
      setCommitting(false);
    }
  }, [
    activeTotals.setCount,
    commitSmartImport,
    committing,
    customExercises,
    getRepository,
    markTodayComplete,
    mode,
    profile?.program,
    seedPR,
    sessions,
  ]);

  const handleUndoImport = useCallback(async () => {
    if (!committedSummary || undoing) return;
    setUndoing(true);
    try {
      const ok = await undoImportBatch(committedSummary.batchId);
      if (ok) {
        tactile.hydraulicRelease();
        setCommittedSummary(null);
        setStep('preview');
        setNotice({
          tone: 'info',
          text: 'Import undone. Previous weights and history were restored.',
        });
      }
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: formatFriendlyImportError(err, 'Unable to undo this import. Please try again.'),
      });
    } finally {
      setUndoing(false);
    }
  }, [committedSummary, undoImportBatch, undoing]);

  const activeModeMeta = MODE_OPTIONS.find((m) => m.id === mode) ?? MODE_OPTIONS[1]!;

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      {/* Opaque Safe Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: Math.max(insets.top + 8, 18),
            backgroundColor: palette.bg,
            borderBottomColor: palette.hairline,
          },
        ]}
      >
        <TactilePressable
          onPress={() => {
            if (step === 'preview') {
              tactile.navTap();
              setNotice(null);
              setPickingBlockKey(null);
              setPreviewCalendarSessionId(null);
              setStep('input');
              return;
            }
            tactile.navTap();
            onBack();
          }}
          hitSlop={8}
          pressedScale={0.92}
          accessibilityRole="button"
          accessibilityLabel={step === 'preview' ? 'Back to notes input' : 'Back'}
          contentStyle={[
            styles.backBtn,
            { backgroundColor: palette.elevated, borderColor: palette.hairline },
          ]}
        >
          <ChevronLeft size={20} color={palette.textPrimary} strokeWidth={2.2} />
        </TactilePressable>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
            Import Workouts
          </Text>
          <Text style={[styles.headerSubtitle, { color: palette.textMuted }]}>
            Paste workout notes or load CSV files
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.scroll}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 28, 36) },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* Mode Selector — single balanced equal-width row */}
          {step !== 'committed' ? (
            <View style={styles.modeSection}>
              <View style={styles.modeRow}>
                {MODE_OPTIONS.map((opt) => {
                  const selected = mode === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, checked: selected }}
                      onPress={() => {
                        setMode(opt.id);
                        setNotice(null);
                        tactile.navTap();
                      }}
                      style={[
                        styles.modePill,
                        {
                          backgroundColor: selected ? palette.textPrimary : palette.elevated,
                          borderColor: selected ? palette.textPrimary : palette.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                        style={[
                          styles.modePillText,
                          { color: selected ? palette.bg : palette.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[styles.modeDesc, { color: palette.textMuted }]}>
                {activeModeMeta.desc}
              </Text>
            </View>
          ) : null}

          {/* Single Inline Notice / Error Banner */}
          {notice ? (
            <View
              style={[
                styles.noticeBanner,
                {
                  backgroundColor:
                    notice.tone === 'err' ? palette.dangerSoft : palette.accentSoft,
                  borderColor: notice.tone === 'err' ? palette.danger : palette.accent,
                },
              ]}
            >
              <Text
                style={[
                  styles.noticeText,
                  {
                    color: notice.tone === 'err' ? palette.dangerText : palette.accentBright,
                  },
                ]}
              >
                {notice.text}
              </Text>
            </View>
          ) : null}

        {/* STEP 1: INPUT */}
        {step === 'input' ? (
          <View style={styles.sectionStack}>
            {/* Compact Session Date Bar directly above text box (Past History & Forgot Phone only) */}
            {mode !== 'baseline' ? (
              <MachinedCard radius={16} padding={12}>
                <View style={styles.dateBarStack}>
                  <View style={styles.dateBarTopRow}>
                    <View style={styles.dateBarTitleRow}>
                      <Calendar size={14} color={palette.accentBright} strokeWidth={2} />
                      <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
                        SESSION DATE
                      </Text>
                    </View>
                    <View style={styles.dateQuickChips}>
                      <ChoiceChip
                        label="Today"
                        selected={selectedAnchorDateKey === todayKey}
                        onPress={() => {
                          handleSelectAnchorDate(todayKey);
                          setInputCalendarOpen(false);
                        }}
                      />
                      <ChoiceChip
                        label="Yesterday"
                        selected={selectedAnchorDateKey === yesterdayKey}
                        onPress={() => {
                          handleSelectAnchorDate(yesterdayKey);
                          setInputCalendarOpen(false);
                        }}
                      />
                    </View>
                  </View>

                  <View
                    style={[
                      styles.dateStepperRow,
                      { backgroundColor: palette.well, borderColor: palette.hairline },
                    ]}
                  >
                    <TactilePressable
                      onPress={() =>
                        handleSelectAnchorDate(shiftDateKey(selectedAnchorDateKey, -1, todayKey))
                      }
                      hitSlop={8}
                      pressedScale={0.92}
                      accessibilityRole="button"
                      accessibilityLabel="Previous day"
                      contentStyle={styles.dateStepBtn}
                    >
                      <ChevronLeft size={16} color={palette.textPrimary} strokeWidth={2.2} />
                    </TactilePressable>

                    <TactilePressable
                      onPress={() => {
                        tactile.navTap();
                        if (!inputCalendarOpen) {
                          syncCalendarToDateKey(selectedAnchorDateKey);
                        }
                        setInputCalendarOpen((v) => !v);
                      }}
                      pressedScale={0.97}
                      accessibilityRole="button"
                      accessibilityLabel="Choose session date from calendar"
                      style={styles.datePillFlex}
                      contentStyle={styles.datePillCenter}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.datePillText,
                          TABULAR_NUMS_STYLE,
                          { color: palette.textPrimary },
                        ]}
                      >
                        {formatImportDateLabel(selectedAnchorDateKey, todayKey)}
                      </Text>
                      <Text
                        style={[
                          styles.datePillIso,
                          TABULAR_NUMS_STYLE,
                          { color: palette.textMuted },
                        ]}
                      >
                        {selectedAnchorDateKey}
                      </Text>
                      {inputCalendarOpen ? (
                        <ChevronUp size={14} color={palette.textMuted} strokeWidth={2} />
                      ) : (
                        <ChevronDown size={14} color={palette.textMuted} strokeWidth={2} />
                      )}
                    </TactilePressable>

                    <TactilePressable
                      disabled={selectedAnchorDateKey >= todayKey}
                      onPress={() =>
                        handleSelectAnchorDate(shiftDateKey(selectedAnchorDateKey, 1, todayKey))
                      }
                      hitSlop={8}
                      pressedScale={0.92}
                      accessibilityRole="button"
                      accessibilityLabel="Next day"
                      contentStyle={[
                        styles.dateStepBtn,
                        { opacity: selectedAnchorDateKey >= todayKey ? 0.3 : 1 },
                      ]}
                    >
                      <ChevronRight size={16} color={palette.textPrimary} strokeWidth={2.2} />
                    </TactilePressable>
                  </View>

                  {inputCalendarOpen ? (
                    <View style={[styles.inlineCalWrap, { borderTopColor: palette.hairline }]}>
                      <View style={styles.inlineCalHeader}>
                        <TactilePressable
                          onPress={() => stepCalendarMonth(-1)}
                          hitSlop={8}
                          pressedScale={0.92}
                          accessibilityRole="button"
                          accessibilityLabel="Previous month"
                          contentStyle={styles.calNavBtn}
                        >
                          <ChevronLeft size={16} color={palette.textPrimary} strokeWidth={2.2} />
                        </TactilePressable>
                        <Text style={[styles.inlineCalMonthTitle, { color: palette.textPrimary }]}>
                          {formatCalendarMonthHeading(calYear, calMonth0)}
                        </Text>
                        <TactilePressable
                          disabled={!canStepCalendarNext}
                          onPress={() => stepCalendarMonth(1)}
                          hitSlop={8}
                          pressedScale={0.92}
                          accessibilityRole="button"
                          accessibilityLabel="Next month"
                          contentStyle={[
                            styles.calNavBtn,
                            { opacity: canStepCalendarNext ? 1 : 0.28 },
                          ]}
                        >
                          <ChevronRight size={16} color={palette.textPrimary} strokeWidth={2.2} />
                        </TactilePressable>
                      </View>

                      <View style={styles.inlineCalDowRow}>
                        {(['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const).map((d, i) => (
                          <Text
                            key={`dow_${i}`}
                            style={[styles.inlineCalDowText, { color: palette.textMuted }]}
                          >
                            {d}
                          </Text>
                        ))}
                      </View>

                      <View style={styles.inlineCalGrid}>
                        {calendarCells.map((cell) => {
                          if (cell.isBlank || !cell.dateKey) {
                            return <View key={cell.key} style={styles.inlineCalCell} />;
                          }
                          const isFuture = isDateKeyAfter(cell.dateKey, todayKey);
                          const isSelected = cell.dateKey === selectedAnchorDateKey;
                          const isToday = cell.dateKey === todayKey;
                          return (
                            <Pressable
                              key={cell.key}
                              disabled={isFuture}
                              onPress={() => {
                                handleSelectAnchorDate(cell.dateKey!);
                                setInputCalendarOpen(false);
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={`Select ${cell.dateKey}`}
                              accessibilityState={{ selected: isSelected, disabled: isFuture }}
                              style={[
                                styles.inlineCalCell,
                                isSelected && {
                                  backgroundColor: palette.accent,
                                  borderRadius: 9,
                                },
                                !isSelected &&
                                  isToday && {
                                    borderWidth: 1,
                                    borderColor: palette.accentBorder,
                                    borderRadius: 9,
                                  },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.inlineCalDayText,
                                  TABULAR_NUMS_STYLE,
                                  {
                                    color: isSelected
                                      ? palette.accentInk
                                      : isFuture
                                        ? palette.textDisabled
                                        : palette.textPrimary,
                                  },
                                ]}
                              >
                                {cell.dayNumber}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </View>
              </MachinedCard>
            ) : null}

            <MachinedCard radius={18} padding={14}>
              <View style={styles.inputCardStack}>
                <View style={styles.inputTopRow}>
                  <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
                    WORKOUT NOTES OR CSV
                  </Text>
                  {rawText.length > 0 ? (
                    <Pressable
                      onPress={() => {
                        setRawText('');
                        setNotice(null);
                      }}
                    >
                      <Text style={[styles.clearText, { color: palette.textMuted }]}>Clear</Text>
                    </Pressable>
                  ) : null}
                </View>

                <TextInput
                  multiline
                  textAlignVertical="top"
                  value={rawText}
                  onChangeText={(t) => {
                    setRawText(t);
                    if (notice) setNotice(null);
                  }}
                  placeholder={`Upper A - 55m\nBench press 80kg x8, 82.5kg x6\nLat pulldown 65kg x10, x10`}
                  placeholderTextColor={palette.textDisabled}
                  style={[
                    styles.textArea,
                    {
                      color: palette.textPrimary,
                      backgroundColor: palette.well,
                      borderColor: palette.hairline,
                    },
                  ]}
                />

                <View style={styles.fileRow}>
                  <Pressable
                    onPress={handleLoadFile}
                    style={[
                      styles.fileBtn,
                      {
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                      },
                    ]}
                  >
                    <Upload size={15} color={palette.accentBright} strokeWidth={2} />
                    <Text style={[styles.fileBtnText, { color: palette.textPrimary }]}>
                      Load .CSV or .TXT File
                    </Text>
                  </Pressable>
                </View>
              </View>
            </MachinedCard>

            {/* Collapsible Example Snippets */}
            <MachinedCard radius={16} padding={14}>
              <Pressable
                onPress={() => setShowExamples((v) => !v)}
                style={styles.exampleToggleRow}
              >
                <View style={styles.exampleLeft}>
                  <FileText size={16} color={palette.accentBright} strokeWidth={2} />
                  <Text style={[styles.exampleTitle, { color: palette.textPrimary }]}>
                    Try an Example Note or CSV
                  </Text>
                </View>
                {showExamples ? (
                  <ChevronUp size={18} color={palette.textMuted} strokeWidth={2} />
                ) : (
                  <ChevronDown size={18} color={palette.textMuted} strokeWidth={2} />
                )}
              </Pressable>

              {showExamples ? (
                <View style={[styles.exampleList, { borderTopColor: palette.borderSubtle }]}>
                  <Pressable
                    onPress={() => {
                      setRawText(REAL_WORLD_PHONE_NOTE_FIXTURE);
                      setNotice(null);
                      tactile.navTap();
                    }}
                    style={[
                      styles.exampleBtn,
                      { borderBottomColor: palette.borderSubtle },
                    ]}
                  >
                    <Text style={[styles.exampleBtnTitle, { color: palette.textPrimary }]}>
                      Full Upper Body Phone Note (8 exercises · 15 sets)
                    </Text>
                    <Text style={[styles.exampleBtnSub, { color: palette.textMuted }]}>
                      Bench, incline DB, pulldown, row, delts, biceps & triceps
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setRawText(QUICK_BASELINE_EXAMPLE);
                      setMode('baseline');
                      setNotice(null);
                      tactile.navTap();
                    }}
                    style={[
                      styles.exampleBtn,
                      { borderBottomColor: palette.borderSubtle },
                    ]}
                  >
                    <Text style={[styles.exampleBtnTitle, { color: palette.textPrimary }]}>
                      Quick Starting Weights List
                    </Text>
                    <Text style={[styles.exampleBtnSub, { color: palette.textMuted }]}>
                      4 core exercises to seed your working loads
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setRawText(QUICK_CSV_EXAMPLE);
                      setMode('history');
                      setNotice(null);
                      tactile.navTap();
                    }}
                    style={styles.exampleBtnLast}
                  >
                    <Text style={[styles.exampleBtnTitle, { color: palette.textPrimary }]}>
                      Strong / Hevy CSV Sample
                    </Text>
                    <Text style={[styles.exampleBtnSub, { color: palette.textMuted }]}>
                      Standard exported CSV rows
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </MachinedCard>
          </View>
        ) : null}

        {/* STEP 2: PREVIEW & EDIT */}
        {step === 'preview' ? (
          <View style={styles.sectionStack}>
            <MachinedCard radius={18} padding={14}>
              <View style={styles.summaryTopRow}>
                <View style={styles.summaryCol}>
                  <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
                    {formatDetectedFormatLabel(detectedFormat).toUpperCase()}
                  </Text>
                  <Text style={[styles.summaryHeadline, { color: palette.textPrimary }]}>
                    {formatSessionCountLabel(activeTotals.sessionCount)} ·{' '}
                    {formatExerciseCountLabel(activeTotals.exerciseCount)} ·{' '}
                    {activeTotals.setCount} sets
                  </Text>
                </View>

                {activeTotals.setCount > 0 ? (
                  <View style={styles.unitToggleWrap}>
                    {(['kg', 'lb'] as const).map((u) => {
                      const active = batchUnit === u;
                      return (
                        <Pressable
                          key={u}
                          onPress={() => handleSwitchBatchUnit(u)}
                          style={[
                            styles.unitChip,
                            {
                              backgroundColor: active ? palette.textPrimary : palette.well,
                              borderColor: active ? palette.textPrimary : palette.borderSubtle,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.unitChipText,
                              { color: active ? palette.bg : palette.textPrimary },
                            ]}
                          >
                            {u.toUpperCase()}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              {mode === 'baseline' ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: seedPR }}
                  onPress={() => {
                    setSeedPR((v) => !v);
                    tactile.navTap();
                  }}
                  style={[
                    styles.optionToggle,
                    { backgroundColor: palette.well, borderColor: palette.hairline },
                  ]}
                >
                  <Text style={[styles.optionToggleText, { color: palette.textPrimary }]}>
                    Also seed Personal Records from these weights
                  </Text>
                  <View
                    style={[
                      styles.checkBox,
                      {
                        backgroundColor: seedPR ? palette.accent : 'transparent',
                        borderColor: seedPR ? palette.accent : palette.borderStrong,
                      },
                    ]}
                  >
                    {seedPR ? <Check size={12} color={palette.accentInk} strokeWidth={2.5} /> : null}
                  </View>
                </Pressable>
              ) : null}

              {mode === 'retro_session' ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: markTodayComplete }}
                  onPress={() => {
                    setMarkTodayComplete((v) => !v);
                    tactile.navTap();
                  }}
                  style={[
                    styles.optionToggle,
                    { backgroundColor: palette.well, borderColor: palette.hairline },
                  ]}
                >
                  <Text style={[styles.optionToggleText, { color: palette.textPrimary }]}>
                    Mark today’s planned workout complete
                  </Text>
                  <View
                    style={[
                      styles.checkBox,
                      {
                        backgroundColor: markTodayComplete ? palette.accent : 'transparent',
                        borderColor: markTodayComplete ? palette.accent : palette.borderStrong,
                      },
                    ]}
                  >
                    {markTodayComplete ? (
                      <Check size={12} color={palette.accentInk} strokeWidth={2.5} />
                    ) : null}
                  </View>
                </Pressable>
              ) : null}
            </MachinedCard>

            {unparsedNotes.length > 0 ? (
              <MachinedCard radius={16} padding={12}>
                <Pressable
                  onPress={() => {
                    tactile.navTap();
                    setSkippedExpanded((v) => !v);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Skipped lines (${unparsedNotes.length})`}
                  style={styles.skippedHeaderRow}
                >
                  <Text style={[styles.skippedHeaderTitle, { color: palette.textSecondary }]}>
                    Skipped lines ({unparsedNotes.length})
                  </Text>
                  {skippedExpanded ? (
                    <ChevronUp size={16} color={palette.textMuted} strokeWidth={2} />
                  ) : (
                    <ChevronDown size={16} color={palette.textMuted} strokeWidth={2} />
                  )}
                </Pressable>
                {skippedExpanded ? (
                  <View style={[styles.skippedBody, { borderTopColor: palette.hairline }]}>
                    {unparsedNotes.map((line, i) => (
                      <Text
                        key={`skip_${i}`}
                        style={[styles.skippedLineText, { color: palette.textMuted }]}
                      >
                        • {line}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </MachinedCard>
            ) : null}

            {sessions.map((sess) => {
              const isSessionCalOpen = previewCalendarSessionId === sess.id;
              return (
              <MachinedCard key={sess.id} radius={18} padding={14}>
                <View style={styles.sessionStack}>
                  <View style={styles.sessionHeadRow}>
                    <View style={styles.sessionTitleWrap}>
                      <Text style={[styles.sessionTitle, { color: palette.textPrimary }]}>
                        {sess.title}
                      </Text>
                      <Text style={[styles.sessionMeta, { color: palette.textMuted }]}>
                        {formatImportDateLabel(sess.dateKey, todayKey)} ({sess.dateKey}) ·{' '}
                        {sess.durationMinutes} min · {sess.completedTime}
                      </Text>
                    </View>
                  </View>

                  {mode !== 'baseline' ? (
                    <View style={styles.previewDateWrap}>
                      <View
                        style={[
                          styles.dateStepperRow,
                          { backgroundColor: palette.well, borderColor: palette.hairline },
                        ]}
                      >
                        <TactilePressable
                          onPress={() =>
                            handleOverrideSessionDate(
                              sess.id,
                              shiftDateKey(sess.dateKey, -1, todayKey)
                            )
                          }
                          hitSlop={8}
                          pressedScale={0.92}
                          accessibilityRole="button"
                          accessibilityLabel={`Move ${sess.title} back one day`}
                          contentStyle={styles.dateStepBtn}
                        >
                          <ChevronLeft size={15} color={palette.textPrimary} strokeWidth={2.2} />
                        </TactilePressable>

                        <TactilePressable
                          onPress={() => {
                            tactile.navTap();
                            if (!isSessionCalOpen) {
                              syncCalendarToDateKey(sess.dateKey);
                              setPreviewCalendarSessionId(sess.id);
                            } else {
                              setPreviewCalendarSessionId(null);
                            }
                          }}
                          pressedScale={0.97}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit date for ${sess.title}`}
                          style={styles.datePillFlex}
                          contentStyle={styles.datePillCenter}
                        >
                          <Calendar size={13} color={palette.accentBright} strokeWidth={2} />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.datePillText,
                              TABULAR_NUMS_STYLE,
                              { color: palette.textPrimary },
                            ]}
                          >
                            {formatImportDateLabel(sess.dateKey, todayKey)}
                          </Text>
                          <Text
                            style={[
                              styles.datePillIso,
                              TABULAR_NUMS_STYLE,
                              { color: palette.textMuted },
                            ]}
                          >
                            {sess.dateKey}
                          </Text>
                        </TactilePressable>

                        <TactilePressable
                          disabled={sess.dateKey >= todayKey}
                          onPress={() =>
                            handleOverrideSessionDate(
                              sess.id,
                              shiftDateKey(sess.dateKey, 1, todayKey)
                            )
                          }
                          hitSlop={8}
                          pressedScale={0.92}
                          accessibilityRole="button"
                          accessibilityLabel={`Move ${sess.title} forward one day`}
                          contentStyle={[
                            styles.dateStepBtn,
                            { opacity: sess.dateKey >= todayKey ? 0.3 : 1 },
                          ]}
                        >
                          <ChevronRight size={15} color={palette.textPrimary} strokeWidth={2.2} />
                        </TactilePressable>
                      </View>

                      {isSessionCalOpen ? (
                        <View style={[styles.inlineCalWrap, { borderTopColor: palette.hairline }]}>
                          <View style={styles.inlineCalHeader}>
                            <TactilePressable
                              onPress={() => stepCalendarMonth(-1)}
                              hitSlop={8}
                              pressedScale={0.92}
                              accessibilityRole="button"
                              accessibilityLabel="Previous month"
                              contentStyle={styles.calNavBtn}
                            >
                              <ChevronLeft size={15} color={palette.textPrimary} strokeWidth={2.2} />
                            </TactilePressable>
                            <Text style={[styles.inlineCalMonthTitle, { color: palette.textPrimary }]}>
                              {formatCalendarMonthHeading(calYear, calMonth0)}
                            </Text>
                            <TactilePressable
                              disabled={!canStepCalendarNext}
                              onPress={() => stepCalendarMonth(1)}
                              hitSlop={8}
                              pressedScale={0.92}
                              accessibilityRole="button"
                              accessibilityLabel="Next month"
                              contentStyle={[
                                styles.calNavBtn,
                                { opacity: canStepCalendarNext ? 1 : 0.28 },
                              ]}
                            >
                              <ChevronRight size={15} color={palette.textPrimary} strokeWidth={2.2} />
                            </TactilePressable>
                          </View>

                          <View style={styles.inlineCalDowRow}>
                            {(['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const).map((d, i) => (
                              <Text
                                key={`pdow_${sess.id}_${i}`}
                                style={[styles.inlineCalDowText, { color: palette.textMuted }]}
                              >
                                {d}
                              </Text>
                            ))}
                          </View>

                          <View style={styles.inlineCalGrid}>
                            {calendarCells.map((cell) => {
                              if (cell.isBlank || !cell.dateKey) {
                                return <View key={cell.key} style={styles.inlineCalCell} />;
                              }
                              const isFuture = isDateKeyAfter(cell.dateKey, todayKey);
                              const isSelected = cell.dateKey === sess.dateKey;
                              return (
                                <Pressable
                                  key={cell.key}
                                  disabled={isFuture}
                                  onPress={() => {
                                    handleOverrideSessionDate(sess.id, cell.dateKey!);
                                    setPreviewCalendarSessionId(null);
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Set ${sess.title} date to ${cell.dateKey}`}
                                  style={[
                                    styles.inlineCalCell,
                                    isSelected && {
                                      backgroundColor: palette.accent,
                                      borderRadius: 9,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.inlineCalDayText,
                                      TABULAR_NUMS_STYLE,
                                      {
                                        color: isSelected
                                          ? palette.accentInk
                                          : isFuture
                                            ? palette.textDisabled
                                            : palette.textPrimary,
                                      },
                                    ]}
                                  >
                                    {cell.dayNumber}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {mode === 'retro_session' ? (
                    <RecessedWell radius={12} padding={10}>
                      <View style={styles.retroEditRow}>
                        <View style={styles.retroField}>
                          <Text style={[styles.retroLabel, { color: palette.textMuted }]}>
                            DURATION (MIN)
                          </Text>
                          <TextInput
                            keyboardType="number-pad"
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            value={durationDrafts[sess.id] ?? String(sess.durationMinutes)}
                            onChangeText={(txt) => {
                              const cleaned = sanitizeIntegerInput(txt);
                              setDurationDrafts((prev) => ({ ...prev, [sess.id]: cleaned }));
                              if (cleaned !== '') {
                                const n = parseDurationDraft(cleaned, sess.durationMinutes);
                                updateSession(sess.id, (prev) => ({
                                  ...prev,
                                  durationMinutes: n,
                                }));
                              }
                            }}
                            onBlur={() => {
                              const raw = durationDrafts[sess.id];
                              if (raw !== undefined) {
                                const n = parseDurationDraft(raw, sess.durationMinutes);
                                updateSession(sess.id, (prev) => ({
                                  ...prev,
                                  durationMinutes: n,
                                }));
                                setDurationDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[sess.id];
                                  return next;
                                });
                              }
                            }}
                            style={[
                              styles.retroInput,
                              TABULAR_NUMS_STYLE,
                              {
                                color: palette.textPrimary,
                                backgroundColor: palette.elevated,
                                borderColor: palette.hairline,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.retroField}>
                          <Text style={[styles.retroLabel, { color: palette.textMuted }]}>
                            FINISHED (HH:MM)
                          </Text>
                          <TextInput
                            value={sess.completedTime}
                            returnKeyType="done"
                            onSubmitEditing={() => Keyboard.dismiss()}
                            onChangeText={(txt) =>
                              updateSession(sess.id, (prev) => ({
                                ...prev,
                                completedTime: txt.slice(0, 5),
                              }))
                            }
                            style={[
                              styles.retroInput,
                              TABULAR_NUMS_STYLE,
                              {
                                color: palette.textPrimary,
                                backgroundColor: palette.elevated,
                                borderColor: palette.hairline,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    </RecessedWell>
                  ) : null}

                  {sess.isDuplicate ? (
                    <Pressable
                      onPress={() => {
                        updateSession(sess.id, (prev) => ({
                          ...prev,
                          skipDuplicate: !prev.skipDuplicate,
                        }));
                        tactile.navTap();
                      }}
                      accessibilityRole="button"
                      style={[
                        styles.dupBanner,
                        {
                          backgroundColor: palette.warningSoft,
                          borderColor: palette.warning,
                        },
                      ]}
                    >
                      <Text style={[styles.dupText, { color: palette.warningText }]}>
                        Possible duplicate ({sess.duplicateReason ?? 'already logged'}) —{' '}
                        {sess.skipDuplicate ? 'Skipping' : 'Will import anyway'}
                      </Text>
                    </Pressable>
                  ) : null}

                  {!sess.skipDuplicate
                    ? sess.exercises.map((block, blockIdx) => {
                        const blockKey = `${sess.id}:${block.id}`;
                        const isPicking = pickingBlockKey === blockKey;
                        const resolvedName = block.isCustomFallback
                          ? block.customName || block.rawName
                          : block.match.exerciseName || block.rawName;

                        return (
                          <View
                            key={block.id}
                            style={[
                              styles.blockBox,
                              blockIdx > 0 && styles.blockBoxDivider,
                              { borderTopColor: palette.borderSubtle },
                            ]}
                          >
                            <View style={styles.blockHeaderRow}>
                              <View style={styles.blockTitleCol}>
                                <Text
                                  numberOfLines={1}
                                  style={[styles.blockTitle, { color: palette.textPrimary }]}
                                >
                                  {resolvedName}
                                </Text>
                                <Text style={[styles.blockSub, { color: palette.textMuted }]}>
                                  {block.isCustomFallback
                                    ? 'Custom Exercise'
                                    : block.match.confidence === 'high'
                                      ? 'Catalog match'
                                      : `Matched from "${block.rawName}"`}
                                </Text>
                              </View>
                              <Pressable
                                onPress={() => {
                                  setPickingBlockKey(isPicking ? null : blockKey);
                                  setCatalogSearch('');
                                }}
                                style={[
                                  styles.matchBtn,
                                  {
                                    backgroundColor: palette.elevated,
                                    borderColor: palette.hairline,
                                  },
                                ]}
                              >
                                <Text
                                  style={[styles.matchBtnText, { color: palette.accentBright }]}
                                >
                                  {isPicking ? 'Done' : 'Match'}
                                </Text>
                              </Pressable>
                            </View>

                            {isPicking ? (
                              <View
                                style={[
                                  styles.pickerBox,
                                  {
                                    backgroundColor: palette.elevated,
                                    borderColor: palette.hairline,
                                  },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.searchBar,
                                    {
                                      backgroundColor: palette.well,
                                      borderColor: palette.hairline,
                                    },
                                  ]}
                                >
                                  <Search size={14} color={palette.textMuted} strokeWidth={2} />
                                  <TextInput
                                    value={catalogSearch}
                                    onChangeText={setCatalogSearch}
                                    placeholder="Search catalog exercises…"
                                    placeholderTextColor={palette.textDisabled}
                                    style={[styles.searchInput, { color: palette.textPrimary }]}
                                  />
                                </View>

                                <Pressable
                                  onPress={() => {
                                    updateBlock(sess.id, block.id, (prev) => ({
                                      ...prev,
                                      isCustomFallback: true,
                                      customName: prev.rawName,
                                    }));
                                    setPickingBlockKey(null);
                                    tactile.navTap();
                                  }}
                                  style={[
                                    styles.customKeepBtn,
                                    {
                                      backgroundColor: palette.accentSoft,
                                      borderColor: palette.accent,
                                    },
                                  ]}
                                >
                                  <Plus size={14} color={palette.accentBright} strokeWidth={2.2} />
                                  <Text
                                    style={[
                                      styles.customKeepText,
                                      { color: palette.accentBright },
                                    ]}
                                  >
                                    Keep "{block.rawName}" as Custom Exercise
                                  </Text>
                                </Pressable>

                                <View style={styles.catalogResults}>
                                  {filteredCatalog.length === 0 ? (
                                    <View style={styles.emptySearchWrap}>
                                      <Text
                                        style={[
                                          styles.emptySearchText,
                                          { color: palette.textMuted },
                                        ]}
                                      >
                                        No exercises match "{catalogSearch.trim()}".
                                      </Text>
                                      <Pressable
                                        onPress={() => setCatalogSearch('')}
                                        hitSlop={6}
                                        accessibilityRole="button"
                                      >
                                        <Text
                                          style={[
                                            styles.emptySearchClear,
                                            { color: palette.accentBright },
                                          ]}
                                        >
                                          Clear search
                                        </Text>
                                      </Pressable>
                                    </View>
                                  ) : (
                                    filteredCatalog.slice(0, 6).map((cat) => (
                                      <Pressable
                                        key={cat.id}
                                        onPress={() => {
                                          updateBlock(sess.id, block.id, (prev) => ({
                                            ...prev,
                                            isCustomFallback: false,
                                            match: {
                                              ...prev.match,
                                              exerciseId: cat.id,
                                              exerciseName: cat.name,
                                              equipment: cat.equipment,
                                              confidence: 'high',
                                              score: 1,
                                            },
                                          }));
                                          setPickingBlockKey(null);
                                          tactile.navTap();
                                        }}
                                        style={[
                                          styles.catalogOption,
                                          { borderBottomColor: palette.hairline },
                                        ]}
                                      >
                                        <Text
                                          numberOfLines={1}
                                          style={[
                                            styles.catalogOptionName,
                                            { color: palette.textPrimary },
                                          ]}
                                        >
                                          {cat.name}
                                        </Text>
                                        <Text
                                          style={[
                                            styles.catalogOptionMeta,
                                            { color: palette.textMuted },
                                          ]}
                                        >
                                          {cat.equipment}
                                        </Text>
                                      </Pressable>
                                    ))
                                  )}
                                </View>
                              </View>
                            ) : null}

                            <View style={styles.setList}>
                              {block.sets.map((st, idx) => {
                                const canonicalWeightStr =
                                  st.weightKg !== null
                                    ? String(Math.round(kgToUnit(st.weightKg, batchUnit) * 10) / 10)
                                    : '';
                                const weightVal =
                                  weightDrafts[st.id] !== undefined
                                    ? weightDrafts[st.id]!
                                    : canonicalWeightStr;
                                const repsVal =
                                  repsDrafts[st.id] !== undefined
                                    ? repsDrafts[st.id]!
                                    : String(st.reps);

                                return (
                                  <View key={st.id} style={styles.setRow}>
                                    <Text
                                      style={[
                                        styles.setIdx,
                                        TABULAR_NUMS_STYLE,
                                        { color: palette.textMuted },
                                      ]}
                                    >
                                      {idx + 1}
                                    </Text>
                                    <TextInput
                                      keyboardType="decimal-pad"
                                      returnKeyType="done"
                                      onSubmitEditing={() => Keyboard.dismiss()}
                                      value={weightVal}
                                      placeholder="BW"
                                      placeholderTextColor={palette.textDisabled}
                                      accessibilityLabel={`${resolvedName} set ${idx + 1} weight in ${batchUnit}`}
                                      onChangeText={(txt) => {
                                        const cleaned = sanitizeDecimalInput(txt);
                                        setWeightDrafts((prev) => ({ ...prev, [st.id]: cleaned }));
                                        const parsed = parseWeightDraft(cleaned, batchUnit);
                                        if (parsed.valid) {
                                          updateBlock(sess.id, block.id, (prev) => ({
                                            ...prev,
                                            sets: prev.sets.map((sItem) =>
                                              sItem.id === st.id
                                                ? {
                                                    ...sItem,
                                                    weightKg: parsed.weightKg,
                                                    displayWeight: parsed.displayWeight,
                                                    unit: batchUnit,
                                                  }
                                                : sItem
                                            ),
                                          }));
                                        }
                                      }}
                                      onBlur={() => {
                                        setWeightDrafts((prev) => {
                                          const next = { ...prev };
                                          delete next[st.id];
                                          return next;
                                        });
                                      }}
                                      style={[
                                        styles.setInput,
                                        TABULAR_NUMS_STYLE,
                                        {
                                          color: palette.textPrimary,
                                          backgroundColor: palette.elevated,
                                          borderColor: palette.hairline,
                                        },
                                      ]}
                                    />
                                    <Text style={[styles.setUnitLabel, { color: palette.textMuted }]}>
                                      {batchUnit} ×
                                    </Text>
                                    <TextInput
                                      keyboardType="number-pad"
                                      returnKeyType="done"
                                      onSubmitEditing={() => Keyboard.dismiss()}
                                      value={repsVal}
                                      accessibilityLabel={`${resolvedName} set ${idx + 1} reps`}
                                      onChangeText={(txt) => {
                                        const cleaned = sanitizeIntegerInput(txt);
                                        setRepsDrafts((prev) => ({ ...prev, [st.id]: cleaned }));
                                        const parsedReps = parseRepsDraft(cleaned, null);
                                        if (parsedReps !== null) {
                                          updateBlock(sess.id, block.id, (prev) => ({
                                            ...prev,
                                            sets: prev.sets.map((sItem) =>
                                              sItem.id === st.id
                                                ? { ...sItem, reps: parsedReps }
                                                : sItem
                                            ),
                                          }));
                                        }
                                      }}
                                      onBlur={() => {
                                        const raw = repsDrafts[st.id];
                                        if (raw !== undefined) {
                                          const safeReps = parseRepsDraft(raw, st.reps) ?? 1;
                                          updateBlock(sess.id, block.id, (prev) => ({
                                            ...prev,
                                            sets: prev.sets.map((sItem) =>
                                              sItem.id === st.id
                                                ? { ...sItem, reps: safeReps }
                                                : sItem
                                            ),
                                          }));
                                          setRepsDrafts((prev) => {
                                            const next = { ...prev };
                                            delete next[st.id];
                                            return next;
                                          });
                                        }
                                      }}
                                      style={[
                                        styles.setRepsInput,
                                        TABULAR_NUMS_STYLE,
                                        {
                                          color: palette.textPrimary,
                                          backgroundColor: palette.elevated,
                                          borderColor: palette.hairline,
                                        },
                                      ]}
                                    />
                                    <Text style={[styles.setUnitLabel, { color: palette.textMuted }]}>
                                      reps
                                    </Text>
                                    {st.setType === 'failure' ? (
                                      <View
                                        style={[
                                          styles.effortTag,
                                          {
                                            backgroundColor: palette.copperSoft,
                                            borderColor: palette.copper,
                                          },
                                        ]}
                                      >
                                        <Text
                                          style={[
                                            styles.effortTagText,
                                            { color: palette.copperText },
                                          ]}
                                        >
                                          FAIL
                                        </Text>
                                      </View>
                                    ) : st.setType === 'warmup' ? (
                                      <View
                                        style={[
                                          styles.effortTag,
                                          {
                                            backgroundColor: palette.warningSoft,
                                            borderColor: palette.warning,
                                          },
                                        ]}
                                      >
                                        <Text
                                          style={[
                                            styles.effortTagText,
                                            { color: palette.warningText },
                                          ]}
                                        >
                                          W
                                        </Text>
                                      </View>
                                    ) : st.rir !== null ? (
                                      <View
                                        style={[
                                          styles.effortTag,
                                          {
                                            backgroundColor: palette.elevated,
                                            borderColor: palette.hairline,
                                          },
                                        ]}
                                      >
                                        <Text
                                          style={[
                                            styles.effortTagText,
                                            TABULAR_NUMS_STYLE,
                                            { color: palette.textSecondary },
                                          ]}
                                        >
                                          RIR {st.rir}
                                        </Text>
                                      </View>
                                    ) : null}
                                    <Pressable
                                      accessibilityRole="button"
                                      accessibilityLabel="Delete set"
                                      hitSlop={6}
                                      onPress={() => {
                                        updateBlock(sess.id, block.id, (prev) => ({
                                          ...prev,
                                          sets: prev.sets.filter((sItem) => sItem.id !== st.id),
                                        }));
                                        tactile.navTap();
                                      }}
                                      style={styles.deleteSetBtn}
                                    >
                                      <Trash2 size={14} color={palette.textMuted} strokeWidth={2} />
                                    </Pressable>
                                  </View>
                                );
                              })}
                            </View>
                          </View>
                        );
                      })
                    : null}
                </View>
              </MachinedCard>
              );
            })}
          </View>
        ) : null}

        {/* STEP 3: COMMITTED + LOSSLESS UNDO */}
        {step === 'committed' && committedSummary ? (
          <MachinedCard radius={20} padding={18}>
            <View style={styles.committedStack}>
              <View
                style={[
                  styles.committedBadge,
                  { backgroundColor: palette.accentSoft, borderColor: palette.accent },
                ]}
              >
                <Sparkles size={20} color={palette.accentBright} strokeWidth={2} />
              </View>
              <Text style={[styles.committedTitle, { color: palette.textPrimary }]}>
                Import Saved
              </Text>
              <Text style={[styles.committedBody, { color: palette.textSecondary }]}>
                {mode === 'baseline'
                  ? `Updated starting weights for ${formatExerciseCountLabel(committedSummary.baselinesUpdated)}. Your next workouts will pre-fill automatically.`
                  : `Saved ${formatSessionCountLabel(committedSummary.workoutsAdded)} to your training history and updated ${formatExerciseCountLabel(committedSummary.baselinesUpdated)}.`}
              </Text>

              <View style={styles.committedActions}>
                <TactileButton
                  label={undoing ? 'Undoing…' : 'Undo Import'}
                  variant="secondary"
                  fullWidth
                  disabled={undoing}
                  leftIcon={<RotateCcw size={16} color={palette.textPrimary} strokeWidth={2} />}
                  onPress={handleUndoImport}
                />
                <TactileButton
                  label="Done"
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={() => {
                    onImported?.(mode);
                    onBack();
                  }}
                />
              </View>
            </View>
          </MachinedCard>
        ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Sticky Opaque Footer Bar */}
      {step === 'input' ? (
        <View
          style={[
            styles.stickyFooter,
            {
              backgroundColor: palette.elevated,
              borderTopColor: palette.hairline,
              paddingBottom: Math.max(insets.bottom + 12, 16),
            },
          ]}
        >
          <TactileButton
            label="Preview & Edit"
            variant="primary"
            size="lg"
            fullWidth
            onPress={handleParse}
          />
        </View>
      ) : step === 'preview' ? (
        <View
          style={[
            styles.stickyFooter,
            styles.stickyFooterSplit,
            {
              backgroundColor: palette.elevated,
              borderTopColor: palette.hairline,
              paddingBottom: Math.max(insets.bottom + 12, 16),
            },
          ]}
        >
          <View style={styles.footerSecondaryWrap}>
            <TactileButton
              label="Edit Text"
              variant="secondary"
              size="lg"
              fullWidth
              onPress={() => {
                setNotice(null);
                setPickingBlockKey(null);
                setStep('input');
              }}
            />
          </View>
          <View style={styles.footerPrimaryWrap}>
            <TactileButton
              label={
                committing
                  ? 'Saving…'
                  : mode === 'baseline'
                    ? 'Save Starting Weights'
                    : `Import ${formatSessionCountLabel(activeTotals.sessionCount)}`
              }
              variant="primary"
              size="lg"
              fullWidth
              disabled={committing || activeTotals.setCount === 0}
              onPress={handleCommit}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 20,
    lineHeight: 24,
  },
  headerSubtitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 16,
    gap: 14,
  },
  modeSection: {
    gap: 8,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modePill: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  modePillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  modeDesc: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  noticeBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  sectionStack: {
    gap: 14,
  },
  inputCardStack: {
    gap: 10,
  },
  inputTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  clearText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  textArea: {
    minHeight: 180,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  fileRow: {
    flexDirection: 'row',
  },
  fileBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fileBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  exampleToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  exampleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exampleTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  exampleList: {
    marginTop: 12,
    borderTopWidth: 1,
  },
  exampleBtn: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 2,
  },
  exampleBtnLast: {
    paddingTop: 12,
    paddingBottom: 2,
    gap: 2,
  },
  exampleBtnTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  exampleBtnSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryCol: {
    flex: 1,
    gap: 3,
  },
  summaryHeadline: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  unitToggleWrap: {
    flexDirection: 'row',
    gap: 6,
  },
  unitChip: {
    minWidth: 42,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  unitChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 11,
  },
  optionToggle: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  optionToggleText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  checkBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionStack: {
    gap: 12,
  },
  sessionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sessionTitleWrap: {
    gap: 2,
  },
  sessionTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 18,
  },
  sessionMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  retroEditRow: {
    flexDirection: 'row',
    gap: 10,
  },
  retroField: {
    flex: 1,
    gap: 5,
  },
  retroLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.6,
  },
  retroInput: {
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13,
  },
  dupBanner: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dupText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  blockBox: {
    paddingVertical: 4,
    gap: 10,
  },
  blockBoxDivider: {
    borderTopWidth: 1,
    paddingTop: 12,
  },
  blockHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  blockTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  blockTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  blockSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11,
  },
  matchBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  matchBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  pickerBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
  },
  customKeepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  customKeepText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  catalogResults: {
    gap: 2,
  },
  catalogOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  catalogOptionName: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  catalogOptionMeta: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  setList: {
    gap: 6,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  setIdx: {
    width: 18,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
    textAlign: 'center',
  },
  setInput: {
    width: 68,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 8,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13,
    textAlign: 'center',
  },
  setRepsInput: {
    width: 52,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 8,
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 13,
    textAlign: 'center',
  },
  setUnitLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  effortTag: {
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  effortTagText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 10,
    letterSpacing: 0.2,
  },
  skippedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  skippedHeaderTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  skippedBody: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  skippedLineText: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11.5,
    lineHeight: 16,
  },
  deleteSetBtn: {
    marginLeft: 'auto',
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  committedStack: {
    alignItems: 'center',
    gap: 12,
  },
  committedBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  committedTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
  },
  committedBody: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  committedActions: {
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
  emptySearchWrap: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 6,
  },
  emptySearchText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12.5,
  },
  emptySearchClear: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  stickyFooter: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  stickyFooterSplit: {
    flexDirection: 'row',
    gap: 10,
  },
  footerSecondaryWrap: {
    flex: 1,
  },
  footerPrimaryWrap: {
    flex: 1.5,
  },
  dateBarStack: {
    gap: 10,
  },
  dateBarTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  dateBarTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateQuickChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 4,
  },
  dateStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePillFlex: {
    flex: 1,
    minWidth: 0,
  },
  datePillCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  datePillText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13.5,
  },
  datePillIso: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 11.5,
  },
  previewDateWrap: {
    gap: 8,
  },
  inlineCalWrap: {
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  inlineCalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineCalMonthTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  inlineCalDowRow: {
    flexDirection: 'row',
  },
  inlineCalDowText: {
    flex: 1,
    textAlign: 'center',
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    paddingVertical: 2,
  },
  inlineCalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  inlineCalCell: {
    width: '14.2857%',
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineCalDayText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12.5,
  },
});
