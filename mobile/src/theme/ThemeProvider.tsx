/**
 * HAKI Native Theme Provider
 *
 * Subscribes to `usePreferencesStore` (`system | light | dark`) and React Native's
 * `Appearance` listener, exposes `useTheme()`, and coordinates circular wavefront
 * theme transitions with `WavefrontThemeReveal`.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { StatusBar } from 'expo-status-bar';
import type { ThemeMode, ThemePreference } from '../domain/types';
import {
  resolveThemePreference,
  subscribeToSystemTheme,
  usePreferencesStore,
} from '../state/preferencesStore';
import { useActiveSessionStore } from '../state/activeSessionStore';
import {
  getPaletteForMode,
  NATIVE_FONT_FAMILY,
  RADII,
  SPACING,
  TYPOGRAPHY,
  type HakiPalette,
} from './tokens';

export interface ThemeRevealOrigin {
  readonly x: number;
  readonly y: number;
}

export type ThemeRevealHandler = (
  commitTheme: () => void,
  origin?: ThemeRevealOrigin
) => void;

export interface ThemeContextValue {
  readonly mode: ThemeMode;
  readonly preference: ThemePreference;
  readonly isDark: boolean;
  readonly palette: HakiPalette;
  readonly fonts: typeof NATIVE_FONT_FAMILY;
  readonly radii: typeof RADII;
  readonly spacing: typeof SPACING;
  readonly typography: typeof TYPOGRAPHY;
  /**
   * Updates the user's theme preference. When the resolved `ThemeMode` actually changes
   * and a `WavefrontThemeReveal` handler is registered, plays the circular reveal (or
   * automatic 200 ms crossfade fallback). Persists preference to SQLite automatically.
   */
  readonly setThemePreference: (
    nextPref: ThemePreference,
    origin?: ThemeRevealOrigin
  ) => void;
  /**
   * Cycles between Dark Carbon and Daylight Paper using an optional tap origin.
   */
  readonly toggleTheme: (origin?: ThemeRevealOrigin) => void;
  /**
   * Internal registration hook used by Layer 9999 `WavefrontThemeReveal`.
   */
  readonly registerRevealHandler: (handler: ThemeRevealHandler | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  readonly children: React.ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps): React.ReactElement {
  const mode = usePreferencesStore((s) => s.theme);
  const preference = usePreferencesStore((s) => s.themePreference);
  const commitPreferenceStore = usePreferencesStore((s) => s.setThemePreference);
  const revealHandlerRef = useRef<ThemeRevealHandler | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToSystemTheme();
    return unsubscribe;
  }, []);

  const registerRevealHandler = useCallback((handler: ThemeRevealHandler | null) => {
    revealHandlerRef.current = handler;
  }, []);

  const setThemePreference = useCallback(
    (nextPref: ThemePreference, origin?: ThemeRevealOrigin) => {
      const currentMode = usePreferencesStore.getState().theme;
      const nextResolvedMode = resolveThemePreference(nextPref);
      const commit = () => {
        commitPreferenceStore(nextPref);
        void useActiveSessionStore.getState().setThemePreference(nextPref);
      };

      if (currentMode !== nextResolvedMode && revealHandlerRef.current) {
        revealHandlerRef.current(commit, origin);
      } else {
        commit();
      }
    },
    [commitPreferenceStore]
  );

  const toggleTheme = useCallback(
    (origin?: ThemeRevealOrigin) => {
      const currentMode = usePreferencesStore.getState().theme;
      setThemePreference(currentMode === 'dark' ? 'light' : 'dark', origin);
    },
    [setThemePreference]
  );

  const palette = useMemo(() => getPaletteForMode(mode), [mode]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      preference,
      isDark: mode === 'dark',
      palette,
      fonts: NATIVE_FONT_FAMILY,
      radii: RADII,
      spacing: SPACING,
      typography: TYPOGRAPHY,
      setThemePreference,
      toggleTheme,
      registerRevealHandler,
    }),
    [mode, preference, palette, setThemePreference, toggleTheme, registerRevealHandler]
  );

  return (
    <ThemeContext.Provider value={value}>
      <StatusBar
        style={mode === 'dark' ? 'light' : 'dark'}
        animated
      />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme() must be called inside <ThemeProvider>.');
  }
  return ctx;
}
