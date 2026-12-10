/**
 * HAKI Hexagonal ClockPort — Pure TypeScript Interface
 *
 * Domain calculators accept injected `nowMs` / `todayDateKey` (or a ClockPort) so midnight
 * rollovers, timezone travel, and DST shifts remain 100% deterministic in tests and RN.
 */

export interface ClockPort {
  readonly nowMs: () => number;
  readonly todayDateKey: () => string;
  readonly nowIso: () => string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateKeyFromEpoch(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function createFixedClock(epochMs: number, dateKeyOverride?: string): ClockPort {
  const safeMs = Number.isFinite(epochMs) ? epochMs : 0;
  const fixedDateKey = dateKeyOverride ?? formatLocalDateKeyFromEpoch(safeMs);
  const fixedIso = new Date(safeMs).toISOString();
  return {
    nowMs: () => safeMs,
    todayDateKey: () => fixedDateKey,
    nowIso: () => fixedIso,
  };
}

export function createSystemClock(): ClockPort {
  return {
    nowMs: () => Date.now(),
    todayDateKey: () => formatLocalDateKeyFromEpoch(Date.now()),
    nowIso: () => new Date().toISOString(),
  };
}
