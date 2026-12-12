/**
 * HAKI Native Entry Point — Font-Gated Cold Boot & Deterministic Root Layer Cake
 *
 * Layer Cake (Strict Order):
 *   RootErrorBoundary (wired to exportEmergencyRawBackup)
 *    └─ GestureHandlerRootView (flex: 1)
 *        └─ SafeAreaProvider
 *            └─ ThemeProvider (preferencesStore + RN Appearance)
 *                └─ MotionDepthProvider (single gravity sensor + volumetric depth engine)
 *                    └─ Phase5OverlayProvider (unified 3-layer depth portal + root BackHandler)
 *                        └─ RootTouchObserver (passive Gesture.Manual observer)
 *                            ├─ CaptureView (ref={captureRef}, collapsable={false}, bg=L0)
 *                            │   ├─ Layer 0    : VolumetricDepthCanvas (Pure Declarative Skia 2.14)
 *                            │   ├─ Layer 10   : AppNavigator (3-Tab Shell + Full-Screen Workout)
 *                            │   ├─ Layer 9998 : PhysicsSheetPortal (sheetStore sheets)
 *                            │   └─ Layer 9998 : Phase5OverlayHost (workout-loop sheets)
 *                            └─ Layer 9999 : WavefrontThemeReveal (Circular Clip + SkImage.dispose)
 *
 * `SplashScreen.preventAutoHideAsync()` is invoked at module top level and
 * `SplashScreen.hideAsync()` ALWAYS runs in an error-safe `finally` path so a boot or
 * hydration failure can never trap the app on the splash screen.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import * as Font from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react-native';
import { HAKI_FONTS } from './src/assets/fontMap';
import {
  exportEmergencyRawBackup,
  openNativeSqliteDatabase,
} from './src/data/sqliteDatabase';
import { VaultRepository } from './src/data/vaultRepository';
import { ANATOMY_REGIONS } from './src/graphics/anatomy/anatomyVectors';
import {
  PhysicsSheetPortal,
  RootErrorBoundary,
  TactileButton,
  type SheetDescriptor,
} from './src/kit';
import {
  MotionDepthProvider,
  RootTouchObserver,
  VolumetricDepthCanvas,
  WavefrontThemeReveal,
} from './src/motion';
import { AppNavigator } from './src/navigation';
import {
  Phase5OverlayHost,
  Phase5OverlayProvider,
  usePhase5Overlay,
  type Phase5SheetDescriptor,
  type Phase5SheetEntry,
} from './src/navigation/Phase5OverlayHost';
import { deletePersistedMediaFile } from './src/native/files';
import { tactile } from './src/native/tactile';
import {
  StrengthRecordsSheetBody,
  WeightTrendSheetBody,
} from './src/screens/history/HistorySheets';
import {
  getPosterTargetKey,
  PosterStudioScreen,
} from './src/screens/history/PosterStudioScreen';
import {
  AddProgramExerciseSheetBody,
  ChangeSplitSheetBody,
  LiftDossierSheetBody,
} from './src/screens/programs/ProgramSheets';
import { SplitBalanceDiffSheet } from './src/screens/programs/SplitBalanceDiffSheet';
import {
  LogWeightSheetBody,
  MuscleDetailSheetBody,
  QuickProfileSheetBody,
} from './src/screens/train/TrainSheets';
import { FinishWorkoutSheet } from './src/screens/workout/FinishWorkoutSheet';
import { PreWorkoutPreviewSheet } from './src/screens/workout/PreWorkoutPreviewSheet';
import {
  OverwriteConfirmSheetBody,
  WorkoutAddExerciseSheetBody,
  WorkoutLiftOptionsSheetBody,
  WorkoutQueueSheetBody,
  WorkoutSwapSheetBody,
} from './src/screens/workout/WorkoutSubSheets';
import { useActiveSessionStore } from './src/state/activeSessionStore';
import { registerAvatarCleanupHandler } from './src/state/preferencesStore';
import { useSheetStore, type ActiveSheetEntry } from './src/state/sheetStore';
import { reconcileRestTimerOnForeground } from './src/state/useRestTimer';
import {
  DARK_CARBON_PALETTE,
  NATIVE_FONT_FAMILY,
  RADII,
  ThemeProvider,
  useTheme,
} from './src/theme';

// Hold native splash screen cleanly until all 11 static .ttf fonts & SQLite hydrate
SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if already prevented or unsupported in test runtime
});

function SheetContentResolver({
  entry,
}: {
  readonly entry: ActiveSheetEntry;
}): React.ReactElement {
  const { palette } = useTheme();
  const closeSheet = useSheetStore((s) => s.closeSheet);

  if (entry.id === 'weight_log') {
    return <LogWeightSheetBody />;
  }

  if (entry.id === 'confirm_dialog') {
    return (
      <View style={styles.sheetStack}>
        <Text style={[styles.sheetBody, { color: palette.textSecondary }]}>
          {entry.payload.message}
        </Text>
        <View style={styles.sheetActions}>
          <TactileButton
            label={entry.payload.confirmLabel}
            variant={entry.payload.destructive ? 'danger' : 'primary'}
            fullWidth
            onPress={closeSheet}
          />
          <TactileButton
            label={entry.payload.cancelLabel ?? 'Cancel'}
            variant="ghost"
            fullWidth
            onPress={closeSheet}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.sheetStack}>
      <TactileButton label="Close" variant="secondary" fullWidth onPress={closeSheet} />
    </View>
  );
}

function HakiLayerCake(): React.ReactElement {
  const { palette } = useTheme();
  const captureRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const {
    pushPhase5Sheet,
    popPhase5Sheet,
    closePhase5Sheet,
    expandWorkout,
    minimizeWorkout,
  } = usePhase5Overlay();

  const resolveSheet = useCallback((entry: ActiveSheetEntry): SheetDescriptor => {
    if (entry.id === 'weight_log') {
      return {
        title: 'Log Bodyweight',
        subtitle: 'Latest weigh-in & recent entries',
        content: <SheetContentResolver entry={entry} />,
      };
    }
    if (entry.id === 'confirm_dialog') {
      return {
        title: entry.payload.title,
        content: <SheetContentResolver entry={entry} />,
      };
    }
    return {
      title: 'HAKI',
      content: <SheetContentResolver entry={entry} />,
    };
  }, []);

  const resolvePhase5Sheet = useCallback(
    (entry: Phase5SheetEntry): Phase5SheetDescriptor => {
      switch (entry.id) {
        case 'pre_workout_preview':
          return {
            title: entry.day.title,
            subtitle: 'Preview & customize before starting',
            fillHeight: true,
            content: (
              <PreWorkoutPreviewSheet
                day={entry.day}
                onClose={closePhase5Sheet}
                onStarted={() => {
                  closePhase5Sheet();
                  expandWorkout();
                }}
              />
            ),
          };

        case 'muscle_detail': {
          const spec = ANATOMY_REGIONS.find((r) => r.id === entry.regionId);
          return {
            title: spec?.label ?? 'Muscle Recovery',
            subtitle: 'Recovery horizon & targeted exercises',
            content: <MuscleDetailSheetBody regionId={entry.regionId} />,
          };
        }

        case 'quick_profile':
          return {
            title: 'Profile & Preferences',
            subtitle: 'Quick gym-floor settings',
            content: <QuickProfileSheetBody onClose={closePhase5Sheet} />,
          };

        case 'finish_workout':
          return {
            title: 'Finish Workout',
            subtitle: 'Review timing & save to vault',
            content: (
              <FinishWorkoutSheet
                onClose={closePhase5Sheet}
                onDiscarded={() => {
                  closePhase5Sheet();
                  minimizeWorkout();
                }}
              />
            ),
          };

        case 'workout_queue':
          return {
            title: 'Session Queue',
            subtitle: 'Jump to or reorder exercises',
            fillHeight: true,
            content: (
              <WorkoutQueueSheetBody
                onClose={closePhase5Sheet}
                onOpenAddExercise={() => pushPhase5Sheet({ id: 'workout_add_exercise' })}
              />
            ),
          };

        case 'workout_swap':
          return {
            title: 'Swap Exercise',
            subtitle: 'Biomechanical matches & catalog search',
            fillHeight: true,
            content: (
              <WorkoutSwapSheetBody
                exerciseIndex={entry.exerciseIndex}
                onClose={popPhase5Sheet}
              />
            ),
          };

        case 'workout_add_exercise':
          return {
            title: 'Add Exercise',
            subtitle: 'Append to current session',
            fillHeight: true,
            content: <WorkoutAddExerciseSheetBody onClose={popPhase5Sheet} />,
          };

        case 'workout_lift_options':
          return {
            title: 'Exercise Options',
            subtitle: 'Set type, rest target & removal',
            content: (
              <WorkoutLiftOptionsSheetBody
                exerciseIndex={entry.exerciseIndex}
                setIndex={entry.setIndex}
                onClose={closePhase5Sheet}
              />
            ),
          };

        case 'overwrite_active_confirm':
          return {
            title: entry.title,
            content: (
              <OverwriteConfirmSheetBody
                message={entry.message}
                confirmLabel={entry.confirmLabel}
                onConfirm={entry.onConfirm}
                onClose={closePhase5Sheet}
              />
            ),
          };

        case 'split_balance_diff':
          return {
            title: 'Balance Your Split',
            subtitle: 'Review weekly volume adjustments',
            fillHeight: true,
            content: (
              <SplitBalanceDiffSheet
                program={entry.program}
                onApprove={entry.onApprove}
                onClose={closePhase5Sheet}
              />
            ),
          };

        case 'poster_studio':
          return {
            title: 'Poster Studio',
            subtitle: 'Customize & export training card',
            fillHeight: true,
            content: (
              <PosterStudioScreen
                key={getPosterTargetKey(entry.target)}
                target={entry.target}
                onClose={closePhase5Sheet}
              />
            ),
          };

        case 'weight_trend':
          return {
            title: 'Weight Trend',
            subtitle: 'Bodyweight log & moving trend',
            fillHeight: true,
            content: <WeightTrendSheetBody />,
          };

        case 'strength_records':
          return {
            title: 'Strength Records',
            subtitle: 'Milestones & personal bests',
            fillHeight: true,
            content: <StrengthRecordsSheetBody />,
          };

        case 'change_split':
          return {
            title: 'Change Split',
            subtitle: 'Switch your weekly training structure',
            fillHeight: true,
            content: (
              <ChangeSplitSheetBody
                onClose={closePhase5Sheet}
                onApplied={entry.onApplied}
              />
            ),
          };

        case 'add_program_exercise':
          return {
            title: 'Add Exercise',
            subtitle: 'Add to this routine day',
            fillHeight: true,
            content: (
              <AddProgramExerciseSheetBody dayId={entry.dayId} onClose={closePhase5Sheet} />
            ),
          };

        case 'lift_dossier':
          return {
            title: 'Exercise Details',
            subtitle: 'Muscles, history & personal bests',
            content: <LiftDossierSheetBody exerciseId={entry.exerciseId} />,
          };
      }
    },
    [closePhase5Sheet, expandWorkout, minimizeWorkout, popPhase5Sheet, pushPhase5Sheet]
  );

  return (
    <RootTouchObserver>
      <View style={styles.layerHost}>
        {/* Solid L0 canvas behind Layer 0 + collapsable={false} for Android makeImageFromView */}
        <View
          ref={captureRef}
          collapsable={false}
          style={[styles.captureRoot, { backgroundColor: palette.bg }]}
        >
          {/* Layer 0: Pure Declarative Skia Volumetric Depth Canvas */}
          <VolumetricDepthCanvas />

          {/* Layer 10: Zero-Flash 3-Tab Shell + Full-Screen Active Workout */}
          <AppNavigator />

          {/* Layer 9998: Unified Android-Safe Root-Portal Bottom Sheets */}
          <PhysicsSheetPortal resolveSheet={resolveSheet} />
          <Phase5OverlayHost resolveSheet={resolvePhase5Sheet} />
        </View>

        {/* Layer 9999: Pre-Captured Circular Skia Theme Wavefront Reveal */}
        <WavefrontThemeReveal captureRef={captureRef} />
      </View>
    </RootTouchObserver>
  );
}

