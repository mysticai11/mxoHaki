/**
 * HAKI Finish Workout Sheet (Root-Portal Confirmation Sheet — ZERO Android `<Modal>`)
 *
 * - Separate `Adjust Duration` (`-15m`, `-5m`, `+5m`, clamped `1..360 min`) and
 *   `Completion Time` (`-15m`, `Set to Now`, clamped `<= now`).
 * - Optional session notes `TextInput` inside `keyboardShouldPersistTaps="handled"` scroll view.
 * - Full-width Tier-1 `Save & Finish Workout` (disabled with plain-English note at `0` working sets).
 * - `Keep Lifting` secondary button + visually separated crimson `Discard Workout` with confirmation.
 */

import React, { useMemo, useState } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AlertTriangle, Check, Clock, Trash2 } from 'lucide-react-native';
import {
  computeSessionDurationMinutes,
  evaluateForgottenSessionGuard,
  formatDuration,
  isWorkingSet,
} from '../../domain';
import { RecessedWell, TactileButton, TactilePressable } from '../../kit';
import { tactile } from '../../native/tactile';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
import {
  clampCompletionTimestampMs,
  clampFinishDurationMinutes,
  formatClockTime,
} from './workoutHelpers';

export interface FinishWorkoutSheetProps {
  readonly onClose: () => void;
  readonly onDiscarded: () => void;
}

