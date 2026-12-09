import React, { createContext, useContext, useMemo, useCallback, useEffect } from 'react';
import type { ThemePreference } from '../domain/types';
import {
  resolveThemePreference,
  usePreferencesStore,
} from '../state/preferencesStore';
import { useActiveSessionStore } from '../state/activeSessionStore';
import { getThemeTokens, type ThemeMode, type ThemeTokens } from './tokens';
import { runWavefrontThemeReveal } from '../web/motion/wavefrontReveal';

export * from './tokens';

export interface ThemeContextValue extends ThemeTokens {
  readonly preference: ThemePreference;
  readonly setPreference: (pref: ThemePreference, origin?: { x: number; y: number }) => void;
  readonly setMode: (mode: ThemeMode, origin?: { x: number; y: number }) => void;
  readonly toggleTheme: (origin?: { x: number; y: number }) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyDomTheme(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  const nextPalette = getThemeTokens(mode).palette;
  document.body.style.backgroundColor = nextPalette.ground;
  document.body.style.color = nextPalette.inkPrimary;
}

export function ThemeProvider({ children }: { readonly children: React.ReactNode }) {
  const preference = usePreferencesStore((s) => s.themePreference);
  const mode = usePreferencesStore((s) => s.theme);
  const setThemePreferenceLocal = usePreferencesStore((s) => s.setThemePreference);
  const syncSystemTheme = usePreferencesStore((s) => s.syncSystemTheme);
  const setThemePreferencePersisted = useActiveSessionStore((s) => s.setThemePreference);

  const commitPreference = useCallback(
    (nextPref: ThemePreference) => {
      const resolved = resolveThemePreference(nextPref);
      applyDomTheme(resolved);
      setThemePreferenceLocal(nextPref);
      void setThemePreferencePersisted(nextPref);
    },
    [setThemePreferenceLocal, setThemePreferencePersisted]
  );

  const setPreference = useCallback(
    (nextPref: ThemePreference, origin?: { x: number; y: number }) => {
      const nextResolved = resolveThemePreference(nextPref);
      if (nextPref === preference && nextResolved === mode) return;
      if (nextResolved === mode) {
        // Switching e.g. Dark Carbon -> System when OS is already dark: persist cleanly without flash
        commitPreference(nextPref);
        return;
      }
      const ox = origin?.x ?? (typeof window !== 'undefined' ? window.innerWidth / 2 : 200);
      const oy = origin?.y ?? (typeof window !== 'undefined' ? window.innerHeight / 3 : 200);
      runWavefrontThemeReveal(ox, oy, () => commitPreference(nextPref));
    },
    [preference, mode, commitPreference]
  );

  const setMode = useCallback(
    (next: ThemeMode, origin?: { x: number; y: number }) => {
      setPreference(next, origin);
    },
    [setPreference]
  );

  const toggleTheme = useCallback(
    (origin?: { x: number; y: number }) => {
      setPreference(mode === 'dark' ? 'light' : 'dark', origin);
    },
    [mode, setPreference]
  );

  // Live OS color-scheme listener when preference === 'system'
  useEffect(() => {
    if (
      preference !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleOsChange = (e: MediaQueryListEvent) => {
      const resolved: ThemeMode = e.matches ? 'dark' : 'light';
      if (resolved === usePreferencesStore.getState().theme) return;
      const ox = window.innerWidth / 2;
      const oy = window.innerHeight * 0.28;
      runWavefrontThemeReveal(ox, oy, () => {
        applyDomTheme(resolved);
        syncSystemTheme(resolved);
      });
    };

    // Ensure current resolved state matches OS immediately
    const initialResolved: ThemeMode = mq.matches ? 'dark' : 'light';
    if (initialResolved !== mode) {
      applyDomTheme(initialResolved);
      syncSystemTheme(initialResolved);
    }

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', handleOsChange);
      return () => mq.removeEventListener('change', handleOsChange);
    }
    mq.addListener(handleOsChange);
    return () => mq.removeListener(handleOsChange);
  }, [preference, mode, syncSystemTheme]);

  const tokens = useMemo(() => getThemeTokens(mode), [mode]);

  useEffect(() => {
    applyDomTheme(mode);
  }, [mode, tokens.palette.ground, tokens.palette.inkPrimary]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      ...tokens,
      preference,
      setPreference,
      setMode,
      toggleTheme,
    }),
    [tokens, preference, setPreference, setMode, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
