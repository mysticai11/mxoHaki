/**
 * HAKI Phase 6 — 4-Tier Mirror Selfie Poster Studio
 *
 * Supports Day, Week, Month, and 3-Month workout posters with:
 * - Independent Dark Carbon / Daylight Paper poster card theme (auto dark legibility scrim over photos)
 * - 4:5 Post & 9:16 Story export ratios
 * - Optional persistent Mirror Selfie photo (`Full Bleed` or balanced 3:4 `Framed`, focal anchor, scrim)
 * - Optional Author Badge
 * - Crisp off-screen PNG snapshot via Skia `makeImageFromView` -> `encodeToBytes` -> `expo-file-system` -> `expo-sharing`
 * - Guaranteed `snapshot.dispose()` in `finally` to prevent GPU memory leaks
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ImageFormat, makeImageFromView } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import {
  Camera,
  Check,
  Image as ImageIcon,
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
import { MachinedCard, RecessedWell, TactileButton } from '../../kit';
import {
  deletePersistedMediaFile,
  pickMirrorSelfieImage,
  shareImageFile,
} from '../../native/files';
import { haptics } from '../../native/haptics';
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
  readonly gold: string;
}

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
      gold: '#D4A853',
    };
  }
  return {
    bg: '#F4F1EA',
    surface: '#FFFFFF',
    hairline: 'rgba(26, 26, 24, 0.10)',
    textPrimary: '#1A1A18',
    textSecondary: '#4E4B45',
    textMuted: '#78736A',
    accent: '#4F6B4E',
    gold: '#A37A2C',
  };
}

function getTargetSlug(target: PosterExportTarget): string {
  switch (target.scope) {
    case 'day':
      return `haki-session-${target.workout.dateKey}.png`;
    case 'week':
      return `haki-week-${target.block.weekStartKey}.png`;
    case 'month':
      return `haki-month-${target.block.monthPrefix}.png`;
    case 'quarter':
      return `haki-quarter-${target.block.id}.png`;
  }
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
  const [exporting, setExporting] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ readonly tone: 'ok' | 'err'; readonly text: string } | null>(
    null
  );

  const posterRef = useRef<React.ComponentRef<typeof View> | null>(null);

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

  const handlePickPhoto = useCallback(async () => {
    setNotice(null);
    const res = await pickMirrorSelfieImage();
    if (res.status === 'picked' && res.uri) {
      if (photoUri && photoUri !== res.uri) {
        deletePersistedMediaFile(photoUri);
      }
      setPhotoUri(res.uri);
      haptics.light();
    } else if (res.status === 'permission_denied' || res.status === 'failed') {
      setNotice({ tone: 'err', text: res.message ?? 'Could not open photo library.' });
    }
  }, [photoUri]);

  const handleRemovePhoto = useCallback(() => {
    if (photoUri) {
      deletePersistedMediaFile(photoUri);
    }
    setPhotoUri(null);
    setNotice(null);
    haptics.light();
  }, [photoUri]);

  const handleExportPng = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    setNotice(null);
    let snapshot: Awaited<ReturnType<typeof makeImageFromView>> = null;
    try {
      if (!posterRef.current) {
        setNotice({ tone: 'err', text: 'Poster canvas is not ready yet.' });
        return;
      }
      snapshot = await makeImageFromView(
        posterRef as unknown as Parameters<typeof makeImageFromView>[0]
      );
      if (!snapshot) {
        setNotice({ tone: 'err', text: 'Could not capture poster snapshot on this device.' });
        return;
      }
      const pngBytes = snapshot.encodeToBytes(ImageFormat.PNG, 100);
      const fileName = getTargetSlug(target);
      const outFile = new File(Paths.cache, fileName);
      if (!outFile.exists) {
        outFile.create({ intermediates: true, overwrite: true });
      }
      await outFile.write(pngBytes);

      const shareRes = await shareImageFile({
        uri: outFile.uri,
        mimeType: 'image/png',
        dialogTitle: 'Share HAKI Training Poster',
      });
      if (shareRes.status === 'shared') {
        haptics.success();
        setNotice({ tone: 'ok', text: 'Poster exported and ready to share.' });
      } else {
        setNotice({ tone: 'err', text: shareRes.message });
      }
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to export poster image.',
      });
    } finally {
      if (snapshot) {
        try {
          snapshot.dispose();
        } catch {
          // Ignore double-dispose
        }
      }
      setExporting(false);
    }
  }, [exporting, target]);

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

  const scrimOverlayColor =
    scrim === 'deep' ? 'rgba(10, 11, 13, 0.72)' : 'rgba(10, 11, 13, 0.50)';

  const photoAlignStyle =
    focal === 'top'
      ? styles.photoAlignTop
      : focal === 'bottom'
        ? styles.photoAlignBottom
        : styles.photoAlignCenter;

  const isStory = aspect === '9:16';

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Live Skia-Capturable Poster Stage */}
        <View style={styles.previewFrameOuter}>
          <View
            ref={posterRef}
            collapsable={false}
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
            {/* Full-Bleed Photo Layer + Automatic Dark Legibility Scrim */}
            {photoUri && framing === 'full' ? (
              <View pointerEvents="none" style={styles.fillLayer}>
                <View style={[styles.fillLayer, photoAlignStyle]}>
                  <Image source={{ uri: photoUri }} style={styles.fullBleedImage} resizeMode="cover" />
                </View>
                <View style={[styles.fillLayer, { backgroundColor: scrimOverlayColor }]} />
              </View>
            ) : null}

            {/* Poster Content Stack */}
            <View style={styles.posterInner}>
              {/* Top Brand + Date + Optional Author Header */}
              <View style={styles.posterTopRow}>
                <View style={styles.posterBrandCol}>
                  <Text style={[styles.posterBrand, { color: cardColors.textPrimary }]}>HAKI</Text>
                  <Text style={[styles.posterDate, { color: cardColors.textMuted }]}>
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
                      style={[styles.authorName, { color: cardColors.textPrimary }]}
                    >
                      {authorLabel}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Balanced 3:4 Framed Portrait Photo */}
              {photoUri && framing === 'framed' ? (
                <View style={styles.framedPhotoWrap}>
                  <View
                    style={[
                      styles.framedPhotoBox,
                      {
                        borderColor: cardColors.hairline,
                        backgroundColor: cardColors.surface,
                      },
                    ]}
                  >
                    <Image
                      source={{ uri: photoUri }}
                      style={styles.framedPhotoImg}
                      resizeMode="cover"
                    />
                  </View>
                </View>
              ) : null}

              {/* Tier Body */}
              {target.scope === 'day' && dayDetails ? (
                <View style={styles.posterBody}>
                  <View style={styles.headlineBlock}>
                    <Text
                      numberOfLines={2}
                      style={[styles.posterTitle, { color: cardColors.textPrimary }]}
                    >
                      {dayDetails.workout.name}
                    </Text>
                    <Text style={[styles.posterSubline, { color: cardColors.textMuted }]}>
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>VOLUME</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>TIME</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>SETS</Text>
                      <Text
                        numberOfLines={1}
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
                      .slice(0, photoUri && framing === 'framed' ? 4 : isStory ? 8 : 6)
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
                              <Trophy size={11} color={cardColors.gold} strokeWidth={2.2} />
                            ) : null}
                            <Text
                              numberOfLines={1}
                              style={[styles.exerciseName, { color: cardColors.textPrimary }]}
                            >
                              {row.name}
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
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
                    (photoUri && framing === 'framed' ? 4 : isStory ? 8 : 6) ? (
                      <Text style={[styles.moreExercisesText, { color: cardColors.textMuted }]}>
                        +
                        {dayDetails.rows.length -
                          (photoUri && framing === 'framed' ? 4 : isStory ? 8 : 6)}{' '}
                        more exercises
                      </Text>
                    ) : null}
                  </View>
                </View>
              ) : null}

              {target.scope === 'week' ? (
                <View style={styles.posterBody}>
                  <View style={styles.headlineBlock}>
                    <Text style={[styles.posterTitle, { color: cardColors.textPrimary }]}>
                      Weekly Recap
                    </Text>
                    <Text style={[styles.posterSubline, { color: cardColors.textMuted }]}>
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>VOLUME</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>SETS</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>TIME</Text>
                      <Text
                        numberOfLines={1}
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

                  <View style={styles.barChartRow}>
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
                        <Text style={[styles.barLabel, { color: cardColors.textMuted }]}>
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
                          <Text style={[styles.muscleBadgeName, { color: cardColors.textPrimary }]}>
                            {m.label}
                          </Text>
                          <Text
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
                <View style={styles.posterBody}>
                  <View style={styles.headlineBlock}>
                    <Text style={[styles.posterTitle, { color: cardColors.textPrimary }]}>
                      {target.block.monthLabel}
                    </Text>
                    <Text style={[styles.posterSubline, { color: cardColors.textMuted }]}>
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>VOLUME</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>SETS</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>PRs</Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.kpiValue,
                          TABULAR_NUMS_STYLE,
                          { color: cardColors.gold },
                        ]}
                      >
                        {target.block.totalPRs}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.barChartRow}>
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
                        <Text style={[styles.barLabel, { color: cardColors.textMuted }]}>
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
                            style={[styles.exerciseName, { color: cardColors.textPrimary }]}
                          >
                            {lift.name}
                          </Text>
                          <Text
                            numberOfLines={1}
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
                <View style={styles.posterBody}>
                  <View style={styles.headlineBlock}>
                    <Text style={[styles.posterTitle, { color: cardColors.textPrimary }]}>
                      {target.block.title}
                    </Text>
                    <Text style={[styles.posterSubline, { color: cardColors.textMuted }]}>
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>VOLUME</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>SETS</Text>
                      <Text
                        numberOfLines={1}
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
                      <Text style={[styles.kpiLabel, { color: cardColors.textMuted }]}>TIME</Text>
                      <Text
                        numberOfLines={1}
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

                  <View style={styles.barChartRow}>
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
                        <Text style={[styles.barLabel, { color: cardColors.textMuted }]}>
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
                          <Text style={[styles.muscleBadgeName, { color: cardColors.textPrimary }]}>
                            {m.label}
                          </Text>
                          <Text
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
            </View>
          </View>
        </View>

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
                        haptics.light();
                      }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? palette.accentInk : palette.textPrimary },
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
              <View style={styles.segmentRow}>
                {(
                  [
                    { id: 'dark' as const, label: 'Dark Carbon' },
                    { id: 'light' as const, label: 'Daylight Paper' },
                  ] as const
                ).map((opt) => {
                  const active = cardTheme === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        setCardTheme(opt.id);
                        haptics.light();
                      }}
                      style={[
                        styles.segmentBtn,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? palette.accentInk : palette.textPrimary },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Mirror Selfie Photo Row */}
            <View style={styles.controlSection}>
              <Text style={[styles.controlLabel, { color: palette.textMuted }]}>
                MIRROR SELFIE PHOTO
              </Text>
              <View style={styles.photoActionRow}>
                <Pressable
                  onPress={handlePickPhoto}
                  style={[
                    styles.photoBtn,
                    {
                      backgroundColor: palette.well,
                      borderColor: palette.hairline,
                    },
                  ]}
                >
                  {photoUri ? (
                    <ImageIcon size={16} color={palette.accentBright} strokeWidth={2} />
                  ) : (
                    <Camera size={16} color={palette.accentBright} strokeWidth={2} />
                  )}
                  <Text style={[styles.photoBtnText, { color: palette.textPrimary }]}>
                    {photoUri ? 'Replace Photo' : 'Add Photo'}
                  </Text>
                </Pressable>

                {photoUri ? (
                  <Pressable
                    onPress={handleRemovePhoto}
                    accessibilityLabel="Remove photo"
                    style={[
                      styles.removePhotoBtn,
                      {
                        backgroundColor: palette.dangerSoft,
                        borderColor: palette.danger,
                      },
                    ]}
                  >
                    <Trash2 size={16} color={palette.danger} strokeWidth={2} />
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
                              haptics.light();
                            }}
                            style={[
                              styles.segmentBtn,
                              {
                                backgroundColor: active ? palette.accent : palette.elevated,
                                borderColor: active ? palette.accent : palette.hairline,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.segmentText,
                                { color: active ? palette.accentInk : palette.textPrimary },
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
                                  haptics.light();
                                }}
                                style={[
                                  styles.segmentBtn,
                                  {
                                    backgroundColor: active ? palette.accent : palette.elevated,
                                    borderColor: active ? palette.accent : palette.hairline,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.segmentText,
                                    { color: active ? palette.accentInk : palette.textPrimary },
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
                                  haptics.light();
                                }}
                                style={[
                                  styles.segmentBtn,
                                  {
                                    backgroundColor: active ? palette.accent : palette.elevated,
                                    borderColor: active ? palette.accent : palette.hairline,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.segmentText,
                                    { color: active ? palette.accentInk : palette.textPrimary },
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

            {/* Author Badge Toggle */}
            <Pressable
              onPress={() => {
                setShowAuthor((v) => !v);
                haptics.light();
              }}
              style={[
                styles.toggleRow,
                {
                  backgroundColor: palette.well,
                  borderColor: palette.hairline,
                },
              ]}
            >
              <View style={styles.toggleRowLeft}>
                <Sparkles size={16} color={palette.accentBright} strokeWidth={2} />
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
                { color: notice.tone === 'ok' ? palette.accentBright : palette.danger },
              ]}
            >
              {notice.text}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky Opaque Export Footer — Single Tier-1 CTA */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: palette.elevated,
            borderTopColor: palette.hairline,
          },
        ]}
      >
        <TactileButton
          label={exporting ? 'Rendering Poster…' : 'Export & Share PNG'}
          variant="primary"
          size="lg"
          fullWidth
          disabled={exporting}
          leftIcon={<Share2 size={17} color={palette.ctaText} strokeWidth={2.2} />}
          onPress={handleExportPng}
        />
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
    padding: 18,
    justifyContent: 'space-between',
    gap: 12,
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
  },
  framedPhotoBox: {
    width: '54%',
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
    gap: 10,
  },
  headlineBlock: {
    gap: 3,
  },
  posterTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    lineHeight: 26,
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
    height: 68,
    paddingTop: 4,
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
  segmentBtn: {
    flex: 1,
    minHeight: 38,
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
    minHeight: 42,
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
    width: 42,
    height: 42,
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
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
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
  },
  noticeText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  stickyFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
