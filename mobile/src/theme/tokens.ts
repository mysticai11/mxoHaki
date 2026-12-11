/**
 * HAKI Native Design Tokens — 4-Level Architectural Depth & Bundled Typography
 *
 * Dark Carbon (L0 #0D0E10 / L1 #151619 / L2 #1C1E22 / L3 #090A0C)
 * Daylight Paper (L0 #F1EDE4 / L1 #FAF8F4 / L2 #FFFFFF / L3 #E3DDD1)
 *
 * Font families strictly match the 11 static upright .ttf cuts bundled in Phase 0:
 * - Fraunces: Regular (400), Medium (500), SemiBold (600)
 * - Inter: Regular (400), Medium (500), SemiBold (600), Bold (700)
 * - JetBrains Mono: Regular (400), Medium (500), SemiBold (600), Bold (700)
 */

import type { TextStyle } from 'react-native';
import type { ThemeMode } from '../domain/types';

export const NATIVE_FONT_FAMILY = {
  displayRegular: 'Fraunces-Regular',
  displayMedium: 'Fraunces-Medium',
  displaySemiBold: 'Fraunces-SemiBold',
  sansRegular: 'Inter-Regular',
  sansMedium: 'Inter-Medium',
  sansSemiBold: 'Inter-SemiBold',
  sansBold: 'Inter-Bold',
  monoRegular: 'JetBrainsMono-Regular',
  monoMedium: 'JetBrainsMono-Medium',
  monoSemiBold: 'JetBrainsMono-SemiBold',
  monoBold: 'JetBrainsMono-Bold',
} as const;

export type NativeFontKey = keyof typeof NATIVE_FONT_FAMILY;

export const TABULAR_NUMS_STYLE: Pick<TextStyle, 'fontVariant'> = {
  fontVariant: ['tabular-nums'],
};

export interface HakiPalette {
  readonly mode: ThemeMode;
  readonly isDark: boolean;

  /** L0 — Deep opaque canvas & status-bar scrim */
  readonly bg: string;
  /** L1 — Primary machined card base */
  readonly surface: string;
  /** L1 — Subtle top-to-bottom machined surface sheen */
  readonly surfaceGradient: readonly [string, string];
  /** L2 — Elevated modals, bottom dock, active rail thumb */
  readonly elevated: string;
  /** L2 — Subtle top-to-bottom elevated sheen */
  readonly elevatedGradient: readonly [string, string];
  /** L3 — Recessed wells, slider tracks, sunken counters */
  readonly well: string;
  /** L3 — Inner top shadow gradient inside recessed wells */
  readonly wellTopShadow: readonly [string, string];
  /** L3 — 1dp bottom inner highlight lip inside recessed wells */
  readonly wellBottomLip: string;

  /** 1dp top inner specular lip on machined cards and sheets (active in both themes) */
  readonly topSpecularLip: string;
  /** Subtle pressed wash overlay for interactive surfaces */
  readonly pressWash: string;

  /** Structural hairline borders */
  readonly border: string;
  readonly borderSubtle: string;
  readonly borderStrong: string;
  readonly hairline: string;

  /** Typography ink hierarchy */
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly textDisabled: string;

  /** Tier-1 Primary CTA (Warm Ivory in Dark Carbon / Deep Ink in Daylight Paper) */
  readonly ctaBg: string;
  readonly ctaPressedBg: string;
  readonly ctaText: string;

  /** Earned Mineral Sage (completed sets, earned progress) */
  readonly accent: string;
  readonly accentBright: string;
  readonly accentSoft: string;
  readonly accentBorder: string;
  readonly accentInk: string;

  /** Warm Anodized Copper (PR pace, active calibration beam, kinetic blooms) */
  readonly copper: string;
  readonly copperSoft: string;
  readonly copperText: string;

  /** Calibrated Amber/Copper Warning (WCAG 2.2 AA compliant text & tint) */
  readonly warning: string;
  readonly warningSoft: string;
  readonly warningText: string;

  /** Muted Crimson (destructive actions & swipe delete tray) */
  readonly danger: string;
  readonly dangerText: string;
  readonly dangerSoft: string;
  readonly dangerBorder: string;
  readonly dangerInk: string;

  /** Backdrop scrim behind root-portal sheets */
  readonly scrim: string;
  /** Grab handle & specular sweep highlights */
  readonly grabHandle: string;
  readonly specularSweep: readonly [string, string, string];
  /** Ambient canvas stroke color */
  readonly waveStroke: string;
  /** Ambient canvas rest opacity (strictly 0.00 in Dark Carbon) */
  readonly waveRestAlpha: number;
  /** Ambient canvas peak opacity under active impulse */
  readonly wavePeakAlpha: number;
  /** Native iOS/Android drop shadow color */
  readonly shadowColor: string;
  readonly cardShadowOpacity: number;
  readonly elevatedShadowOpacity: number;
}

