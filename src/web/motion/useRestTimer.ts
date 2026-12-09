import { useEffect, useRef, useState } from 'react';
import { computeRestTimerSnapshot } from '../../domain/timers';
import { playRestCompleteCue } from '../../native/audio';
import { useActiveSessionStore } from '../../state/activeSessionStore';
import { haptic } from './haptics';

export interface RestTimerViewModel {
  readonly isActive: boolean;
  readonly isExpired: boolean;
  readonly remainingSeconds: number;
  readonly progressPct: number;
  readonly exerciseName: string | null;
  readonly adjust: (deltaSeconds: number) => void;
  readonly dismiss: () => void;
}

/**
 * Timestamp-derived Rest Timer hook backed by `activeSessionStore.restTimer`.
 * Computes remaining time from `endsAtMs - Date.now()` so backgrounding tabs
 * never drifts the countdown, re-syncs immediately on `visibilitychange`,
 * and fires the acoustic chime + `haptic.success()` once at 00:00.
 */
export function useRestTimer(): RestTimerViewModel {
  const restTimer = useActiveSessionStore((s) => s.restTimer);
  const adjustRest = useActiveSessionStore((s) => s.adjustRest);
  const dismissRest = useActiveSessionStore((s) => s.dismissRest);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const chimedEndsAtRef = useRef<number | null>(null);

  const isRunning = restTimer.endsAtMs !== null;

  useEffect(() => {
    if (!isRunning) {
      chimedEndsAtRef.current = null;
      return;
    }

    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);

    const onVisChange = () => {
      if (!document.hidden) {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [isRunning, restTimer.endsAtMs]);

  const snap = computeRestTimerSnapshot(restTimer, nowMs);

  useEffect(() => {
    if (
      restTimer.endsAtMs !== null &&
      snap.isExpired &&
      chimedEndsAtRef.current !== restTimer.endsAtMs
    ) {
      chimedEndsAtRef.current = restTimer.endsAtMs;
      haptic.success();
      void playRestCompleteCue();
    }
  }, [restTimer.endsAtMs, snap.isExpired]);

  return {
    isActive: restTimer.endsAtMs !== null,
    isExpired: snap.isExpired,
    remainingSeconds: snap.remainingSeconds,
    progressPct: snap.progressPct,
    exerciseName: restTimer.exerciseName,
    adjust: (deltaSeconds: number) => {
      haptic.tick();
      void adjustRest(deltaSeconds);
    },
    dismiss: () => {
      haptic.tick();
      void dismissRest();
    },
  };
}