export default function App(): React.ReactElement | null {
  const [bootReady, setBootReady] = useState<boolean>(false);
  const [fatalBootError, setFatalBootError] = useState<Error | null>(null);
  const storeStatus = useActiveSessionStore((s) => s.status);
  const storeError = useActiveSessionStore((s) => s.errorMessage);

  useEffect(() => {
    let mounted = true;

    async function bootstrap(): Promise<void> {
      try {
        registerAvatarCleanupHandler(deletePersistedMediaFile);

        // Preload all 11 static upright .ttf font cuts & open SQLite WAL v5 concurrently
        const [, sqliteHandle] = await Promise.all([
          Font.loadAsync(HAKI_FONTS),
          openNativeSqliteDatabase(),
        ]);

        const repo = new VaultRepository(sqliteHandle.db);
        const store = useActiveSessionStore.getState();
        store.bindRepository(repo);
        await store.hydrate();

        // Warm unified audio-haptics engine without blocking splash release
        void tactile.preload();
      } catch (err) {
        if (mounted) {
          setFatalBootError(
            err instanceof Error ? err : new Error('Failed to initialize HAKI native vault.')
          );
        }
      } finally {
        if (mounted) {
          setBootReady(true);
        }
        // ALWAYS hide native splash so RootErrorBoundary can render on boot failure
        await SplashScreen.hideAsync().catch(() => {
          // Ignore if splash screen was already hidden
        });
      }
    }

    void bootstrap();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        void useActiveSessionStore.getState().flushPendingSessionWrites();
      } else {
        const rest = useActiveSessionStore.getState().restTimer;
        if (rest.endsAtMs !== null && !rest.acknowledged) {
          reconcileRestTimerOnForeground(rest.endsAtMs, () => {
            tactile.restComplete();
          });
        }
      }
    });

    return () => {
      mounted = false;
      appStateSub.remove();
      void tactile.dispose();
    };
  }, []);

  if (!bootReady) {
    return null;
  }

  return (
    <RootErrorBoundary>
      {fatalBootError ? (
        <BootErrorThrower error={fatalBootError} />
      ) : storeStatus === 'error' ? (
        <HydrationRecoveryView message={storeError} />
      ) : (
        <GestureHandlerRootView style={styles.flexOne}>
          <SafeAreaProvider>
            <ThemeProvider>
              <MotionDepthProvider>
                <Phase5OverlayProvider>
                  <HakiLayerCake />
                </Phase5OverlayProvider>
              </MotionDepthProvider>
            </ThemeProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      )}
    </RootErrorBoundary>
  );
}

