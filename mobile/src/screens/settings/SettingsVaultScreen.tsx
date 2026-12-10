/**
 * HAKI Phase 6 — Settings, Profile, Preferences & Signed Backup Screen
 *
 * Fullscreen Layer 20 view featuring:
 * - Persistent 1:1 profile avatar picker (`Paths.document/haki-media/` with orphan cleanup) & name
 * - Top-aligned 3-card Theme selector (`System / Daylight Paper / Dark Carbon`) triggering Wavefront reveal
 * - 3-step `Off / Subtle / Crisp` ScrubbableRail with instant audio preview (`mixWithOthers`)
 * - Authentic metric/imperial plate inventory display (zero `44.09 lb` artifacts)
 * - Smart Text & CSV Import entry, signed `.haki` v4 export, dry-run verified restore, & double-confirm wipe
 */

import React, { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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
  type ScrubbableRailOption,
} from '../../kit';
import { audio } from '../../native/audio';
import { pickAvatarImage, pickImportDocument, shareTextFile } from '../../native/files';
import { haptics } from '../../native/haptics';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { usePreferencesStore, type SoundLevel } from '../../state/preferencesStore';
import { NATIVE_FONT_FAMILY, TABULAR_NUMS_STYLE, useTheme } from '../../theme';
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
    swatchBg: '#F4F1EA',
    swatchInk: '#1A1A18',
  },
  {
    id: 'dark',
    label: 'Dark Carbon',
    sub: 'Deep gym-floor dark',
    swatchBg: '#121315',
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
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();

  const profile = useActiveSessionStore((s) => s.profile);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const hydrate = useActiveSessionStore((s) => s.hydrate);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const setThemePreference = useActiveSessionStore((s) => s.setThemePreference);
  const setSoundLevel = useActiveSessionStore((s) => s.setSoundLevel);
  const setProfileDisplayName = useActiveSessionStore((s) => s.setProfileDisplayName);
  const setProfileAvatarUri = useActiveSessionStore((s) => s.setProfileAvatarUri);
  const setProfileGoal = useActiveSessionStore((s) => s.setProfileGoal);
  const setGymSetup = useActiveSessionStore((s) => s.setGymSetup);
  const setVolumeLandmarkPreset = useActiveSessionStore((s) => s.setVolumeLandmarkPreset);
  const setOnboardingCompleted = useActiveSessionStore((s) => s.setOnboardingCompleted);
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
  const [notice, setNotice] = useState<{ readonly tone: 'ok' | 'err'; readonly text: string } | null>(
    null
  );
  const [busyExport, setBusyExport] = useState<boolean>(false);
  const [pendingRestore, setPendingRestore] = useState<{
    readonly rawText: string;
    readonly fileName: string;
    readonly mode: RestoreMode;
    readonly plan: RestorePlan;
    readonly summary: BackupDryRunSummary;
  } | null>(null);
  const [committingRestore, setCommittingRestore] = useState<boolean>(false);
  const [wipeStage, setWipeStage] = useState<'idle' | 'confirm1' | 'confirm2'>('idle');
  const [wiping, setWiping] = useState<boolean>(false);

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
    await setProfileDisplayName(cleaned);
  }, [nameDraft, setProfileDisplayName]);

  const handlePickAvatar = useCallback(async () => {
    setNotice(null);
    const res = await pickAvatarImage({ previousAvatarUri: profileAvatarUri });
    if (res.status === 'picked' && res.uri) {
      await setProfileAvatarUri(res.uri);
      haptics.light();
    } else if (res.status === 'permission_denied' || res.status === 'failed') {
      setNotice({ tone: 'err', text: res.message ?? 'Unable to open photo library.' });
    }
  }, [profileAvatarUri, setProfileAvatarUri]);

  const handleRemoveAvatar = useCallback(async () => {
    await setProfileAvatarUri(null);
    haptics.light();
  }, [setProfileAvatarUri]);

  const handleSoundChange = useCallback(
    async (next: SoundLevel) => {
      await setSoundLevel(next);
      if (next !== 'off') {
        void audio.playCue('medium');
      }
    },
    [setSoundLevel]
  );

  const handleUnitChange = useCallback(
    async (nextUnit: WeightUnit) => {
      if (nextUnit === unit) return;
      await updateProfile({ unit: nextUnit });
      haptics.light();
    },
    [unit, updateProfile]
  );

  const handleExportBackup = useCallback(async () => {
    if (busyExport) return;
    const repo = getRepository();
    if (!repo) {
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
        haptics.success();
        setNotice({
          tone: 'ok',
          text: `Signed backup exported (${profile?.workouts.length ?? 0} sessions).`,
        });
      } else {
        setNotice({ tone: 'err', text: res.message });
      }
    } catch (err) {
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
      haptics.light();
    } catch (err) {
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
        haptics.light();
      } catch (err) {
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
      await repo.commitRestore(pendingRestore.plan);
      await hydrate({ forcePreferences: true });
      haptics.success();
      setPendingRestore(null);
      setNotice({
        tone: 'ok',
        text: 'Backup verified and restored cleanly.',
      });
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Restore failed without altering your data.',
      });
    } finally {
      setCommittingRestore(false);
    }
  }, [committingRestore, getRepository, hydrate, pendingRestore]);

  const handleExecuteWipe = useCallback(async () => {
    if (wiping) return;
    setWiping(true);
    try {
      await resetAllData();
      haptics.error();
      setWipeStage('idle');
      onBack();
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
        <Pressable
          onPress={onBack}
          accessibilityLabel="Back"
          style={[
            styles.backBtn,
            { backgroundColor: palette.elevated, borderColor: palette.hairline },
          ]}
        >
          <ChevronLeft size={20} color={palette.textPrimary} strokeWidth={2.2} />
        </Pressable>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
            Settings & Backup
          </Text>
          <Text style={[styles.headerSubtitle, { color: palette.textMuted }]}>
            Profile, gym preferences & signed archives
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 36, 44) },
        ]}
        keyboardShouldPersistTaps="handled"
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
                { color: notice.tone === 'ok' ? palette.accentBright : palette.danger },
              ]}
            >
              {notice.text}
            </Text>
          </View>
        ) : null}

        {/* 1. Profile Identity */}
        <MachinedCard radius={18} padding={16}>
          <View style={styles.cardStack}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>PROFILE</Text>

            <View style={styles.profileRow}>
              <Pressable
                onPress={handlePickAvatar}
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
                  onBlur={handleCommitName}
                  onSubmitEditing={handleCommitName}
                  placeholder="Your name"
                  placeholderTextColor={palette.textDisabled}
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
                      style={[
                        styles.smallActionBtn,
                        { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                      ]}
                    >
                      <Text style={[styles.smallActionText, { color: palette.danger }]}>
                        Remove
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>

            <View style={styles.subSection}>
              <Text style={[styles.subLabel, { color: palette.textMuted }]}>TRAINING FOCUS</Text>
              <View style={styles.chipRow}>
                {GOAL_OPTIONS.map((g) => {
                  const active = profileGoal === g;
                  return (
                    <Pressable
                      key={g}
                      onPress={() => {
                        void setProfileGoal(g);
                        haptics.light();
                      }}
                      style={[
                        styles.flexChip,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.chipText,
                          { color: active ? palette.accentInk : palette.textPrimary },
                        ]}
                      >
                        {g}
                      </Text>
                    </Pressable>
                  );
                })}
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
                  <Pressable
                    key={opt.id}
                    onPress={() => {
                      void setThemePreference(opt.id);
                      haptics.light();
                    }}
                    style={[
                      styles.themeCard,
                      {
                        backgroundColor: palette.well,
                        borderColor: active ? palette.accent : palette.hairline,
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
                  </Pressable>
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
                <Volume2 size={14} color={palette.accentBright} strokeWidth={2} />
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
              onPress={() => {
                void updateProfile({ hapticsEnabled: !hapticsEnabled });
                if (!hapticsEnabled) haptics.medium();
              }}
              style={[
                styles.toggleRow,
                { backgroundColor: palette.well, borderColor: palette.hairline },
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
              <View style={styles.chipRow}>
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
                      onPress={() => {
                        void handleUnitChange(opt.id);
                      }}
                      style={[
                        styles.flexChip,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? palette.accentInk : palette.textPrimary },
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
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>TRAINING PREFERENCES</Text>

            <View style={styles.subSection}>
              <Text style={[styles.subLabel, { color: palette.textMuted }]}>GYM EQUIPMENT</Text>
              <View style={styles.chipRow}>
                {GYM_SETUP_OPTIONS.map((opt) => {
                  const active = gymSetup === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        void setGymSetup(opt.id);
                        haptics.light();
                      }}
                      style={[
                        styles.flexChip,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.chipText,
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

            <View style={styles.subSection}>
              <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                DEFAULT REST TIMER
              </Text>
              <View style={styles.chipRow}>
                {REST_PRESETS.map((opt) => {
                  const active = defaultRestSeconds === opt.sec;
                  return (
                    <Pressable
                      key={opt.sec}
                      onPress={() => {
                        void updateProfile({ defaultRestSeconds: opt.sec });
                        haptics.light();
                      }}
                      style={[
                        styles.flexChip,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          TABULAR_NUMS_STYLE,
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

            <View style={styles.subSection}>
              <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                WEEKLY VOLUME TARGET
              </Text>
              <View style={styles.chipRow}>
                {VOLUME_PRESETS.map((opt) => {
                  const active = volumePreset === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        void setVolumeLandmarkPreset(opt.id);
                        haptics.light();
                      }}
                      style={[
                        styles.flexChip,
                        {
                          backgroundColor: active ? palette.accent : palette.well,
                          borderColor: active ? palette.accent : palette.hairline,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.chipText,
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
          </View>
        </MachinedCard>

        {/* 5. Data Transfer & Signed Backups */}
        <MachinedCard radius={18} padding={16}>
          <View style={styles.cardStack}>
            <Text style={[styles.eyebrow, { color: palette.textMuted }]}>
              DATA TRANSFER & BACKUP
            </Text>

            <Pressable
              onPress={onOpenSmartImport}
              style={[
                styles.navRow,
                { backgroundColor: palette.well, borderColor: palette.hairline },
              ]}
            >
              <View style={styles.navRowLeft}>
                <FileText size={17} color={palette.accentBright} strokeWidth={2} />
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

                  <View style={styles.chipRow}>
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
                          onPress={() => {
                            void handleSwitchRestoreMode(m.id);
                          }}
                          style={[
                            styles.flexChip,
                            {
                              backgroundColor: active ? palette.accent : palette.elevated,
                              borderColor: active ? palette.accent : palette.hairline,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: active ? palette.accentInk : palette.textPrimary },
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

            <Pressable
              onPress={async () => {
                await setOnboardingCompleted(false);
                haptics.light();
                onBack();
              }}
              style={[
                styles.navRow,
                { backgroundColor: palette.well, borderColor: palette.hairline },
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
            <AlertTriangle size={17} color={palette.danger} strokeWidth={2.2} />
            <Text style={[styles.dangerTitle, { color: palette.danger }]}>Reset All Data</Text>
          </View>
          <Text style={[styles.dangerDesc, { color: palette.textSecondary }]}>
            Permanently erases all workouts, personal records, weigh-ins, and custom routines from
            this device. Export a .haki backup first if you want a copy.
          </Text>

          {wipeStage === 'idle' ? (
            <TactileButton
              label="Reset All Data"
              variant="danger"
              fullWidth
              leftIcon={<Trash2 size={15} color={palette.dangerInk} strokeWidth={2.2} />}
              onPress={() => {
                setWipeStage('confirm1');
                haptics.error();
              }}
            />
          ) : wipeStage === 'confirm1' ? (
            <View style={styles.wipeConfirmStack}>
              <Text style={[styles.wipeWarnText, { color: palette.danger }]}>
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
              <Text style={[styles.wipeWarnText, { color: palette.danger }]}>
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
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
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
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 16,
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
    gap: 8,
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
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
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  flexChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  chipText: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 12,
  },
  themeGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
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
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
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
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 13,
    borderWidth: 1,
    padding: 12,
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
