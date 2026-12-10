/**
 * HAKI 2026 Pure Poster & Recap Layout Engine — 100% Pure TypeScript
 *
 * Enforces 2026 Swiss Technical Spec Sheet (`4:5`) & Leica Frame Story (`9:16`) Contracts:
 * - Canvas dimensions: 1080×1350 (4:5 Summary) and 1080×1920 (9:16 Selfie Story).
 * - Strict font floors on 1080px canvas:
 *   - Metadata / captions >= 22 px (`POSTER_MIN_META_PX`)
 *   - Headlines & exercise rows >= 28 px (`POSTER_MIN_ROW_PX`)
 * - Deterministic exercise row capping (up to 7 lifts visibly rendered on BOTH `4:5` and `9:16`
 *   before `+N more` overflow badge).
 * - Live Plate Strip model for the heaviest plate-loaded barbell lift in the session.
 * - Session muscle-set distribution map for 14-group anatomical heatmap rendering.
 */

import {
  addDaysToDateKey,
  computePeriodAnalytics,
  computeWorkoutVolumeKg,
  getCalendarMonthRecap,
  getIsoWeekStartKey,
  getTopMuscles,
  getWorkingSetsCount,
  hasCompletedWorkingSets,
  isWorkingSet,
  rankWorkoutMuscles,
} from '../analytics';
import {
  formatDateShort,
  formatDuration,
  formatLoadNumber,
  formatMonthYear,
  formatMuscleLabel,
  formatSetSummary,
  formatTonnage,
} from '../formatters';
import {
  computeBarbellPlates,
  DEFAULT_BAR_WEIGHT_KG,
  isBarbellExercise,
  STANDARD_METRIC_PLATES_KG,
  type BarbellPlateSolution,
} from '../plates';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  WeightUnit,
  WorkoutExercise,
  WorkoutRecord,
} from '../types';

export type PosterAspect = '4:5' | '9:16';
export type PosterFrameMode = 'full' | 'framed';

export const POSTER_CANVAS: Readonly<
  Record<PosterAspect, { readonly width: number; readonly height: number }>
> = {
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
};

export const POSTER_MIN_META_PX = 22;
export const POSTER_MIN_ROW_PX = 28;

export interface PosterTypographySpec {
  readonly brandPx: number;
  readonly datePx: number;
  readonly titlePx: number;
  readonly statLabelPx: number;
  readonly statValuePx: number;
  readonly rowNamePx: number;
  readonly rowSummaryPx: number;
  readonly chipPx: number;
  readonly footerPx: number;
}

export interface PosterExerciseRow {
  readonly id: string;
  readonly name: string;
  readonly workingSetsCount: number;
  readonly topSetLabel: string;
  readonly setsRepsSummary: string;
  readonly hasPR: boolean;
}

export interface PosterHeaviestBarbellLift {
  readonly exerciseName: string;
  readonly weightKg: number;
  readonly reps: number;
  readonly topSetLabel: string;
  readonly plateSolution: BarbellPlateSolution;
}

export interface WorkoutPosterModel {
  readonly aspect: PosterAspect;
  readonly frameMode: PosterFrameMode;
  readonly hasBackgroundPhoto: boolean;
  readonly width: number;
  readonly height: number;
  readonly brandTag: string;
  readonly dateLabel: string;
  readonly durationLabel: string;
  readonly compactDurationLabel: string;
  readonly workingSetsLabel: string;
  readonly tonnageLabel: string;
  readonly totalLiftsCount: number;
  readonly title: string;
  readonly stats: readonly { readonly label: string; readonly value: string }[];
  readonly topMuscles: readonly string[];
  readonly muscleSets: Readonly<Partial<Record<CanonicalMuscleId, number>>>;
  readonly heaviestBarbellLift: PosterHeaviestBarbellLift | null;
  readonly rows: readonly PosterExerciseRow[];
  readonly overflowCount: number;
  readonly overflowLabel: string | null;
  readonly prCount: number;
  readonly typography: PosterTypographySpec;
}

export interface WeeklyRecapDayBar {
  readonly dateKey: string;
  readonly weekdayShort: string;
  readonly workingSets: number;
  readonly volumeKg: number;
  readonly barRatio: number; // 0..1
  readonly isActive: boolean;
}

