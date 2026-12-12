/**
 * HAKI Native History Support Sheets (Root-Portal Layer 9998)
 *
 * - `WeightTrendSheetBody`: Compact SVG trend sparkline, body-trend status,
 *   quick FlywheelStepper weigh-in logger, and deletable recent entries with Undo.
 * - `StrengthRecordsSheetBody`: Earned & active milestones (`computePassport`) +
 *   dual-unit rounded Estimated 1-Rep Max ledger (`0.5 kg` / `1 lb`).
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Award, Check, RotateCcw, Trash2 } from 'lucide-react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  bodyTrend,
  compareWeightEntriesChrono,
  formatBodyweight,
  formatDateShort,
  formatE1RM,
  formatLoadWithUnit,
  getLocalDateKey,
  kgToUnit,
  passport,
  resolveCanonicalBodyweightKg,
  unitToKg,
} from '../../domain';
import { selectPRLedgerEntries } from '../../domain/selectors/train';
import { FlywheelStepper, RecessedWell, TactileButton } from '../../kit';
import { tactile } from '../../native/tactile';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';

/* ───────────────────────────────────────────────────────────────────────────
 * 1. Weight Trend Sheet (`weight_trend`)
 * ─────────────────────────────────────────────────────────────────────────── */

export function WeightTrendSheetBody(): React.ReactElement {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);
  const logWeightEntry = useActiveSessionStore((s) => s.logWeightEntry);
  const deleteWeightEntry = useActiveSessionStore((s) => s.deleteWeightEntry);
  const undoDeleteWeight = useActiveSessionStore((s) => s.undoDeleteWeight);
  const lastDeletedWeight = useActiveSessionStore((s) => s.lastDeletedWeight);

  const weights = useMemo(() => profile?.weights ?? [], [profile?.weights]);
  const sortedAsc = useMemo(
    () => [...weights].sort(compareWeightEntriesChrono),
    [weights]
  );
  const recentDesc = useMemo(() => [...sortedAsc].reverse().slice(0, 12), [sortedAsc]);

  const latestKg = useMemo(
    () => resolveCanonicalBodyweightKg(weights),
    [weights]
  );

  const initialDisplay = useMemo(() => {
    if (latestKg && latestKg > 0) {
      return Math.round(kgToUnit(latestKg, unit) * 10) / 10;
    }
    return unit === 'lb' ? 165.0 : 75.0;
  }, [latestKg, unit]);

  const [draftDisplay, setDraftDisplay] = useState<number>(initialDisplay);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync draftDisplay whenever unit or latest canonical weigh-in updates (UX-032)
  useEffect(() => {
    setDraftDisplay(initialDisplay);
  }, [initialDisplay]);

  const trend = useMemo(
    () =>
      bodyTrend.computeBodyTrend({
        entries: sortedAsc,
        goalKg: profile?.weightGoal?.targetWeightKg ?? null,
        todayKey: getLocalDateKey(Date.now()),
      }),
    [sortedAsc, profile?.weightGoal]
  );

  // Build compact SVG sparkline path (280 × 76)
  const sparkModel = useMemo(() => {
    const pts = trend.points.slice(-24);
    if (pts.length < 2) return null;
    const vals = pts.map((p) => p.trendKg);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(0.5, maxV - minV);
    const W = 280;
    const H = 74;
    const padX = 8;
    const padY = 10;
    const coords = pts.map((p, idx) => {
      const x = padX + (idx / Math.max(1, pts.length - 1)) * (W - padX * 2);
      const y = padY + (1 - (p.trendKg - minV) / span) * (H - padY * 2);
      return { x, y };
    });
    const d = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const last = coords[coords.length - 1]!;
    return { d, last, W, H };
  }, [trend.points]);

  const handleSave = async () => {
    if (saving || draftDisplay <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const weightKg = unitToKg(draftDisplay, unit);
      await logWeightEntry({
        weightKg,
        dateKey: getLocalDateKey(Date.now()),
      });
      tactile.setLatch(0.55, false);
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not save weigh-in. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    setErrorMsg(null);
    try {
      tactile.hydraulicRelease();
      await deleteWeightEntry(entryId);
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not delete weigh-in. Please try again.');
    }
  };

  const handleUndoDelete = async () => {
    setErrorMsg(null);
    try {
      tactile.magneticSnap();
      await undoDeleteWeight();
    } catch {
      tactile.validationReject();
      setErrorMsg('Could not restore weigh-in. Please try again.');
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.sheetScroll}
    >
      {errorMsg ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.errorBanner,
            { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
          ]}
        >
          <Text style={[styles.errorBannerText, { color: palette.dangerText }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      {/* Trend Sparkline Well */}
      <RecessedWell radius={16} padding={14}>
        <View style={styles.trendTopRow}>
          <View style={styles.flexMin}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              CURRENT WEIGHT
            </Text>
            <Text
              style={[
                styles.bigMono,
                TABULAR_NUMS_STYLE,
                { color: palette.textPrimary },
              ]}
            >
              {latestKg ? formatBodyweight(latestKg, unit) : 'Not logged'}
            </Text>
          </View>
          {trend.weeklyRateKg !== null ? (
            <View
              style={[
                styles.ratePill,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text
                style={[
                  styles.ratePillText,
                  TABULAR_NUMS_STYLE,
                  { color: palette.accentBright },
                ]}
              >
                {trend.weeklyRateKg >= 0 ? '+' : ''}
                {kgToUnit(trend.weeklyRateKg, unit).toFixed(2)} {unit}/wk
              </Text>
            </View>
          ) : null}
        </View>

        {sparkModel ? (
          <View style={styles.sparkWrap}>
            <Svg
              width="100%"
              height={sparkModel.H}
              viewBox={`0 0 ${sparkModel.W} ${sparkModel.H}`}
            >
              <Path
                d={sparkModel.d}
                fill="none"
                stroke={palette.accentBright}
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Circle
                cx={sparkModel.last.x}
                cy={sparkModel.last.y}
                r={4}
                fill={palette.accentBright}
              />
            </Svg>
          </View>
        ) : (
          <Text style={[styles.trendHint, { color: palette.textMuted }]}>
            {trend.message}
          </Text>
        )}
      </RecessedWell>

      {/* Quick Weigh-In FlywheelStepper */}
      <View
        style={[
          styles.stepperCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <FlywheelStepper
          label={`Log Today (${unit})`}
          value={draftDisplay}
          onChange={setDraftDisplay}
          step={unit === 'lb' ? 0.5 : 0.2}
          min={20}
          max={400}
          decimals={1}
        />
        <TactileButton
          label={saving ? 'Saving…' : `Log ${draftDisplay.toFixed(1)} ${unit}`}
          variant="primary"
          size="md"
          fullWidth
          disabled={saving}
          onPress={() => void handleSave()}
        />
      </View>

      {/* Undo Deleted Weight Banner */}
      {lastDeletedWeight ? (
        <View
          style={[
            styles.undoStrip,
            { backgroundColor: palette.surface, borderColor: palette.accentBorder },
          ]}
        >
          <Text style={[styles.undoStripText, { color: palette.textPrimary }]}>
            Removed {formatBodyweight(lastDeletedWeight.weightKg, unit)}
          </Text>
          <Pressable
            onPress={() => void handleUndoDelete()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Undo deleted weigh-in"
            style={styles.undoActionBtn}
          >
            <RotateCcw size={13} strokeWidth={2.2} color={palette.accentBright} />
            <Text style={[styles.undoActionText, { color: palette.accentBright }]}>
              Undo
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Recent Weigh-Ins */}
      {recentDesc.length > 0 ? (
        <View style={styles.listGroup}>
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            RECENT WEIGH-INS
          </Text>
          <View
            style={[
              styles.unifiedGroup,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {recentDesc.map((entry, idx) => {
              const isLast = idx === recentDesc.length - 1;
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.entryRow,
                    !isLast && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: palette.hairline,
                    },
                  ]}
                >
                  <View style={styles.flexMin}>
                    <Text
                      style={[
                        styles.entryWeight,
                        TABULAR_NUMS_STYLE,
                        { color: palette.textPrimary },
                      ]}
                    >
                      {formatBodyweight(entry.weightKg, unit)}
                    </Text>
                    <Text style={[styles.entryDate, { color: palette.textMuted }]}>
                      {formatDateShort(entry.dateKey)}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void handleDeleteEntry(entry.id)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete weigh-in ${formatBodyweight(entry.weightKg, unit)}`}
                    style={[
                      styles.trashBtn,
                      { backgroundColor: palette.well, borderColor: palette.border },
                    ]}
                  >
                    <Trash2 size={14} strokeWidth={2} color={palette.dangerText} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
 * 2. Strength Records & Milestones Sheet (`strength_records`)
 * ─────────────────────────────────────────────────────────────────────────── */

export function StrengthRecordsSheetBody(): React.ReactElement {
  const { palette } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const profile = useActiveSessionStore((s) => s.profile);

  const workouts = useMemo(() => profile?.workouts ?? [], [profile?.workouts]);
  const weights = useMemo(() => profile?.weights ?? [], [profile?.weights]);
  const customExercises = useMemo(
    () => profile?.customExercises ?? [],
    [profile?.customExercises]
  );

  const ironPassport = useMemo(
    () =>
      passport.computePassport({
        workouts,
        weights,
        customExercises,
      }),
    [workouts, weights, customExercises]
  );

  const ledger = useMemo(
    () => selectPRLedgerEntries(workouts, customExercises),
    [workouts, customExercises]
  );

  const earnedStamps = useMemo(
    () => ironPassport.stamps.filter((s) => Boolean(s.achievedDateKey)),
    [ironPassport.stamps]
  );
  const nextStamps = useMemo(
    () => ironPassport.stamps.filter((s) => !s.achievedDateKey).slice(0, 6),
    [ironPassport.stamps]
  );

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.sheetScroll}
    >
      {/* Milestones Top Section */}
      <RecessedWell radius={16} padding={14}>
        <View style={styles.milestoneHeader}>
          <Award size={16} strokeWidth={2} color={palette.copper} />
          <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
            MILESTONES · {earnedStamps.length} EARNED
          </Text>
        </View>

        {earnedStamps.length > 0 ? (
          <View style={styles.stampGrid}>
            {earnedStamps.slice(0, 8).map((stamp) => (
              <View
                key={stamp.id}
                style={[
                  styles.stampPill,
                  {
                    backgroundColor: palette.copperSoft,
                    borderColor: palette.copper,
                  },
                ]}
              >
                <Check size={12} strokeWidth={2.5} color={palette.copperText} />
                <Text
                  numberOfLines={1}
                  style={[styles.stampText, { color: palette.copperText }]}
                >
                  {stamp.label}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.trendHint, { color: palette.textSecondary }]}>
            Log working sets on Squat, Bench, Deadlift, or Overhead Press to unlock strength milestones.
          </Text>
        )}

        {nextStamps.length > 0 ? (
          <View style={styles.nextMilestonesWrap}>
            <Text style={[styles.subEyebrow, { color: palette.textMuted }]}>
              NEXT TARGETS
            </Text>
            <View style={styles.stampGrid}>
              {nextStamps.slice(0, 4).map((stamp) => (
                <View
                  key={stamp.id}
                  style={[
                    styles.stampPill,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.stampText, { color: palette.textSecondary }]}
                  >
                    {stamp.label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </RecessedWell>

      {/* Dual-Unit Rounded Estimated 1-Rep Max Ledger */}
      <View style={styles.listGroup}>
        <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
          ESTIMATED 1-REP MAX RECORDS ({ledger.length})
        </Text>
        {ledger.length === 0 ? (
          <Text style={[styles.trendHint, { color: palette.textMuted }]}>
            Complete your first workout to populate personal strength records.
          </Text>
        ) : (
          <View
            style={[
              styles.unifiedGroup,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {ledger.slice(0, 40).map((entry, idx, arr) => {
              const isLast = idx === arr.length - 1;
              return (
                <View
                  key={entry.exerciseId}
                  style={[
                    styles.prRow,
                    !isLast && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: palette.hairline,
                    },
                  ]}
                >
                  <View style={styles.prTopRow}>
                    <View style={styles.flexMin}>
                      <Text
                        style={[styles.prName, { color: palette.textPrimary }]}
                        numberOfLines={2}
                      >
                        {entry.exerciseName}
                      </Text>
                      <Text style={[styles.entryDate, { color: palette.textMuted }]}>
                        {formatDateShort(entry.dateKey)}
                        {entry.topWeightKg && entry.topWeightKg > 0
                          ? ` · Top ${formatLoadWithUnit(entry.topWeightKg, unit)} × ${entry.topReps}`
                          : ` · Best ${entry.topReps} reps`}
                      </Text>
                    </View>
                    <View style={styles.prRightCol}>
                      <Text
                        style={[
                          styles.prE1rm,
                          TABULAR_NUMS_STYLE,
                          { color: palette.copperText },
                        ]}
                      >
                        {entry.e1rmKg ? formatE1RM(entry.e1rmKg, unit) : `${entry.topReps} reps`}
                      </Text>
                      <Text style={[styles.prUnitHint, { color: palette.textMuted }]}>
                        Est. 1RM
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flexMin: {
    flex: 1,
    minWidth: 0,
  },
  sheetScroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 14,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  subEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  trendTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  bigMono: {
    fontFamily: NATIVE_FONT_FAMILY.monoBold,
    fontSize: 26,
    marginTop: 4,
  },
  ratePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
  },
  ratePillText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11.5,
  },
  sparkWrap: {
    marginTop: 10,
  },
  trendHint: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 13,
    lineHeight: 18.5,
    marginTop: 8,
  },
  stepperCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  undoStrip: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  undoStripText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  undoActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  undoActionText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12.5,
  },
  listGroup: {
    gap: 8,
  },
  unifiedGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  entryRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  entryWeight: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 15,
  },
  entryDate: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    marginTop: 2,
  },
  trashBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milestoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  stampGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  stampPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  stampText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  nextMilestonesWrap: {
    marginTop: 12,
  },
  prRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  prTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  prName: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  prRightCol: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  prE1rm: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 15,
  },
  prUnitHint: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 10.5,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  errorBannerText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
});
