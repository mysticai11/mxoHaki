/**
 * HAKI Phase 7 Round 3 — 4-Tier EXIF Mirror Selfie Poster Studio
 *
 * Guarantees:
 * - Supports Day, Week, Month, and 3-Month workout posters with EXIF bottom telemetry strip
 *   (`HAKI // 54M · 14,200 KG · 2 PRS · YYYY.MM.DD`).
 * - Independent Dark Carbon / Daylight Paper card theme; locks `CARD LOOK` with calm helper copy
 *   whenever Full-Bleed photography is active (since Full-Bleed applies an automatic dark scrim).
 * - Transient mirror selfies stored in `Paths.cache/haki-poster-cache/` with guaranteed cleanup
 *   on photo replacement, removal, or sheet unmount (ENG-007).
 * - Inline `Open Settings` CTA (`Linking.openSettings()`) when photo library permission is denied (UX-025).
 * - Live poster canvas wrapped in `<WidgetErrorBoundary>`, capture gated on `onLayout` (`w > 0 && h > 0`)
 *   + `mountedRef` guard (ENG-012), `maxFontSizeMultiplier={1.15}` on poster text, and `46%` framed height on `4:5`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import {
  Canvas as SkiaCanvas,
  Image as SkiaImage,
  ImageFormat,
  makeImageFromView,
  useImage as useSkiaImage,
} from '@shopify/react-native-skia';
import {
  Camera,
  Check,
  Download,
  Image as ImageIcon,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  Trophy,
  User,
} from 'lucide-react-native';
import {
  computeWorkoutVolumeKg,
  formatDateShort,
  formatDuration,
  isWorkingSet,
} from '../../domain';
import { buildZeroLossWorkoutRows } from '../../domain/selectors/historyHierarchy';
import {
  MachinedCard,
  RecessedWell,
  TactileButton,
  WidgetErrorBoundary,
} from '../../kit';
import {
  deleteCacheMediaFile,
  pickMirrorSelfieImage,
  saveImageToGallery,
  shareImageFile,
  writeFreshPosterPng,
} from '../../native/files';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  formatExerciseCountLabel,
  formatInlineLoadNoBreak,
  formatInlineTonnageNoBreak,
  formatSessionCountLabel,
  type PosterAspect,
  type PosterCardTheme,
  type PosterExportTarget,
  type PosterFocalAnchor,
  type PosterPhotoFraming,
  type PosterScrimStrength,
} from '../shared/phase6Helpers';

export interface PosterStudioScreenProps {
  readonly target: PosterExportTarget;
  readonly onClose: () => void;
}

interface PosterPalette {
  readonly bg: string;
  readonly surface: string;
  readonly hairline: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly copper: string;
}

const POSTER_FONT_CAP = 1.15;

function getPosterPalette(cardTheme: PosterCardTheme, hasFullPhoto: boolean): PosterPalette {
  if (hasFullPhoto || cardTheme === 'dark') {
    return {
      bg: '#121315',
      surface: hasFullPhoto ? 'rgba(18, 19, 21, 0.72)' : '#1B1C20',
      hairline: hasFullPhoto ? 'rgba(245, 244, 240, 0.16)' : 'rgba(245, 244, 240, 0.10)',
      textPrimary: '#F5F4F0',
      textSecondary: '#C8C5BC',
      textMuted: '#98948A',
      accent: '#7D9E7A',
      copper: '#E09768',
    };
  }
  return {
    bg: '#F4F1EA',
    surface: '#FFFFFF',
    hairline: 'rgba(26, 26, 24, 0.10)',
    textPrimary: '#1A1A18',
    textSecondary: '#4E4B45',
    textMuted: '#69645B',
    accent: '#4F6B4E',
    copper: '#9E5629',
  };
}

export function getTargetSlug(target: PosterExportTarget): string {
  switch (target.scope) {
    case 'day':
      return `haki-session-${target.workout.id}-${target.workout.dateKey}`;
    case 'week':
      return `haki-week-${target.block.weekStartKey}`;
    case 'month':
      return `haki-month-${target.block.monthPrefix}`;
    case 'quarter':
      return `haki-quarter-${target.block.id}`;
  }
}

export function getPosterTargetKey(target: PosterExportTarget): string {
  switch (target.scope) {
    case 'day':
      return `day:${target.workout.id}:${target.workout.dateKey}`;
    case 'week':
      return `week:${target.block.weekStartKey}:${target.block.sessionCount}`;
    case 'month':
      return `month:${target.block.monthPrefix}:${target.block.sessionCount}`;
    case 'quarter':
      return `quarter:${target.block.id}:${target.block.sessionCount}`;
  }
}

function formatExifDate(dateKey: string): string {
  return dateKey.replace(/-/g, '.');
}

export function PosterStudioScreen({
  target,
}: PosterStudioScreenProps): React.ReactElement {
  const { palette, isDark } = useTheme();
  const profile = useActiveSessionStore((s) => s.profile);
  const displayName = usePreferencesStore((s) => s.profileDisplayName);
  const avatarUri = usePreferencesStore((s) => s.profileAvatarUri);
  const unit = profile?.unit ?? 'kg';

  const [aspect, setAspect] = useState<PosterAspect>('4:5');
  const [cardTheme, setCardTheme] = useState<PosterCardTheme>(isDark ? 'dark' : 'light');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [framing, setFraming] = useState<PosterPhotoFraming>('full');
  const [focal, setFocal] = useState<PosterFocalAnchor>('center');
  const [scrim, setScrim] = useState<PosterScrimStrength>('balanced');
  const [showAuthor, setShowAuthor] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<'save' | 'share' | null>(null);
  const [posterSize, setPosterSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [framedBoxSize, setFramedBoxSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [notice, setNotice] = useState<{
    readonly tone: 'ok' | 'err';
    readonly text: string;
    readonly permissionDenied?: boolean;
  } | null>(null);

  const skiaPhoto = useSkiaImage(photoUri);
  const posterLayoutReady = posterSize.width > 0 && posterSize.height > 0;
  const photoDecodeReady = !photoUri || skiaPhoto !== null;
  const exporting = busyAction !== null;

  const scrollRef = useRef<ScrollView | null>(null);
  const posterRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const photoUriRef = useRef<string | null>(null);

  const targetKey = getPosterTargetKey(target);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [targetKey]);

  useEffect(() => {
    photoUriRef.current = photoUri;
  }, [photoUri]);

  // ENG-007 + ENG-012: cleanup transient cached selfie & mark unmounted
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (photoUriRef.current) {
        deleteCacheMediaFile(photoUriRef.current);
      }
    };
  }, []);

  const hasFullPhoto = Boolean(photoUri && framing === 'full');
  const cardColors = useMemo(
    () => getPosterPalette(cardTheme, hasFullPhoto),
    [cardTheme, hasFullPhoto]
  );

  const authorLabel = useMemo(() => {
    const trimmed = displayName.trim();
    if (trimmed.length > 0) return trimmed;
    const profName = profile?.name?.trim() ?? '';
    return profName.length > 0 ? profName : 'Athlete';
  }, [displayName, profile?.name]);

  const handlePosterLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setPosterSize({ width, height });
    }
  }, []);

  const handleFramedBoxLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setFramedBoxSize({ width, height });
    }
  }, []);

  const handlePickPhoto = useCallback(async () => {
    setNotice(null);
    const res = await pickMirrorSelfieImage();
    if (!mountedRef.current) {
      if (res.status === 'picked' && res.uri) {
        deleteCacheMediaFile(res.uri);
      }
      return;
    }
    if (res.status === 'picked' && res.uri) {
      if (photoUri && photoUri !== res.uri) {
        deleteCacheMediaFile(photoUri);
      }
      setPhotoUri(res.uri);
      tactile.setLatch(0.55, false);
    } else if (res.status === 'permission_denied') {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: res.message ?? 'Photo library permission is required to add a progress photo.',
        permissionDenied: true,
      });
    } else if (res.status === 'failed') {
      tactile.validationReject();
      setNotice({ tone: 'err', text: res.message ?? 'Could not open photo library.' });
    }
  }, [photoUri]);

  const handleRemovePhoto = useCallback(() => {
    if (photoUri) {
      deleteCacheMediaFile(photoUri);
    }
    setPhotoUri(null);
    setNotice(null);
    tactile.hydraulicRelease();
  }, [photoUri]);

  const captureFreshPosterUri = useCallback(async (): Promise<string | null> => {
    if (!posterRef.current || !posterLayoutReady) {
      tactile.validationReject();
      setNotice({ tone: 'err', text: 'Poster canvas is still rendering. Please try again.' });
      return null;
    }
    if (!photoDecodeReady) {
      tactile.validationReject();
      setNotice({ tone: 'err', text: 'Photo is finishing decode. Try again in a moment.' });
      return null;
    }
    let snapshot: Awaited<ReturnType<typeof makeImageFromView>> = null;
    try {
      // Yield 2 animation frames so Android Skia surface & layout settle cleanly before snapshot
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      if (!mountedRef.current || !posterRef.current) return null;

      snapshot = await makeImageFromView(
        posterRef as unknown as Parameters<typeof makeImageFromView>[0]
      );
      if (!mountedRef.current) return null;
      if (!snapshot) {
        tactile.validationReject();
        setNotice({ tone: 'err', text: 'Could not capture poster snapshot on this device.' });
        return null;
      }
      const pngBytes = snapshot.encodeToBytes(ImageFormat.PNG, 100);
      return writeFreshPosterPng(getTargetSlug(target), pngBytes);
    } finally {
      if (snapshot) {
        try {
          snapshot.dispose();
        } catch {
          // Ignore double-dispose
        }
      }
    }
  }, [photoDecodeReady, posterLayoutReady, target]);

  const handleSaveToGallery = useCallback(async () => {
    if (busyAction !== null) return;
    setBusyAction('save');
    setNotice(null);
    try {
      const fileUri = await captureFreshPosterUri();
      if (!fileUri || !mountedRef.current) return;
      const saveRes = await saveImageToGallery(fileUri);
      if (!mountedRef.current) return;
      if (saveRes.status === 'saved') {
        tactile.setLatch(0.6, false);
        setNotice({ tone: 'ok', text: 'Saved to Photos.' });
      } else {
        tactile.validationReject();
        setNotice({
          tone: 'err',
          text: saveRes.message,
          permissionDenied: saveRes.status === 'permission_denied',
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        tactile.validationReject();
        setNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Unable to save poster to Photos.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  }, [busyAction, captureFreshPosterUri]);

  const handleSharePng = useCallback(async () => {
    if (busyAction !== null) return;
    setBusyAction('share');
    setNotice(null);
    try {
      const fileUri = await captureFreshPosterUri();
      if (!fileUri || !mountedRef.current) return;
      const shareRes = await shareImageFile({
        uri: fileUri,
        mimeType: 'image/png',
        dialogTitle: 'Share HAKI Training Poster',
      });
      if (!mountedRef.current) return;
      if (shareRes.status === 'shared') {
        tactile.setLatch(0.6, false);
        setNotice({ tone: 'ok', text: 'Poster exported and ready to share.' });
      } else {
        tactile.validationReject();
        setNotice({ tone: 'err', text: shareRes.message });
      }
    } catch (err) {
      if (mountedRef.current) {
        tactile.validationReject();
        setNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Unable to export poster image.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  }, [busyAction, captureFreshPosterUri]);

  const dayDetails = useMemo(() => {
    if (target.scope !== 'day') return null;
    const workout = target.workout;
    const rows = buildZeroLossWorkoutRows(workout, unit);
    const tonnageKg = computeWorkoutVolumeKg(workout);
    const workingSets = workout.exercises.reduce(
      (sum, ex) => sum + ex.sets.filter((s) => s.isCompleted && isWorkingSet(s)).length,
      0
    );
    const prCount = rows.filter((r) => r.hasPR).length;
    return {
      workout,
      rows,
      tonnageText: formatInlineTonnageNoBreak(tonnageKg, unit),
      durationText: formatDuration(workout.durationMinutes),
      workingSets,
      prCount,
    };
  }, [target, unit]);

  // EXIF footer telemetry strip across all 4 poster tiers (clean Swiss dot punctuation)
  const exifFooterLine = useMemo(() => {
    if (target.scope === 'day') {
      if (!dayDetails) {
        return `HAKI · ${formatExifDate(target.workout.dateKey)}`;
      }
      const prPart =
        dayDetails.prCount > 0
          ? `${dayDetails.prCount} ${dayDetails.prCount === 1 ? 'PR' : 'PRS'}`
          : `${dayDetails.workingSets} SETS`;
      return `HAKI · ${dayDetails.durationText.toUpperCase()} · ${dayDetails.tonnageText.toUpperCase()} · ${prPart} · ${formatExifDate(
        target.workout.dateKey
      )}`;
    }
    if (target.scope === 'week') {
      return `HAKI · ${target.block.sessionCount} SESSIONS · ${formatInlineTonnageNoBreak(
        target.block.totalVolumeKg,
        unit
      ).toUpperCase()} · ${target.block.totalSets} SETS · ${formatExifDate(
        target.block.weekStartKey
      )}`;
    }
    if (target.scope === 'month') {
      return `HAKI · ${target.block.sessionCount} SESSIONS · ${formatInlineTonnageNoBreak(
        target.block.totalVolumeKg,
        unit
      ).toUpperCase()} · ${target.block.totalPRs} PRS · ${formatExifDate(
        target.block.monthPrefix
      )}`;
    }
    return `HAKI · ${target.block.sessionCount} SESSIONS · ${formatInlineTonnageNoBreak(
      target.block.totalVolumeKg,
      unit
    ).toUpperCase()} · ${target.block.totalPRs} PRS · ${target.block.title.toUpperCase()}`;
  }, [dayDetails, target, unit]);

  const scrimOverlayColor =
    scrim === 'deep' ? 'rgba(10, 11, 13, 0.72)' : 'rgba(10, 11, 13, 0.50)';

  const photoAlignStyle =
    focal === 'top'
      ? styles.photoAlignTop
      : focal === 'bottom'
        ? styles.photoAlignBottom
        : styles.photoAlignCenter;

  // Compute Skia cover-crop rect honoring Top / Center / Bottom focal point (capture-safe on Android)
  const fullBleedSkiaRect = useMemo(() => {
    const cw = posterSize.width;
    const ch = posterSize.height;
    if (!skiaPhoto || cw <= 0 || ch <= 0) {
      return { x: 0, y: 0, width: cw, height: ch };
    }
    const iw = Math.max(1, skiaPhoto.width());
    const ih = Math.max(1, skiaPhoto.height());
    const scale = Math.max(cw / iw, ch / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const x = (cw - drawW) * 0.5;
    const extraY = Math.max(0, drawH - ch);
    const y = focal === 'top' ? 0 : focal === 'bottom' ? -extraY : -extraY * 0.5;
    return { x, y, width: drawW, height: drawH };
  }, [focal, posterSize.height, posterSize.width, skiaPhoto]);

  const isStory = aspect === '9:16';
  const framedHeightPct = isStory ? '42%' : '46%';

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Live Skia-Capturable Poster Stage inside WidgetErrorBoundary */}
        <WidgetErrorBoundary title="Poster Preview Paused">
          <View style={styles.previewFrameOuter}>
            <View
              ref={posterRef}
              collapsable={false}
              onLayout={handlePosterLayout}
              style={[
                styles.posterCanvas,
                {
                  aspectRatio: isStory ? 9 / 16 : 4 / 5,
                  width: isStory ? '78%' : '100%',
                  backgroundColor: cardColors.bg,
                  borderColor: cardColors.hairline,
                },
              ]}
            >
              {/* Full-Bleed Photo Layer rendered through Skia Canvas so Android makeImageFromView NEVER drops Fresco bitmaps */}
              {photoUri && framing === 'full' ? (
                <View pointerEvents="none" style={styles.fillLayer}>
                  {skiaPhoto && posterSize.width > 0 && posterSize.height > 0 ? (
                    <SkiaCanvas style={styles.fillLayer}>
                      <SkiaImage
                        image={skiaPhoto}
                        x={fullBleedSkiaRect.x}
                        y={fullBleedSkiaRect.y}
                        width={fullBleedSkiaRect.width}
                        height={fullBleedSkiaRect.height}
                        fit="fill"
                      />
                    </SkiaCanvas>
                  ) : (
                    <View style={[styles.fillLayer, photoAlignStyle]}>
                      <Image
                        source={{ uri: photoUri }}
                        fadeDuration={0}
                        style={styles.fullBleedImage}
                        resizeMode="cover"
                      />
                    </View>
                  )}
                  <View style={[styles.fillLayer, { backgroundColor: scrimOverlayColor }]} />
                </View>
              ) : null}

              {/* Poster Content Stack */}
              <View style={styles.posterInner}>
                {/* Top Brand + Date + Optional Author Header */}
                <View style={styles.posterTopRow}>
                  <View style={styles.posterBrandCol}>
                    <Text
                      maxFontSizeMultiplier={POSTER_FONT_CAP}
                      style={[styles.posterBrand, { color: cardColors.textPrimary }]}
                    >
                      HAKI
                    </Text>
                    <Text
                      maxFontSizeMultiplier={POSTER_FONT_CAP}
                      style={[styles.posterDate, { color: cardColors.textMuted }]}
                    >
                      {target.scope === 'day'
                        ? formatDateShort(target.workout.dateKey)
                        : target.scope === 'week'
                          ? target.block.rangeLabel
                          : target.scope === 'month'
                            ? 'Monthly Recap'
                            : target.block.rangeLabel}
                    </Text>
                  </View>

                  {showAuthor ? (
                    <View
                      style={[
                        styles.authorChip,
                        {
                          backgroundColor: cardColors.surface,
                          borderColor: cardColors.hairline,
                        },
                      ]}
                    >
                      {avatarUri ? (
                        <Image source={{ uri: avatarUri }} style={styles.authorAvatar} />
                      ) : (
                        <User size={12} color={cardColors.textSecondary} strokeWidth={2} />
                      )}
                      <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[styles.authorName, { color: cardColors.textPrimary }]}
                      >
                        {authorLabel}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Balanced Framed Portrait Photo (Skia Canvas for Android capture reliability) */}
                {photoUri && framing === 'framed' ? (
                  <View style={[styles.framedPhotoWrap, { height: framedHeightPct }]}>
                    <View
                      onLayout={handleFramedBoxLayout}
                      style={[
                        styles.framedPhotoBox,
                        {
                          borderColor: cardColors.hairline,
                          backgroundColor: cardColors.surface,
                        },
                      ]}
                    >
                      {skiaPhoto && framedBoxSize.width > 0 && framedBoxSize.height > 0 ? (
                        <SkiaCanvas style={styles.fillLayer}>
                          <SkiaImage
                            image={skiaPhoto}
                            x={0}
                            y={0}
                            width={framedBoxSize.width}
                            height={framedBoxSize.height}
                            fit="cover"
                          />
                        </SkiaCanvas>
                      ) : (
                        <Image
                          source={{ uri: photoUri }}
                          fadeDuration={0}
                          style={styles.framedPhotoImg}
                          resizeMode="cover"
                        />
                      )}
                    </View>
                  </View>
                ) : null}

                {/* Tier Body */}
                {target.scope === 'day' && dayDetails ? (
                  <View style={[styles.posterBody, !photoUri && styles.posterBodyEditorial]}>
                    <View style={styles.headlineBlock}>
                      <Text
                        numberOfLines={2}
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[
                          styles.posterTitle,
                          !photoUri && styles.posterTitleEditorial,
                          { color: cardColors.textPrimary },
                        ]}
                      >
                        {dayDetails.workout.name}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[styles.posterSubline, { color: cardColors.textMuted }]}
                      >
                        {formatExerciseCountLabel(dayDetails.rows.length)} · {dayDetails.workingSets}{' '}
                        {dayDetails.workingSets === 1 ? 'set' : 'sets'}
                        {dayDetails.prCount > 0 ? ` · ${dayDetails.prCount} PR` : ''}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiStrip,
                        {
                          backgroundColor: cardColors.surface,
                          borderColor: cardColors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          VOLUME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {dayDetails.tonnageText}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          TIME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {dayDetails.durationText}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          SETS
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {dayDetails.workingSets}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.exerciseList}>
                      {dayDetails.rows
                        .slice(0, photoUri && framing === 'framed' ? 3 : isStory ? 7 : 5)
                        .map((row) => (
                          <View
                            key={row.id}
                            style={[
                              styles.exerciseRow,
                              { borderBottomColor: cardColors.hairline },
                            ]}
                          >
                            <View style={styles.exerciseNameWrap}>
                              {row.hasPR ? (
                                <Trophy size={11} color={cardColors.copper} strokeWidth={2.2} />
                              ) : null}
                              <Text
                                numberOfLines={1}
                                maxFontSizeMultiplier={POSTER_FONT_CAP}
                                style={[styles.exerciseName, { color: cardColors.textPrimary }]}
                              >
                                {row.name}
                              </Text>
                            </View>
                            <Text
                              numberOfLines={1}
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[
                                styles.exerciseSummary,
                                TABULAR_NUMS_STYLE,
                                { color: cardColors.textSecondary },
                              ]}
                            >
                              {row.setsRepsSummary}
                            </Text>
                          </View>
                        ))}
                      {dayDetails.rows.length >
                      (photoUri && framing === 'framed' ? 3 : isStory ? 7 : 5) ? (
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.moreExercisesText, { color: cardColors.textMuted }]}
                        >
                          +
                          {dayDetails.rows.length -
                            (photoUri && framing === 'framed' ? 3 : isStory ? 7 : 5)}{' '}
                          more exercises
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {target.scope === 'week' ? (
                  <View style={[styles.posterBody, !photoUri && styles.posterBodyEditorial]}>
                    <View style={styles.headlineBlock}>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[
                          styles.posterTitle,
                          !photoUri && styles.posterTitleEditorial,
                          { color: cardColors.textPrimary },
                        ]}
                      >
                        Weekly Recap
                      </Text>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[styles.posterSubline, { color: cardColors.textMuted }]}
                      >
                        {formatSessionCountLabel(target.block.sessionCount)} ·{' '}
                        {target.block.activeDays} active{' '}
                        {target.block.activeDays === 1 ? 'day' : 'days'}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiStrip,
                        {
                          backgroundColor: cardColors.surface,
                          borderColor: cardColors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          VOLUME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {formatInlineTonnageNoBreak(target.block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          SETS
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {target.block.totalSets}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          TIME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {formatDuration(target.block.totalDurationMinutes)}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.barChartRow, !photoUri && styles.barChartRowEditorial]}>
                      {target.block.dayCells.map((cell) => (
                        <View key={cell.dateKey} style={styles.barCol}>
                          <View
                            style={[
                              styles.barTrack,
                              { backgroundColor: cardColors.hairline },
                            ]}
                          >
                            <View
                              style={[
                                styles.barFill,
                                {
                                  height: `${Math.max(
                                    cell.isActive ? 22 : 0,
                                    Math.round(cell.ratio * 100)
                                  )}%`,
                                  backgroundColor: cardColors.accent,
                                },
                              ]}
                            />
                          </View>
                          <Text
                            maxFontSizeMultiplier={POSTER_FONT_CAP}
                            style={[styles.barLabel, { color: cardColors.textMuted }]}
                          >
                            {cell.weekday.slice(0, 1)}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {target.block.topMuscles.length > 0 ? (
                      <View style={styles.muscleRowWrap}>
                        {target.block.topMuscles.slice(0, 3).map((m) => (
                          <View
                            key={m.id}
                            style={[
                              styles.muscleBadge,
                              {
                                backgroundColor: cardColors.surface,
                                borderColor: cardColors.hairline,
                              },
                            ]}
                          >
                            <Text
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[styles.muscleBadgeName, { color: cardColors.textPrimary }]}
                            >
                              {m.label}
                            </Text>
                            <Text
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[
                                styles.muscleBadgeVal,
                                TABULAR_NUMS_STYLE,
                                { color: cardColors.accent },
                              ]}
                            >
                              {m.sets} sets
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {target.scope === 'month' ? (
                  <View style={[styles.posterBody, !photoUri && styles.posterBodyEditorial]}>
                    <View style={styles.headlineBlock}>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[
                          styles.posterTitle,
                          !photoUri && styles.posterTitleEditorial,
                          { color: cardColors.textPrimary },
                        ]}
                      >
                        {target.block.monthLabel}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[styles.posterSubline, { color: cardColors.textMuted }]}
                      >
                        {formatSessionCountLabel(target.block.sessionCount)} ·{' '}
                        {target.block.avgSessionsPerWeek.toFixed(1)}/wk avg
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiStrip,
                        {
                          backgroundColor: cardColors.surface,
                          borderColor: cardColors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          VOLUME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {formatInlineTonnageNoBreak(target.block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          SETS
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {target.block.totalSets}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          PRs
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.copper },
                          ]}
                        >
                          {target.block.totalPRs}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.barChartRow, !photoUri && styles.barChartRowEditorial]}>
                      {target.block.weeklyBreakdown.map((w) => (
                        <View key={w.weekLabel} style={styles.barCol}>
                          <View
                            style={[styles.barTrack, { backgroundColor: cardColors.hairline }]}
                          >
                            <View
                              style={[
                                styles.barFill,
                                {
                                  height: `${Math.max(
                                    w.sessions > 0 ? 18 : 0,
                                    Math.round(w.ratio * 100)
                                  )}%`,
                                  backgroundColor: cardColors.accent,
                                },
                              ]}
                            />
                          </View>
                          <Text
                            maxFontSizeMultiplier={POSTER_FONT_CAP}
                            style={[styles.barLabel, { color: cardColors.textMuted }]}
                          >
                            {w.weekLabel}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {target.block.topLifts.length > 0 ? (
                      <View style={styles.exerciseList}>
                        {target.block.topLifts.slice(0, 3).map((lift) => (
                          <View
                            key={lift.name}
                            style={[styles.exerciseRow, { borderBottomColor: cardColors.hairline }]}
                          >
                            <Text
                              numberOfLines={1}
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[styles.exerciseName, { color: cardColors.textPrimary }]}
                            >
                              {lift.name}
                            </Text>
                            <Text
                              numberOfLines={1}
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[
                                styles.exerciseSummary,
                                TABULAR_NUMS_STYLE,
                                { color: cardColors.textSecondary },
                              ]}
                            >
                              {formatInlineLoadNoBreak(lift.bestWeightKg, unit)} × {lift.bestReps}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {target.scope === 'quarter' ? (
                  <View style={[styles.posterBody, !photoUri && styles.posterBodyEditorial]}>
                    <View style={styles.headlineBlock}>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[
                          styles.posterTitle,
                          !photoUri && styles.posterTitleEditorial,
                          { color: cardColors.textPrimary },
                        ]}
                      >
                        {target.block.title}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={POSTER_FONT_CAP}
                        style={[styles.posterSubline, { color: cardColors.textMuted }]}
                      >
                        {formatSessionCountLabel(target.block.sessionCount)} ·{' '}
                        {target.block.totalPRs} personal{' '}
                        {target.block.totalPRs === 1 ? 'record' : 'records'}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.kpiStrip,
                        {
                          backgroundColor: cardColors.surface,
                          borderColor: cardColors.hairline,
                        },
                      ]}
                    >
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          VOLUME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {formatInlineTonnageNoBreak(target.block.totalVolumeKg, unit)}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          SETS
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {target.block.totalSets}
                        </Text>
                      </View>
                      <View style={[styles.kpiDivider, { backgroundColor: cardColors.hairline }]} />
                      <View style={styles.kpiItem}>
                        <Text
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[styles.kpiLabel, { color: cardColors.textMuted }]}
                        >
                          TIME
                        </Text>
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={POSTER_FONT_CAP}
                          style={[
                            styles.kpiValue,
                            TABULAR_NUMS_STYLE,
                            { color: cardColors.textPrimary },
                          ]}
                        >
                          {formatDuration(target.block.totalDurationMinutes)}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.barChartRow, !photoUri && styles.barChartRowEditorial]}>
                      {target.block.monthSlices.map((m) => (
                        <View key={m.monthPrefix} style={styles.barCol}>
                          <View
                            style={[styles.barTrack, { backgroundColor: cardColors.hairline }]}
                          >
                            <View
                              style={[
                                styles.barFill,
                                {
                                  height: `${Math.max(
                                    m.sessions > 0 ? 18 : 0,
                                    Math.round(m.ratio * 100)
                                  )}%`,
                                  backgroundColor: cardColors.accent,
                                },
                              ]}
                            />
                          </View>
                          <Text
                            maxFontSizeMultiplier={POSTER_FONT_CAP}
                            style={[styles.barLabel, { color: cardColors.textMuted }]}
                          >
                            {m.shortMonth}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {target.block.topMuscles.length > 0 ? (
                      <View style={styles.muscleRowWrap}>
                        {target.block.topMuscles.slice(0, 3).map((m) => (
                          <View
                            key={m.id}
                            style={[
                              styles.muscleBadge,
                              {
                                backgroundColor: cardColors.surface,
                                borderColor: cardColors.hairline,
                              },
                            ]}
                          >
                            <Text
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[styles.muscleBadgeName, { color: cardColors.textPrimary }]}
                            >
                              {m.label}
                            </Text>
                            <Text
                              maxFontSizeMultiplier={POSTER_FONT_CAP}
                              style={[
                                styles.muscleBadgeVal,
                                TABULAR_NUMS_STYLE,
                                { color: cardColors.accent },
                              ]}
                            >
                              {m.sets} sets
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* Precision EXIF Bottom Telemetry Strip */}
                <View style={[styles.exifStrip, { borderTopColor: cardColors.hairline }]}>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={POSTER_FONT_CAP}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    style={[
                      styles.exifText,
                      TABULAR_NUMS_STYLE,
                      { color: cardColors.textMuted },
                    ]}
                  >
                    {exifFooterLine}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </WidgetErrorBoundary>

        {/* Controls Panel */}
        <MachinedCard radius={18} padding={14}>
          <View style={styles.controlsStack}>
            <View style={styles.controlSection}>
              <Text style={[styles.controlLabel, { color: palette.textMuted }]}>FORMAT</Text>
              <View style={styles.segmentRow}>
                {(
                  [
                    { id: '4:5' as const, label: '4:5 Post' },
                    { id: '9:16' as const, label: '9:16 Story' },
                  ] as const
                ).map((opt) => {
                  const active = aspect === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        setAspect(opt.id);
                        tactile.navTap();
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? palette.textPrimary : palette.well,
                          borderColor: active ? palette.textPrimary : palette.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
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

            <View style={styles.controlSection}>
              <Text style={[styles.controlLabel, { color: palette.textMuted }]}>CARD LOOK</Text>
              <View style={[styles.segmentRow, hasFullPhoto && styles.disabledRow]}>
                {(
                  [
                    { id: 'dark' as const, label: 'Dark Carbon' },
                    { id: 'light' as const, label: 'Daylight Paper' },
                  ] as const
                ).map((opt) => {
                  const active = !hasFullPhoto && cardTheme === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      disabled={hasFullPhoto}
                      onPress={() => {
                        setCardTheme(opt.id);
                        tactile.navTap();
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: hasFullPhoto }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? palette.textPrimary : palette.well,
                          borderColor: active ? palette.textPrimary : palette.borderSubtle,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? palette.bg : palette.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {hasFullPhoto ? (
                <Text style={[styles.helperNote, { color: palette.textMuted }]}>
                  Full-Bleed uses edge-to-edge photography with an automatic dark legibility scrim.
                </Text>
              ) : null}
            </View>

            {/* Mirror Selfie Photo Row */}
            <View style={styles.controlSection}>
              <Text style={[styles.controlLabel, { color: palette.textMuted }]}>
                MIRROR SELFIE PHOTO
              </Text>
              <View style={styles.photoActionRow}>
                <Pressable
                  onPress={handlePickPhoto}
                  accessibilityRole="button"
                  accessibilityLabel={photoUri ? 'Replace mirror selfie photo' : 'Add mirror selfie photo'}
                  style={[
                    styles.photoBtn,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.borderSubtle,
                    },
                  ]}
                >
                  {photoUri ? (
                    <ImageIcon size={16} color={palette.textSecondary} strokeWidth={2} />
                  ) : (
                    <Camera size={16} color={palette.textSecondary} strokeWidth={2} />
                  )}
                  <Text style={[styles.photoBtnText, { color: palette.textPrimary }]}>
                    {photoUri ? 'Replace Photo' : 'Add Photo'}
                  </Text>
                </Pressable>

                {photoUri ? (
                  <Pressable
                    onPress={handleRemovePhoto}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    style={[
                      styles.removePhotoBtn,
                      {
                        backgroundColor: palette.dangerSoft,
                        borderColor: palette.danger,
                      },
                    ]}
                  >
                    <Trash2 size={16} color={palette.dangerText} strokeWidth={2} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {photoUri ? (
              <RecessedWell radius={14} padding={12}>
                <View style={styles.photoFineControls}>
                  <View style={styles.controlSection}>
                    <Text style={[styles.controlLabel, { color: palette.textMuted }]}>
                      FRAMING
                    </Text>
                    <View style={styles.segmentRow}>
                      {(
                        [
                          { id: 'full' as const, label: 'Full Bleed' },
                          { id: 'framed' as const, label: 'Framed 3:4' },
                        ] as const
                      ).map((opt) => {
                        const active = framing === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              setFraming(opt.id);
                              tactile.navTap();
                            }}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            style={[
                              styles.segmentBtn,
                              {
                                backgroundColor: active ? palette.textPrimary : palette.elevated,
                                borderColor: active ? palette.textPrimary : palette.borderSubtle,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.segmentText,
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

                  {framing === 'full' ? (
                    <>
                      <View style={styles.controlSection}>
                        <Text style={[styles.controlLabel, { color: palette.textMuted }]}>
                          FOCAL POINT
                        </Text>
                        <View style={styles.segmentRow}>
                          {(
                            [
                              { id: 'top' as const, label: 'Top' },
                              { id: 'center' as const, label: 'Center' },
                              { id: 'bottom' as const, label: 'Bottom' },
                            ] as const
                          ).map((opt) => {
                            const active = focal === opt.id;
                            return (
                              <Pressable
                                key={opt.id}
                                onPress={() => {
                                  setFocal(opt.id);
                                  tactile.navTap();
                                }}
                                accessibilityRole="button"
                                accessibilityState={{ selected: active }}
                                style={[
                                  styles.segmentBtn,
                                  {
                                    backgroundColor: active ? palette.textPrimary : palette.elevated,
                                    borderColor: active ? palette.textPrimary : palette.borderSubtle,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.segmentText,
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

                      <View style={styles.controlSection}>
                        <Text style={[styles.controlLabel, { color: palette.textMuted }]}>
                          SCRIM CONTRAST
                        </Text>
                        <View style={styles.segmentRow}>
                          {(
                            [
                              { id: 'balanced' as const, label: 'Balanced' },
                              { id: 'deep' as const, label: 'Deep' },
                            ] as const
                          ).map((opt) => {
                            const active = scrim === opt.id;
                            return (
                              <Pressable
                                key={opt.id}
                                onPress={() => {
                                  setScrim(opt.id);
                                  tactile.navTap();
                                }}
                                accessibilityRole="button"
                                accessibilityState={{ selected: active }}
                                style={[
                                  styles.segmentBtn,
                                  {
                                    backgroundColor: active ? palette.textPrimary : palette.elevated,
                                    borderColor: active ? palette.textPrimary : palette.borderSubtle,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.segmentText,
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
                    </>
                  ) : null}
                </View>
              </RecessedWell>
            ) : null}

            {/* Author Badge Toggle — clean hairline row, no nested box */}
            <Pressable
              onPress={() => {
                setShowAuthor((v) => !v);
                tactile.navTap();
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: showAuthor }}
              accessibilityLabel="Show Author Badge"
              style={[
                styles.toggleRow,
                {
                  borderTopColor: palette.borderSubtle,
                },
              ]}
            >
              <View style={styles.toggleRowLeft}>
                <Sparkles size={15} color={palette.textSecondary} strokeWidth={2} />
                <Text style={[styles.toggleRowLabel, { color: palette.textPrimary }]}>
                  Show Author Badge
                </Text>
              </View>
              <View
                style={[
                  styles.checkBox,
                  {
                    backgroundColor: showAuthor ? palette.accent : 'transparent',
                    borderColor: showAuthor ? palette.accent : palette.borderStrong,
                  },
                ]}
              >
                {showAuthor ? <Check size={13} color={palette.accentInk} strokeWidth={2.6} /> : null}
              </View>
            </Pressable>
          </View>
        </MachinedCard>

        {notice ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.noticeBanner,
              {
                backgroundColor:
                  notice.tone === 'ok' ? palette.accentSoft : palette.dangerSoft,
                borderColor: notice.tone === 'ok' ? palette.accent : palette.danger,
              },
            ]}
          >
            <Text
              style={[
                styles.noticeText,
                { color: notice.tone === 'ok' ? palette.accentBright : palette.dangerText },
              ]}
            >
              {notice.text}
            </Text>
            {notice.permissionDenied ? (
              <Pressable
                onPress={() => {
                  tactile.navTap();
                  void Linking.openSettings();
                }}
                accessibilityRole="button"
                accessibilityLabel="Open device settings to allow photo access"
                style={[
                  styles.openSettingsBtn,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.danger,
                  },
                ]}
              >
                <Settings size={14} strokeWidth={2} color={palette.dangerText} />
                <Text style={[styles.openSettingsText, { color: palette.dangerText }]}>
                  Open Settings
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky Opaque Export Footer — Split Save to Gallery + Share */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: palette.elevated,
            borderTopColor: palette.hairline,
          },
        ]}
      >
        <View style={styles.footerActionRow}>
          <View style={styles.footerActionCol}>
            <TactileButton
              label={busyAction === 'save' ? 'Saving…' : 'Save to Gallery'}
              variant="secondary"
              size="lg"
              fullWidth
              disabled={exporting || !posterLayoutReady || !photoDecodeReady}
              leftIcon={<Download size={16} color={palette.textPrimary} strokeWidth={2.1} />}
              onPress={handleSaveToGallery}
            />
          </View>
          <View style={styles.footerActionCol}>
            <TactileButton
              label={busyAction === 'share' ? 'Rendering…' : 'Share'}
              variant="primary"
              size="lg"
              fullWidth
              disabled={exporting || !posterLayoutReady || !photoDecodeReady}
              leftIcon={<Share2 size={16} color={palette.ctaText} strokeWidth={2.2} />}
              onPress={handleSharePng}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 14,
    paddingBottom: 16,
  },
  previewFrameOuter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterCanvas: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  fillLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  photoAlignTop: {
    justifyContent: 'flex-start',
  },
  photoAlignCenter: {
    justifyContent: 'center',
  },
  photoAlignBottom: {
    justifyContent: 'flex-end',
  },
  fullBleedImage: {
    width: '100%',
    height: '115%',
  },
  posterInner: {
    flex: 1,
    padding: 16,
    justifyContent: 'space-between',
    gap: 10,
  },
  posterTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  posterBrandCol: {
    gap: 2,
  },
  posterBrand: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 16,
    letterSpacing: 1.6,
  },
  posterDate: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
  },
  authorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 150,
  },
  authorAvatar: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  authorName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
    flexShrink: 1,
  },
  framedPhotoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  framedPhotoBox: {
    height: '100%',
    aspectRatio: 3 / 4,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  framedPhotoImg: {
    width: '100%',
    height: '100%',
  },
  posterBody: {
    gap: 9,
  },
  posterBodyEditorial: {
    flex: 1,
    justifyContent: 'center',
    gap: 14,
  },
  headlineBlock: {
    gap: 3,
  },
  posterTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 21,
    lineHeight: 25,
  },
  posterTitleEditorial: {
    fontSize: 24,
    lineHeight: 29,
  },
  posterSubline: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
  },
  kpiStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  kpiDivider: {
    width: 1,
    height: 24,
  },
  kpiLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 9,
    letterSpacing: 0.7,
  },
  kpiValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 13,
  },
  exerciseList: {
    gap: 5,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 5,
    borderBottomWidth: 1,
  },
  exerciseNameWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minWidth: 0,
  },
  exerciseName: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
    flexShrink: 1,
  },
  exerciseSummary: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  moreExercisesText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
    textAlign: 'right',
  },
  barChartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    height: 64,
    paddingTop: 4,
  },
  barChartRowEditorial: {
    height: 84,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    height: '100%',
  },
  barTrack: {
    flex: 1,
    width: '100%',
    maxWidth: 22,
    borderRadius: 6,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
    borderRadius: 6,
  },
  barLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
  },
  muscleRowWrap: {
    flexDirection: 'row',
    gap: 6,
  },
  muscleBadge: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 2,
  },
  muscleBadgeName: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 11,
  },
  muscleBadgeVal: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10,
  },
  exifStrip: {
    paddingTop: 7,
    borderTopWidth: 1,
  },
  exifText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 9.5,
    letterSpacing: 0.7,
  },
  controlsStack: {
    gap: 14,
  },
  controlSection: {
    gap: 6,
  },
  controlLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
  },
  disabledRow: {
    opacity: 0.45,
  },
  helperNote: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 16.5,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  segmentText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  photoActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  photoBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoBtnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  removePhotoBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoFineControls: {
    gap: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    borderTopWidth: 1,
    paddingTop: 12,
    paddingHorizontal: 2,
  },
  toggleRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleRowLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  noticeText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  openSettingsBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  openSettingsText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  stickyFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
  },
  footerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  footerActionCol: {
    flex: 1,
  },
});
