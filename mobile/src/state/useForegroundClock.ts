/**
 * HAKI Native — Foreground Clock & Midnight Rollover Hook
 *
 * Keeps date-sensitive views (Train schedule, muscle fatigue decay,
 * History calendar & streak metrics) fresh whenever the app resumes from
 * background or crosses local midnight while foregrounded (UX-033 / ENG-024).
 */
import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { getLocalDateKey } from '../domain';

export interface ForegroundClockSnapshot {
  readonly nowMs: number;
  readonly todayKey: string;
}

function readClock(): ForegroundClockSnapshot {
  const nowMs = Date.now();
  return {
    nowMs,
    todayKey: getLocalDateKey(nowMs),
  };
}

function msUntilNextLocalMidnight(nowMs: number): number {
  const now = new Date(nowMs);
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    2,
    0,
  );
  return Math.max(1000, nextMidnight.getTime() - nowMs);
}

export function useForegroundClock(): ForegroundClockSnapshot {
  const [clock, setClock] = useState<ForegroundClockSnapshot>(readClock);

  useEffect(() => {
    const refresh = () => {
      const next = readClock();
      setClock((prev) =>
        prev.todayKey !== next.todayKey || next.nowMs - prev.nowMs >= 30_000
          ? next
          : prev,
      );
    };

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        refresh();
      }
    });

    const timer = setTimeout(() => {
      setClock(readClock());
    }, msUntilNextLocalMidnight(clock.nowMs));

    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, [clock.nowMs, clock.todayKey]);

  return clock;
}
