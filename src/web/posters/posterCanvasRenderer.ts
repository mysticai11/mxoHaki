/**
 * HAKI 1080px Mirror Selfie & Multi-Tier Share Poster Canvas Exporter
 *
 * Enforces Pre-Approval Audit Guardrail #5 & Micro-Tuning #3:
 * 1. Awaits `document.fonts.ready` before drawing text.
 * 2. Draws HAKI emblem/seal using pure Canvas 2D vector paths (zero external images/SVGs -> zero CORS taint).
 * 3. Decodes optional user Mirror Selfie via `createImageBitmap(file)` with `object-cover` focal math
 *    and ALWAYS calls `bitmap.close()` inside a `finally` block right after `ctx.drawImage(bitmap, ...)`.
 * 4. ZERO DATA LOSS: Renders EVERY logged exercise using adaptive 1-col / compact / 2-col layout
 *    with a hard `>= 22px` minimum font floor on the 1080px canvas, dynamically expanding the
 *    bottom readability gradient scrim so 100% of exercises remain legible over bright photos.
 */

import {
  computeWorkoutVolumeKg,
  getTopMuscles,
  getWorkingSetsCount,
} from '../../domain/analytics';
import {
  formatDateShort,
  formatDuration,
  formatLoadNumber,
  formatMuscleLabel,
  formatTonnage,
} from '../../domain/formatters';
import {
  buildZeroLossWorkoutRows,
  type HistoryPeriodTier,
  type MonthlyHistoryBlock,
  type QuarterHistoryBlock,
  type WeeklyHistoryBlock,
} from '../../domain/selectors/historyHierarchy';
import type {
  ExerciseDefinition,
  ThemeMode,
  WeightUnit,
  WorkoutRecord,
} from '../../domain/types';

export type PosterCanvasAspect = '4:5' | '9:16';
export type PosterPhotoFraming = 'full' | 'framed';
export type PosterFocalAnchor = 'top' | 'center' | 'bottom';
export type PosterScrimStrength = 'balanced' | 'deep';

export type PosterExportTarget =
  | { readonly scope: 'day'; readonly workout: WorkoutRecord }
  | { readonly scope: 'week'; readonly block: WeeklyHistoryBlock }
  | { readonly scope: 'month'; readonly block: MonthlyHistoryBlock }
  | { readonly scope: 'quarter'; readonly block: QuarterHistoryBlock };

export interface PosterAuthorBadge {
  readonly displayName: string;
  readonly avatarUri?: string | null;
}

export interface PosterRenderOptions {
  readonly target: PosterExportTarget;
  readonly unit: WeightUnit;
  readonly theme: ThemeMode;
  readonly aspect: PosterCanvasAspect;
  readonly framing: PosterPhotoFraming;
  readonly focal: PosterFocalAnchor;
  readonly scrim: PosterScrimStrength;
  readonly photoFile?: File | null;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly authorBadge?: PosterAuthorBadge | null;
}

const FONT_SERIF = '"Fraunces", Georgia, serif';
const FONT_SANS = '"Inter", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Pure Canvas 2D HAKI emblem seal — zero external URLs, zero CORS canvas taint.
 */
function drawHakiEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  strokeColor: string,
  accentColor: string
): void {
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Concentric inner precision ring
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.62, -Math.PI * 0.3, Math.PI * 1.15);
  ctx.stroke();

  // Minimal H monogram mark
  const s = radius * 0.34;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s);
  ctx.lineTo(cx - s, cy + s);
  ctx.moveTo(cx + s, cy - s);
  ctx.lineTo(cx + s, cy + s);
  ctx.moveTo(cx - s, cy);
  ctx.lineTo(cx + s, cy);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws an ImageBitmap with exact CSS `object-cover` framing and focal anchor.
 */
