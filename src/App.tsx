import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarDays, History, Play } from 'lucide-react';
import { getPlatformVaultRepository, wipePlatformVaultStorage } from './data/platformDatabase';
import { formatElapsedClock } from './domain/formatters';
import type { ImportMode } from './domain/textImport';
import { computeSessionElapsedSeconds } from './domain/timers';
import type { ActiveSession } from './domain/types';
import { setSoundLevel } from './native/audio';
import { setHapticsEnabled } from './native/haptics';
import { useActiveSessionStore } from './state/activeSessionStore';
import { clearPersistedPreferences, usePreferencesStore } from './state/preferencesStore';
import { ThemeProvider, useTheme } from './theme';
import { ActiveWorkoutView } from './web/components/ActiveWorkoutView';
import { HistoryView } from './web/components/HistoryView';
import { OnboardingView } from './web/components/OnboardingView';
import { ProgramsView } from './web/components/ProgramsView';
import { SettingsVaultView } from './web/components/SettingsVaultView';
import { SmartTextImportScreen } from './web/components/SmartTextImportScreen';
import { TrainView } from './web/components/TrainView';
import {
  AmbientWaveCanvas,
  DEPTH,
  prefersReducedMotion,
  RootPointerObserver,
  ScrubbableRail,
  SheetRecessionProvider,
  SPRING,
  TactilePress,
  useSheetRecessionCount,
} from './web/motion';

type MainTab = 'Train' | 'Programs' | 'History';
type OverlayRoute = 'none' | 'activeWorkout' | 'settings' | 'importStudio';

function GeometricTrainIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <rect x="3" y="8" width="2.5" height="8" rx="0.9" />
      <rect x="6.5" y="6.5" width="2.5" height="11" rx="0.9" />
      <rect x="15" y="6.5" width="2.5" height="11" rx="0.9" />
      <rect x="18.5" y="8" width="2.5" height="8" rx="0.9" />
    </svg>
  );
}

const NAV_TABS = [
  { id: 'Train' as const, label: 'Train', icon: <GeometricTrainIcon /> },
  { id: 'Programs' as const, label: 'Programs', icon: <CalendarDays className="w-[18px] h-[18px]" strokeWidth={1.75} /> },
  { id: 'History' as const, label: 'History', icon: <History className="w-[18px] h-[18px]" strokeWidth={1.75} /> },
];

const MiniBarElapsedClock = React.memo(function MiniBarElapsedClock({
  session,
}: {
  readonly session: ActiveSession;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    if (session.isPaused) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session.isPaused, session.id]);

  return <>{formatElapsedClock(computeSessionElapsedSeconds(session, nowMs))}</>;
});

