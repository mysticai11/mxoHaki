/**
 * HAKIV2 Timestamp-Derived Session & Rest Timer Engine — 100% Pure TypeScript
 *
 * Fixes Phase 0 Defects:
 * - Elapsed session time is ALWAYS derived from persisted timestamps
 *   (`startedAtMs`, `isPaused`, `pausedAtMs`, `accumulatedPausedMs`) against `nowMs`.
 * - Rest timer explicitly transitions to `status: 'expired'` when `endsAtMs <= nowMs`
 *   and `acknowledged === false`, so cold restarts NEVER silently drop completed rest alerts.
 */

import type { ActiveSession, RestTimerSnapshot, RestTimerState } from '../types';

export function computeSessionElapsedSeconds(
  session: Pick<ActiveSession, 'startedAtMs' | 'isPaused' | 'pausedAtMs' | 'accumulatedPausedMs'> | null | undefined,
  nowMs: number
): number {
  if (!session || !Number.isFinite(session.startedAtMs) || session.startedAtMs <= 0) {
    return 0;
  }
  const endPoint =
    session.isPaused && session.pausedAtMs !== null && Number.isFinite(session.pausedAtMs)
      ? session.pausedAtMs
      : nowMs;
  const pausedMs = Math.max(0, Number(session.accumulatedPausedMs) || 0);
  return Math.max(0, Math.floor((endPoint - session.startedAtMs - pausedMs) / 1000));
}

export function computeSessionDurationMinutes(
  session: Pick<ActiveSession, 'startedAtMs' | 'isPaused' | 'pausedAtMs' | 'accumulatedPausedMs'>,
  nowMs: number
): number {
  const seconds = computeSessionElapsedSeconds(session, nowMs);
  return Math.max(1, Math.round(seconds / 60));
}

export function pauseActiveSession(session: ActiveSession, nowMs: number): ActiveSession {
  if (session.isPaused) return session;
  return {
    ...session,
    isPaused: true,
    pausedAtMs: nowMs,
  };
}

export function resumeActiveSession(session: ActiveSession, nowMs: number): ActiveSession {
  if (!session.isPaused) return session;
  const pauseDelta =
    session.pausedAtMs !== null && Number.isFinite(session.pausedAtMs)
      ? Math.max(0, nowMs - session.pausedAtMs)
      : 0;
  return {
    ...session,
    isPaused: false,
    pausedAtMs: null,
    accumulatedPausedMs: Math.max(0, session.accumulatedPausedMs) + pauseDelta,
  };
}

export function createIdleRestTimerState(): RestTimerState {
  return {
    endsAtMs: null,
    totalSeconds: 0,
    startedAtMs: null,
    exerciseName: null,
    acknowledged: true,
  };
}

export function startRestTimer(
  durationSeconds: number,
  nowMs: number,
  exerciseName: string | null = null
): RestTimerState {
  const safeDuration = Math.max(5, Math.round(durationSeconds));
  return {
    startedAtMs: nowMs,
    endsAtMs: nowMs + safeDuration * 1000,
    totalSeconds: safeDuration,
    exerciseName,
    acknowledged: false,
  };
}

export function adjustRestTimer(
  state: RestTimerState,
  deltaSeconds: number,
  nowMs: number
): RestTimerState {
  if (state.endsAtMs === null || state.acknowledged) {
    return state;
  }
  const currentRemainingMs = Math.max(0, state.endsAtMs - nowMs);
  const nextRemainingMs = Math.max(0, currentRemainingMs + deltaSeconds * 1000);
  if (nextRemainingMs === 0) {
    return {
      ...state,
      endsAtMs: nowMs,
      acknowledged: false,
    };
  }
  const nextTotalSeconds = Math.max(
    state.totalSeconds,
    Math.ceil(nextRemainingMs / 1000)
  );
  return {
    ...state,
    endsAtMs: nowMs + nextRemainingMs,
    totalSeconds: nextTotalSeconds,
    acknowledged: false,
  };
}

export function acknowledgeRestTimer(state: RestTimerState): RestTimerState {
  return {
    ...state,
    endsAtMs: null,
    startedAtMs: null,
    totalSeconds: 0,
    acknowledged: true,
  };
}

/**
 * Pure timestamp derivation for rest timer state (safe across backgrounding & cold restarts).
 * If a timer expired while the app was closed, returns `status: 'expired'` until acknowledged.
 */
export function computeRestTimerSnapshot(
  state: RestTimerState | null | undefined,
  nowMs: number
): RestTimerSnapshot {
  if (!state || state.endsAtMs === null || state.acknowledged) {
    return {
      status: 'idle',
      isActive: false,
      isExpired: false,
      remainingSeconds: 0,
      elapsedSinceExpirySeconds: 0,
      totalSeconds: 0,
      progressPct: 0,
      endsAtMs: null,
      exerciseName: null,
    };
  }

  const remainingMs = state.endsAtMs - nowMs;
  if (remainingMs <= 0) {
    return {
      status: 'expired',
      isActive: false,
      isExpired: true,
      remainingSeconds: 0,
      elapsedSinceExpirySeconds: Math.max(0, Math.floor(Math.abs(remainingMs) / 1000)),
      totalSeconds: state.totalSeconds,
      progressPct: 100,
      endsAtMs: state.endsAtMs,
      exerciseName: state.exerciseName,
    };
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const totalMs = Math.max(1000, state.totalSeconds * 1000);
  const elapsedMs = Math.max(0, totalMs - remainingMs);
  const progressPct = Math.max(0, Math.min(100, Math.round((elapsedMs / totalMs) * 100)));

  return {
    status: 'running',
    isActive: true,
    isExpired: false,
    remainingSeconds,
    elapsedSinceExpirySeconds: 0,
    totalSeconds: state.totalSeconds,
    progressPct,
    endsAtMs: state.endsAtMs,
    exerciseName: state.exerciseName,
  };
}