function HydrationRecoveryView({
  message,
}: {
  readonly message: string | null;
}): React.ReactElement {
  const [retrying, setRetrying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const p = DARK_CARBON_PALETTE;
  const androidTopInset = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0;

  const handleRetry = useCallback(async () => {
    if (retrying) return;
    setRetrying(true);
    setStatusNote(null);
    try {
      const store = useActiveSessionStore.getState();
      if (!store.getRepository()) {
        const sqliteHandle = await openNativeSqliteDatabase();
        store.bindRepository(new VaultRepository(sqliteHandle.db));
      }
      await store.hydrate({ forcePreferences: true });
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : 'Unable to reload local training vault.'
      );
    } finally {
      setRetrying(false);
    }
  }, [retrying]);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    setStatusNote(null);
    try {
      const result = await exportEmergencyRawBackup();
      const formatLabel = result.format ? ` (${result.format})` : '';
      setStatusNote(
        result.status === 'shared'
          ? `Emergency backup exported${formatLabel}: ${result.message}`
          : result.message
      );
    } catch (err) {
      setStatusNote(
        err instanceof Error ? `Backup failed: ${err.message}` : 'Emergency backup failed.'
      );
    } finally {
      setExporting(false);
    }
  }, [exporting]);

  return (
    <View
      style={[
        styles.recoveryRoot,
        { backgroundColor: p.bg, paddingTop: androidTopInset + 20 },
      ]}
    >
      <View
        style={[
          styles.recoveryCard,
          { backgroundColor: p.surface, borderColor: p.borderStrong },
        ]}
      >
        <View
          style={[
            styles.recoveryBadge,
            { backgroundColor: p.dangerSoft, borderColor: p.dangerBorder },
          ]}
        >
          <AlertTriangle size={22} strokeWidth={2} color={p.danger} />
        </View>

        <Text style={[styles.recoveryTitle, { color: p.textPrimary }]}>
          Could not load your training data
        </Text>
        <Text style={[styles.recoveryBody, { color: p.textSecondary }]}>
          Your SQLite database file is still intact on this device. Retry loading or save an
          emergency backup copy first.
        </Text>

        {message ? (
          <View
            style={[
              styles.recoveryErrorBox,
              { backgroundColor: p.well, borderColor: p.hairline },
            ]}
          >
            <Text style={[styles.recoveryErrorText, { color: p.textMuted }]} numberOfLines={4}>
              {message}
            </Text>
          </View>
        ) : null}

        {statusNote ? (
          <Text style={[styles.recoveryStatus, { color: p.accentBright }]}>{statusNote}</Text>
        ) : null}

        <View style={styles.sheetActions}>
          <Pressable
            disabled={retrying}
            onPress={() => {
              void handleRetry();
            }}
            accessibilityRole="button"
            accessibilityLabel="Retry Loading"
            style={[
              styles.recoveryPrimaryBtn,
              { backgroundColor: p.ctaBg, opacity: retrying ? 0.6 : 1 },
            ]}
          >
            <RotateCcw size={16} strokeWidth={2} color={p.ctaText} />
            <Text style={[styles.recoveryPrimaryLabel, { color: p.ctaText }]}>
              {retrying ? 'Retrying...' : 'Retry Loading'}
            </Text>
          </Pressable>

          <Pressable
            disabled={exporting}
            onPress={() => {
              void handleExport();
            }}
            accessibilityRole="button"
            accessibilityLabel="Export Emergency Backup"
            style={[
              styles.recoverySecondaryBtn,
              {
                backgroundColor: p.elevated,
                borderColor: p.borderStrong,
                opacity: exporting ? 0.6 : 1,
              },
            ]}
          >
            <Download size={16} strokeWidth={2} color={p.textPrimary} />
            <Text style={[styles.recoverySecondaryLabel, { color: p.textPrimary }]}>
              {exporting ? 'Exporting Backup...' : 'Export Emergency Backup'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function BootErrorThrower({ error }: { readonly error: Error }): never {
  throw error;
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  layerHost: {
    flex: 1,
    position: 'relative',
  },
  captureRoot: {
    flex: 1,
    position: 'relative',
  },
  sheetStack: {
    gap: 14,
  },
  sheetStatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetSep: {
    height: 1,
    marginVertical: 10,
  },
  sheetLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  sheetMonoValue: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 16,
  },
  sheetBody: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  sheetActions: {
    gap: 10,
  },
  recoveryRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  recoveryCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 22,
    gap: 14,
  },
  recoveryBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recoveryTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    lineHeight: 28,
  },
  recoveryBody: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  recoveryErrorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  recoveryErrorText: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  recoveryStatus: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  recoveryPrimaryBtn: {
    height: 50,
    borderRadius: RADII.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  recoveryPrimaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  recoverySecondaryBtn: {
    height: 48,
    borderRadius: RADII.button,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  recoverySecondaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
});
