/**
 * HAKI Native Settings, Profile, Preferences & Signed Backup Screen (Layer 20 Fullscreen)
 *
 * Guarantees:
 * - Theme cards route through `useTheme().setThemePreference(id, { x, y })` so Wavefront reveal
 *   plays AND persists to SQLite (`UX-027`).
 * - `Off / Subtle / Crisp` sound preview routes strictly through `tactile.previewSoundLevel()`.
 * - Unsaved `nameDraft` flushes cleanly on top Back tap and centralized Android `BackHandler` (`UX-028`).
 * - Denied avatar permission shows an inline `Open Settings` action (`Linking.openSettings()`, `UX-025`).
 * - `"Re-run Guided Setup"` guards active sessions and opens a cancellable overlay without clearing
 *   `onboardingCompleted` (`UX-021`).
 * - Chip rows wrap cleanly on `320dp` phones (`UX-024`) and danger text uses WCAG 2.2 AA `dangerText`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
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
  AlertTriangle,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Moon,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react-native';
import type { RestorePlan } from '../../domain/backup/importer';
import type { VolumeLandmarkPreset } from '../../domain/fatigue';
import type {
  BackupDryRunSummary,
  GymSetup,
  ProfileGoal,
  RestoreMode,
  ThemePreference,
  WeightUnit,
} from '../../domain/types';
import {
  MachinedCard,
  RecessedWell,
  ScrubbableRail,
  TactileButton,
  TactilePressable,
  type ScrubbableRailOption,
} from '../../kit';
import { pickAvatarImage, pickImportDocument, shareTextFile } from '../../native/files';
import { tactile } from '../../native/tactile';
import {
  capturePreDestructiveVaultSnapshot,
  formatSnapshotRelativeTime,
  readPreDestructiveRollbackSnapshot,
  type PreDestructiveRollbackSnapshot,
} from '../../native/vaultBackupService';
import { usePhase5Overlay } from '../../navigation/Phase5OverlayHost';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore, type SoundLevel } from '../../state/preferencesStore';
import {
  NATIVE_FONT_FAMILY,
  SPACING,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../../theme';
import { getAuthenticPlateDisplayLabels } from '../shared/phase6Helpers';

export interface SettingsVaultScreenProps {
  readonly onBack: () => void;
  readonly onOpenSmartImport: () => void;
}

const SOUND_OPTIONS: readonly ScrubbableRailOption<SoundLevel>[] = [
  { value: 'off', label: 'Off' },
  { value: 'subtle', label: 'Subtle' },
  { value: 'crisp', label: 'Crisp' },
];

const THEME_OPTIONS: readonly {
  readonly id: ThemePreference;
  readonly label: string;
  readonly sub: string;
  readonly swatchBg: string;
  readonly swatchInk: string;
}[] = [
  {
    id: 'system',
    label: 'System',
    sub: 'Follows device',
    swatchBg: '#23252A',
    swatchInk: '#F5F4F0',
  },
  {
    id: 'light',
    label: 'Daylight Paper',
    sub: 'Warm studio paper',
    swatchBg: '#F4F2EC',
    swatchInk: '#1A1A18',
  },
  {
    id: 'dark',
    label: 'Dark Carbon',
    sub: 'Deep gym-floor dark',
    swatchBg: '#0B0C0F',
    swatchInk: '#F5F4F0',
  },
];

const GOAL_OPTIONS: readonly ProfileGoal[] = ['Hypertrophy', 'Strength', 'Recomp', 'General'];

const GYM_SETUP_OPTIONS: readonly { readonly id: GymSetup; readonly label: string }[] = [
  { id: 'full_gym', label: 'Full Gym' },
  { id: 'barbell_db', label: 'Barbell & DB' },
  { id: 'home_db', label: 'Home DB' },
];

const REST_PRESETS: readonly { readonly sec: number; readonly label: string }[] = [
  { sec: 60, label: '1:00' },
  { sec: 90, label: '1:30' },
  { sec: 120, label: '2:00' },
  { sec: 150, label: '2:30' },
  { sec: 180, label: '3:00' },
];

const VOLUME_PRESETS: readonly { readonly id: VolumeLandmarkPreset; readonly label: string }[] = [
  { id: 'beginner', label: 'Starter' },
  { id: 'intermediate', label: 'Balanced' },
  { id: 'advanced', label: 'High Volume' },
];

export function SettingsVaultScreen({
  onBack,
  onOpenSmartImport,
}: SettingsVaultScreenProps): React.ReactElement {
  const { palette, setThemePreference: applyThemeWavefront } = useTheme();
  const insets = useSafeAreaInsets();
  const { openFullscreenOverlay, registerOverlayBackHandler } = usePhase5Overlay();

  const profile = useActiveSessionStore((s) => s.profile);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const hydrate = useActiveSessionStore((s) => s.hydrate);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const setSoundLevel = useActiveSessionStore((s) => s.setSoundLevel);
  const setProfileDisplayName = useActiveSessionStore((s) => s.setProfileDisplayName);
  const setProfileAvatarUri = useActiveSessionStore((s) => s.setProfileAvatarUri);
  const setProfileGoal = useActiveSessionStore((s) => s.setProfileGoal);
  const setGymSetup = useActiveSessionStore((s) => s.setGymSetup);
  const setVolumeLandmarkPreset = useActiveSessionStore((s) => s.setVolumeLandmarkPreset);
  const resetAllData = useActiveSessionStore((s) => s.resetAllData);

  const themePreference = usePreferencesStore((s) => s.themePreference);
  const soundLevel = usePreferencesStore((s) => s.soundLevel);
  const hapticsEnabled = usePreferencesStore((s) => s.hapticsEnabled);
  const unit = usePreferencesStore((s) => s.unit);
  const defaultRestSeconds = usePreferencesStore((s) => s.defaultRestSeconds);
  const profileDisplayName = usePreferencesStore((s) => s.profileDisplayName);
  const profileAvatarUri = usePreferencesStore((s) => s.profileAvatarUri);
  const profileGoal = usePreferencesStore((s) => s.profileGoal);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);
  const volumePreset = usePreferencesStore((s) => s.volumeLandmarkPreset);

  const [nameDraft, setNameDraft] = useState<string>(
    profileDisplayName || profile?.name || 'Athlete'
  );
  const [notice, setNotice] = useState<{
    readonly tone: 'ok' | 'err';
    readonly text: string;
    readonly showOpenSettings?: boolean;
  } | null>(null);
  const [busyExport, setBusyExport] = useState<boolean>(false);
  const [pendingRestore, setPendingRestore] = useState<{
    readonly rawText: string;
    readonly fileName: string;
    readonly mode: RestoreMode;
    readonly plan: RestorePlan;
    readonly summary: BackupDryRunSummary;
  } | null>(null);
  const [committingRestore, setCommittingRestore] = useState<boolean>(false);
  const [safetySnapshot, setSafetySnapshot] =
    useState<PreDestructiveRollbackSnapshot | null>(null);
  const [confirmingRollback, setConfirmingRollback] = useState<boolean>(false);
  const [restoringRollback, setRestoringRollback] = useState<boolean>(false);
  const [confirmRerunSetup, setConfirmRerunSetup] = useState<boolean>(false);
  const [wipeStage, setWipeStage] = useState<'idle' | 'confirm1' | 'confirm2'>('idle');
  const [wiping, setWiping] = useState<boolean>(false);

  const refreshSafetySnapshot = useCallback(async () => {
    const snap = await readPreDestructiveRollbackSnapshot();
    setSafetySnapshot(snap);
  }, []);

  useEffect(() => {
    void refreshSafetySnapshot();
  }, [refreshSafetySnapshot]);

  const authenticPlates = useMemo(() => getAuthenticPlateDisplayLabels(unit), [unit]);

  const initials = useMemo(() => {
    const clean = (nameDraft || 'H').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }, [nameDraft]);

  const handleCommitName = useCallback(async () => {
    const cleaned = nameDraft.trim() || 'Athlete';
    setNameDraft(cleaned);
    if (cleaned !== (profileDisplayName || profile?.name || 'Athlete')) {
      await setProfileDisplayName(cleaned);
    }
  }, [nameDraft, profile?.name, profileDisplayName, setProfileDisplayName]);

  const handleBackPress = useCallback(() => {
    void handleCommitName();
    tactile.navTap();
    onBack();
  }, [handleCommitName, onBack]);

  // Flush unsaved nameDraft on Android hardware Back as well (`UX-028`)
  useEffect(() => {
    registerOverlayBackHandler(() => {
      void handleCommitName();
      return false;
    });
    return () => registerOverlayBackHandler(null);
  }, [handleCommitName, registerOverlayBackHandler]);

  const handlePickAvatar = useCallback(async () => {
    setNotice(null);
    const res = await pickAvatarImage({ previousAvatarUri: profileAvatarUri });
    if (res.status === 'picked' && res.uri) {
      await setProfileAvatarUri(res.uri);
      tactile.navTap();
    } else if (res.status === 'permission_denied') {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: res.message ?? 'Photo library permission is required to choose an avatar.',
        showOpenSettings: true,
      });
    } else if (res.status === 'failed') {
      tactile.validationReject();
      setNotice({ tone: 'err', text: res.message ?? 'Unable to open photo library.' });
    }
  }, [profileAvatarUri, setProfileAvatarUri]);

  const handleRemoveAvatar = useCallback(async () => {
    await setProfileAvatarUri(null);
    tactile.hydraulicRelease();
  }, [setProfileAvatarUri]);

  const handleSoundChange = useCallback(
    async (next: SoundLevel) => {
      await setSoundLevel(next);
      if (next !== 'off') {
        await tactile.previewSoundLevel(next);
      }
    },
    [setSoundLevel]
  );

  const handleUnitChange = useCallback(
    async (nextUnit: WeightUnit) => {
      if (nextUnit === unit) return;
      await updateProfile({ unit: nextUnit });
      tactile.navTap();
    },
    [unit, updateProfile]
  );

  const handleExportBackup = useCallback(async () => {
    if (busyExport) return;
    const repo = getRepository();
    if (!repo) {
      tactile.validationReject();
      setNotice({ tone: 'err', text: 'Storage is still initializing. Try again in a moment.' });
      return;
    }
    setBusyExport(true);
    setNotice(null);
    try {
      const nowIso = new Date().toISOString();
      const bundle = await repo.exportVaultBundle(nowIso);
      const dateSlug = nowIso.slice(0, 10);
      const res = await shareTextFile({
        fileName: `haki-backup-${dateSlug}.haki`,
        content: JSON.stringify(bundle, null, 2),
        mimeType: 'application/json',
        dialogTitle: 'Export Signed HAKI Backup',
      });
      if (res.status === 'shared') {
        await updateProfile({ lastBackupAt: nowIso });
        tactile.setLatch(1.0, false);
        setNotice({
          tone: 'ok',
          text: `Signed backup exported (${profile?.workouts.length ?? 0} sessions).`,
        });
      } else {
        tactile.validationReject();
        setNotice({ tone: 'err', text: res.message });
      }
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to export backup.',
      });
    } finally {
      setBusyExport(false);
    }
  }, [busyExport, getRepository, profile?.workouts.length, updateProfile]);

  const handlePickRestoreFile = useCallback(async () => {
    const repo = getRepository();
    if (!repo) return;
    setNotice(null);
    const picked = await pickImportDocument();
    if (picked.status !== 'picked' || !picked.text) {
      if (picked.status === 'unsupported_format' || picked.status === 'failed') {
        tactile.validationReject();
        setNotice({ tone: 'err', text: picked.message ?? 'Could not read backup file.' });
      }
      return;
    }
    try {
      const { plan, summary } = await repo.previewRestore({
        rawInput: picked.text,
        mode: 'merge',
      });
      setPendingRestore({
        rawText: picked.text,
        fileName: picked.name ?? 'backup.haki',
        mode: 'merge',
        plan,
        summary,
      });
      tactile.navTap();
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Backup file failed integrity verification and was not imported.',
      });
    }
  }, [getRepository]);

  const handleSwitchRestoreMode = useCallback(
    async (nextMode: RestoreMode) => {
      if (!pendingRestore || pendingRestore.mode === nextMode) return;
      const repo = getRepository();
      if (!repo) return;
      try {
        const { plan, summary } = await repo.previewRestore({
          rawInput: pendingRestore.rawText,
          mode: nextMode,
        });
        setPendingRestore({
          ...pendingRestore,
          mode: nextMode,
          plan,
          summary,
        });
        tactile.navTap();
      } catch (err) {
        tactile.validationReject();
        setNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Could not prepare restore preview.',
        });
      }
    },
    [getRepository, pendingRestore]
  );

  const handleCommitRestore = useCallback(async () => {
    if (!pendingRestore || committingRestore) return;
    const repo = getRepository();
    if (!repo) return;
    setCommittingRestore(true);
    setNotice(null);
    try {
      // Silently capture a rolling safety snapshot before applying an external .haki restore (R4.1)
      await capturePreDestructiveVaultSnapshot(repo);
      await repo.commitRestore(pendingRestore.plan);
      await hydrate({ forcePreferences: true });
      await refreshSafetySnapshot();
      tactile.setLatch(1.0, false);
      setPendingRestore(null);
      setNotice({
        tone: 'ok',
        text: 'Backup verified and restored cleanly.',
      });
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Restore failed without altering your data.',
      });
    } finally {
      setCommittingRestore(false);
    }
  }, [committingRestore, getRepository, hydrate, pendingRestore, refreshSafetySnapshot]);

  const handleConfirmRollbackRestore = useCallback(async () => {
    if (!safetySnapshot || restoringRollback) return;
    const repo = getRepository();
    if (!repo) return;
    setRestoringRollback(true);
    setNotice(null);
    try {
      // Guardrail 1: Do NOT overwrite haki-rollback-latest.haki when restoring from it;
      // retain the snapshot cleanly until a newer pre-destructive action overwrites it.
      const { plan } = await repo.previewRestore({
        rawInput: safetySnapshot.rawJson,
        mode: 'replace',
      });
      await repo.commitRestore(plan);
      await hydrate({ forcePreferences: true });
      tactile.setLatch(1.0, false);
      setConfirmingRollback(false);
      setNotice({
        tone: 'ok',
        text: 'Previous safety snapshot restored cleanly.',
      });
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Could not restore the safety snapshot without altering your data.',
      });
    } finally {
      setRestoringRollback(false);
    }
  }, [getRepository, hydrate, restoringRollback, safetySnapshot]);

  const handleRequestRerunSetup = useCallback(() => {
    if (activeSession) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: 'Finish or discard your active workout before re-running Guided Setup.',
      });
      return;
    }
    tactile.navTap();
    setConfirmRerunSetup((v) => !v);
  }, [activeSession]);

  const handleConfirmRerunSetup = useCallback(() => {
    void handleCommitName();
    tactile.navTap();
    setConfirmRerunSetup(false);
    openFullscreenOverlay({ id: 'onboarding', allowDismiss: true });
  }, [handleCommitName, openFullscreenOverlay]);

  const handleExecuteWipe = useCallback(async () => {
    if (wiping) return;
    setWiping(true);
    try {
      await resetAllData();
      tactile.validationReject();
      setWipeStage('idle');
      onBack();
    } catch (err) {
      tactile.validationReject();
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to erase device data.',
      });
    } finally {
      setWiping(false);
    }
  }, [onBack, resetAllData, wiping]);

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
          onPress={handleBackPress}
          hitSlop={8}
          pressedScale={0.92}
          accessibilityRole="button"
          accessibilityLabel="Back"
          contentStyle={[
            styles.backBtn,
            { backgroundColor: palette.elevated, borderColor: palette.hairline },
          ]}
        >
          <ChevronLeft size={20} color={palette.textPrimary} strokeWidth={2.2} />
        </TactilePressable>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
            Settings & Backup
          </Text>
          <Text style={[styles.headerSubtitle, { color: palette.textMuted }]}>
            Profile, gym preferences & signed archives
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.scroll}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 36, 44) },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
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
                  {
                    color: notice.tone === 'ok' ? palette.accentBright : palette.dangerText,
                  },
                ]}
              >
                {notice.text}
              </Text>
              {notice.showOpenSettings ? (
                <View style={styles.noticeActionWrap}>
                  <TactileButton
                    label="Open Settings"
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      void Linking.openSettings();
                    }}
                  />
                </View>
              ) : null}
            </View>
          ) : null}

          {/* 1. Profile Identity */}
          <MachinedCard radius={18} padding={16}>
            <View style={styles.cardStack}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>PROFILE</Text>

              <View style={styles.profileRow}>
                <Pressable
                  onPress={handlePickAvatar}
                  accessibilityRole="button"
                  accessibilityLabel="Choose profile photo"
                  style={[
                    styles.avatarCircle,
                    {
                      backgroundColor: palette.accentSoft,
                      borderColor: palette.borderStrong,
                    },
                  ]}
                >
                  {profileAvatarUri ? (
                    <Image source={{ uri: profileAvatarUri }} style={styles.avatarImage} />
                  ) : (
                    <Text style={[styles.avatarInitials, { color: palette.accentBright }]}>
                      {initials}
                    </Text>
                  )}
                </Pressable>

                <View style={styles.profileMetaCol}>
                  <TextInput
                    value={nameDraft}
                    onChangeText={setNameDraft}
                    onBlur={() => void handleCommitName()}
                    onSubmitEditing={() => void handleCommitName()}
                    placeholder="Your name"
                    placeholderTextColor={palette.textDisabled}
                    accessibilityLabel="Display name"
                    returnKeyType="done"
                    style={[
                      styles.nameInput,
                      {
                        color: palette.textPrimary,
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                      },
                    ]}
                  />
                  <View style={styles.avatarActionsRow}>
                    <Pressable
                      onPress={handlePickAvatar}
                      accessibilityRole="button"
                      style={[
                        styles.smallActionBtn,
                        { backgroundColor: palette.well, borderColor: palette.hairline },
                      ]}
                    >
                      <Camera size={13} color={palette.accentBright} strokeWidth={2} />
                      <Text style={[styles.smallActionText, { color: palette.textPrimary }]}>
                        {profileAvatarUri ? 'Change Photo' : 'Add Photo'}
                      </Text>
                    </Pressable>
                    {profileAvatarUri ? (
                      <Pressable
                        onPress={handleRemoveAvatar}
                        accessibilityRole="button"
                        style={[
                          styles.smallActionBtn,
                          {
                            backgroundColor: palette.dangerSoft,
                            borderColor: palette.danger,
                          },
                        ]}
                      >
                        <Text style={[styles.smallActionText, { color: palette.dangerText }]}>
                          Remove
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.subSection}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                  TRAINING FOCUS
                </Text>
                <View style={styles.goalGrid}>
                  {[GOAL_OPTIONS.slice(0, 2), GOAL_OPTIONS.slice(2, 4)].map((pair, rowIdx) => (
                    <View key={`goal_row_${rowIdx}`} style={styles.goalGridRow}>
                      {pair.map((g) => {
                        const active = profileGoal === g;
                        return (
                          <Pressable
                            key={g}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active, checked: active }}
                            onPress={() => {
                              void setProfileGoal(g);
                              tactile.navTap();
                            }}
                            style={[
                              styles.goalChip,
                              {
                                backgroundColor: active ? palette.textPrimary : palette.well,
                                borderColor: active ? palette.textPrimary : palette.borderSubtle,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: active ? palette.bg : palette.textPrimary },
                              ]}
                            >
                              {g}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </MachinedCard>

          {/* 2. Appearance — Top-Aligned 3-Card Wavefront Theme Selector */}
          <MachinedCard radius={18} padding={16}>
            <View style={styles.cardStack}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>APPEARANCE</Text>
              <View style={styles.themeGrid}>
                {THEME_OPTIONS.map((opt) => {
                  const active = themePreference === opt.id;
                  return (
                    <TactilePressable
                      key={opt.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active, checked: active }}
                      accessibilityLabel={`${opt.label} theme`}
                      pressedScale={0.96}
                      onPress={(e) => {
                        tactile.navTap();
                        applyThemeWavefront(opt.id, {
                          x: e.nativeEvent.pageX,
                          y: e.nativeEvent.pageY,
                        });
                      }}
                      style={styles.themeCardSlot}
                      contentStyle={[
                        styles.themeCard,
                        {
                          backgroundColor: active ? palette.copperSoft : palette.well,
                          borderColor: active ? palette.copper : palette.borderSubtle,
                          borderWidth: active ? 1.5 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.themeSwatch,
                          {
                            backgroundColor: opt.swatchBg,
                            borderColor: palette.hairline,
                          },
                        ]}
                      >
                        {opt.id === 'system' ? (
                          <Smartphone size={16} color={opt.swatchInk} strokeWidth={2} />
                        ) : opt.id === 'light' ? (
                          <Sun size={16} color={opt.swatchInk} strokeWidth={2} />
                        ) : (
                          <Moon size={16} color={opt.swatchInk} strokeWidth={2} />
                        )}
                      </View>
                      <Text style={[styles.themeCardTitle, { color: palette.textPrimary }]}>
                        {opt.label}
                      </Text>
                      <Text style={[styles.themeCardSub, { color: palette.textMuted }]}>
                        {opt.sub}
                      </Text>
                    </TactilePressable>
                  );
                })}
              </View>
            </View>
          </MachinedCard>

          {/* 3. Audio, Haptics & Units */}
          <MachinedCard radius={18} padding={16}>
            <View style={styles.cardStack}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                FEEDBACK & WEIGHT UNITS
              </Text>

              <View style={styles.subSection}>
                <View style={styles.inlineLabelRow}>
                  <Volume2 size={14} color={palette.textSecondary} strokeWidth={2} />
                  <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                    MECHANICAL SOUND CUES
                  </Text>
                </View>
                <ScrubbableRail
                  options={SOUND_OPTIONS}
                  value={soundLevel}
                  onChange={(lvl) => {
                    void handleSoundChange(lvl);
                  }}
                  accessibilityLabel="Sound feedback level"
                />
              </View>

              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: hapticsEnabled }}
                onPress={() => {
                  const nextVal = !hapticsEnabled;
                  void updateProfile({ hapticsEnabled: nextVal });
                  if (nextVal) tactile.magneticSnap();
                }}
                style={[
                  styles.toggleRow,
                  {
                    borderTopColor: palette.borderSubtle,
                    borderBottomColor: palette.borderSubtle,
                  },
                ]}
              >
                <View style={styles.toggleTextCol}>
                  <Text style={[styles.toggleTitle, { color: palette.textPrimary }]}>
                    Tactile Haptics
                  </Text>
                  <Text style={[styles.toggleSub, { color: palette.textMuted }]}>
                    Subtle ticks on weight dials, set logs, and rest completion
                  </Text>
                </View>
                <View
                  style={[
                    styles.checkBox,
                    {
                      backgroundColor: hapticsEnabled ? palette.accent : 'transparent',
                      borderColor: hapticsEnabled ? palette.accent : palette.borderStrong,
                    },
                  ]}
                >
                  {hapticsEnabled ? (
                    <Check size={13} color={palette.accentInk} strokeWidth={2.5} />
                  ) : null}
                </View>
              </Pressable>

              <View style={styles.subSection}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>WEIGHT UNIT</Text>
                <View style={styles.chipRowWrap}>
                  {(
                    [
                      { id: 'kg' as const, label: 'Kilograms (kg)' },
                      { id: 'lb' as const, label: 'Pounds (lb)' },
                    ] as const
                  ).map((opt) => {
                    const active = unit === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          void handleUnitChange(opt.id);
                        }}
                        style={[
                          styles.wrapChip,
                          {
                            backgroundColor: active ? palette.textPrimary : palette.well,
                            borderColor: active ? palette.textPrimary : palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? palette.bg : palette.textPrimary },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <RecessedWell radius={12} padding={10}>
                  <Text style={[styles.plateCaption, { color: palette.textMuted }]}>
                    Standard {unit === 'lb' ? 'imperial' : 'metric'} plates
                  </Text>
                  <View style={styles.plateChipWrap}>
                    {authenticPlates.map((label) => (
                      <View
                        key={label}
                        style={[
                          styles.plateChip,
                          { backgroundColor: palette.elevated, borderColor: palette.hairline },
                        ]}
                      >
                        <Text
                          style={[
                            styles.plateChipText,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textPrimary },
                          ]}
                        >
                          {label}
                        </Text>
                      </View>
                    ))}
                  </View>
                </RecessedWell>
              </View>
            </View>
          </MachinedCard>

          {/* 4. Gym Setup, Rest Timer & Weekly Volume Target */}
          <MachinedCard radius={18} padding={16}>
            <View style={styles.cardStack}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                TRAINING PREFERENCES
              </Text>

              <View style={styles.subSection}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                  GYM EQUIPMENT
                </Text>
                <View style={styles.chipRowWrap}>
                  {GYM_SETUP_OPTIONS.map((opt) => {
                    const active = gymSetup === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          void setGymSetup(opt.id);
                          tactile.navTap();
                        }}
                        style={[
                          styles.wrapChip,
                          {
                            backgroundColor: active ? palette.textPrimary : palette.well,
                            borderColor: active ? palette.textPrimary : palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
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

              <View style={styles.subSection}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                  DEFAULT REST TIMER
                </Text>
                <View style={styles.chipRowWrap}>
                  {REST_PRESETS.map((opt) => {
                    const active = defaultRestSeconds === opt.sec;
                    return (
                      <Pressable
                        key={opt.sec}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          void updateProfile({ defaultRestSeconds: opt.sec });
                          tactile.navTap();
                        }}
                        style={[
                          styles.wrapChipCompact,
                          {
                            backgroundColor: active ? palette.textPrimary : palette.well,
                            borderColor: active ? palette.textPrimary : palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            TABULAR_NUMS_STYLE,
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

              <View style={styles.subSection}>
                <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                  WEEKLY VOLUME TARGET
                </Text>
                <View style={styles.chipRowWrap}>
                  {VOLUME_PRESETS.map((opt) => {
                    const active = volumePreset === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active, checked: active }}
                        onPress={() => {
                          void setVolumeLandmarkPreset(opt.id);
                          tactile.navTap();
                        }}
                        style={[
                          styles.wrapChip,
                          {
                            backgroundColor: active ? palette.textPrimary : palette.well,
                            borderColor: active ? palette.textPrimary : palette.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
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
            </View>
          </MachinedCard>

          {/* 5. Data Transfer & Signed Backups */}
          <MachinedCard radius={18} padding={16}>
            <View style={styles.cardStack}>
              <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
                DATA TRANSFER & BACKUP
              </Text>

              <Pressable
                onPress={() => {
                  void handleCommitName();
                  tactile.navTap();
                  onOpenSmartImport();
                }}
                accessibilityRole="button"
                style={[
                  styles.navRowHairline,
                  { borderBottomColor: palette.borderSubtle },
                ]}
              >
                <View style={styles.navRowLeft}>
                  <FileText size={17} color={palette.textSecondary} strokeWidth={2} />
                  <View style={styles.navRowTextCol}>
                    <Text style={[styles.navRowTitle, { color: palette.textPrimary }]}>
                      Import Notes or CSV
                    </Text>
                    <Text style={[styles.navRowSub, { color: palette.textMuted }]}>
                      Bring in phone notes, Strong, Hevy, or FitNotes logs
                    </Text>
                  </View>
                </View>
                <ChevronRight size={18} color={palette.textMuted} strokeWidth={2} />
              </Pressable>

              <View style={styles.backupActionsRow}>
                <View style={styles.backupActionHalf}>
                  <TactileButton
                    label={busyExport ? 'Exporting…' : 'Export .haki'}
                    variant="secondary"
                    fullWidth
                    disabled={busyExport}
                    leftIcon={<Download size={15} color={palette.textPrimary} strokeWidth={2} />}
                    onPress={handleExportBackup}
                  />
                </View>
                <View style={styles.backupActionHalf}>
                  <TactileButton
                    label="Restore Backup"
                    variant="secondary"
                    fullWidth
                    leftIcon={<Upload size={15} color={palette.textPrimary} strokeWidth={2} />}
                    onPress={handlePickRestoreFile}
                  />
                </View>
              </View>

              {/* Verified Dry-Run Restore Confirmation Card */}
              {pendingRestore ? (
                <RecessedWell radius={14} padding={12}>
                  <View style={styles.restorePreviewStack}>
                    <View style={styles.restoreHeadRow}>
                      <ShieldCheck size={16} color={palette.accentBright} strokeWidth={2.2} />
                      <Text style={[styles.restoreHeadTitle, { color: palette.textPrimary }]}>
                        Verified: {pendingRestore.fileName}
                      </Text>
                    </View>
                    <Text style={[styles.restoreStats, { color: palette.textSecondary }]}>
                      {pendingRestore.summary.workoutsAdded} new sessions ·{' '}
                      {pendingRestore.summary.workoutsUpdated} updated ·{' '}
                      {pendingRestore.summary.weighInsAdded} weigh-ins
                    </Text>

                    <View style={styles.chipRowWrap}>
                      {(
                        [
                          { id: 'merge' as const, label: 'Merge with Current' },
                          { id: 'replace' as const, label: 'Replace Everything' },
                        ] as const
                      ).map((m) => {
                        const active = pendingRestore.mode === m.id;
                        return (
                          <Pressable
                            key={m.id}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active, checked: active }}
                            onPress={() => {
                              void handleSwitchRestoreMode(m.id);
                            }}
                            style={[
                              styles.wrapChip,
                              {
                                backgroundColor: active ? palette.textPrimary : palette.elevated,
                                borderColor: active ? palette.textPrimary : palette.borderSubtle,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: active ? palette.bg : palette.textPrimary },
                              ]}
                            >
                              {m.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.backupActionsRow}>
                      <View style={styles.backupActionHalf}>
                        <TactileButton
                          label="Cancel"
                          variant="ghost"
                          fullWidth
                          onPress={() => setPendingRestore(null)}
                        />
                      </View>
                      <View style={styles.backupActionHalf}>
                        <TactileButton
                          label={committingRestore ? 'Restoring…' : 'Confirm Restore'}
                          variant="primary"
                          fullWidth
                          disabled={committingRestore}
                          onPress={handleCommitRestore}
                        />
                      </View>
                    </View>
                  </View>
                </RecessedWell>
              ) : null}

              {/* Conditional Rolling Pre-Destructive Safety Snapshot Recovery (R4.1) */}
              {safetySnapshot ? (
                <>
                  <Pressable
                    onPress={() => {
                      tactile.navTap();
                      setConfirmingRollback((v) => !v);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Restore Previous Safety Snapshot"
                    style={[
                      styles.navRowHairline,
                      styles.navRowHairlineTop,
                      {
                        borderTopColor: palette.borderSubtle,
                        borderBottomColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <View style={styles.navRowLeft}>
                      <RotateCcw size={16} color={palette.copperText} strokeWidth={2} />
                      <View style={styles.navRowTextCol}>
                        <Text style={[styles.navRowTitle, { color: palette.textPrimary }]}>
                          Restore Previous Safety Snapshot
                        </Text>
                        <Text
                          style={[
                            styles.navRowSub,
                            TABULAR_NUMS_STYLE,
                            { color: palette.textMuted },
                          ]}
                        >
                          {formatSnapshotRelativeTime(safetySnapshot.savedAtMs)} · Undo last
                          restore, import, or split change
                        </Text>
                      </View>
                    </View>
                    <ChevronRight size={18} color={palette.textMuted} strokeWidth={2} />
                  </Pressable>

                  {confirmingRollback ? (
                    <RecessedWell radius={12} padding={12}>
                      <View style={styles.rerunConfirmStack}>
                        <Text style={[styles.restoreStats, { color: palette.textSecondary }]}>
                          Restore your vault to the safety snapshot captured before your last
                          major change? This snapshot stays saved until overwritten by a future
                          restore, import, or split swap.
                        </Text>
                        <View style={styles.backupActionsRow}>
                          <View style={styles.backupActionHalf}>
                            <TactileButton
                              label="Cancel"
                              variant="ghost"
                              size="sm"
                              fullWidth
                              disabled={restoringRollback}
                              onPress={() => setConfirmingRollback(false)}
                            />
                          </View>
                          <View style={styles.backupActionHalf}>
                            <TactileButton
                              label={
                                restoringRollback ? 'Restoring…' : 'Restore Safety Snapshot'
                              }
                              variant="primary"
                              size="sm"
                              fullWidth
                              disabled={restoringRollback}
                              onPress={() => void handleConfirmRollbackRestore()}
                            />
                          </View>
                        </View>
                      </View>
                    </RecessedWell>
                  ) : null}
                </>
              ) : null}

              <Pressable
                onPress={handleRequestRerunSetup}
                accessibilityRole="button"
                style={[
                  styles.navRowHairlineLast,
                  !safetySnapshot && styles.navRowHairlineTop,
                  { borderTopColor: palette.borderSubtle },
                ]}
              >
                <View style={styles.navRowLeft}>
                  <View style={styles.navRowTextCol}>
                    <Text style={[styles.navRowTitle, { color: palette.textPrimary }]}>
                      Re-run Guided Setup
                    </Text>
                    <Text style={[styles.navRowSub, { color: palette.textMuted }]}>
                      Revisit starting bodyweight, gym equipment, and split selection
                    </Text>
                  </View>
                </View>
                <ChevronRight size={18} color={palette.textMuted} strokeWidth={2} />
              </Pressable>

              {confirmRerunSetup ? (
                <RecessedWell radius={12} padding={12}>
                  <View style={styles.rerunConfirmStack}>
                    <Text style={[styles.restoreStats, { color: palette.textSecondary }]}>
                      Guided Setup lets you adjust starting preferences and choose a fresh split.
                      Your workout history stays intact, and you can cancel anytime.
                    </Text>
                    <View style={styles.backupActionsRow}>
                      <View style={styles.backupActionHalf}>
                        <TactileButton
                          label="Cancel"
                          variant="ghost"
                          size="sm"
                          fullWidth
                          onPress={() => setConfirmRerunSetup(false)}
                        />
                      </View>
                      <View style={styles.backupActionHalf}>
                        <TactileButton
                          label="Open Setup"
                          variant="primary"
                          size="sm"
                          fullWidth
                          onPress={handleConfirmRerunSetup}
                        />
                      </View>
                    </View>
                  </View>
                </RecessedWell>
              ) : null}
            </View>
          </MachinedCard>

          {/* 6. Danger Zone — Visually Separated Crimson Reset with Double Confirmation */}
          <View
            style={[
              styles.dangerCard,
              {
                backgroundColor: palette.dangerSoft,
                borderColor: palette.danger,
              },
            ]}
          >
            <View style={styles.dangerHead}>
              <AlertTriangle size={17} color={palette.dangerText} strokeWidth={2.2} />
              <Text style={[styles.dangerTitle, { color: palette.dangerText }]}>
                Reset All Data
              </Text>
            </View>
            <Text style={[styles.dangerDesc, { color: palette.textSecondary }]}>
              Permanently erases all workouts, personal records, weigh-ins, and custom routines
              from this device. Export a .haki backup first if you want a copy.
            </Text>

            {wipeStage === 'idle' ? (
              <TactileButton
                label="Reset All Data"
                variant="danger"
                fullWidth
                leftIcon={<Trash2 size={15} color={palette.dangerInk} strokeWidth={2.2} />}
                onPress={() => {
                  setWipeStage('confirm1');
                  tactile.validationReject();
                }}
              />
            ) : wipeStage === 'confirm1' ? (
              <View style={styles.wipeConfirmStack}>
                <Text style={[styles.wipeWarnText, { color: palette.dangerText }]}>
                  Are you sure? This removes every workout and setting on this phone.
                </Text>
                <View style={styles.backupActionsRow}>
                  <View style={styles.backupActionHalf}>
                    <TactileButton
                      label="Cancel"
                      variant="secondary"
                      fullWidth
                      onPress={() => setWipeStage('idle')}
                    />
                  </View>
                  <View style={styles.backupActionHalf}>
                    <TactileButton
                      label="Continue"
                      variant="danger"
                      fullWidth
                      onPress={() => setWipeStage('confirm2')}
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.wipeConfirmStack}>
                <Text style={[styles.wipeWarnText, { color: palette.dangerText }]}>
                  Final confirmation: tap Erase Everything to reset HAKI to a blank slate.
                </Text>
                <View style={styles.backupActionsRow}>
                  <View style={styles.backupActionHalf}>
                    <TactileButton
                      label="Keep My Data"
                      variant="secondary"
                      fullWidth
                      onPress={() => setWipeStage('idle')}
                    />
                  </View>
                  <View style={styles.backupActionHalf}>
                    <TactileButton
                      label={wiping ? 'Erasing…' : 'Erase Everything'}
                      variant="danger"
                      fullWidth
                      disabled={wiping}
                      onPress={handleExecuteWipe}
                    />
                  </View>
                </View>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
    gap: 16,
  },
  noticeBanner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  noticeText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  noticeActionWrap: {
    alignSelf: 'flex-start',
  },
  cardStack: {
    gap: 14,
  },
  eyebrow: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.9,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
  },
  profileMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  nameInput: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
  },
  avatarActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  smallActionText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  subSection: {
    gap: 8,
  },
  inlineLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 10,
    letterSpacing: 0.7,
  },
  goalGrid: {
    gap: 8,
  },
  goalGridRow: {
    flexDirection: 'row',
    gap: 8,
  },
  goalChip: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  chipRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  wrapChip: {
    flexGrow: 1,
    minWidth: 88,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  wrapChipCompact: {
    flexGrow: 1,
    minWidth: 52,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  chipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
    textAlign: 'center',
  },
  themeGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  themeCardSlot: {
    flex: 1,
  },
  themeCard: {
    flex: 1,
    borderRadius: 14,
    padding: 10,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    gap: 6,
  },
  themeSwatch: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeCardTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
    lineHeight: 16,
  },
  themeCardSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 10,
    lineHeight: 13,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 13,
    paddingHorizontal: 2,
  },
  toggleTextCol: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  toggleSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11,
    lineHeight: 15,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plateCaption: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 11,
    marginBottom: 8,
  },
  plateChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  plateChip: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  plateChipText: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 11,
  },
  navRowHairline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 2,
    borderBottomWidth: 1,
  },
  navRowHairlineTop: {
    borderTopWidth: 1,
  },
  navRowHairlineLast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 13,
    paddingBottom: 4,
    paddingHorizontal: 2,
  },
  navRowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  navRowTextCol: {
    flex: 1,
    gap: 2,
  },
  navRowTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  navRowSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11,
    lineHeight: 15,
  },
  backupActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  backupActionHalf: {
    flex: 1,
  },
  restorePreviewStack: {
    gap: 10,
  },
  rerunConfirmStack: {
    gap: 10,
  },
  restoreHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  restoreHeadTitle: {
    flex: 1,
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 13,
  },
  restoreStats: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  dangerCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    marginTop: 4,
  },
  dangerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dangerTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 15,
  },
  dangerDesc: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  wipeConfirmStack: {
    gap: 10,
  },
  wipeWarnText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
    lineHeight: 17,
  },
});
