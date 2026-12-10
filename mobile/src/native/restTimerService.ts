/**
 * HAKI Native Rest Timer Service (Zero-DOM)
 *
 * Maintains timestamp-anchored `endsAtMs` handoff for active workout rest timers.
 * Persisted source of truth lives in SQLite `rest_timer_state`; this bridge provides
 * the clean hook for future background notification scheduling without DOM dependencies.
 */

export type NativeRestTimerActionType = 'adjust_minus_15' | 'adjust_plus_15' | 'skip' | 'expired';

export interface NativeRestTimerActionEvent {
  readonly action: NativeRestTimerActionType;
  readonly endsAtMs: number;
}

let persistedEndsAtMs: number | null = null;
const actionListeners = new Set<(event: NativeRestTimerActionEvent) => void>();

export const restTimerService = {
  isNativeSupported(): boolean {
    return true;
  },
  async start(endsAtMs: number, _totalSeconds: number, _exerciseName: string | null): Promise<void> {
    persistedEndsAtMs = endsAtMs;
  },
  async update(endsAtMs: number, _totalSeconds: number): Promise<void> {
    persistedEndsAtMs = endsAtMs;
  },
  async stop(): Promise<void> {
    persistedEndsAtMs = null;
  },
  async getPersistedEndsAtMs(): Promise<number | null> {
    return persistedEndsAtMs && persistedEndsAtMs > Date.now() ? persistedEndsAtMs : null;
  },
  emitAction(event: NativeRestTimerActionEvent): void {
    for (const listener of actionListeners) {
      listener(event);
    }
  },
  subscribeToNotificationActions(
    listener: (event: NativeRestTimerActionEvent) => void
  ): () => void {
    actionListeners.add(listener);
    return () => {
      actionListeners.delete(listener);
    };
  },
};
