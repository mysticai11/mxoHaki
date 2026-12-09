import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Download, ImageOff, RefreshCw } from 'lucide-react';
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
import { buildZeroLossWorkoutRows } from '../../domain/selectors/historyHierarchy';
import type { ExerciseDefinition, WeightUnit } from '../../domain/types';
import { triggerWebFileBlobDownload } from '../../native/exportResult';
import { usePreferencesStore } from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import { getInitialsMonogram } from '../utils/avatarImage';
import {
  haptic,
  PhysicsSheet,
  ScrubbableRail,
  TactilePress,
} from '../motion';
import {
  renderPosterToPngBlob,
  type PosterCanvasAspect,
  type PosterExportTarget,
  type PosterFocalAnchor,
  type PosterPhotoFraming,
  type PosterScrimStrength,
} from '../posters/posterCanvasRenderer';

interface PosterStudioSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly target: PosterExportTarget | null;
  readonly unit: WeightUnit;
  readonly customExercises: readonly ExerciseDefinition[];
}

const ASPECT_OPTIONS: readonly { readonly id: PosterCanvasAspect; readonly label: string }[] = [
  { id: '4:5', label: '4:5 Post' },
  { id: '9:16', label: '9:16 Story' },
];

const FRAMING_OPTIONS: readonly { readonly id: PosterPhotoFraming; readonly label: string }[] = [
  { id: 'full', label: 'Full Bleed' },
  { id: 'framed', label: 'Framed' },
];

const FOCAL_OPTIONS: readonly { readonly id: PosterFocalAnchor; readonly label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'center', label: 'Center' },
  { id: 'bottom', label: 'Bottom' },
];

const SCRIM_OPTIONS: readonly { readonly id: PosterScrimStrength; readonly label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'deep', label: 'Deep' },
];

