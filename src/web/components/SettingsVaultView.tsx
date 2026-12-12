import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronDown,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { planVaultRestore } from '../../domain/backup/importer';
import { createCounterIdFactory } from '../../domain/core/types';
import { buildCsvImport, exportWorkoutsToCsv, previewCsvImport } from '../../domain/csvTransfer';
import type { VolumeLandmarkPreset } from '../../domain/fatigue';
import { parseNotes, parsedNotesToWorkouts } from '../../domain/notesParser';
import type { ImportMode } from '../../domain/textImport';
import type { GymSetup } from '../../domain/types';
import { wipePlatformVaultStorage } from '../../data/platformDatabase';
import { triggerWebBlobDownload } from '../../native/exportResult';
import { vaultBackupService } from '../../native/vaultBackupService';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import {
  clearPersistedPreferences,
  usePreferencesStore,
} from '../../state/preferencesStore';
import { useTheme } from '../../theme';
import { getInitialsMonogram, processAvatarFileToDataUri } from '../utils/avatarImage';
import {
  CardSurface,
  haptic,
  HelpHint,
  PhysicsSheet,
  pluralize,
  ScrubbableRail,
  SPRING,
  TactilePress,
} from '../motion';

interface SettingsVaultViewProps {
  readonly onBack: () => void;
  readonly onOpenImport?: (mode?: ImportMode) => void;
}

const UNIT_OPTIONS = [
  { id: 'kg', label: 'KG' },
  { id: 'lb', label: 'LB' },
] as const;

const LANDMARK_OPTIONS: readonly { id: VolumeLandmarkPreset; label: string }[] = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
];

const REST_TIMER_OPTIONS = [
  { id: '60', label: '60 sec' },
  { id: '90', label: '90 sec' },
  { id: '120', label: '2 min' },
  { id: '180', label: '3 min' },
] as const;

const GYM_SETUP_OPTIONS: readonly { readonly id: GymSetup; readonly label: string }[] = [
  { id: 'full_gym', label: 'Full Gym' },
  { id: 'barbell_db', label: 'Barbell & DB' },
  { id: 'home_db', label: 'Home DB' },
];

const SOUND_LEVEL_OPTIONS = [
  { id: 'off', label: 'Off' },
  { id: 'subtle', label: 'Subtle' },
  { id: 'crisp', label: 'Crisp' },
] as const;