export interface WeeklyRecapModel {
  readonly weekStartKey: string;
  readonly weekEndKey: string;
  readonly rangeLabel: string;
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly totalWorkingSets: number;
  readonly totalVolumeLabel: string;
  readonly totalDurationLabel: string;
  readonly totalPRs: number;
  readonly topMuscles: readonly string[];
  readonly dayBars: readonly WeeklyRecapDayBar[];
  readonly densityMode: 'compact' | 'standard';
  readonly typography: PosterTypographySpec;
}

export interface MonthlyRecapModel {
  readonly monthPrefix: string;
  readonly monthLabel: string;
  readonly daysInMonth: number;
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly totalWorkingSets: number;
  readonly totalVolumeLabel: string;
  readonly totalDurationLabel: string;
  readonly totalPRs: number;
  readonly topMuscles: readonly string[];
  readonly gridCells: readonly { readonly label: string; readonly value: string }[];
  readonly typography: PosterTypographySpec;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function getPosterTypographySpec(aspect: PosterAspect): PosterTypographySpec {
  const isStory = aspect === '9:16';
  return {
    brandPx: 24,
    datePx: 24,
    titlePx: isStory ? 46 : 58,
    statLabelPx: 22,
    statValuePx: isStory ? 40 : 48,
    rowNamePx: 28,
    rowSummaryPx: 28,
    chipPx: 24,
    footerPx: 22,
  };
}

export function wrapPosterTitleLines(
  text: string,
  maxCharsPerLine: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

export interface StorySelfieCardLayout {
  readonly cardLeft: number;
  readonly cardRight: number;
  readonly cardWidth: number;
  readonly innerPadX: number;
  readonly innerContentWidth: number;
  readonly cardTop: number;
  readonly cardHeight: number;
  readonly cardBottom: number;
  readonly titleLines: readonly string[];
  readonly titleStartY: number;
  readonly titleLineHeight: number;
  readonly statLabelY: number;
  readonly statValueY: number;
  readonly dividerY: number;
  readonly liftsStartY: number;
  readonly rowHeight: number;
  readonly liftMetricOffsetY: number;
  readonly overflowY: number;
  readonly footerY: number;
  readonly visibleLiftsCount: number;
  readonly isCompactList: boolean;
  readonly liftNameFontPx: number;
  readonly liftMetaFontPx: number;
  readonly hasOverflow: boolean;
}

/**
 * Pure dynamic layout calculator for the 1080×1920 9:16 Selfie bottom telemetry card.
 * - Up to 3 lifts: spacious 2-line editorial rows (name + mono metric sub-line).
 * - 4–7 lifts: crisp single-line ledger rows (name left, mono metric right) so every exercise
 *   up to 7 stays legible while anchoring `cardBottom` cleanly at `1920 - 64`.
 */
export function computeStorySelfieCardLayout(params: {
  readonly title: string;
  readonly visibleLiftsCount: number;
  readonly overflowCount: number;
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
}): StorySelfieCardLayout {
  const canvasWidth = params.canvasWidth ?? POSTER_CANVAS['9:16'].width;
  const canvasHeight = params.canvasHeight ?? POSTER_CANVAS['9:16'].height;
  const visibleLiftsCount = Math.max(0, Math.min(7, Math.floor(params.visibleLiftsCount)));
  const isCompactList = visibleLiftsCount > 3;
  const hasOverflow = params.overflowCount > 0;

  const cardLeft = 56;
  const cardRight = 56;
  const cardWidth = canvasWidth - cardLeft - cardRight;
  const innerPadX = 44;
  const innerContentWidth = cardWidth - innerPadX * 2;
  const bottomMargin = 64;

  const titleLines = wrapPosterTitleLines(params.title, 26, 2);
  const titleLineHeight = isCompactList ? 46 : 50;

  const topPad = isCompactList ? 34 : 40;
  const titleBlockHeight = titleLines.length * titleLineHeight + (isCompactList ? 14 : 16);
  const statRowHeight = isCompactList ? 68 : 76;
  const dividerGap = visibleLiftsCount > 0 ? (isCompactList ? 28 : 36) : 14;
  const rowHeight = isCompactList ? 48 : 68;
  const liftMetricOffsetY = isCompactList ? 0 : 30;
  const liftNameFontPx = isCompactList ? 25 : 28;
  const liftMetaFontPx = isCompactList ? 22 : 23;
  const overflowRowHeight = isCompactList ? 28 : 30;
  const footerBlockHeight = isCompactList ? 32 : 36;
  const bottomPad = isCompactList ? 28 : 32;

  const cardHeight =
    topPad +
    titleBlockHeight +
    statRowHeight +
    dividerGap +
    visibleLiftsCount * rowHeight +
    (hasOverflow ? overflowRowHeight : 0) +
    footerBlockHeight +
    bottomPad;

  const cardTop = Math.max(0, canvasHeight - bottomMargin - cardHeight);
  const cardBottom = cardTop + cardHeight;

  const titleStartY = cardTop + topPad + 36;
  const statLabelY = cardTop + topPad + titleBlockHeight + 16;
  const statValueY = statLabelY + (isCompactList ? 36 : 40);
  const dividerY = cardTop + topPad + titleBlockHeight + statRowHeight + 6;
  const liftsStartY = dividerY + (isCompactList ? 32 : 36);
  const overflowY = liftsStartY + visibleLiftsCount * rowHeight - (isCompactList ? 4 : 6);
  const footerY = cardBottom - bottomPad;

  return {
    cardLeft,
    cardRight,
    cardWidth,
    innerPadX,
    innerContentWidth,
    cardTop,
    cardHeight,
    cardBottom,
    titleLines,
    titleStartY,
    titleLineHeight,
    statLabelY,
    statValueY,
    dividerY,
    liftsStartY,
    rowHeight,
    liftMetricOffsetY,
    overflowY,
    footerY,
    visibleLiftsCount,
    isCompactList,
    liftNameFontPx,
    liftMetaFontPx,
    hasOverflow,
  };
}

function summarizeBestExerciseSet(
  ex: WorkoutExercise,
  unit: WeightUnit
): {
  readonly workingSetsCount: number;
  readonly topSetLabel: string;
  readonly setsRepsSummary: string;
  readonly bestWeightKg: number | null;
  readonly bestReps: number;
  readonly hasPR: boolean;
} {
  const working = ex.sets.filter(isWorkingSet);
  if (working.length === 0) {
    return {
      workingSetsCount: 0,
      topSetLabel: '—',
      setsRepsSummary: '—',
      bestWeightKg: null,
      bestReps: 0,
      hasPR: false,
    };
  }
  let best = working[0]!;
  let hasPR = false;
  for (const s of working) {
    if (s.isPR) hasPR = true;
    const bw = s.weightKg ?? 0;
    const bestW = best.weightKg ?? 0;
    if (bw > bestW || (bw === bestW && s.reps > best.reps)) {
      best = s;
    }
  }
  const setsRepsPrefix = `${working.length}×${best.reps}`;
  let setsRepsSummary: string;
  if (ex.bodyweight) {
    setsRepsSummary =
      best.weightKg !== null && best.weightKg > 0
        ? `${setsRepsPrefix} · +${formatLoadNumber(best.weightKg, unit)} ${unit}`
        : `${setsRepsPrefix} · BW`;
  } else if (best.weightKg !== null && best.weightKg > 0) {
    setsRepsSummary = `${setsRepsPrefix} · ${formatLoadNumber(best.weightKg, unit)} ${unit}`;
  } else {
    setsRepsSummary = `${setsRepsPrefix} · BW`;
  }

  return {
    workingSetsCount: working.length,
    topSetLabel: formatSetSummary(best, Boolean(ex.bodyweight), unit),
    setsRepsSummary,
    bestWeightKg: best.weightKg,
    bestReps: best.reps,
    hasPR,
  };
}

/**
 * Computes the deterministic layout model for a 2026 Workout Share Poster (`4:5` or `9:16`).
 */
export function buildWorkoutPosterModel(params: {
  readonly workout: WorkoutRecord;
  readonly unit: WeightUnit;
  readonly aspect: PosterAspect;
  readonly frameMode: PosterFrameMode;
  readonly hasBackgroundPhoto?: boolean;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly barWeightKg?: number;
  readonly availablePlatesKg?: readonly number[];
}): WorkoutPosterModel {
  const {
    workout,
    unit,
    aspect,
    frameMode,
    customExercises = [],
    barWeightKg = DEFAULT_BAR_WEIGHT_KG,
    availablePlatesKg = STANDARD_METRIC_PLATES_KG,
  } = params;
  const hasBackgroundPhoto = Boolean(params.hasBackgroundPhoto);
  const dims = POSTER_CANVAS[aspect];
  const typography = getPosterTypographySpec(aspect);

  // Both 4:5 Summary and 9:16 Selfie Story render up to 7 exercises visibly before overflow
  const maxRows = 7;

  const activeExercises: PosterExerciseRow[] = [];
  let prCount = 0;
  let heaviestBarbellCandidate: {
    readonly exerciseName: string;
    readonly weightKg: number;
    readonly reps: number;
    readonly topSetLabel: string;
  } | null = null;

  for (const ex of workout.exercises) {
    const info = summarizeBestExerciseSet(ex, unit);
    if (info.workingSetsCount === 0) continue;
    for (const s of ex.sets) {
      if (isWorkingSet(s) && s.isPR) prCount += 1;
    }
    activeExercises.push({
      id: ex.id,
      name: ex.name,
      workingSetsCount: info.workingSetsCount,
      topSetLabel: info.topSetLabel,
      setsRepsSummary: info.setsRepsSummary,
      hasPR: info.hasPR,
    });

    if (
      !ex.bodyweight &&
      isBarbellExercise(ex.equipment, ex.name) &&
      info.bestWeightKg !== null &&
      info.bestWeightKg >= barWeightKg
    ) {
      if (
        !heaviestBarbellCandidate ||
        info.bestWeightKg > heaviestBarbellCandidate.weightKg
      ) {
        heaviestBarbellCandidate = {
          exerciseName: ex.name,
          weightKg: info.bestWeightKg,
          reps: info.bestReps,
          topSetLabel: info.topSetLabel,
        };
      }
    }
  }

  const heaviestBarbellLift: PosterHeaviestBarbellLift | null = heaviestBarbellCandidate
    ? {
        ...heaviestBarbellCandidate,
        plateSolution: computeBarbellPlates(heaviestBarbellCandidate.weightKg, {
          barWeightKg,
          plateInventoryKg: availablePlatesKg,
        }),
      }
    : null;

  const visibleRows = activeExercises.slice(0, maxRows);
  const overflowCount = Math.max(0, activeExercises.length - visibleRows.length);
  const workingSets = getWorkingSetsCount(workout);
  const tonnage = formatTonnage(computeWorkoutVolumeKg(workout), unit, {
    compactTonnes: true,
  }).compact;
  const durationLabel = formatDuration(workout.durationMinutes);
  const roundedMin = Math.max(1, Math.round(Number(workout.durationMinutes) || 0));
  const compactDurationLabel =
    roundedMin < 60
      ? `${roundedMin}m`
      : roundedMin % 60 === 0
        ? `${Math.floor(roundedMin / 60)}h`
        : `${Math.floor(roundedMin / 60)}h ${roundedMin % 60}m`;

  const topMuscles = getTopMuscles(workout, 3, customExercises).map(formatMuscleLabel);
  const sessionAnalytics = computePeriodAnalytics(
    [workout],
    1,
    workout.dateKey,
    customExercises
  );

  return {
    aspect,
    frameMode,
    hasBackgroundPhoto,
    width: dims.width,
    height: dims.height,
    brandTag: 'HAKI',
    dateLabel: formatDateShort(workout.dateKey),
    durationLabel,
    compactDurationLabel,
    workingSetsLabel: String(workingSets),
    tonnageLabel: tonnage,
    totalLiftsCount: activeExercises.length,
    title: workout.name,
    stats: [
      { label: 'SETS', value: String(workingSets) },
      { label: 'VOLUME', value: tonnage },
      { label: 'TIME', value: compactDurationLabel },
    ],
    topMuscles,
    muscleSets: sessionAnalytics.muscleSets,
    heaviestBarbellLift,
    rows: visibleRows,
    overflowCount,
    overflowLabel:
      overflowCount > 0
        ? `+${overflowCount} more ${overflowCount === 1 ? 'lift' : 'lifts'}`
        : null,
    prCount,
    typography,
  };
}

/**
 * Adaptive Weekly Recap model (ISO Mon–Sun week containing `anchorDateKey`).
 */
export function buildWeeklyRecapModel(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly anchorDateKey: string;
  readonly unit: WeightUnit;
  readonly customExercises?: readonly ExerciseDefinition[];
}): WeeklyRecapModel {
  const { workouts, anchorDateKey, unit, customExercises = [] } = params;
  const weekStartKey = getIsoWeekStartKey(anchorDateKey);
  const weekEndKey = addDaysToDateKey(weekStartKey, 6);

  const inWeek = workouts.filter(
    (w) => hasCompletedWorkingSets(w) && w.dateKey >= weekStartKey && w.dateKey <= weekEndKey
  );

  const dayTotals = new Map<string, { workingSets: number; volumeKg: number }>();
  const allExercises: WorkoutExercise[] = [];
  let totalWorkingSets = 0;
  let totalVolumeKg = 0;
  let totalDurationMinutes = 0;
  let totalPRs = 0;

  for (const w of inWeek) {
    const sets = getWorkingSetsCount(w);
    const vol = computeWorkoutVolumeKg(w);
    totalWorkingSets += sets;
    totalVolumeKg += vol;
    totalDurationMinutes += Math.max(0, Number(w.durationMinutes) || 0);
    const prev = dayTotals.get(w.dateKey) ?? { workingSets: 0, volumeKg: 0 };
    dayTotals.set(w.dateKey, {
      workingSets: prev.workingSets + sets,
      volumeKg: prev.volumeKg + vol,
    });
    for (const ex of w.exercises) {
      allExercises.push(ex);
      for (const s of ex.sets) {
        if (isWorkingSet(s) && s.isPR) totalPRs += 1;
      }
    }
  }

  let maxDaySets = 1;
  for (const d of dayTotals.values()) {
    if (d.workingSets > maxDaySets) maxDaySets = d.workingSets;
  }

  const dayBars: WeeklyRecapDayBar[] = Array.from({ length: 7 }, (_, i) => {
    const dateKey = addDaysToDateKey(weekStartKey, i);
    const agg = dayTotals.get(dateKey) ?? { workingSets: 0, volumeKg: 0 };
    return {
      dateKey,
      weekdayShort: WEEKDAY_LABELS[i]!,
      workingSets: agg.workingSets,
      volumeKg: Math.round(agg.volumeKg * 100) / 100,
      barRatio: agg.workingSets > 0 ? Math.max(0.15, agg.workingSets / maxDaySets) : 0,
      isActive: agg.workingSets > 0,
    };
  });

  const topMuscles = rankWorkoutMuscles(allExercises, customExercises)
    .slice(0, 3)
    .map((m) => formatMuscleLabel(m.id));

  return {
    weekStartKey,
    weekEndKey,
    rangeLabel: `${formatDateShort(weekStartKey)} – ${formatDateShort(weekEndKey)}`,
    sessionCount: inWeek.length,
    activeDays: dayTotals.size,
    totalWorkingSets,
    totalVolumeLabel: formatTonnage(totalVolumeKg, unit, { compactTonnes: true }).compact,
    totalDurationLabel: formatDuration(totalDurationMinutes),
    totalPRs,
    topMuscles,
    dayBars,
    densityMode: inWeek.length <= 3 ? 'compact' : 'standard',
    typography: getPosterTypographySpec('4:5'),
  };
}

/**
 * Strict Calendar-Month Monthly Recap model (`DEC-2`).
 */
export function buildMonthlyRecapModel(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly monthPrefix: string;
  readonly unit: WeightUnit;
  readonly customExercises?: readonly ExerciseDefinition[];
}): MonthlyRecapModel {
  const { workouts, monthPrefix, unit, customExercises = [] } = params;
  const recap = getCalendarMonthRecap(workouts, monthPrefix, customExercises);
  const volumeLabel = formatTonnage(recap.totalVolumeKg, unit, { compactTonnes: true }).compact;
  const durationLabel = formatDuration(recap.totalDurationMinutes);

  return {
    monthPrefix,
    monthLabel: formatMonthYear(monthPrefix),
    daysInMonth: recap.daysInMonth,
    sessionCount: recap.sessionCount,
    activeDays: recap.activeDays,
    totalWorkingSets: recap.totalWorkingSets,
    totalVolumeLabel: volumeLabel,
    totalDurationLabel: durationLabel,
    totalPRs: recap.totalPRs,
    topMuscles: recap.topMuscles.map((m) => formatMuscleLabel(m.id)),
    gridCells: [
      { label: 'Sessions', value: String(recap.sessionCount) },
      { label: 'Working sets', value: String(recap.totalWorkingSets) },
      { label: 'Tonnage', value: volumeLabel },
      { label: 'Active days', value: `${recap.activeDays}/${recap.daysInMonth}` },
    ],
    typography: getPosterTypographySpec('4:5'),
  };
}