export const DARK_CARBON_PALETTE: HakiPalette = {
  mode: 'dark',
  isDark: true,

  bg: '#0B0C0F',
  surface: '#14161C',
  surfaceGradient: ['#181B22', '#12141A'] as const,
  elevated: '#1C1E24',
  elevatedGradient: ['#22252D', '#181A20'] as const,
  well: '#090A0C',
  wellTopShadow: ['rgba(0,0,0,0.56)', 'rgba(0,0,0,0)'] as const,
  wellBottomLip: 'rgba(255,255,255,0.065)',

  topSpecularLip: 'rgba(255,255,255,0.085)',
  pressWash: 'rgba(255,255,255,0.035)',

  border: 'rgba(243,241,234,0.085)',
  borderSubtle: 'rgba(243,241,234,0.055)',
  borderStrong: 'rgba(243,241,234,0.16)',
  hairline: 'rgba(243,241,234,0.065)',

  textPrimary: '#F3F1EA',
  textSecondary: 'rgba(243,241,234,0.72)',
  textMuted: 'rgba(243,241,234,0.56)',
  textDisabled: 'rgba(243,241,234,0.34)',

  ctaBg: '#F3F1EA',
  ctaPressedBg: '#E4E0D5',
  ctaText: '#0B0C0F',

  accent: '#5E9474',
  accentBright: '#6BBF94',
  accentSoft: 'rgba(94,148,116,0.16)',
  accentBorder: 'rgba(107,191,148,0.34)',
  accentInk: '#0B0C0F',

  copper: '#D48754',
  copperSoft: 'rgba(212,135,84,0.14)',
  copperText: '#E29E6E',

  warning: '#E09860',
  warningSoft: 'rgba(224,152,96,0.14)',
  warningText: '#EBAA75',

  danger: '#C23B45',
  dangerText: '#F0717A',
  dangerSoft: 'rgba(194,59,69,0.16)',
  dangerBorder: 'rgba(240,113,122,0.36)',
  dangerInk: '#FAF8F4',

  scrim: 'rgba(5,6,8,0.42)',
  grabHandle: 'rgba(243,241,234,0.24)',
  specularSweep: [
    'rgba(255,255,255,0)',
    'rgba(255,255,255,0.34)',
    'rgba(255,255,255,0)',
  ] as const,
  waveStroke: '#F3F1EA',
  waveRestAlpha: 0.0,
  wavePeakAlpha: 0.14,
  shadowColor: '#000000',
  cardShadowOpacity: 0.34,
  elevatedShadowOpacity: 0.48,
};

export const DAYLIGHT_PAPER_PALETTE: HakiPalette = {
  mode: 'light',
  isDark: false,

  bg: '#F4F2EC',
  surface: '#FAF9F5',
  surfaceGradient: ['#FDFCF9', '#F6F4EE'] as const,
  elevated: '#FFFFFF',
  elevatedGradient: ['#FFFFFF', '#FAF9F5'] as const,
  well: '#E5E0D5',
  wellTopShadow: ['rgba(20,21,24,0.13)', 'rgba(20,21,24,0)'] as const,
  wellBottomLip: 'rgba(255,255,255,0.88)',

  topSpecularLip: 'rgba(255,255,255,0.90)',
  pressWash: 'rgba(20,21,24,0.035)',

  border: 'rgba(25,24,22,0.065)',
  borderSubtle: 'rgba(25,24,22,0.045)',
  borderStrong: 'rgba(25,24,22,0.14)',
  hairline: 'rgba(25,24,22,0.055)',

  textPrimary: '#141518',
  textSecondary: 'rgba(20,21,24,0.72)',
  textMuted: 'rgba(20,21,24,0.64)',
  textDisabled: 'rgba(20,21,24,0.34)',

  ctaBg: '#141518',
  ctaPressedBg: '#25272C',
  ctaText: '#FAF9F5',

  accent: '#2F6D4F',
  accentBright: '#2A694B',
  accentSoft: 'rgba(42,105,75,0.12)',
  accentBorder: 'rgba(42,105,75,0.28)',
  accentInk: '#FAF9F5',

  copper: '#B85D2A',
  copperSoft: 'rgba(184,93,42,0.12)',
  copperText: '#9E4B1E',

  warning: '#9A561E',
  warningSoft: 'rgba(154,86,30,0.12)',
  warningText: '#8C4B16',

  danger: '#A62F37',
  dangerText: '#A62F37',
  dangerSoft: 'rgba(166,47,55,0.11)',
  dangerBorder: 'rgba(166,47,55,0.28)',
  dangerInk: '#FAF9F5',

  scrim: 'rgba(20,21,24,0.24)',
  grabHandle: 'rgba(20,21,24,0.22)',
  specularSweep: [
    'rgba(255,255,255,0)',
    'rgba(255,255,255,0.42)',
    'rgba(255,255,255,0)',
  ] as const,
  waveStroke: '#141518',
  waveRestAlpha: 0.045,
  wavePeakAlpha: 0.14,
  shadowColor: '#141518',
  cardShadowOpacity: 0.07,
  elevatedShadowOpacity: 0.14,
};

export function getPaletteForMode(mode: ThemeMode): HakiPalette {
  return mode === 'light' ? DAYLIGHT_PAPER_PALETTE : DARK_CARBON_PALETTE;
}

/**
 * Concentric radius law: inner corners stay optically nested inside outer housings.
 */
export function concentricRadius(outerRadius: number, padding: number): number {
  return Math.max(4, Math.round(outerRadius - padding));
}

export const RADII = {
  /** Primary & secondary machined hardware buttons (never 999 pill capsules on CTAs) */
  button: 15,
  buttonCompact: 14,
  chip: 12,
  well: 16,
  card: 22,
  cardCompact: 18,
  sheet: 26,
  dock: 22,
  round: 999,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  screenHorizontal: 16,
  dockHeight: 58,
  miniBarHeight: 54,
} as const;

export const TYPOGRAPHY = {
  displayHero: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  } satisfies TextStyle,
  displayTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.35,
  } satisfies TextStyle,
  displaySheet: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 21,
    lineHeight: 26,
    letterSpacing: -0.3,
  } satisfies TextStyle,
  cardTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.15,
  } satisfies TextStyle,
  body: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  } satisfies TextStyle,
  bodyMedium: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 14,
    lineHeight: 20,
  } satisfies TextStyle,
  caption: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 12,
    lineHeight: 16,
  } satisfies TextStyle,
  micro: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.2,
  } satisfies TextStyle,
  monoLarge: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  monoMedium: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  monoSmall: {
    fontFamily: NATIVE_FONT_FAMILY.monoMedium,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
} as const;
