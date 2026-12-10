/**
 * HAKI Native Entry Point — Font-Gated Cold Boot & Deterministic Root Layer Cake
 *
 * Layer Cake (Strict Order):
 *   RootErrorBoundary (wired to exportEmergencyRawBackup)
 *    └─ GestureHandlerRootView (flex: 1)
 *        └─ SafeAreaProvider
 *            └─ ThemeProvider (preferencesStore + RN Appearance)
 *                └─ MotionFieldProvider (flat numeric UI-thread SharedValues)
 *                    └─ Phase5OverlayProvider (Core Gym Loop sheet & workout expansion state)
 *                        └─ RootTouchObserver (passive Gesture.Manual observer)
 *                            ├─ CaptureView (ref={captureRef}, collapsable={false}, bg=L0)
 *                            │   ├─ Layer 0    : AmbientWaveCanvas (Skia + Thermal Sleep)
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
import { StyleSheet, Text, View } from 'react-native';
import * as Font from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HAKI_FONTS } from './src/assets/fontMap';
import { openNativeSqliteDatabase } from './src/data/sqliteDatabase';
import { VaultRepository } from './src/data/vaultRepository';
import { ANATOMY_REGIONS } from './src/graphics/anatomy/anatomyVectors';
import {
  PhysicsSheetPortal,
  RecessedWell,
  RootErrorBoundary,
  TactileButton,
  type SheetDescriptor,
} from './src/kit';
import {
  AmbientWaveCanvas,
  MotionFieldProvider,
  RootTouchObserver,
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
import { audio } from './src/native/audio';
import { deletePersistedMediaFile } from './src/native/files';
import {
  StrengthRecordsSheetBody,
  WeightTrendSheetBody,
} from './src/screens/history/HistorySheets';
import { PosterStudioScreen } from './src/screens/history/PosterStudioScreen';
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
import {
  NATIVE_FONT_FAMILY,
  TABULAR_NUMS_STYLE,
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
  const openSheet = useSheetStore((s) => s.openSheet);
  const closeSheet = useSheetStore((s) => s.closeSheet);

  if (entry.id === 'weight_log') {
    return <LogWeightSheetBody />;
  }

  if (entry.id === 'plate_calculator') {
    const loadKg = entry.payload.initialWeightKg ?? 100;
    const perSide = Math.max(0, (loadKg - 20) / 2);
    return (
      <View style={styles.sheetStack}>
        <RecessedWell radius={14} padding={14}>
          <View style={styles.sheetStatRow}>
            <Text style={[styles.sheetLabel, { color: palette.textMuted }]}>
              Target Bar Load
            </Text>
            <Text
              style={[
                styles.sheetMonoValue,
                TABULAR_NUMS_STYLE,
                { color: palette.textPrimary },
              ]}
            >
              {loadKg.toFixed(1)} kg
            </Text>
          </View>
          <View style={[styles.sheetSep, { backgroundColor: palette.hairline }]} />
          <View style={styles.sheetStatRow}>
            <Text style={[styles.sheetLabel, { color: palette.textMuted }]}>
              Load Per Side (20 kg Bar)
            </Text>
            <Text
              style={[
                styles.sheetMonoValue,
                TABULAR_NUMS_STYLE,
                { color: palette.accentBright },
              ]}
            >
              {perSide.toFixed(2)} kg
            </Text>
          </View>
        </RecessedWell>

        <View style={styles.sheetActions}>
          <TactileButton
            label="Push Stacked Confirm Sheet"
            variant="secondary"
            fullWidth
            onPress={() =>
              openSheet('confirm_dialog', {
                title: 'Stacked Root-Portal Sheet',
                message:
                  'Tap the top-left chevron or press Android Back to return directly to Plate Calculator.',
                confirmLabel: 'Done',
                onConfirmKey: 'custom',
              })
            }
          />
          <TactileButton label="Close Sheet" variant="primary" fullWidth onPress={closeSheet} />
        </View>
      </View>
    );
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
      <Text style={[styles.sheetBody, { color: palette.textSecondary }]}>
        Root-portal sheet ready for Phase 6 feature binding ({entry.id}).
      </Text>
      <TactileButton label="Close" variant="secondary" fullWidth onPress={closeSheet} />
    </View>
  );
}

function HakiLayerCake(): React.ReactElement {
  const { palette } = useTheme();
  const captureRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const { openPhase5Sheet, closePhase5Sheet, expandWorkout, minimizeWorkout } =
    usePhase5Overlay();

  const resolveSheet = useCallback((entry: ActiveSheetEntry): SheetDescriptor => {
    if (entry.id === 'weight_log') {
      return {
        title: 'Log Bodyweight',
        subtitle: 'Latest weigh-in & recent entries',
        content: <SheetContentResolver entry={entry} />,
      };
    }
    if (entry.id === 'plate_calculator') {
      return {
        title: 'Plate Calculator',
        subtitle: entry.payload.exerciseName ?? 'Barbell Load Breakdown',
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
      title: 'HAKI Sheet',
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
                onOpenAddExercise={() => openPhase5Sheet({ id: 'workout_add_exercise' })}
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
                onClose={closePhase5Sheet}
              />
            ),
          };

        case 'workout_add_exercise':
          return {
            title: 'Add Exercise',
            subtitle: 'Append to current session',
            fillHeight: true,
            content: <WorkoutAddExerciseSheetBody onClose={closePhase5Sheet} />,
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
            content: <PosterStudioScreen target={entry.target} onClose={closePhase5Sheet} />,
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
            content: <ChangeSplitSheetBody onClose={closePhase5Sheet} />,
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
    [closePhase5Sheet, expandWorkout, minimizeWorkout, openPhase5Sheet]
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
          {/* Layer 0: Thermal-Sleeping Skia Ambient Wave Canvas */}
          <AmbientWaveCanvas />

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

        // Warm acoustic cues without blocking splash release
        void audio.preload();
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

    return () => {
      mounted = false;
    };
  }, []);

  if (!bootReady) {
    return null;
  }

  return (
    <RootErrorBoundary>
      {fatalBootError ? (
        <BootErrorThrower error={fatalBootError} />
      ) : (
        <GestureHandlerRootView style={styles.flexOne}>
          <SafeAreaProvider>
            <ThemeProvider>
              <MotionFieldProvider>
                <Phase5OverlayProvider>
                  <HakiLayerCake />
                </Phase5OverlayProvider>
              </MotionFieldProvider>
            </ThemeProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      )}
    </RootErrorBoundary>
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
});