function ArchitecturalBootSplash({
  inkPrimary,
  inkTertiary,
  hairline,
  reduced,
}: {
  readonly inkPrimary: string;
  readonly inkTertiary: string;
  readonly hairline: string;
  readonly reduced: boolean;
}) {
  return (
    <div className="min-h-dvh flex items-center justify-center px-6">
      <div className="flex flex-col items-center text-center gap-4">
        <svg
          width="68"
          height="32"
          viewBox="0 0 68 32"
          fill="none"
          aria-hidden="true"
        >
          {/* Subtle architectural registration hairline */}
          <line x1="2" y1="16" x2="66" y2="16" stroke={hairline} strokeWidth="0.75" />
          {/* Sculptural Barbell Monogram Trace */}
          <motion.path
            d="M14 16H54"
            stroke={inkPrimary}
            strokeWidth="1.5"
            strokeLinecap="round"
            initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.35 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduced ? { duration: 0 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          />
          <motion.rect
            x="9"
            y="8"
            width="4"
            height="16"
            rx="1.2"
            stroke={inkPrimary}
            strokeWidth="1.35"
            initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.25 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduced ? { duration: 0 } : { duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          />
          <motion.rect
            x="15.5"
            y="5.5"
            width="4.5"
            height="21"
            rx="1.3"
            stroke={inkPrimary}
            strokeWidth="1.35"
            initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.25 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduced ? { duration: 0 } : { duration: 0.52, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          />
          <motion.rect
            x="48"
            y="5.5"
            width="4.5"
            height="21"
            rx="1.3"
            stroke={inkPrimary}
            strokeWidth="1.35"
            initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.25 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduced ? { duration: 0 } : { duration: 0.52, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          />
          <motion.rect
            x="55"
            y="8"
            width="4"
            height="16"
            rx="1.2"
            stroke={inkPrimary}
            strokeWidth="1.35"
            initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.25 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduced ? { duration: 0 } : { duration: 0.5, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>

        <motion.div
          initial={reduced ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.32, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-1"
        >
          <div
            className="font-display text-[28px] font-medium tracking-[0.06em] leading-none"
            style={{ color: inkPrimary }}
          >
            HAKI
          </div>
          <div className="text-[12px] tracking-wide" style={{ color: inkTertiary }}>
            Preparing your workouts
          </div>
        </motion.div>
      </div>
    </div>
  );
}

function HakiShell() {
  const { palette, mode } = useTheme();
  const reduced = prefersReducedMotion();
  const sheetOpenCount = useSheetRecessionCount();

  const status = useActiveSessionStore((s) => s.status);
  const activeSession = useActiveSessionStore((s) => s.activeSession);
  const lastCompletedSummary = useActiveSessionStore((s) => s.lastCompletedSummary);
  const onboardingCompleted = usePreferencesStore((s) => s.onboardingCompleted);
  const hapticsEnabled = usePreferencesStore((s) => s.hapticsEnabled);
  const soundLevel = usePreferencesStore((s) => s.soundLevel);

  const [tab, setTab] = useState<MainTab>('Train');
  const [overlay, setOverlay] = useState<OverlayRoute>('none');
  const [importInitialMode, setImportInitialMode] = useState<ImportMode>('history');
  const [dossierExerciseId, setDossierExerciseId] = useState<string | null>(null);
  const [posterWorkoutId, setPosterWorkoutId] = useState<string | null>(null);

  const openImportStudio = (mode: ImportMode = 'history') => {
    setImportInitialMode(mode);
    setOverlay('importStudio');
  };

  const handleSelectTab = (nextTab: MainTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  useEffect(() => {
    setHapticsEnabled(hapticsEnabled);
  }, [hapticsEnabled]);

  useEffect(() => {
    setSoundLevel(soundLevel);
  }, [soundLevel]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [overlay]);

  // Show floating Resume mini-bar ONLY on My Plan & History (never duplicated on Train)
  const showFloatingMiniBar = Boolean(activeSession) && overlay === 'none' && tab !== 'Train';

  const isRecessed = sheetOpenCount > 0 && !reduced;

  let routeKey: string;
  let content: React.ReactNode;

  const errorMessage = useActiveSessionStore((s) => s.errorMessage);
  const hydrate = useActiveSessionStore((s) => s.hydrate);

  if (status === 'loading') {
    routeKey = 'loading';
    content = (
      <ArchitecturalBootSplash
        inkPrimary={palette.inkPrimary}
        inkTertiary={palette.inkTertiary}
        hairline={palette.hairlineStrong}
        reduced={reduced}
      />
    );
  } else if (status === 'error') {
    routeKey = 'error';
    content = (
      <div className="min-h-dvh flex items-center justify-center px-6">
        <div
          className="w-full rounded-[22px] border p-6 text-center space-y-4"
          style={{ backgroundColor: palette.surface, borderColor: palette.hairlineStrong }}
        >
          <div className="font-display text-[22px] font-medium" style={{ color: palette.inkPrimary }}>
            Could not open saved workouts
          </div>
          <p className="text-[13px] leading-relaxed" style={{ color: palette.inkSecondary }}>
            {errorMessage || 'Your browser storage may be full or temporarily unavailable.'}
          </p>
          <div className="flex flex-col gap-2 pt-1">
            <TactilePress
              hapticFeedback="light"
              onPress={() => void hydrate()}
              className="w-full h-[48px] rounded-full text-[14px] font-semibold"
              style={{ backgroundColor: palette.ctaFill, color: palette.ctaInk }}
            >
              Try Again
            </TactilePress>
            <TactilePress
              hapticFeedback="medium"
              onPress={() => {
                wipePlatformVaultStorage();
                clearPersistedPreferences();
                window.location.reload();
              }}
              className="w-full h-[44px] rounded-full border text-[13px] font-medium"
              style={{
                backgroundColor: 'transparent',
                borderColor: palette.hairlineStrong,
                color: palette.inkSecondary,
              }}
            >
              Reset Local Cache &amp; Reload
            </TactilePress>
          </div>
        </div>
      </div>
    );
  } else if (!onboardingCompleted && overlay !== 'settings' && overlay !== 'importStudio') {
    routeKey = 'onboarding';
    content = (
      <OnboardingView
        onComplete={() => handleSelectTab('Train')}
        onOpenImport={(mode = 'baseline') => openImportStudio(mode)}
      />
    );
  } else if (overlay === 'activeWorkout' || lastCompletedSummary) {
    routeKey = 'activeWorkout';
    content = (
      <motion.div
        key="overlay-workout"
        initial={reduced ? false : { opacity: 0, y: 34 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? undefined : { opacity: 0, y: 24 }}
        transition={SPRING.settle}
      >
        <ActiveWorkoutView
          onMinimize={() => setOverlay('none')}
          onWorkoutFinished={() => {
            setOverlay('none');
            handleSelectTab('History');
          }}
          onOpenPoster={(workoutId) => {
            setOverlay('none');
            handleSelectTab('History');
            setPosterWorkoutId(workoutId);
          }}
        />
      </motion.div>
    );
  } else if (overlay === 'importStudio') {
    routeKey = 'importStudio';
    content = (
      <motion.div
        key="overlay-import-studio"
        initial={reduced ? false : { opacity: 0, x: 32 }}
        animate={{ opacity: 1, x: 0 }}
        exit={reduced ? undefined : { opacity: 0, x: 24 }}
        transition={SPRING.tab}
      >
        <SmartTextImportScreen
          initialMode={importInitialMode}
          onBack={() => setOverlay('none')}
        />
      </motion.div>
    );
  } else if (overlay === 'settings') {
    routeKey = 'settings';
    content = (
      <motion.div
        key="overlay-settings"
        initial={reduced ? false : { opacity: 0, x: 32 }}
        animate={{ opacity: 1, x: 0 }}
        exit={reduced ? undefined : { opacity: 0, x: 24 }}
        transition={SPRING.tab}
      >
        <SettingsVaultView
          onBack={() => setOverlay('none')}
          onOpenImport={(mode = 'history') => openImportStudio(mode)}
        />
      </motion.div>
    );
  } else {
    routeKey = 'main';
    const miniBarSetsDone = activeSession
      ? activeSession.exercises.reduce((sum, e) => sum + e.sets.filter((s) => s.isCompleted).length, 0)
      : 0;
    const miniBarSetsTotal = activeSession
      ? activeSession.exercises.reduce((sum, e) => sum + e.sets.length, 0)
      : 0;
    const miniBarPct = miniBarSetsTotal > 0 ? Math.round((miniBarSetsDone / miniBarSetsTotal) * 100) : 0;

    content = (
      <div className="min-h-dvh flex flex-col">
        {/* Top Safe-Area Gradient Scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 z-20 w-full max-w-[430px]"
          style={{
            height: 'max(14px, env(safe-area-inset-top))',
            background: `linear-gradient(180deg, ${palette.canvas} 35%, transparent 100%)`,
          }}
        />

        {/* Synchronous Zero-Flash Tab Stage (0ms blank gap) */}
        <main
          className="flex-1 w-full px-5 overflow-x-clip"
          style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}
        >
          <motion.div
            key={tab}
            initial={reduced ? false : { opacity: 0.72 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          >
            {tab === 'Train' && (
              <TrainView
                onStartWorkout={() => setOverlay('activeWorkout')}
                onOpenSettings={() => setOverlay('settings')}
                onOpenHistory={() => handleSelectTab('History')}
                onOpenLiftDossier={(exerciseId) => {
                  handleSelectTab('History');
                  setDossierExerciseId(exerciseId);
                }}
              />
            )}

            {tab === 'Programs' && (
              <ProgramsView
                hasMiniBar={showFloatingMiniBar}
                onStartWorkout={() => setOverlay('activeWorkout')}
                onOpenImport={(mode = 'baseline') => openImportStudio(mode)}
                onOpenLiftDossier={(exerciseId) => {
                  handleSelectTab('History');
                  setDossierExerciseId(exerciseId);
                }}
              />
            )}

            {tab === 'History' && (
              <HistoryView
                hasMiniBar={showFloatingMiniBar}
                onRepeatWorkout={() => setOverlay('activeWorkout')}
                onGoToTrain={() => handleSelectTab('Train')}
                onOpenImport={(mode = 'retro_session') => openImportStudio(mode)}
                focusedExerciseId={dossierExerciseId}
                onClearFocusedExercise={() => setDossierExerciseId(null)}
                posterWorkoutId={posterWorkoutId}
                onOpenPoster={(workoutId) => setPosterWorkoutId(workoutId)}
                onClosePoster={() => setPosterWorkoutId(null)}
              />
            )}
          </motion.div>
        </main>

        {/* Unified Solid-Masked Bottom Dock (Flush Active Resume Strip + Bottom Navigation Rail — Zero Peeking Gap) */}
        <div
          className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-[430px] pointer-events-none"
          style={{
            paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
            background: `linear-gradient(180deg, transparent 0%, ${palette.canvas} 22%, ${palette.canvas} 100%)`,
          }}
        >
          <div className="px-3 pt-4 flex flex-col gap-2 pointer-events-auto">
            <AnimatePresence initial={false}>
              {showFloatingMiniBar && activeSession && (
                <motion.div
                  initial={reduced ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? undefined : { opacity: 0, y: 10 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
                  <TactilePress
                    hapticFeedback="light"
                    onPress={() => setOverlay('activeWorkout')}
                    className="relative w-full rounded-[16px] border px-3.5 py-2.5 flex items-center justify-between gap-2.5 overflow-hidden"
                    style={{
                      backgroundColor: palette.surfaceElevated,
                      borderColor: palette.hairlineStrong,
                      boxShadow:
                        mode === 'dark'
                          ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 8px 20px rgba(0,0,0,0.48)'
                          : '0 4px 14px rgba(20,21,24,0.10)',
                    }}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-0 left-0 h-[2px] transition-all duration-300"
                      style={{
                        width: `${Math.max(4, miniBarPct)}%`,
                        backgroundColor: palette.sage,
                      }}
                    />
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-[13px] font-semibold truncate"
                        style={{ color: palette.inkPrimary }}
                      >
                        {activeSession.name}
                      </span>
                      <span
                        className="font-mono-num text-[11.5px] shrink-0 whitespace-nowrap"
                        style={{ color: palette.inkTertiary }}
                      >
                        <MiniBarElapsedClock session={activeSession} /> ·{' '}
                        {miniBarSetsDone}/{miniBarSetsTotal}
                      </span>
                    </div>
                    <span
                      className="text-[12.5px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                      style={{ color: palette.sage }}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Resume</span>
                    </span>
                  </TactilePress>
                </motion.div>
              )}
            </AnimatePresence>

            <nav aria-label="Main navigation">
              <ScrubbableRail
                ariaLabel="Main tabs"
                size="nav"
                outerRadius={20}
                padding={5}
                options={NAV_TABS}
                value={tab}
                onChange={handleSelectTab}
              />
            </nav>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="haki-canvas relative min-h-dvh overflow-x-clip flex justify-center"
      style={{
        backgroundColor: palette.canvas,
        color: palette.inkPrimary,
      }}
    >
      {/* Layer 0: Luminous Acoustic Strings Canvas (Auto-Sleeping, razor-sharp behind matte 0.90 cards) */}
      <AmbientWaveCanvas />

      {/* Precision Mobile-Native App Stage (Transparent stage lets 1px strings shine in Light & Dark) */}
      <motion.div
        animate={{
          scale: isRecessed ? DEPTH.viewportRecessedScale : 1,
          borderRadius: isRecessed ? DEPTH.viewportRecessedRadius : 0,
        }}
        transition={SPRING.settle}
        style={{
          transformOrigin: 'center top',
          backgroundColor: 'transparent',
          borderColor: palette.hairline,
          boxShadow:
            mode === 'dark'
              ? '0 0 80px rgba(0,0,0,0.65)'
              : '0 0 50px rgba(20,21,24,0.08)',
        }}
        className="relative z-10 w-full max-w-[430px] min-h-dvh sm:border-x"
      >
        {/* Synchronous zero-flash route mount (eliminates 300-500ms blank-canvas strobe) */}
        <div key={routeKey}>{content}</div>
      </motion.div>
    </div>
  );
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly message: string;
  readonly rescueNotice: string | null;
}

/**
 * Crash-independent emergency backup exporter.
 * Reads raw `haki*` keys directly from `window.localStorage` without touching Zustand
 * or VaultRepository so users can ALWAYS rescue their training data even if the store crashed.
 */
function exportRawEmergencyBackup(): { ok: boolean; note: string } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, note: 'Browser storage is unavailable in this environment.' };
    }
    const keys: Record<string, string> = {};
    let count = 0;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.toLowerCase().includes('haki')) {
        const val = window.localStorage.getItem(k);
        if (val !== null) {
          keys[k] = val;
          count += 1;
        }
      }
    }
    if (count === 0) {
      return { ok: false, note: 'No saved workout data found on this device.' };
    }
    const payload = JSON.stringify(
      {
        format: 'haki-emergency-rescue-v1',
        exportedAt: new Date().toISOString(),
        keyCount: count,
        rawStorage: keys,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    link.href = url;
    link.download = `haki-emergency-backup-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, note: `Saved emergency backup (${count} storage records).` };
  } catch {
    return { ok: false, note: 'Could not export backup from this browser.' };
  }
}

class AppErrorBoundary extends React.Component<
  { readonly children: React.ReactNode },
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = { hasError: false, message: '', rescueNotice: null };

  public static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected rendering issue occurred.',
    };
  }

  private handleEmergencyExport = () => {
    const res = exportRawEmergencyBackup();
    this.setState({ rescueNotice: res.note });
  };

  public override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#0E0F11] text-[#F3F1EA] flex items-center justify-center px-6">
          <div className="w-full max-w-[380px] rounded-[22px] border border-white/15 bg-[#16171B] p-6 text-center space-y-4">
            <h1 className="font-display text-[24px] font-medium">HAKI recovered from an error</h1>
            <p className="text-[13px] text-[#9A9891] leading-relaxed">
              Your logged workouts remain safely saved on this device. Reload to continue right where you left off, or save an emergency backup first.
            </p>
            {this.state.rescueNotice && (
              <p className="text-[12px] text-[#7FAF90] leading-snug">{this.state.rescueNotice}</p>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full h-[48px] rounded-full bg-[#F3F1EA] text-[#0E0F11] text-[14px] font-semibold cursor-pointer"
              >
                Reload HAKI
              </button>
              <button
                type="button"
                onClick={this.handleEmergencyExport}
                className="w-full h-[44px] rounded-full border border-white/20 text-[#F3F1EA] text-[13px] font-medium cursor-pointer"
              >
                Export Emergency Backup
              </button>
              <button
                type="button"
                onClick={() => {
                  wipePlatformVaultStorage();
                  clearPersistedPreferences();
                  window.location.reload();
                }}
                className="w-full h-[44px] rounded-full border border-white/15 text-[#9A9891] text-[13px] font-medium cursor-pointer"
              >
                Reset Local Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const bindRepository = useActiveSessionStore((s) => s.bindRepository);
  const hydrate = useActiveSessionStore((s) => s.hydrate);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const repo = await getPlatformVaultRepository();
        if (!active) return;
        bindRepository(repo);
        await hydrate();
      } catch {
        // Hydrate failure handled via store error state / AppErrorBoundary
      }
    })();
    return () => {
      active = false;
    };
  }, [bindRepository, hydrate]);

  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <SheetRecessionProvider>
          <RootPointerObserver />
          <HakiShell />
        </SheetRecessionProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
