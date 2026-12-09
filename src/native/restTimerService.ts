export type NativeRestTimerActionType = 'adjust_minus_15' | 'adjust_plus_15' | 'skip' | 'expired';

export interface NativeRestTimerActionEvent {
  readonly action: NativeRestTimerActionType;
  readonly endsAtMs: number;
}

let persistedEndsAtMs: number | null = null;

export const restTimerService = {
  isNativeSupported(): boolean {
    return false;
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
  subscribeToNotificationActions(
    _listener: (event: NativeRestTimerActionEvent) => void
  ): () => void {
    return () => {};
  },
};