export function PosterStudioSheet({
  open,
  onClose,
  target,
  unit,
  customExercises,
}: PosterStudioSheetProps) {
  const { palette, mode } = useTheme();
  const profileDisplayName = usePreferencesStore((s) => s.profileDisplayName);
  const profileAvatarUri = usePreferencesStore((s) => s.profileAvatarUri);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [aspect, setAspect] = useState<PosterCanvasAspect>('4:5');
  const [framing, setFraming] = useState<PosterPhotoFraming>('full');
  const [focal, setFocal] = useState<PosterFocalAnchor>('center');
  const [scrim, setScrim] = useState<PosterScrimStrength>('balanced');
  const [showAuthorBadge, setShowAuthorBadge] = useState<boolean>(() =>
    Boolean(profileAvatarUri || (profileDisplayName && profileDisplayName !== 'Athlete'))
  );
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const exportSuccessTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exportSuccessTimerRef.current !== null) {
        window.clearTimeout(exportSuccessTimerRef.current);
      }
    };
  }, []);

  // Manage preview ObjectURL cleanly — zero memory leaks
  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [photoFile]);

  useEffect(() => {
    if (!open) {
      setExportError(null);
      setExportSuccess(false);
    }
  }, [open]);

  const dayRows = useMemo(() => {
    if (!target || target.scope !== 'day') return [];
    return buildZeroLossWorkoutRows(target.workout, unit);
  }, [target, unit]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      haptic.medium();
      setExportError('Please select a valid photo file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      haptic.medium();
      setExportError('Photo is too large (over 30 MB). Please pick a smaller photo.');
      return;
    }
    setExportError(null);
    haptic.light();
    setPhotoFile(file);
  };

  const handleExportPng = async () => {
    if (!target || exporting) return;
    setExporting(true);
    setExportError(null);
    setExportSuccess(false);
    try {
      const blob = await renderPosterToPngBlob({
        target,
        unit,
        theme: mode,
        aspect,
        framing,
        focal,
        scrim,
        photoFile,
        customExercises,
        authorBadge: showAuthorBadge
          ? { displayName: profileDisplayName, avatarUri: profileAvatarUri }
          : null,
      });

      const slug =
        target.scope === 'day'
          ? `haki-session-${target.workout.dateKey}`
          : target.scope === 'week'
            ? `haki-week-${target.block.weekStartKey}`
            : target.scope === 'month'
              ? `haki-month-${target.block.monthPrefix}`
              : `haki-quarter-${target.block.id}`;

      triggerWebFileBlobDownload(`${slug}-${aspect.replace(':', 'x')}.png`, blob);
      haptic.success();
      setExportSuccess(true);
      if (exportSuccessTimerRef.current !== null) {
        window.clearTimeout(exportSuccessTimerRef.current);
      }
      exportSuccessTimerRef.current = window.setTimeout(() => {
        setExportSuccess(false);
        exportSuccessTimerRef.current = null;
      }, 2200);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not render poster PNG.');
    } finally {
      setExporting(false);
    }
  };

  if (!target) return null;

  const hasPhoto = Boolean(photoPreviewUrl);
  const isDarkPoster = hasPhoto ? true : mode === 'dark';
  const posterBg = isDarkPoster ? '#0E0F11' : '#F4F1EA';
  const posterCard = hasPhoto
    ? 'rgba(14, 15, 17, 0.74)'
    : isDarkPoster
      ? '#16171B'
      : '#FAF8F4';
  const posterInk = isDarkPoster ? '#F4F4F0' : '#151413';
  const posterMuted = isDarkPoster ? 'rgba(244, 244, 240, 0.68)' : '#6E6B65';
  const posterLine = isDarkPoster
    ? 'rgba(244, 244, 240, 0.14)'
    : 'rgba(21, 20, 19, 0.12)';
  const posterAccent = isDarkPoster ? '#69A883' : '#2D6A4F';

  const objectPositionClass =
    focal === 'top' ? 'object-top' : focal === 'bottom' ? 'object-bottom' : 'object-center';

  const sheetTitle =
    target.scope === 'day'
      ? 'Share Session Card'
      : target.scope === 'week'
        ? 'Share Weekly Recap'
        : target.scope === 'month'
          ? 'Share Monthly Report'
          : 'Share 3-Month Block';

  const sheetSubtitle =
    target.scope === 'day'
      ? `1080px PNG · ${dayRows.length} ${dayRows.length === 1 ? 'exercise' : 'exercises'}`
      : `1080px PNG · ${target.block.sessionCount} ${target.block.sessionCount === 1 ? 'session' : 'sessions'}`;

  return (
    <PhysicsSheet
      open={open}
      onClose={onClose}
      title={sheetTitle}
      subtitle={sheetSubtitle}
    >
      <div className="space-y-3.5 pb-3">
        {/* Aspect Ratio Switcher */}
        <ScrubbableRail
          ariaLabel="Poster aspect ratio"
          size="sm"
          outerRadius={12}
          padding={3}
          options={ASPECT_OPTIONS}
          value={aspect}
          onChange={setAspect}
        />

        {/* Mirror Selfie Photo Upload & Controls */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoChange}
          className="hidden"
        />

        <div className="flex items-center gap-2">
          <TactilePress
            hapticFeedback="tick"
            onPress={() => fileInputRef.current?.click()}
            className="flex-1 h-[44px] rounded-[13px] border text-[13px] font-semibold flex items-center justify-center gap-2"
            style={{
              backgroundColor: palette.surfaceElevated,
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
            }}
          >
            {hasPhoto ? <RefreshCw className="w-3.5 h-3.5" /> : <Camera className="w-4 h-4" />}
            <span>{hasPhoto ? 'Replace Mirror Selfie' : 'Add Mirror Selfie'}</span>
          </TactilePress>

          {hasPhoto && (
            <TactilePress
              hapticFeedback="tick"
              onPress={() => setPhotoFile(null)}
              aria-label="Remove selfie photo"
              className="h-[44px] px-3.5 rounded-[13px] border text-[12.5px] font-medium flex items-center gap-1.5"
              style={{
                backgroundColor: 'transparent',
                borderColor: palette.hairline,
                color: palette.inkSecondary,
              }}
            >
              <ImageOff className="w-3.5 h-3.5" />
              <span>Remove</span>
            </TactilePress>
          )}
        </div>

        {/* Toggleable Subtle Profile Author Badge */}
        <div
          className="rounded-[13px] border px-3 py-2 flex items-center justify-between gap-2.5"
          style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-7 h-7 rounded-full border shrink-0 overflow-hidden flex items-center justify-center"
              style={{
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.hairlineStrong,
              }}
            >
              {profileAvatarUri ? (
                <img
                  src={profileAvatarUri}
                  alt={profileDisplayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span
                  className="font-display text-[11px] font-medium"
                  style={{ color: palette.inkPrimary }}
                >
                  {getInitialsMonogram(profileDisplayName)}
                </span>
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-medium leading-snug" style={{ color: palette.inkPrimary }}>
                Author Badge · {profileDisplayName}
              </div>
              <div className="text-[10.5px]" style={{ color: palette.inkTertiary }}>
                Show avatar &amp; name stamp on exported poster
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showAuthorBadge}
            aria-label="Toggle author badge on exported poster"
            onClick={() => {
              haptic.tick();
              setShowAuthorBadge((v) => !v);
            }}
            className="w-[46px] h-[28px] rounded-full p-[3px] transition-colors flex items-center shrink-0 cursor-pointer border"
            style={{
              backgroundColor: showAuthorBadge ? palette.sage : palette.surface,
              borderColor: showAuthorBadge ? palette.sage : palette.hairlineStrong,
              justifyContent: showAuthorBadge ? 'flex-end' : 'flex-start',
            }}
          >
            <span
              className="w-[20px] h-[20px] rounded-full block shadow-sm transition-transform"
              style={{
                backgroundColor: showAuthorBadge ? '#FFFFFF' : palette.inkSecondary,
              }}
            />
          </button>
        </div>

        {/* Photo Framing / Focal / Contrast Controls (visible when selfie is loaded) */}
        {hasPhoto && (
          <div
            className="rounded-[15px] border p-3 space-y-2.5"
            style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: palette.inkTertiary }}>
                  Photo Style
                </p>
                <ScrubbableRail
                  ariaLabel="Photo framing style"
                  size="sm"
                  outerRadius={10}
                  padding={2}
                  options={FRAMING_OPTIONS}
                  value={framing}
                  onChange={setFraming}
                />
              </div>
              <div>
                <p className="text-[11px] font-medium mb-1" style={{ color: palette.inkTertiary }}>
                  Scrim Contrast
                </p>
                <ScrubbableRail
                  ariaLabel="Overlay contrast"
                  size="sm"
                  outerRadius={10}
                  padding={2}
                  options={SCRIM_OPTIONS}
                  value={scrim}
                  onChange={setScrim}
                />
              </div>
            </div>
            <div>
              <p className="text-[11px] font-medium mb-1" style={{ color: palette.inkTertiary }}>
                Selfie Focal Anchor
              </p>
              <ScrubbableRail
                ariaLabel="Photo focal anchor"
                size="sm"
                outerRadius={10}
                padding={2}
                options={FOCAL_OPTIONS}
                value={focal}
                onChange={setFocal}
              />
            </div>
          </div>
        )}

        {/* Live Zero-Data-Loss Preview Stage */}
        <div
          className="relative w-full overflow-hidden rounded-[20px] border mx-auto flex flex-col p-4"
          style={{
            aspectRatio: aspect === '9:16' ? '9 / 16' : '4 / 5',
            maxHeight: aspect === '9:16' ? '520px' : '450px',
            backgroundColor: posterBg,
            borderColor: palette.hairlineStrong,
          }}
        >
          {/* Optional Mirror Selfie Layer */}
          {photoPreviewUrl && framing === 'full' && (
            <>
              <img
                src={photoPreviewUrl}
                alt="Mirror selfie background"
                className={`absolute inset-0 w-full h-full object-cover ${objectPositionClass}`}
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-20"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(10,11,13,0.75) 0%, rgba(10,11,13,0) 100%)',
                }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[78%]"
                style={{
                  background:
                    scrim === 'deep'
                      ? 'linear-gradient(180deg, rgba(10,11,13,0) 0%, rgba(10,11,13,0.82) 32%, rgba(10,11,13,0.96) 100%)'
                      : 'linear-gradient(180deg, rgba(10,11,13,0) 0%, rgba(10,11,13,0.65) 34%, rgba(10,11,13,0.90) 100%)',
                }}
              />
            </>
          )}

          {/* Header Bar */}
          <div className="relative z-10 flex items-center justify-between gap-2 shrink-0">
            <span
              className="font-display text-[14px] font-semibold tracking-wider"
              style={{ color: posterInk }}
            >
              HAKI
            </span>
            <span
              className="font-mono-num text-[9.5px] font-semibold uppercase tracking-wider truncate"
              style={{ color: posterMuted }}
            >
              {target.scope === 'day'
                ? `SESSION · ${formatDateShort(target.workout.dateKey)}`
                : target.scope === 'week'
                  ? `WEEK · ${target.block.rangeLabel}`
                  : target.scope === 'month'
                    ? `MONTH · ${target.block.monthLabel}`
                    : `3 MONTHS · ${target.block.rangeLabel}`}
            </span>
          </div>

          {/* Framed Selfie Window — balanced portrait ratio (never squashed into a sliver) */}
          {photoPreviewUrl && framing === 'framed' && (
            <div
              className={`relative z-10 my-2.5 w-full rounded-[12px] overflow-hidden border border-white/15 shrink-0 ${
                aspect === '9:16' ? 'aspect-square max-h-[240px]' : 'aspect-[4/3] max-h-[200px]'
              }`}
            >
              <img
                src={photoPreviewUrl}
                alt="Framed mirror selfie"
                className={`w-full h-full object-cover ${objectPositionClass}`}
              />
            </div>
          )}

          {/* Telemetry Plate (Zero Data Loss — fills non-photo card cleanly without empty top gap) */}
          <div
            className={`relative z-10 rounded-[14px] border p-3.5 space-y-2.5 ${
              !hasPhoto
                ? 'flex-1 mt-3 mb-1 flex flex-col justify-between'
                : framing === 'framed'
                  ? 'mt-auto'
                  : 'mt-auto'
            }`}
            style={{
              backgroundColor: posterCard,
              borderColor: posterLine,
            }}
          >
            {target.scope === 'day' ? (
              (() => {
                const w = target.workout;
                const vol = formatTonnage(computeWorkoutVolumeKg(w), unit, {
                  compactTonnes: true,
                }).compact;
                const sets = getWorkingSetsCount(w);
                const muscles = getTopMuscles(w, 3, customExercises).map(formatMuscleLabel);
                const twoCol = dayRows.length >= 8;
                const visiblePreviewRows = dayRows.slice(0, 16);
                const overflowCount = Math.max(0, dayRows.length - visiblePreviewRows.length);

                return (
                  <>
                    <div>
                      <div
                        className="font-display text-[17px] leading-tight truncate"
                        style={{ color: posterInk }}
                      >
                        {w.name}
                      </div>
                      {muscles.length > 0 && (
                        <div
                          className="font-mono-num text-[9px] uppercase mt-0.5 truncate"
                          style={{ color: posterMuted }}
                        >
                          {muscles.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div
                      className="grid grid-cols-3 gap-2 py-1.5 border-y"
                      style={{ borderColor: posterLine }}
                    >
                      <div>
                        <div className="font-mono-num text-[8px]" style={{ color: posterMuted }}>
                          SETS
                        </div>
                        <div
                          className="font-mono-num text-[13px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {sets}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[8px]" style={{ color: posterMuted }}>
                          VOLUME
                        </div>
                        <div
                          className="font-mono-num text-[13px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {vol}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[8px]" style={{ color: posterMuted }}>
                          TIME
                        </div>
                        <div
                          className="font-mono-num text-[13px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {formatDuration(w.durationMinutes)}
                        </div>
                      </div>
                    </div>

                    {/* Adaptive 1-Col (1-7) / 2-Col (8-16) / +N Overflow Preview */}
                    <div
                      className={
                        twoCol ? 'grid grid-cols-2 gap-x-2.5 gap-y-1' : 'space-y-1'
                      }
                    >
                      {visiblePreviewRows.map((row) => (
                        <div
                          key={row.id}
                          className="flex items-center justify-between gap-1.5 text-[9.5px]"
                        >
                          <span className="truncate font-medium" style={{ color: posterInk }}>
                            {row.name}
                          </span>
                          <span
                            className="font-mono-num shrink-0"
                            style={{ color: row.hasPR ? posterAccent : posterMuted }}
                          >
                            {twoCol ? `${row.workingSetsCount} sets` : row.setsRepsSummary}
                          </span>
                        </div>
                      ))}
                    </div>
                    {overflowCount > 0 && (
                      <div className="font-mono-num text-[8.5px]" style={{ color: posterMuted }}>
                        +{overflowCount} more {overflowCount === 1 ? 'exercise' : 'exercises'}
                      </div>
                    )}
                  </>
                );
              })()
            ) : (
              (() => {
                const block = target.block;
                const vol = formatTonnage(block.totalVolumeKg, unit, {
                  compactTonnes: true,
                }).compact;
                const title =
                  target.scope === 'week'
                    ? target.block.rangeLabel
                    : target.scope === 'month'
                      ? target.block.monthLabel
                      : `${target.block.title} · ${target.block.rangeLabel}`;

                return (
                  <>
                    <div>
                      <div
                        className="font-display text-[17px] leading-tight truncate"
                        style={{ color: posterInk }}
                      >
                        {title}
                      </div>
                      <div
                        className="font-mono-num text-[9px] uppercase mt-0.5"
                        style={{
                          color: block.delta.direction === 'up' ? posterAccent : posterMuted,
                        }}
                      >
                        {block.delta.label} · {block.activeDays} active days
                        {block.totalPRs > 0 ? ` · ${block.totalPRs} personal ${block.totalPRs === 1 ? 'best' : 'bests'}` : ''}
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-4 gap-1.5 py-1.5 border-y"
                      style={{ borderColor: posterLine }}
                    >
                      <div>
                        <div className="font-mono-num text-[7.5px]" style={{ color: posterMuted }}>
                          SESSIONS
                        </div>
                        <div
                          className="font-mono-num text-[12px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {block.sessionCount}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[7.5px]" style={{ color: posterMuted }}>
                          SETS
                        </div>
                        <div
                          className="font-mono-num text-[12px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {block.totalSets}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[7.5px]" style={{ color: posterMuted }}>
                          VOLUME
                        </div>
                        <div
                          className="font-mono-num text-[12px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {vol}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono-num text-[7.5px]" style={{ color: posterMuted }}>
                          TIME
                        </div>
                        <div
                          className="font-mono-num text-[12px] font-bold"
                          style={{ color: posterInk }}
                        >
                          {formatDuration(block.totalDurationMinutes)}
                        </div>
                      </div>
                    </div>

                    {/* Top Muscles & Key Lifts */}
                    <div className="grid grid-cols-2 gap-2.5 text-[9.5px]">
                      <div className="space-y-0.5">
                        <div
                          className="font-mono-num text-[8px] uppercase"
                          style={{ color: posterMuted }}
                        >
                          Top Muscles
                        </div>
                        {block.topMuscles.slice(0, 4).map((m) => (
                          <div key={m.id} className="flex justify-between gap-1">
                            <span className="truncate" style={{ color: posterInk }}>
                              {m.label}
                            </span>
                            <span className="font-mono-num shrink-0" style={{ color: posterMuted }}>
                              {m.pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-0.5">
                        <div
                          className="font-mono-num text-[8px] uppercase"
                          style={{ color: posterMuted }}
                        >
                          Key Lifts
                        </div>
                        {block.topLifts.slice(0, 4).map((l) => (
                          <div key={l.name} className="flex justify-between gap-1">
                            <span className="truncate" style={{ color: posterInk }}>
                              {l.name}
                            </span>
                            <span
                              className="font-mono-num shrink-0"
                              style={{ color: posterAccent }}
                            >
                                {l.bestWeightKg && l.bestWeightKg > 0
                                  ? `${formatLoadNumber(l.bestWeightKg, unit)} ${unit}`
                                  : 'Bodyweight'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()
            )}
          </div>

          {/* Preview Footer Stamp / Optional Author Badge */}
          <div className="relative z-10 flex items-center justify-between gap-2 pt-2">
            {showAuthorBadge ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-4 h-4 rounded-full border shrink-0 overflow-hidden flex items-center justify-center"
                  style={{
                    backgroundColor: isDarkPoster ? '#1E2025' : '#E9E4DA',
                    borderColor: posterLine,
                  }}
                >
                  {profileAvatarUri ? (
                    <img
                      src={profileAvatarUri}
                      alt={profileDisplayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span
                      className="font-display text-[7px] font-semibold leading-none"
                      style={{ color: posterInk }}
                    >
                      {getInitialsMonogram(profileDisplayName)}
                    </span>
                  )}
                </span>
                <span
                  className="text-[9px] font-semibold truncate"
                  style={{ color: posterInk }}
                >
                  {profileDisplayName}
                </span>
                <span className="font-mono-num text-[8px] shrink-0" style={{ color: posterMuted }}>
                  · HAKI
                </span>
              </div>
            ) : (
              <span className="font-mono-num text-[8px]" style={{ color: posterMuted }}>
                HAKI TRAINING LOG
              </span>
            )}
            <span className="font-mono-num text-[8px] shrink-0" style={{ color: posterMuted }}>
              FULL RECORD
            </span>
          </div>
        </div>

        {exportError && (
          <p className="text-[12px] text-center" style={{ color: palette.danger }}>
            {exportError}
          </p>
        )}

        {/* Primary Export PNG CTA */}
        <TactilePress
          surfaceVariant="keycap"
          showSpecularRim
          switchAudio
          sakugaCommit
          disabled={exporting}
          hapticFeedback="light"
          onPress={() => void handleExportPng()}
          className="w-full h-[54px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2 shadow-lg"
          style={{
            backgroundColor: exportSuccess ? palette.sage : palette.ctaFill,
            color: exportSuccess ? palette.ground : palette.ctaInk,
          }}
        >
          {exportSuccess ? (
            <>
              <Check className="w-4 h-4" strokeWidth={2.6} />
              <span>Saved 1080px PNG</span>
            </>
          ) : (
            <>
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Rendering 1080px PNG…' : 'Download 1080px PNG'}</span>
            </>
          )}
        </TactilePress>
      </div>
    </PhysicsSheet>
  );
}