export function FinishWorkoutSheet({
  onClose,
  onDiscarded,
}: FinishWorkoutSheetProps): React.ReactElement | null {
  const { palette } = useTheme();
  const { closePhase5SheetImmediate } = usePhase5Overlay();
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const finishWorkout = useActiveSessionStore((s) => s.finishWorkout);
  const discardWorkout = useActiveSessionStore((s) => s.discardWorkout);

  const initialNowMs = useMemo(() => Date.now(), []);
  const initialDurationMin = useMemo(
    () =>
      activeSession
        ? clampFinishDurationMinutes(
            computeSessionDurationMinutes(activeSession, initialNowMs)
          )
        : 30,
    [activeSession, initialNowMs]
  );

  const [durationMin, setDurationMin] = useState<number>(initialDurationMin);
  const [completedAtMs, setCompletedAtMs] = useState<number>(initialNowMs);
  const [notes, setNotes] = useState<string>('');
  const [confirmingDiscard, setConfirmingDiscard] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const workingSetsCount = useMemo(() => {
    if (!activeSession) return 0;
    let count = 0;
    for (const ex of activeSession.exercises) {
      for (const s of ex.sets) {
        if (isWorkingSet(s)) count += 1;
      }
    }
    return count;
  }, [activeSession]);

  const forgottenGuard = useMemo(
    () => (activeSession ? evaluateForgottenSessionGuard(activeSession, initialNowMs) : null),
    [activeSession, initialNowMs]
  );
  const [trimmedToLastSet, setTrimmedToLastSet] = useState<boolean>(false);

  if (!activeSession) return null;

  const canSave = workingSetsCount > 0 && !busy;

  const handleTrimToLastSet = () => {
    if (!forgottenGuard) return;
    tactile.magneticSnap();
    setDurationMin(clampFinishDurationMinutes(forgottenGuard.suggestedDurationMinutes));
    setCompletedAtMs(clampCompletionTimestampMs(forgottenGuard.suggestedCompletedAtMs, Date.now()));
    setTrimmedToLastSet(true);
  };

  const handleAdjustDuration = (deltaMin: number) => {
    tactile.navTap();
    setDurationMin((prev) => clampFinishDurationMinutes(prev + deltaMin));
  };

  const handleShiftCompletionTime = (deltaMin: number) => {
    tactile.navTap();
    const now = Date.now();
    setCompletedAtMs((prev) =>
      clampCompletionTimestampMs(prev + deltaMin * 60_000, now)
    );
  };

  const handleSetCompletionNow = () => {
    tactile.navTap();
    setCompletedAtMs(Date.now());
  };

  const handleSaveAndFinish = async () => {
    if (!canSave) {
      tactile.validationReject();
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    Keyboard.dismiss();
    try {
      const now = Date.now();
      const safeCompletedAt = clampCompletionTimestampMs(completedAtMs, now);
      const safeDuration = clampFinishDurationMinutes(durationMin);

      const summary = await finishWorkout({
        overrideDurationMinutes: safeDuration,
        overrideCompletedAtMs: safeCompletedAt,
        notes: notes.trim() || undefined,
        nowMs: now,
      });

      if (summary) {
        closePhase5SheetImmediate();
      } else {
        tactile.validationReject();
        setErrorMsg('Could not save workout. Check that at least 1 working set is logged.');
      }
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save workout. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDiscard = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    Keyboard.dismiss();
    try {
      tactile.hydraulicRelease();
      await discardWorkout();
      closePhase5SheetImmediate();
      onDiscarded();
    } catch (err) {
      tactile.validationReject();
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to discard workout. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      {errorMsg ? (
        <View
          style={[
            styles.emptyWarningBox,
            {
              backgroundColor: palette.dangerSoft,
              borderColor: palette.danger,
            },
          ]}
        >
          <AlertTriangle size={16} strokeWidth={2} color={palette.dangerText} />
          <Text style={[styles.emptyWarningText, { color: palette.dangerText }]}>
            {errorMsg}
          </Text>
        </View>
      ) : null}

      {/* Working Sets Readiness Summary */}
      {workingSetsCount === 0 ? (
        <View
          style={[
            styles.emptyWarningBox,
            {
              backgroundColor: palette.dangerSoft,
              borderColor: palette.danger,
            },
          ]}
        >
          <AlertTriangle size={16} strokeWidth={2} color={palette.dangerText} />
          <Text style={[styles.emptyWarningText, { color: palette.textPrimary }]}>
            Log at least 1 working set before saving this workout, or discard it below.
          </Text>
        </View>
      ) : (
        <RecessedWell radius={14} padding={12}>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryLabel, { color: palette.textSecondary }]}>
              Logged Working Sets
            </Text>
            <Text
              style={[
                styles.summaryValue,
                TABULAR_NUMS_STYLE,
                { color: palette.accentBright },
              ]}
            >
              {workingSetsCount} {workingSetsCount === 1 ? 'set' : 'sets'}
            </Text>
          </View>
        </RecessedWell>
      )}

      {/* Forgotten-Session Duration Guard */}
      {workingSetsCount > 0 && forgottenGuard?.isSuspicious && !trimmedToLastSet ? (
        <View
          style={[
            styles.forgottenBanner,
            {
              backgroundColor: palette.copperSoft,
              borderColor: palette.copper,
            },
          ]}
        >
          <View style={styles.forgottenCopy}>
            <Text style={[styles.forgottenTitle, { color: palette.copperText }]}>
              {forgottenGuard.idleMinutes > 20
                ? `Last set logged ${forgottenGuard.idleMinutes} min ago`
                : `Session running for ${formatDuration(forgottenGuard.elapsedMinutes)}`}
            </Text>
            <Text style={[styles.forgottenSub, { color: palette.textSecondary }]}>
              Trim duration to your final logged set so History stays accurate.
            </Text>
          </View>
          <TactilePressable
            onPress={handleTrimToLastSet}
            pressedScale={0.95}
            accessibilityRole="button"
            accessibilityLabel={`Trim duration to last set, ${forgottenGuard.suggestedDurationMinutes} minutes`}
            contentStyle={[
              styles.trimChip,
              { backgroundColor: palette.surface, borderColor: palette.copper },
            ]}
          >
            <Text style={[styles.trimChipText, TABULAR_NUMS_STYLE, { color: palette.copperText }]}>
              Trim to {formatDuration(forgottenGuard.suggestedDurationMinutes)}
            </Text>
          </TactilePressable>
        </View>
      ) : null}

      {/* Separate Control 1: Adjust Duration (1..360 min) */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Clock size={14} strokeWidth={2} color={palette.textMuted} />
            <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
              ADJUST DURATION
            </Text>
          </View>
          <Text
            style={[
              styles.sectionReadout,
              TABULAR_NUMS_STYLE,
              { color: palette.textPrimary },
            ]}
          >
            {formatDuration(durationMin)}
          </Text>
        </View>

        <View style={styles.pillRow}>
          <TactileButton
            label="−15m"
            variant="secondary"
            size="sm"
            style={styles.flexPill}
            onPress={() => handleAdjustDuration(-15)}
          />
          <TactileButton
            label="−5m"
            variant="secondary"
            size="sm"
            style={styles.flexPill}
            onPress={() => handleAdjustDuration(-5)}
          />
          <TactileButton
            label="+5m"
            variant="secondary"
            size="sm"
            style={styles.flexPill}
            onPress={() => handleAdjustDuration(5)}
          />
        </View>
      </View>

      {/* Separate Control 2: Completion Time (clamped <= now) */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
            COMPLETION TIME
          </Text>
          <Text
            style={[
              styles.sectionReadout,
              TABULAR_NUMS_STYLE,
              { color: palette.textPrimary },
            ]}
          >
            {formatClockTime(completedAtMs)}
          </Text>
        </View>

        <View style={styles.pillRow}>
          <TactileButton
            label="−15m"
            variant="secondary"
            size="sm"
            style={styles.flexPill}
            onPress={() => handleShiftCompletionTime(-15)}
          />
          <TactileButton
            label="Set to Now"
            variant="secondary"
            size="sm"
            style={styles.flexPill}
            onPress={handleSetCompletionNow}
          />
        </View>
      </View>

      {/* Optional Session Notes */}
      <View style={styles.section}>
        <Text style={[styles.sectionEyebrow, { color: palette.textMuted }]}>
          SESSION NOTES (OPTIONAL)
        </Text>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="How did the session feel? Energy, joints, pacing..."
          placeholderTextColor={palette.textMuted}
          multiline
          maxLength={280}
          textAlignVertical="top"
          style={[
            styles.notesInput,
            {
              backgroundColor: palette.well,
              borderColor: palette.border,
              color: palette.textPrimary,
            },
          ]}
        />
      </View>

      {/* Primary Save & Finish + Keep Lifting */}
      <View style={styles.actionStack}>
        <TactileButton
          label={busy ? 'Saving Workout...' : 'Save & Finish Workout'}
          variant="primary"
          size="lg"
          fullWidth
          disabled={!canSave}
          leftIcon={<Check size={16} strokeWidth={2.4} color={palette.ctaText} />}
          onPress={handleSaveAndFinish}
        />

        <TactileButton
          label="Keep Lifting"
          variant="secondary"
          size="md"
          fullWidth
          disabled={busy}
          onPress={onClose}
        />
      </View>

      {/* Visually Separated Crimson Discard Zone */}
      <View style={[styles.discardDivider, { borderTopColor: palette.hairline }]}>
        {confirmingDiscard ? (
          <View style={styles.confirmDiscardBox}>
            <Text style={[styles.confirmDiscardText, { color: palette.dangerText }]}>
              Discard all logged sets from this workout? This cannot be undone.
            </Text>
            <View style={styles.pillRow}>
              <TactileButton
                label="Cancel"
                variant="secondary"
                size="sm"
                style={styles.flexPill}
                onPress={() => setConfirmingDiscard(false)}
              />
              <TactileButton
                label="Confirm Discard"
                variant="danger"
                size="sm"
                style={styles.flexPill}
                onPress={handleConfirmDiscard}
              />
            </View>
          </View>
        ) : (
          <TactileButton
            label="Discard Workout"
            variant="danger"
            size="md"
            fullWidth
            disabled={busy}
            leftIcon={<Trash2 size={15} strokeWidth={2} color={palette.dangerInk} />}
            onPress={() => {
              tactile.validationReject();
              setConfirmingDiscard(true);
            }}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 22,
    gap: 16,
  },
  emptyWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  emptyWarningText: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  summaryValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 14,
  },
  section: {
    gap: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionEyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 10.5,
    letterSpacing: 0.9,
  },
  sectionReadout: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 14,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flexPill: {
    flex: 1,
  },
  notesInput: {
    minHeight: 74,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  actionStack: {
    gap: 10,
    paddingTop: 2,
  },
  discardDivider: {
    borderTopWidth: 1,
    paddingTop: 14,
    marginTop: 2,
  },
  confirmDiscardBox: {
    gap: 10,
  },
  confirmDiscardText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  forgottenBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  forgottenCopy: {
    gap: 3,
  },
  forgottenTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  forgottenSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  trimChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  trimChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 12,
  },
});