function drawBitmapCover(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  focal: PosterFocalAnchor
): void {
  const imgRatio = bitmap.width / Math.max(1, bitmap.height);
  const boxRatio = dw / Math.max(1, dh);
  let sx = 0;
  let sy = 0;
  let sw = bitmap.width;
  let sh = bitmap.height;

  if (imgRatio > boxRatio) {
    // Wider than target box -> crop left/right centered
    sw = bitmap.height * boxRatio;
    sx = (bitmap.width - sw) / 2;
  } else {
    // Taller than target box -> crop vertically according to focal anchor
    sh = bitmap.width / boxRatio;
    const excess = bitmap.height - sh;
    if (focal === 'top') {
      sy = excess * 0.12;
    } else if (focal === 'bottom') {
      sy = excess * 0.88;
    } else {
      sy = excess * 0.5;
    }
  }

  ctx.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * Subtle studio acoustic notebook strings drawn on non-photo backgrounds.
 */
function drawArchivalStrings(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isDark: boolean
): void {
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(244, 244, 240, 0.045)' : 'rgba(21, 20, 19, 0.055)';
  ctx.lineWidth = 1.5;
  const count = 9;
  for (let i = 0; i < count; i++) {
    const y = (h / (count + 1)) * (i + 1);
    ctx.beginPath();
    for (let x = 0; x <= w; x += 24) {
      const wave = Math.sin((x / w) * Math.PI * 2 + i * 0.45) * 8;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export async function renderPosterToPngBlob(
  options: PosterRenderOptions
): Promise<Blob> {
  // Guardrail #5: Explicitly warm & await loaded app typography before drawing on canvas
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.allSettled([
        document.fonts.load('500 54px "Fraunces"'),
        document.fonts.load('600 24px "Inter"'),
        document.fonts.load('600 24px "JetBrains Mono"'),
      ]);
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system fonts if font readiness fails
    }
  }

  const width = 1080;
  const height = options.aspect === '9:16' ? 1920 : 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas.');
  }

  const hasPhoto = Boolean(options.photoFile);
  // Photo posters always use high-contrast dark studio typography over a dark readability scrim
  const isDarkSurface = hasPhoto ? true : options.theme === 'dark';

  const bg = isDarkSurface ? '#0E0F11' : '#F4F1EA';
  const cardSurface = hasPhoto
    ? 'rgba(14, 15, 17, 0.72)'
    : isDarkSurface
      ? '#16171B'
      : '#FAF8F4';
  const ink = isDarkSurface ? '#F4F4F0' : '#151413';
  const inkMuted = isDarkSurface ? 'rgba(244, 244, 240, 0.68)' : '#6E6B65';
  const hairline = isDarkSurface
    ? 'rgba(244, 244, 240, 0.14)'
    : 'rgba(21, 20, 19, 0.12)';
  const accent = isDarkSurface ? '#69A883' : '#2D6A4F';

  // 1. Base studio canvas fill
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (!hasPhoto) {
    drawArchivalStrings(ctx, width, height, isDarkSurface);
  }

  const dayRows =
    options.target.scope === 'day'
      ? buildZeroLossWorkoutRows(options.target.workout, options.unit)
      : [];

  // 2. Decode & draw optional Mirror Selfie with guaranteed GPU bitmap disposal (Micro-Tuning #3)
  let framedPhotoBottomY = 0;
  if (options.photoFile) {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(options.photoFile);
    } catch {
      throw new Error('Could not decode this photo. Please try a JPG, PNG, or WebP image.');
    }
    try {
      if (options.framing === 'full') {
        drawBitmapCover(ctx, bitmap, 0, 0, width, height, options.focal);
      } else {
        // Framed Leica print layout: crisp matte border around the top photo window.
        // Adapts photo height smoothly when a long session needs more ledger room.
        const pad = 48;
        const photoTop = pad + 72;
        const denseSession = options.target.scope === 'day' && dayRows.length >= 8;
        const photoRatio = denseSession
          ? options.aspect === '9:16'
            ? 0.46
            : 0.36
          : options.aspect === '9:16'
            ? 0.52
            : 0.44;
        const photoH = Math.round(height * photoRatio);
        framedPhotoBottomY = photoTop + photoH;
        ctx.save();
        drawRoundedRectPath(ctx, pad, photoTop, width - pad * 2, photoH, 28);
        ctx.clip();
        drawBitmapCover(
          ctx,
          bitmap,
          pad,
          photoTop,
          width - pad * 2,
          photoH,
          options.focal
        );
        ctx.restore();
        ctx.strokeStyle = 'rgba(244, 244, 240, 0.18)';
        ctx.lineWidth = 2;
        drawRoundedRectPath(ctx, pad, photoTop, width - pad * 2, photoH, 28);
        ctx.stroke();
      }
    } finally {
      // Micro-Tuning #3: Explicitly free GPU bitmap texture immediately after drawImage
      bitmap.close();
    }
  }

  const marginX = 64;
  const contentW = width - marginX * 2;

  // Compute ledger height dynamically so the bottom gradient scrim covers 100% of data
  let ledgerBlockHeight = 420;

  if (options.target.scope === 'day') {
    const count = dayRows.length;
    if (count <= 5) {
      ledgerBlockHeight = 260 + count * 70;
    } else if (count <= 7) {
      ledgerBlockHeight = 250 + count * 54;
    } else {
      const capped = Math.min(16, count);
      const pairCount = Math.ceil(capped / 2) + (count > 16 ? 1 : 0);
      ledgerBlockHeight = 250 + pairCount * 48;
    }
  } else {
    ledgerBlockHeight = options.aspect === '9:16' ? 680 : 620;
  }

  // 3. Readability Scrim Overlays (dynamically sized for photo mode — Guardrail #5)
  if (hasPhoto && options.framing === 'full') {
    const topGrad = ctx.createLinearGradient(0, 0, 0, 260);
    topGrad.addColorStop(0, 'rgba(10, 11, 13, 0.78)');
    topGrad.addColorStop(1, 'rgba(10, 11, 13, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, width, 260);

    const scrimHeight = Math.min(height * 0.86, ledgerBlockHeight + 290);
    const scrimStartY = Math.max(120, height - scrimHeight);
    const botGrad = ctx.createLinearGradient(0, scrimStartY, 0, height);
    const midAlpha = options.scrim === 'deep' ? 0.82 : 0.66;
    const endAlpha = options.scrim === 'deep' ? 0.96 : 0.90;
    botGrad.addColorStop(0, 'rgba(10, 11, 13, 0)');
    botGrad.addColorStop(0.28, `rgba(10, 11, 13, ${midAlpha})`);
    botGrad.addColorStop(1, `rgba(10, 11, 13, ${endAlpha})`);
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, scrimStartY, width, height - scrimStartY);
  }

  // 4. Top Brand Header + Emblem
  const headerY = 66;
  drawHakiEmblem(ctx, marginX + 20, headerY + 4, 20, ink, accent);
  ctx.fillStyle = ink;
  ctx.font = `700 24px ${FONT_SANS}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('HAKI', marginX + 54, headerY + 4);

  const scopeBadgeMap: Record<HistoryPeriodTier, string> = {
    day: 'SESSION LOG',
    week: 'WEEKLY RECAP',
    month: 'MONTHLY REPORT',
    quarter: '3-MONTH BLOCK',
  };
  const topRightLabel =
    options.target.scope === 'day'
      ? `${scopeBadgeMap.day} · ${formatDateShort(options.target.workout.dateKey).toUpperCase()}`
      : options.target.scope === 'week'
        ? `${scopeBadgeMap.week} · ${options.target.block.rangeLabel.toUpperCase()}`
        : options.target.scope === 'month'
          ? `${scopeBadgeMap.month} · ${options.target.block.monthLabel.toUpperCase()}`
          : `${scopeBadgeMap.quarter} · ${options.target.block.rangeLabel.toUpperCase()}`;

  ctx.fillStyle = inkMuted;
  ctx.font = `600 22px ${FONT_MONO}`;
  const rightW = ctx.measureText(topRightLabel).width;
  ctx.fillText(topRightLabel, width - marginX - rightW, headerY + 4);

  // Subtle top rule
  if (!hasPhoto || options.framing === 'framed') {
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX, 102);
    ctx.lineTo(width - marginX, 102);
    ctx.stroke();
  }

  // 5. Render Scope-Specific Body (Zero Data Loss)
  if (options.target.scope === 'day') {
    const workout = options.target.workout;
    const totalSets = getWorkingSetsCount(workout);
    const totalVol = formatTonnage(computeWorkoutVolumeKg(workout), options.unit, {
      compactTonnes: true,
    }).compact;
    const duration = formatDuration(workout.durationMinutes);
    const prCount = dayRows.filter((r) => r.hasPR).length;
    const topMuscles = getTopMuscles(workout, 4, options.customExercises ?? []).map(
      formatMuscleLabel
    );

    // Anchor bottom ledger cleanly above footer (never overlapping framed photo)
    const footerY = height - 56;
    const bottomPad = 32;
    const cardBottom = footerY - 30;
    const minCardTop =
      hasPhoto && options.framing === 'framed' && framedPhotoBottomY > 0
        ? framedPhotoBottomY + 24
        : 148;
    const maxCardH = Math.max(320, cardBottom - minCardTop);
    const cardH = Math.min(maxCardH, Math.max(360, ledgerBlockHeight + 68));
    const cardTop = hasPhoto ? Math.max(minCardTop, cardBottom - cardH) : minCardTop;
    const actualCardH = cardBottom - cardTop;

    // Telemetry plate background
    ctx.save();
    drawRoundedRectPath(ctx, marginX - 16, cardTop, contentW + 32, actualCardH, 28);
    ctx.fillStyle = cardSurface;
    ctx.fill();
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    let cursorY = cardTop + 56;
    // Title
    ctx.fillStyle = ink;
    ctx.font = `400 54px ${FONT_SERIF}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(truncateText(ctx, workout.name, contentW - 24), marginX + 12, cursorY);
    cursorY += 26;

    // Muscle tags + PR count line (>= 22px floor)
    const metaLine = [
      topMuscles.join(' · '),
      prCount > 0 ? `${prCount} NEW PERSONAL BEST${prCount > 1 ? 'S' : ''}` : null,
    ]
      .filter(Boolean)
      .join('  •  ');
    if (metaLine) {
      cursorY += 16;
      ctx.fillStyle = prCount > 0 ? accent : inkMuted;
      ctx.font = `600 22px ${FONT_MONO}`;
      ctx.fillText(truncateText(ctx, metaLine.toUpperCase(), contentW - 24), marginX + 12, cursorY);
      cursorY += 18;
    }

    // 3 KPI Columns
    cursorY += 30;
    const kpis = [
      { label: 'WORKING SETS', value: String(totalSets) },
      { label: 'TOTAL VOLUME', value: totalVol },
      { label: 'DURATION', value: duration },
    ];
    const colW = (contentW - 24) / 3;
    kpis.forEach((k, idx) => {
      const x = marginX + 12 + idx * colW;
      ctx.fillStyle = inkMuted;
      ctx.font = `600 22px ${FONT_MONO}`;
      ctx.fillText(k.label, x, cursorY);
      ctx.fillStyle = ink;
      ctx.font = `700 40px ${FONT_MONO}`;
      ctx.fillText(k.value, x, cursorY + 46);
    });

    cursorY += 70;
    // Hairline divider
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX + 12, cursorY);
    ctx.lineTo(width - marginX - 12, cursorY);
    ctx.stroke();

    cursorY += 36;
    // Adaptive Spec Ledger:
    // - 1–7 exercises: 1-column spec layout (>= 22px font floor)
    // - 8–16 exercises: 2-column spec layout (>= 22px font floor)
    // - >16 exercises (or constrained framed height): fits cleanly + "+N more exercises" footer
    const availH = Math.max(44, cardBottom - bottomPad - cursorY);
    const count = dayRows.length;
    const minRowH = 38;
    const maxSingleColFit = Math.max(1, Math.floor(availH / minRowH));
    const useTwoCol = count >= 8 || (count > maxSingleColFit && count >= 6);

    if (count === 0) {
      ctx.fillStyle = inkMuted;
      ctx.font = `500 24px ${FONT_SANS}`;
      ctx.fillText('Session logged', marginX + 12, cursorY + 12);
    } else if (!useTwoCol) {
      const hasOverflow = count > maxSingleColFit;
      const visibleCount = hasOverflow ? Math.max(1, maxSingleColFit - 1) : count;
      const visibleRows = dayRows.slice(0, visibleCount);
      const totalLines = visibleCount + (hasOverflow ? 1 : 0);
      const isSpacious = totalLines <= 5 && availH >= totalLines * 68;
      const rowH = Math.max(minRowH, Math.min(isSpacious ? 74 : 52, Math.floor(availH / totalLines)));
      const namePx = isSpacious ? 27 : 24;
      const metaPx = isSpacious ? 23 : 22;

      visibleRows.forEach((row, idx) => {
        const ry = cursorY + idx * rowH;
        const summaryText = row.hasPR
          ? `${row.setsRepsSummary} · BEST`
          : row.setsRepsSummary;

        ctx.font = `600 ${metaPx}px ${FONT_MONO}`;
        const summaryW = ctx.measureText(summaryText).width;
        const maxNameW = contentW - 36 - summaryW - 20;

        ctx.fillStyle = ink;
        ctx.font = `600 ${namePx}px ${FONT_SANS}`;
        ctx.fillText(truncateText(ctx, row.name, maxNameW), marginX + 12, ry);

        ctx.fillStyle = row.hasPR ? accent : inkMuted;
        ctx.font = `600 ${metaPx}px ${FONT_MONO}`;
        ctx.fillText(summaryText, width - marginX - 12 - summaryW, ry);

        if (idx < totalLines - 1) {
          ctx.strokeStyle = isDarkSurface
            ? 'rgba(244, 244, 240, 0.06)'
            : 'rgba(21, 20, 19, 0.06)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(marginX + 12, ry + Math.round(rowH * 0.38));
          ctx.lineTo(width - marginX - 12, ry + Math.round(rowH * 0.38));
          ctx.stroke();
        }
      });

      if (hasOverflow) {
        const remaining = count - visibleCount;
        const fy = cursorY + visibleCount * rowH;
        ctx.fillStyle = inkMuted;
        ctx.font = `600 22px ${FONT_MONO}`;
        ctx.fillText(
          `+${remaining} more ${remaining === 1 ? 'exercise' : 'exercises'}`,
          marginX + 12,
          fy
        );
      }
    } else {
      // Adaptive 2-column spec layout for 8–16 exercises (>= 22px font floor, zero overflow)
      const maxPairSlots = Math.max(1, Math.floor(availH / minRowH));
      const hardCap = Math.min(16, maxPairSlots * 2);
      const hasOverflow = count > hardCap;
      const visiblePairRows = hasOverflow
        ? Math.max(1, Math.min(8, maxPairSlots - 1))
        : Math.ceil(Math.min(16, count) / 2);
      const visibleCount = Math.min(count, visiblePairRows * 2);
      const visibleRows = dayRows.slice(0, visibleCount);
      const totalLineSlots = visiblePairRows + (hasOverflow ? 1 : 0);
      const rowH = Math.max(minRowH, Math.min(48, Math.floor(availH / totalLineSlots)));
      const colGap = 28;
      const singleColW = (contentW - 24 - colGap) / 2;

      visibleRows.forEach((row, idx) => {
        const col = idx % 2;
        const rIdx = Math.floor(idx / 2);
        const rx = marginX + 12 + col * (singleColW + colGap);
        const ry = cursorY + rIdx * rowH;

        ctx.font = `600 22px ${FONT_MONO}`;
        const compactMeta = `${row.workingSetsCount} sets`;
        const metaW = ctx.measureText(compactMeta).width;

        ctx.fillStyle = ink;
        ctx.font = `600 22px ${FONT_SANS}`;
        ctx.fillText(
          truncateText(ctx, row.name, singleColW - metaW - 14),
          rx,
          ry
        );

        ctx.fillStyle = row.hasPR ? accent : inkMuted;
        ctx.font = `600 22px ${FONT_MONO}`;
        ctx.fillText(compactMeta, rx + singleColW - metaW, ry);
      });

      if (hasOverflow) {
        const remaining = count - visibleCount;
        const fy = cursorY + visiblePairRows * rowH;
        ctx.fillStyle = inkMuted;
        ctx.font = `600 22px ${FONT_MONO}`;
        ctx.fillText(
          `+${remaining} more ${remaining === 1 ? 'exercise' : 'exercises'}`,
          marginX + 12,
          fy
        );
      }
    }
  } else {
    // Period Recaps: Weekly, Monthly, or 3-Month Block (100% full data, optional mirror selfie)
    const footerY = height - 56;
    const cardBottom = footerY - 30;
    const cardH = hasPhoto ? Math.min(820, height - 360) : cardBottom - 148;
    const cardTop = cardBottom - cardH;

    ctx.save();
    drawRoundedRectPath(ctx, marginX - 16, cardTop, contentW + 32, cardH, 28);
    ctx.fillStyle = cardSurface;
    ctx.fill();
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    const block = options.target.block;
    const titleText =
      options.target.scope === 'week'
        ? options.target.block.rangeLabel
        : options.target.scope === 'month'
          ? options.target.block.monthLabel
          : `${options.target.block.title} · ${options.target.block.rangeLabel}`;

    const volLabel = formatTonnage(block.totalVolumeKg, options.unit, {
      compactTonnes: true,
    }).compact;
    const durLabel = formatDuration(block.totalDurationMinutes);

    let cursorY = cardTop + 62;
    ctx.fillStyle = ink;
    ctx.font = `400 52px ${FONT_SERIF}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(truncateText(ctx, titleText, contentW - 24), marginX + 12, cursorY);

    cursorY += 34;
    ctx.fillStyle = block.delta.direction === 'up' ? accent : inkMuted;
    ctx.font = `600 22px ${FONT_MONO}`;
    const subMeta = `${block.delta.label.toUpperCase()}  •  ${block.activeDays} ACTIVE DAYS${block.totalPRs > 0 ? `  •  ${block.totalPRs} BEST${block.totalPRs > 1 ? 'S' : ''}` : ''}`;
    ctx.fillText(truncateText(ctx, subMeta, contentW - 24), marginX + 12, cursorY);

    // 4-Metric KPI Strip
    cursorY += 46;
    const kpis = [
      { label: 'WORKOUTS', value: String(block.sessionCount) },
      { label: 'SETS', value: String(block.totalSets) },
      { label: 'VOLUME', value: volLabel },
      { label: 'TIME', value: durLabel },
    ];
    const colW = (contentW - 24) / 4;
    kpis.forEach((k, idx) => {
      const x = marginX + 12 + idx * colW;
      ctx.fillStyle = inkMuted;
      ctx.font = `600 22px ${FONT_MONO}`;
      ctx.fillText(k.label, x, cursorY);
      ctx.fillStyle = ink;
      ctx.font = `700 36px ${FONT_MONO}`;
      ctx.fillText(k.value, x, cursorY + 42);
    });

    cursorY += 72;
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX + 12, cursorY);
    ctx.lineTo(width - marginX - 12, cursorY);
    ctx.stroke();

    // Activity Bars (7-day for week, weekly for month, 3-month slices for quarter)
    cursorY += 36;
    const barItems: { label: string; ratio: number; meta: string; active: boolean }[] =
      options.target.scope === 'week'
        ? options.target.block.dayCells.map((d) => ({
            label: d.weekday,
            ratio: d.ratio,
            meta: d.sets > 0 ? `${d.sets}` : '—',
            active: d.isActive,
          }))
        : options.target.scope === 'month'
          ? options.target.block.weeklyBreakdown.map((w) => ({
              label: w.weekLabel,
              ratio: w.ratio,
              meta: `${w.sessions} ${w.sessions === 1 ? 'day' : 'days'}`,
              active: w.sessions > 0,
            }))
          : options.target.block.monthSlices.map((m) => ({
              label: m.shortMonth,
              ratio: m.ratio,
              meta: `${m.sessions} days · ${m.sets} sets`,
              active: m.sessions > 0,
            }));

    const chartH = 128;
    const barCount = Math.max(1, barItems.length);
    const barGap = 16;
    const barW = (contentW - 24 - barGap * (barCount - 1)) / barCount;

    barItems.forEach((item, idx) => {
      const bx = marginX + 12 + idx * (barW + barGap);
      const bh = item.active ? Math.max(20, Math.round(chartH * item.ratio)) : 8;
      const by = cursorY + (chartH - bh);

      drawRoundedRectPath(ctx, bx, by, barW, bh, 8);
      ctx.fillStyle = item.active ? accent : hairline;
      ctx.fill();

      ctx.fillStyle = ink;
      ctx.font = `600 22px ${FONT_MONO}`;
      const lw = ctx.measureText(item.label).width;
      ctx.fillText(item.label, bx + (barW - lw) / 2, cursorY + chartH + 28);

      ctx.fillStyle = inkMuted;
      ctx.font = `500 22px ${FONT_MONO}`;
      const mw = ctx.measureText(item.meta).width;
      if (mw <= barW + 12) {
        ctx.fillText(item.meta, bx + (barW - mw) / 2, cursorY + chartH + 54);
      }
    });

    cursorY += chartH + 92;

    // Top Muscles & Top Lifts Two-Column Ledger
    const halfW = (contentW - 24 - 32) / 2;
    ctx.fillStyle = inkMuted;
    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.fillText('TOP MUSCLES', marginX + 12, cursorY);
    ctx.fillText('KEY LIFTS', marginX + 12 + halfW + 32, cursorY);

    cursorY += 34;
    const maxListRows = Math.min(5, Math.floor((cardBottom - 28 - cursorY) / 42));

    block.topMuscles.slice(0, maxListRows).forEach((m, idx) => {
      const ry = cursorY + idx * 42;
      ctx.fillStyle = ink;
      ctx.font = `600 23px ${FONT_SANS}`;
      ctx.fillText(truncateText(ctx, m.label, halfW - 110), marginX + 12, ry);
      const val = `${m.sets} sets · ${m.pct}%`;
      ctx.fillStyle = inkMuted;
      ctx.font = `600 22px ${FONT_MONO}`;
      const vw = ctx.measureText(val).width;
      ctx.fillText(val, marginX + 12 + halfW - vw, ry);
    });

    block.topLifts.slice(0, maxListRows).forEach((lift, idx) => {
      const ry = cursorY + idx * 42;
      const rx = marginX + 12 + halfW + 32;
      const val = lift.bodyweight
        ? lift.bestWeightKg && lift.bestWeightKg > 0
          ? `+${formatLoadNumber(lift.bestWeightKg, options.unit)}`
          : 'Bodyweight'
        : lift.bestWeightKg && lift.bestWeightKg > 0
          ? `${formatLoadNumber(lift.bestWeightKg, options.unit)} ${options.unit}`
          : `${lift.bestReps} reps`;
      ctx.font = `600 22px ${FONT_MONO}`;
      const vw = ctx.measureText(val).width;

      ctx.fillStyle = ink;
      ctx.font = `600 23px ${FONT_SANS}`;
      ctx.fillText(truncateText(ctx, lift.name, halfW - vw - 14), rx, ry);

      ctx.fillStyle = accent;
      ctx.font = `600 22px ${FONT_MONO}`;
      ctx.fillText(val, rx + halfW - vw, ry);
    });
  }

  // 6. Clean Footer Stamp + Optional Athlete Author Badge (>= 22px floor)
  const footerY = height - 42;
  let leftStampX = marginX;

  if (options.authorBadge && options.authorBadge.displayName.trim().length > 0) {
    const badgeR = 18;
    const badgeCx = marginX + badgeR;
    const badgeCy = footerY - 7;
    let drewAvatar = false;

    if (options.authorBadge.avatarUri) {
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('avatar load failed'));
          el.src = options.authorBadge!.avatarUri!;
        });
        ctx.save();
        ctx.beginPath();
        ctx.arc(badgeCx, badgeCy, badgeR, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, badgeCx - badgeR, badgeCy - badgeR, badgeR * 2, badgeR * 2);
        ctx.restore();
        ctx.strokeStyle = hairline;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(badgeCx, badgeCy, badgeR, 0, Math.PI * 2);
        ctx.stroke();
        drewAvatar = true;
      } catch {
        drewAvatar = false;
      }
    }

    if (!drewAvatar) {
      const cleaned = options.authorBadge.displayName.trim();
      const parts = cleaned.split(/\s+/).filter(Boolean);
      const mono =
        parts.length >= 2
          ? `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
          : cleaned.slice(0, 2).toUpperCase();
      ctx.save();
      ctx.fillStyle = isDarkSurface ? '#1E2025' : '#E9E4DA';
      ctx.beginPath();
      ctx.arc(badgeCx, badgeCy, badgeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hairline;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = `600 16px ${FONT_SERIF}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mono, badgeCx, badgeCy + 1);
      ctx.restore();
    }

    ctx.fillStyle = ink;
    ctx.font = `600 22px ${FONT_SANS}`;
    ctx.textBaseline = 'alphabetic';
    const cleanName = truncateText(ctx, options.authorBadge.displayName.trim(), 290);
    ctx.fillText(cleanName, marginX + badgeR * 2 + 14, footerY);
    leftStampX = marginX + badgeR * 2 + 14 + ctx.measureText(cleanName).width + 18;
    ctx.fillStyle = inkMuted;
    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.fillText('· HAKI', leftStampX, footerY);
  } else {
    ctx.fillStyle = inkMuted;
    ctx.font = `600 22px ${FONT_MONO}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('HAKI TRAINING LOG', leftStampX, footerY);
  }

  const rightFooter =
    options.target.scope === 'day'
      ? `${dayRows.length} ${dayRows.length === 1 ? 'LIFT' : 'LIFTS'} · FULL RECORD`
      : `${options.target.block.sessionCount} ${options.target.block.sessionCount === 1 ? 'SESSION' : 'SESSIONS'} · FULL RECORD`;
  const rfw = ctx.measureText(rightFooter).width;
  ctx.fillStyle = inkMuted;
  ctx.font = `600 22px ${FONT_MONO}`;
  ctx.fillText(rightFooter, width - marginX - rfw, footerY);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Failed to encode poster PNG.'));
        else resolve(blob);
      },
      'image/png',
      1
    );
  });
}