export function SettingsVaultView({ onBack, onOpenImport }: SettingsVaultViewProps) {
  const { mode, preference, palette, setPreference } = useTheme();
  const unit = usePreferencesStore((s) => s.unit);
  const setUnitLocal = usePreferencesStore((s) => s.setUnit);
  const volumeLandmarkPreset = usePreferencesStore((s) => s.volumeLandmarkPreset);
  const defaultRestSeconds = usePreferencesStore((s) => s.defaultRestSeconds);
  const setDefaultRestLocal = usePreferencesStore((s) => s.setDefaultRestSeconds);
  const soundLevel = usePreferencesStore((s) => s.soundLevel);
  const hapticsEnabled = usePreferencesStore((s) => s.hapticsEnabled);
  const setHapticsEnabledPref = usePreferencesStore((s) => s.setHapticsEnabled);
  const profileDisplayName = usePreferencesStore((s) => s.profileDisplayName);
  const profileAvatarUri = usePreferencesStore((s) => s.profileAvatarUri);
  const gymSetup = usePreferencesStore((s) => s.gymSetup);

  const profile = useActiveSessionStore((s) => s.profile);
  const importBatches = useActiveSessionStore((s) => s.importBatches);
  const undoImportBatch = useActiveSessionStore((s) => s.undoImportBatch);
  const getRepository = useActiveSessionStore((s) => s.getRepository);
  const hydrate = useActiveSessionStore((s) => s.hydrate);
  const updateProfile = useActiveSessionStore((s) => s.updateProfile);
  const setSoundLevel = useActiveSessionStore((s) => s.setSoundLevel);
  const setVolumeLandmarkPreset = useActiveSessionStore((s) => s.setVolumeLandmarkPreset);
  const setGymSetup = useActiveSessionStore((s) => s.setGymSetup);
  const setProfileDisplayName = useActiveSessionStore((s) => s.setProfileDisplayName);
  const setProfileAvatarUri = useActiveSessionStore((s) => s.setProfileAvatarUri);
  const commitImportedWorkouts = useActiveSessionStore((s) => s.commitImportedWorkouts);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState(profileDisplayName);
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const [notesText, setNotesText] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [loadingSample, setLoadingSample] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false);
  const [resetDrawerOpen, setResetDrawerOpen] = useState(false);

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);
  const hakiFileRef = useRef<HTMLInputElement>(null);
  const notifyTimerRef = useRef<number | null>(null);
  const actionLockRef = useRef<boolean>(false);

  useEffect(() => {
    setNameDraft(profileDisplayName);
  }, [profileDisplayName]);

  useEffect(() => {
    return () => {
      if (notifyTimerRef.current !== null) {
        window.clearTimeout(notifyTimerRef.current);
      }
    };
  }, []);

  const notify = (msg: string) => {
    setStatusMessage(msg);
    if (notifyTimerRef.current !== null) {
      window.clearTimeout(notifyTimerRef.current);
    }
    notifyTimerRef.current = window.setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? null : cur));
      notifyTimerRef.current = null;
    }, 5000);
  };

  const handleImportNotes = async () => {
    if (!notesText.trim() || actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const parsed = parseNotes(notesText, { defaultUnit: unit });
      const idFactory = createCounterIdFactory(Date.now());
      const result = parsedNotesToWorkouts(parsed, {
        idFactory,
        profileId: profile?.id ?? 'default',
        customExercises: profile?.customExercises ?? [],
      });
      if (result.workouts.length === 0) {
        notify('No dated workouts found. Start with a date line like "2026-12-01 Push".');
        return;
      }
      await commitImportedWorkouts({ workouts: result.workouts });
      setNotesText('');
      haptic.light();
      notify(`Imported ${pluralize(result.workouts.length, 'workout')} from notes.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not import notes.');
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleExportCsv = () => {
    const csv = exportWorkoutsToCsv(profile?.workouts ?? [], { weightUnit: unit });
    const res = triggerWebBlobDownload(
      `haki-workouts-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
    notify(res.message);
  };

  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const preview = previewCsvImport(text, {
        existingWorkouts: profile?.workouts ?? [],
        customExercises: profile?.customExercises ?? [],
      });
      if (!preview.parsed) {
        notify('Could not read this file. Supports Strong, Hevy, FitNotes, and Haki CSVs.');
        return;
      }
      const built = buildCsvImport(preview.parsed, {
        idFactory: createCounterIdFactory(Date.now()),
        profileId: profile?.id ?? 'default',
        existingWorkouts: profile?.workouts ?? [],
        customExercises: profile?.customExercises ?? [],
        createCustomForUnmatched: true,
      });
      await commitImportedWorkouts({
        workouts: built.workouts,
        newCustomExercises: built.newCustomExercises,
      });
      haptic.light();
      notify(`Imported ${pluralize(built.workouts.length, 'workout')} from ${file.name}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not import CSV file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportEncryptedHaki = async () => {
    if (actionLockRef.current) return;
    const repo = getRepository();
    if (!repo) return;
    actionLockRef.current = true;
    try {
      const bundle = await repo.exportVaultBundle();
      const res = await vaultBackupService.encryptNative(JSON.stringify(bundle), passphrase);
      if (res.status !== 'written' || !res.data) {
        notify(res.message);
        return;
      }
      triggerWebBlobDownload(
        `haki-backup-${new Date().toISOString().slice(0, 10)}.haki`,
        res.data,
        'application/json',
      );
      await updateProfile({ lastBackupAt: new Date().toISOString() });
      setPassphrase('');
      haptic.light();
      notify('Private backup file (.haki) downloaded.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not export backup.');
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleRestoreHakiFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const repo = getRepository();
      if (!repo) return;
      const raw = await file.text();
      if (!raw.trim()) {
        notify('This backup file is empty.');
        return;
      }
      const decryptedStr = raw.includes('"ciphertext"')
        ? await vaultBackupService.decryptHaki(raw, restorePassphrase)
        : raw;
      const bundle = JSON.parse(decryptedStr) as Record<string, unknown>;
      const currentBundle = await repo.exportVaultBundle();
      const plan = planVaultRestore(currentBundle, bundle, 'replace');
      await repo.commitRestore(plan);
      await hydrate({ forcePreferences: true });
      haptic.success();
      notify('Backup restored successfully.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Restore failed — please check your password.');
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadSampleVault = async () => {
    if (loadingSample || actionLockRef.current) return;
    actionLockRef.current = true;
    setLoadingSample(true);
    try {
      const repo = getRepository();
      if (!repo) return;
      const resp = await fetch('/fixtures/sample-vault.json');
      if (!resp.ok) throw new Error('Sample data not found.');
      const bundle = (await resp.json()) as Record<string, unknown>;
      const currentBundle = await repo.exportVaultBundle();
      const plan = planVaultRestore(currentBundle, bundle, 'replace');
      await repo.commitRestore(plan);
      await hydrate({ forcePreferences: true });
      haptic.success();
      notify('Loaded sample workouts, personal bests, and weigh-ins.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load sample data.');
    } finally {
      setLoadingSample(false);
      actionLockRef.current = false;
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || processingAvatar) return;
    setProcessingAvatar(true);
    try {
      const dataUri = await processAvatarFileToDataUri(file);
      await setProfileAvatarUri(dataUri);
      haptic.light();
      notify('Profile photo updated.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update profile photo.');
    } finally {
      setProcessingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    await setProfileAvatarUri(null);
    haptic.tick();
    notify('Profile photo removed.');
  };

  const handleCommitDisplayName = () => {
    const trimmed = nameDraft.trim().slice(0, 32);
    const finalName = trimmed.length > 0 ? trimmed : 'Athlete';
    setNameDraft(finalName);
    if (finalName !== profileDisplayName) {
      void setProfileDisplayName(finalName);
      haptic.tick();
      notify('Display name saved.');
    }
  };

  const handleConfirmResetVault = () => {
    haptic.heavy();
    if (typeof window !== 'undefined') {
      wipePlatformVaultStorage();
      clearPersistedPreferences();
      window.location.reload();
    }
  };

  return (
    <div className="min-h-dvh pb-16">
      <header
        className="sticky top-0 z-20 border-b"
        style={{
          paddingTop: 'max(10px, env(safe-area-inset-top))',
          backgroundColor: palette.tabBarBg,
          borderColor: palette.hairline,
        }}
      >
        <div className="px-5 pb-3 flex items-center gap-3">
          <TactilePress
            hapticFeedback="tick"
            onPress={() => onBack()}
            aria-label="Back"
            className="w-[40px] h-[40px] rounded-full border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.hairline,
              color: palette.inkSecondary,
            }}
          >
            <ArrowLeft className="w-4 h-4" />
          </TactilePress>
          <h1
            className="font-display text-[26px] font-medium leading-none tracking-tight"
            style={{ color: palette.inkPrimary }}
          >
            Settings &amp; Backup
          </h1>
        </div>
      </header>

      <main className="px-5 pt-5 space-y-5">
        <AnimatePresence>
          {statusMessage && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={SPRING.callout}
              className="rounded-[14px] border px-4 py-3 text-[13px] font-medium flex items-center gap-2"
              style={{
                backgroundColor: palette.sageSoft,
                borderColor: palette.sage,
                color: palette.inkPrimary,
              }}
            >
              <Check className="w-4 h-4 shrink-0" style={{ color: palette.sage }} />
              <span>{statusMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Profile & Avatar */}
        <CardSurface
          as="section"
          className="rounded-[20px] border p-5"
          contentClassName="space-y-4"
        >
          <p
            className="font-mono-num text-[10px] uppercase tracking-[0.14em]"
            style={{ color: palette.inkTertiary }}
          >
            Profile &amp; Identity
          </p>

          <input
            ref={avatarFileRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleAvatarFileChange(e)}
            className="hidden"
          />

          <div className="space-y-3">
            <div className="flex items-end gap-3.5">
              <TactilePress
                hapticFeedback="tick"
                disabled={processingAvatar}
                onPress={() => avatarFileRef.current?.click()}
                aria-label="Upload profile photo"
                className="relative w-[60px] h-[60px] rounded-full border shrink-0 overflow-hidden flex items-center justify-center"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                  boxShadow:
                    mode === 'dark'
                      ? 'inset 0 1px 0 rgba(255,255,255,0.1)'
                      : '0 2px 8px rgba(20,21,24,0.08)',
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
                    className="font-display text-[21px] font-medium tracking-tight"
                    style={{ color: palette.inkPrimary }}
                  >
                    {getInitialsMonogram(profileDisplayName)}
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[19px] flex items-center justify-center"
                  style={{
                    backgroundColor:
                      mode === 'dark' ? 'rgba(14,15,17,0.72)' : 'rgba(20,21,24,0.62)',
                  }}
                >
                  <Camera
                    className="w-3 h-3"
                    style={{ color: mode === 'dark' ? palette.inkPrimary : palette.ground }}
                    strokeWidth={2}
                  />
                </span>
              </TactilePress>

              <div className="min-w-0 flex-1">
                <label
                  htmlFor="haki-profile-display-name"
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: palette.inkTertiary }}
                >
                  Display Name
                </label>
                <input
                  id="haki-profile-display-name"
                  type="text"
                  enterKeyHint="done"
                  maxLength={32}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={handleCommitDisplayName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Athlete"
                  className="w-full h-[44px] rounded-[12px] border px-3 text-[16px] font-medium outline-none"
                  style={{
                    backgroundColor: palette.well,
                    borderColor: palette.hairline,
                    color: palette.inkPrimary,
                  }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <TactilePress
                hapticFeedback="tick"
                disabled={processingAvatar}
                onPress={() => avatarFileRef.current?.click()}
                className="h-[40px] px-3.5 rounded-[11px] border text-[12.5px] font-medium flex items-center gap-1.5"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <Camera className="w-3.5 h-3.5" strokeWidth={1.85} />
                <span>
                  {processingAvatar
                    ? 'Saving…'
                    : profileAvatarUri
                      ? 'Change Photo'
                      : 'Upload Photo'}
                </span>
              </TactilePress>

              {profileAvatarUri && (
                <TactilePress
                  hapticFeedback="tick"
                  onPress={() => void handleRemoveAvatar()}
                  aria-label="Remove profile photo"
                  className="h-[40px] px-3 rounded-[11px] border text-[12.5px] font-medium flex items-center gap-1"
                  style={{
                    backgroundColor: 'transparent',
                    borderColor: palette.hairline,
                    color: palette.inkSecondary,
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.85} />
                  <span>Remove</span>
                </TactilePress>
              )}
            </div>
          </div>
        </CardSurface>

        {/* App Preferences */}
        <CardSurface
          as="section"
          className="rounded-[20px] border p-5"
          contentClassName="space-y-4"
        >
          <p
            className="font-mono-num text-[10px] uppercase tracking-[0.14em]"
            style={{ color: palette.inkTertiary }}
          >
            App Preferences
          </p>

          {/* Appearance: System · Daylight Paper · Dark Carbon (Zero truncation on any width) */}
          <div className="space-y-2.5">
            <div>
              <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                Appearance
              </div>
              <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                {preference === 'system'
                  ? `Following device (${mode === 'dark' ? 'Dark Carbon' : 'Daylight Paper'})`
                  : 'Choose System, Daylight Paper, or Dark Carbon'}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 items-stretch">
              <TactilePress
                surfaceVariant="keycap"
                showSpecularRim
                onPress={(origin) => setPreference('system', origin)}
                className="min-w-0 min-h-[72px] px-2 pt-3.5 pb-2.5 rounded-[12px] border text-[12px] font-medium flex flex-col items-center justify-start gap-1.5 text-center leading-tight"
                style={{
                  backgroundColor: preference === 'system' ? palette.surfaceElevated : palette.well,
                  borderColor: preference === 'system' ? palette.inkPrimary : palette.wellBorder,
                  color: preference === 'system' ? palette.inkPrimary : palette.inkSecondary,
                  boxShadow:
                    preference === 'system' ? `0 0 0 1px ${palette.inkPrimary}` : 'none',
                }}
              >
                <Monitor className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                <span className="break-words">System</span>
              </TactilePress>
              <TactilePress
                surfaceVariant="keycap"
                showSpecularRim
                onPress={(origin) => setPreference('light', origin)}
                className="min-w-0 min-h-[72px] px-2 pt-3.5 pb-2.5 rounded-[12px] border text-[12px] font-medium flex flex-col items-center justify-start gap-1.5 text-center leading-tight"
                style={{
                  backgroundColor: preference === 'light' ? palette.surfaceElevated : palette.well,
                  borderColor: preference === 'light' ? palette.inkPrimary : palette.wellBorder,
                  color: preference === 'light' ? palette.inkPrimary : palette.inkSecondary,
                  boxShadow:
                    preference === 'light' ? `0 0 0 1px ${palette.inkPrimary}` : 'none',
                }}
              >
                <Sun className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                <span className="break-words">Daylight Paper</span>
              </TactilePress>
              <TactilePress
                surfaceVariant="keycap"
                showSpecularRim
                onPress={(origin) => setPreference('dark', origin)}
                className="min-w-0 min-h-[72px] px-2 pt-3.5 pb-2.5 rounded-[12px] border text-[12px] font-medium flex flex-col items-center justify-start gap-1.5 text-center leading-tight"
                style={{
                  backgroundColor: preference === 'dark' ? palette.surfaceElevated : palette.well,
                  borderColor: preference === 'dark' ? palette.inkPrimary : palette.wellBorder,
                  color: preference === 'dark' ? palette.inkPrimary : palette.inkSecondary,
                  boxShadow:
                    preference === 'dark' ? `0 0 0 1px ${palette.inkPrimary}` : 'none',
                }}
              >
                <Moon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                <span className="break-words">Dark Carbon</span>
              </TactilePress>
            </div>
          </div>

          {/* Weight Unit */}
          <div className="pt-4 border-t" style={{ borderColor: palette.hairline }}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Weight Unit
                </div>
                <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                  All saved weights convert automatically
                </div>
              </div>
              <div className="w-[118px] shrink-0">
                <ScrubbableRail
                  ariaLabel="Weight unit"
                  size="sm"
                  outerRadius={12}
                  padding={3}
                  options={UNIT_OPTIONS}
                  value={unit}
                  onChange={(u) => {
                    setUnitLocal(u);
                    void updateProfile({ unit: u });
                  }}
                />
              </div>
            </div>
          </div>

          {/* Default Rest Timer */}
          <div className="space-y-2 pt-4 border-t" style={{ borderColor: palette.hairline }}>
            <div>
              <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                Default Rest Timer
              </div>
              <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                Starting countdown after logging a working set
              </div>
            </div>
            <ScrubbableRail
              ariaLabel="Default rest timer"
              size="sm"
              outerRadius={12}
              padding={3}
              options={REST_TIMER_OPTIONS}
              value={
                (['60', '90', '120', '180'] as const).reduce((closest, candidate) =>
                  Math.abs(Number(candidate) - defaultRestSeconds) <
                  Math.abs(Number(closest) - defaultRestSeconds)
                    ? candidate
                    : closest
                )
              }
              onChange={(val) => {
                const secs = Number(val);
                setDefaultRestLocal(secs);
                void updateProfile({ defaultRestSeconds: secs });
              }}
            />
          </div>

          {/* Experience Level */}
          <div className="space-y-2 pt-4 border-t" style={{ borderColor: palette.hairline }}>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Experience Level
                </span>
                <HelpHint
                  label="Experience Level"
                  text="Sets your weekly muscle set goals. Beginners build strength with fewer weekly sets than intermediate or advanced lifters."
                />
              </div>
              <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                Adjusts your weekly set goals for each muscle
              </div>
            </div>
            <ScrubbableRail
              ariaLabel="Experience level"
              size="sm"
              outerRadius={12}
              padding={3}
              options={LANDMARK_OPTIONS}
              value={volumeLandmarkPreset}
              onChange={(preset) => void setVolumeLandmarkPreset(preset)}
            />
          </div>

          {/* Gym Equipment Setup */}
          <div className="space-y-2 pt-4 border-t" style={{ borderColor: palette.hairline }}>
            <div>
              <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                Gym Equipment
              </div>
              <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                Guides Split Balance and Smart Swap exercise suggestions to match your space
              </div>
            </div>
            <ScrubbableRail
              ariaLabel="Gym equipment setup"
              size="sm"
              outerRadius={12}
              padding={3}
              options={GYM_SETUP_OPTIONS}
              value={gymSetup}
              onChange={(next) => void setGymSetup(next)}
            />
          </div>

          {/* Touch Vibration + Rest Timer Sound */}
          <div className="space-y-3 pt-4 border-t" style={{ borderColor: palette.hairline }}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Touch Vibration
                </div>
                <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                  Tactile feedback when adjusting weights and logging sets
                </div>
              </div>
              <TactilePress
                aria-pressed={hapticsEnabled}
                onPress={() => {
                  const next = !hapticsEnabled;
                  setHapticsEnabledPref(next);
                  if (next) haptic.tick();
                  void updateProfile({ hapticsEnabled: next });
                }}
                className="h-[42px] min-w-[74px] px-3.5 rounded-full border text-[12.5px] font-semibold flex items-center justify-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: hapticsEnabled ? palette.surfaceElevated : palette.well,
                  borderColor: hapticsEnabled ? palette.inkPrimary : palette.hairline,
                  color: hapticsEnabled ? palette.inkPrimary : palette.inkTertiary,
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: hapticsEnabled ? palette.sage : palette.hairlineStrong,
                  }}
                />
                <span>{hapticsEnabled ? 'On' : 'Off'}</span>
              </TactilePress>
            </div>

            <div className="space-y-2">
              <div>
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Mechanical Sound
                </div>
                <div className="text-[12px]" style={{ color: palette.inkTertiary }}>
                  Soft dial clicks and rest timer chime without interrupting music
                </div>
              </div>
              <ScrubbableRail
                ariaLabel="Mechanical sound level"
                size="sm"
                outerRadius={12}
                padding={3}
                options={SOUND_LEVEL_OPTIONS}
                value={soundLevel}
                onChange={(nextLevel) => {
                  haptic.previewSoundLevel(nextLevel);
                  void setSoundLevel(nextLevel);
                }}
              />
            </div>
          </div>
        </CardSurface>

        {/* Dedicated Smart Text & CSV Import Studio Card + Recent Batches Undo */}
        {onOpenImport && (
          <CardSurface className="rounded-[20px] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold" style={{ color: palette.inkPrimary }}>
                  Smart Text &amp; CSV Import Studio
                </div>
                <p className="text-[12.5px] mt-0.5 leading-relaxed" style={{ color: palette.inkTertiary }}>
                  Paste gym notes, WhatsApp logs, or Strong, Hevy, and FitNotes CSVs. Set starting baselines or log past sessions right on this device.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <TactilePress
                hapticFeedback="light"
                onPress={() => onOpenImport('baseline')}
                className="min-w-0 min-h-[44px] py-2 px-2.5 rounded-[12px] text-[12px] min-[360px]:text-[12.5px] font-semibold flex items-center justify-center gap-1.5 leading-tight text-center"
                style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Import Baselines</span>
              </TactilePress>
              <TactilePress
                hapticFeedback="tick"
                onPress={() => onOpenImport('history')}
                className="min-w-0 min-h-[44px] py-2 px-2.5 rounded-[12px] border text-[12px] min-[360px]:text-[12.5px] font-semibold flex items-center justify-center gap-1.5 leading-tight text-center"
                style={{
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                }}
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Import History</span>
              </TactilePress>
            </div>

            {importBatches.length > 0 && (
              <div className="pt-2.5 border-t space-y-2" style={{ borderColor: palette.hairline }}>
                <div className="text-[11.5px] font-semibold" style={{ color: palette.inkSecondary }}>
                  Recent Imports (Lossless Undo)
                </div>
                <div
                  className="rounded-[14px] border overflow-hidden"
                  style={{ backgroundColor: palette.well, borderColor: palette.wellBorder }}
                >
                  {importBatches.slice(0, 4).map((batch, idx) => {
                    const baseCount = Object.keys(batch.previousBaselines).length;
                    const label =
                      batch.mode === 'baseline'
                        ? `${pluralize(baseCount, 'baseline')}`
                        : `${pluralize(batch.workoutIds.length, 'session')}`;
                    return (
                      <div key={batch.batchId}>
                        {idx > 0 && (
                          <div className="mx-3 h-px" style={{ backgroundColor: palette.hairline }} />
                        )}
                        <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                          <div className="min-w-0">
                            <div className="font-medium" style={{ color: palette.inkPrimary }}>
                              {batch.mode === 'baseline'
                                ? 'Baselines Import'
                                : batch.mode === 'retro_session'
                                  ? 'Forgot Phone Session'
                                  : 'History Import'}{' '}
                              · {label}
                            </div>
                            <div className="font-mono-num text-[11px]" style={{ color: palette.inkTertiary }}>
                              {batch.createdAt.slice(0, 10)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              haptic.medium();
                              const ok = await undoImportBatch(batch.batchId);
                              if (ok) notify('Import undone and previous data restored.');
                            }}
                            className="h-[32px] px-2.5 rounded-[9px] border text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            style={{
                              backgroundColor: palette.surface,
                              borderColor: palette.hairlineStrong,
                              color: palette.inkPrimary,
                            }}
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardSurface>
        )}

        {/* Import From Text Notes (Collapsible Secondary Drawer) */}
        <section
          className="rounded-[20px] border overflow-hidden"
          style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
        >
          <button
            type="button"
            onClick={() => {
              haptic.tick();
              setNotesDrawerOpen((v) => !v);
            }}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
              <div className="min-w-0">
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Import From Text Notes
                </div>
                <div className="text-[12px] mt-0.5" style={{ color: palette.inkTertiary }}>
                  Paste dated workout logs from Apple Notes or plain text
                </div>
              </div>
            </div>
            <ChevronDown
              className="w-4 h-4 shrink-0 transition-transform duration-200"
              style={{
                color: palette.inkMuted,
                transform: notesDrawerOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </button>

          <AnimatePresence initial={false}>
            {notesDrawerOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div
                  className="px-5 pb-5 pt-3 border-t space-y-3"
                  style={{ borderColor: palette.hairline }}
                >
                  <p className="text-[12.5px] leading-relaxed" style={{ color: palette.inkSecondary }}>
                    Start each session with a date line (for example:{' '}
                    <code className="font-mono-num">2026-12-05 Push</code> then{' '}
                    <code className="font-mono-num">Bench Press 80x8, 80x8</code>).
                  </p>
                  <textarea
                    rows={4}
                    value={notesText}
                    onChange={(e) => setNotesText(e.target.value)}
                    placeholder={
                      '2026-12-05 Push\nBarbell Bench Press 80x8, 80x8, 82.5x6\nIncline Dumbbell Press 30x10, 30x10'
                    }
                    className="w-full rounded-[12px] border p-3 font-mono-num text-[16px] leading-snug outline-none resize-y"
                    style={{
                      backgroundColor: palette.well,
                      borderColor: palette.hairline,
                      color: palette.inkPrimary,
                    }}
                  />
                  <TactilePress
                    hapticFeedback="light"
                    onPress={() => void handleImportNotes()}
                    className="w-full h-[46px] rounded-full border text-[13px] font-semibold"
                    style={{
                      backgroundColor: palette.surfaceElevated,
                      borderColor: palette.hairlineStrong,
                      color: palette.inkPrimary,
                    }}
                  >
                    Import Notes
                  </TactilePress>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Spreadsheet Import / Export (CSV) (Collapsible Secondary Drawer) */}
        <section
          className="rounded-[20px] border overflow-hidden"
          style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
        >
          <button
            type="button"
            onClick={() => {
              haptic.tick();
              setCsvDrawerOpen((v) => !v);
            }}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="w-4 h-4 shrink-0" style={{ color: palette.inkTertiary }} />
              <div className="min-w-0">
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Spreadsheet Import &amp; Export
                </div>
                <div className="text-[12px] mt-0.5" style={{ color: palette.inkTertiary }}>
                  Strong, Hevy, FitNotes, or Haki CSV spreadsheets
                </div>
              </div>
            </div>
            <ChevronDown
              className="w-4 h-4 shrink-0 transition-transform duration-200"
              style={{
                color: palette.inkMuted,
                transform: csvDrawerOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </button>

          <AnimatePresence initial={false}>
            {csvDrawerOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div
                  className="px-5 pb-5 pt-3 border-t space-y-3"
                  style={{ borderColor: palette.hairline }}
                >
                  <p className="text-[12px]" style={{ color: palette.inkSecondary }}>
                    Bring workouts from Strong, Hevy, FitNotes, or export your Haki log.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      ref={csvFileRef}
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => void handleImportCsvFile(e)}
                    />
                    <TactilePress
                      hapticFeedback="tick"
                      onPress={() => csvFileRef.current?.click()}
                      className="min-w-0 min-h-[44px] py-2 px-3 rounded-[12px] border text-[12.5px] min-[360px]:text-[13px] font-medium flex items-center justify-center gap-1.5"
                      style={{
                        borderColor: palette.hairlineStrong,
                        color: palette.inkPrimary,
                        backgroundColor: palette.surfaceElevated,
                      }}
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span>Import CSV</span>
                    </TactilePress>
                    <TactilePress
                      hapticFeedback="tick"
                      onPress={handleExportCsv}
                      className="min-w-0 min-h-[44px] py-2 px-3 rounded-[12px] border text-[12.5px] min-[360px]:text-[13px] font-medium flex items-center justify-center gap-1.5"
                      style={{ borderColor: palette.hairline, color: palette.inkSecondary }}
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Export CSV</span>
                    </TactilePress>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Private Backup File */}
        <section
          className="rounded-[20px] border p-5 space-y-3.5"
          style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
        >
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4" style={{ color: palette.sage }} />
            <p
              className="font-mono-num text-[10px] uppercase tracking-[0.14em]"
              style={{ color: palette.inkTertiary }}
            >
              Private Backup File
            </p>
            <HelpHint
              label="Private Encrypted Backup"
              text="Locks all your workouts, plans, and body weights into a single password-protected .haki file saved only where you choose."
            />
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <input
                type="password"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Create a password (min 8 characters)"
                className="w-full h-[46px] rounded-[12px] border px-3 text-[16px] outline-none"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.hairline,
                  color: palette.inkPrimary,
                }}
              />
              <TactilePress
                hapticFeedback="light"
                onPress={() => void handleExportEncryptedHaki()}
                className="w-full h-[46px] rounded-[12px] text-[13.5px] font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Backup (.haki)</span>
              </TactilePress>
            </div>

            <div className="space-y-2 pt-3 border-t" style={{ borderColor: palette.hairline }}>
              <input
                type="password"
                autoComplete="current-password"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                placeholder="Enter backup password to unlock"
                className="w-full h-[46px] rounded-[12px] border px-3 text-[16px] outline-none"
                style={{
                  backgroundColor: palette.well,
                  borderColor: palette.hairline,
                  color: palette.inkPrimary,
                }}
              />
              <input
                ref={hakiFileRef}
                type="file"
                accept=".haki,.json"
                className="hidden"
                onChange={(e) => void handleRestoreHakiFile(e)}
              />
              <TactilePress
                hapticFeedback="tick"
                onPress={() => hakiFileRef.current?.click()}
                className="w-full h-[44px] rounded-[12px] border text-[13px] font-medium flex items-center justify-center gap-1.5"
                style={{
                  borderColor: palette.hairlineStrong,
                  color: palette.inkPrimary,
                  backgroundColor: palette.surfaceElevated,
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore Backup File</span>
              </TactilePress>
            </div>
          </div>
        </section>

        {/* Sample Workouts */}
        <section
          className="rounded-[20px] border p-5 space-y-3"
          style={{ backgroundColor: palette.surface, borderColor: palette.hairline }}
        >
          <div className="flex items-start gap-2.5">
            <Database className="w-4 h-4 mt-0.5 shrink-0" style={{ color: palette.inkTertiary }} />
            <div>
              <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                Sample Workouts
              </div>
              <div className="text-[12px] mt-0.5 leading-snug" style={{ color: palette.inkTertiary }}>
                Load realistic multi-week workout history, personal bests, and weigh-ins to try every feature.
              </div>
            </div>
          </div>

          <TactilePress
            disabled={loadingSample}
            hapticFeedback="light"
            onPress={() => void handleLoadSampleVault()}
            className="w-full h-[44px] rounded-full border text-[13px] font-medium"
            style={{
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
              backgroundColor: palette.surfaceElevated,
            }}
          >
            {loadingSample ? 'Loading…' : 'Load Sample Workouts'}
          </TactilePress>
        </section>

        {/* Reset App Data (Collapsible Safety Drawer) */}
        <section
          className="rounded-[20px] border overflow-hidden"
          style={{
            backgroundColor: palette.surface,
            borderColor: resetDrawerOpen ? palette.danger : palette.hairline,
          }}
        >
          <button
            type="button"
            onClick={() => {
              haptic.tick();
              setResetDrawerOpen((v) => !v);
            }}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <RotateCcw className="w-4 h-4 shrink-0" style={{ color: palette.danger }} />
              <div className="min-w-0">
                <div className="text-[14px] font-medium" style={{ color: palette.inkPrimary }}>
                  Reset App Data
                </div>
                <div className="text-[12px] mt-0.5" style={{ color: palette.inkTertiary }}>
                  Erase all saved workouts and preferences on this device
                </div>
              </div>
            </div>
            <ChevronDown
              className="w-4 h-4 shrink-0 transition-transform duration-200"
              style={{
                color: palette.inkMuted,
                transform: resetDrawerOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </button>

          <AnimatePresence initial={false}>
            {resetDrawerOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div
                  className="px-5 pb-5 pt-3 border-t space-y-3"
                  style={{
                    borderColor: palette.hairline,
                    backgroundColor: palette.dangerSoft,
                  }}
                >
                  <div className="text-[12.5px] leading-snug" style={{ color: palette.inkSecondary }}>
                    Permanently deletes all workouts, body weights, custom exercises, and settings on this device. Download a private backup first if needed.
                  </div>
                  <TactilePress
                    hapticFeedback="medium"
                    onPress={() => setResetConfirmOpen(true)}
                    className="w-full h-[44px] rounded-full border text-[13px] font-semibold flex items-center justify-center gap-1.5"
                    style={{
                      borderColor: palette.danger,
                      color: palette.danger,
                      backgroundColor: palette.surface,
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Erase All Data</span>
                  </TactilePress>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </main>

      {/* Erase Confirmation PhysicsSheet */}
      <PhysicsSheet
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Erase All Workout Data?"
        subtitle="Download a private backup file first if you want to keep your workout history."
      >
        <div className="space-y-3 pb-2">
          <TactilePress
            hapticFeedback="medium"
            onPress={handleConfirmResetVault}
            className="w-full h-[52px] rounded-full text-[14px] font-semibold"
            style={{
              backgroundColor: palette.danger,
              color: mode === 'dark' ? palette.inkPrimary : palette.ground,
            }}
          >
            Yes, Erase Everything
          </TactilePress>
          <TactilePress
            hapticFeedback="tick"
            onPress={() => setResetConfirmOpen(false)}
            className="w-full h-[46px] rounded-full border text-[14px] font-medium"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.hairlineStrong,
              color: palette.inkPrimary,
            }}
          >
            Cancel
          </TactilePress>
        </div>
      </PhysicsSheet>
    </div>
  );
}
