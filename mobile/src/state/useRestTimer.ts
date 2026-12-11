/**
 * HAKI Drift-Proof Rest Timer Hook & Foreground Reconciliation (Round 3 — R3.5)
 *
 * Guarantees:
 * - Binds directly to existing `useActiveSessionStore.restTimer` (zero duplicate store state).
 * - Timestamp-based (`endsAtMs - Date.now()`) so backgrounding or screen lock never drifts.
 * - Fires `tactile.scrubDetent(0.8, 1)` ONCE when crossing <= 10 seconds remaining.
 * - Fires `tactile.setLatch(0.9, true)` ONCE at `0:00` completion, guarded by shared
 *   `lastFiredRestEndAtMs` so foreground `AppState` reconciliation and the in-screen
 *   hook never double-fire on rapid app resume.
 */

import { useEffect, useRef, useState } from 'react';
import { computeRestTimerSnapshot } from '../domain';
import { tactile } from '../native/tactile';
import { useActiveSessionStore } from './activeSessionStore';

let lastFiredRestEndAtMs: number | null = null;
let lastPreWarnEndAtMs: number | null = null;

/**
 * Pure, idempotent foreground reconciliation helper called from `App.tsx` whenever
 * `AppState` transitions to `'active'`. Ensures an expired rest timer fires its
 * completion cue at most ONCE for a given `endAtMs`.
 */
export function reconcileRestTimerOnForeground(
  endAtMs: number | null | undefined,
  onExpired: () => void,
  nowMs: number = Date.now()
): boolean {
  if (typeof endAtMs !== 'number' || !Number.isFinite(endAtMs)) {
    return false;
  }
  if (nowMs < endAtMs) {
    return false;
  }
  if (lastFiredRestEndAtMs === endAtMs) {
    return false;
  }
  lastFiredRestEndAtMs = endAtMs;
  onExpired();
  return true;
}

/** Test-only reset for idempotent guard verification. */
export function resetRestReconcileGuard(): void {
  lastFiredRestEndAtMs = null;
  lastPreWarnEndAtMs = null;
}

export interface UseRestTimerResult {
  readonly hasTimer: boolean;
  readonly isActive: boolean;
  readonly isExpired: boolean;
  readonly remainingSeconds: number;
  readonly totalSeconds: number;
  /** `1.0` -> `0.0` remaining fraction for Vernier 2dp hairline progress bar. */
  readonly progressFraction: number;
  readonly isPreWarning: boolean;
  readonly adjustRest: (deltaSeconds: number) => void;
  readonly dismissRest: () => void;
}

export function useRestTimer(): UseRestTimerResult {
  const restTimer = useActiveSessionStore((s) => s.restTimer);
  const adjustRestAction = useActiveSessionStore((s) => s.adjustRest);
  const dismissRestAction = useActiveSessionStore((s) => s.dismissRest);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const activeEndsAtRef = useRef<number | null>(null);

  const hasTimer = restTimer.endsAtMs !== null && !restTimer.acknowledged;
  const endsAtMs = restTimer.endsAtMs;

  useEffect(() => {
    if (!hasTimer || endsAtMs === null) {
      activeEndsAtRef.current = null;
      return;
    }
    activeEndsAtRef.current = endsAtMs;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => clearInterval(id);
  }, [hasTimer, endsAtMs]);

  const snap = computeRestTimerSnapshot(restTimer, nowMs);
  const totalSeconds = Math.max(1, restTimer.totalSeconds || 90);
  const progressFraction = hasTimer
    ? snap.isExpired
      ? 0
      : Math.max(0, Math.min(1, snap.remainingSeconds / totalSeconds))
    : 0;
  const isPreWarning =
    hasTimer && !snap.isExpired && snap.remainingSeconds > 0 && snap.remainingSeconds <= 10;

  // Fire subtle 10-second pre-warning detent tick & light haptic once per timer cycle
  useEffect(() => {
    if (
      hasTimer &&
      endsAtMs !== null &&
      !snap.isExpired &&
      snap.remainingSeconds > 0 &&
      snap.remainingSeconds <= 10 &&
      totalSeconds > 12 &&
      lastPreWarnEndAtMs !== endsAtMs
    ) {
      lastPreWarnEndAtMs = endsAtMs;
      tactile.scrubDetent(0.8, 1);
    }
  }, [hasTimer, endsAtMs, snap.isExpired, snap.remainingSeconds, totalSeconds]);

  // Fire rest complete double-haptic + gentle detent tick once per natural timer cycle
  useEffect(() => {
    if (hasTimer && snap.isExpired && endsAtMs !== null) {
      reconcileRestTimerOnForeground(
        endsAtMs,
        () => {
          tactile.restComplete();
        },
        nowMs
      );
    }
  }, [hasTimer, snap.isExpired, endsAtMs, nowMs]);

  return {
    hasTimer,
    isActive: hasTimer && snap.isActive,
    isExpired: hasTimer && snap.isExpired,
    remainingSeconds: snap.remainingSeconds,
    totalSeconds,
    progressFraction,
    isPreWarning,
    adjustRest: (deltaSeconds: number) => {
      const now = Date.now();
      // If user manually steps timer down to 0:00 or below, suppress natural expiration alert
      if (deltaSeconds < 0 && endsAtMs !== null) {
        const nextEndAtMs = Math.max(now, endsAtMs + deltaSeconds * 1000);
        if (nextEndAtMs <= now) {
          lastFiredRestEndAtMs = nextEndAtMs;
        }
      }
      tactile.scrubDetent(0.45, deltaSeconds >= 0 ? 1 : -1);
      void adjustRestAction(deltaSeconds, now);
    },
    dismissRest: () => {
      if (endsAtMs !== null) {
        lastFiredRestEndAtMs = endsAtMs;
      }
      tactile.navTap();
      void dismissRestAction();
    },
  };
}
