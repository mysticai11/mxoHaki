/**
 * HAKI Native Root-Portal Bottom Sheet Coordinator (Zero-DOM Zustand)
 *
 * Architectural Law:
 * Every HAKI bottom sheet renders inside a single root portal mounted directly inside
 * `<GestureHandlerRootView>` (NEVER inside an unwrapped Android `<Modal>`, which breaks
 * React Native Gesture Handler presses and swipe-to-dismiss gestures on Android).
 */

import { create } from 'zustand';
import type { LoadMode, SetContextTag } from '../domain/core/types';
import type { WeightEntry, WorkoutRecord } from '../domain/types';

export interface SheetPayloadMap {
  readonly exercise_picker: {
    readonly mode: 'add_to_session' | 'swap_in_session' | 'add_to_routine';
    readonly targetExerciseIndex?: number;
    readonly targetDayId?: string;
    readonly currentExerciseId?: string;
  };
  readonly exercise_detail: {
    readonly exerciseId: string;
    readonly exerciseName?: string;
    readonly initialTab?: 'history' | 'cues' | 'prs';
  };
  readonly plate_calculator: {
    readonly initialWeightKg?: number | null;
    readonly exerciseName?: string;
  };
  readonly rest_timer_editor: {
    readonly currentSeconds: number;
    readonly exerciseIndex?: number;
    readonly exerciseName?: string;
  };
  readonly set_context_tags: {
    readonly exerciseIndex: number;
    readonly setIndex: number;
    readonly currentLoadMode?: LoadMode | null;
    readonly currentTags?: readonly SetContextTag[];
    readonly currentRir?: number | null;
  };
  readonly workout_summary: {
    readonly workout: WorkoutRecord;
    readonly prCount: number;
  };
  readonly workout_editor: {
    readonly workoutId: string;
  };
  readonly weight_log: {
    readonly existingEntry?: WeightEntry;
    readonly dateKey?: string;
  };
  readonly measurement_log: {
    readonly entryId?: string;
    readonly dateKey?: string;
  };
  readonly program_switcher: {
    readonly currentProgramId?: string | null;
  };
  readonly text_import: {
    readonly initialMode?: 'baseline' | 'history' | 'retro';
  };
  readonly vault_backup: {
    readonly initialAction?: 'export' | 'restore';
  };
  readonly profile_editor: {
    readonly focusField?: 'name' | 'avatar' | 'goal' | 'gym_setup';
  };
  readonly confirm_dialog: {
    readonly title: string;
    readonly message: string;
    readonly confirmLabel: string;
    readonly cancelLabel?: string;
    readonly destructive?: boolean;
    readonly onConfirmKey:
      | 'discard_session'
      | 'delete_workout'
      | 'delete_weight'
      | 'delete_measurement'
      | 'reset_all_data'
      | 'custom';
    readonly targetId?: string;
  };
}

export type SheetId = keyof SheetPayloadMap;

export type ActiveSheetEntry<K extends SheetId = SheetId> = {
  readonly [P in K]: {
    readonly id: P;
    readonly payload: SheetPayloadMap[P];
    readonly openedAtMs: number;
  };
}[K];

export interface SheetStoreState {
  readonly activeSheet: ActiveSheetEntry | null;
  readonly stack: readonly ActiveSheetEntry[];
  readonly isOpen: boolean;

  /**
   * Opens a sheet in the root portal. If another sheet is already open, pushes the
   * current sheet onto the history stack so `goBackSheet()` can restore it seamlessly.
   */
  openSheet: <K extends SheetId>(id: K, payload: SheetPayloadMap[K]) => void;

  /**
   * Replaces the currently visible sheet in-place without pushing onto the history stack.
   */
  replaceSheet: <K extends SheetId>(id: K, payload: SheetPayloadMap[K]) => void;

  /**
   * Closes the active sheet and restores the previous sheet in the stack (if any).
   */
  goBackSheet: () => void;

  /**
   * Closes the active sheet (and clears the stack).
   */
  closeSheet: () => void;

  /**
   * Alias for closing all sheets immediately (e.g. tab switch or factory reset).
   */
  closeAllSheets: () => void;
}

let externalSheetCloser: (() => void) | null = null;

/**
 * Registers the Phase5OverlayHost closer so opening a sheetStore sheet synchronously
 * dismisses any open Phase5OverlayHost sheet (zero stacked scrims at Layer 9998).
 */
export function registerExternalSheetCloser(fn: (() => void) | null): () => void {
  externalSheetCloser = fn;
  return () => {
    if (externalSheetCloser === fn) {
      externalSheetCloser = null;
    }
  };
}

export const useSheetStore = create<SheetStoreState>((set, get) => ({
  activeSheet: null,
  stack: [],
  isOpen: false,

  openSheet: (id, payload) => {
    externalSheetCloser?.();
    const prev = get().activeSheet;
    const nextEntry = {
      id,
      payload,
      openedAtMs: Date.now(),
    } as ActiveSheetEntry;
    set({
      activeSheet: nextEntry,
      stack: prev ? [...get().stack, prev] : get().stack,
      isOpen: true,
    });
  },

  replaceSheet: (id, payload) => {
    externalSheetCloser?.();
    const nextEntry = {
      id,
      payload,
      openedAtMs: Date.now(),
    } as ActiveSheetEntry;
    set({
      activeSheet: nextEntry,
      isOpen: true,
    });
  },

  goBackSheet: () => {
    const stack = get().stack;
    if (stack.length === 0) {
      set({ activeSheet: null, stack: [], isOpen: false });
      return;
    }
    const previous = stack[stack.length - 1]!;
    set({
      activeSheet: previous,
      stack: stack.slice(0, -1),
      isOpen: true,
    });
  },

  closeSheet: () => {
    set({ activeSheet: null, stack: [], isOpen: false });
  },

  closeAllSheets: () => {
    set({ activeSheet: null, stack: [], isOpen: false });
  },
}));
