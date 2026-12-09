/**
 * HAKI Architectural 4-Level Depth System
 * - Dark Carbon: #0E0F11 (L0) / #151619 (L1) / #1C1E22 (L2) / #0A0B0D (L3)
 * - Daylight Paper: #F1EDE4 (L0) / #FAF8F4 (L1) / #FFFFFF (L2) / #E2DCD0 (L3)
 */

export type ThemeMode = 'dark' | 'light';

export interface ShaderSurfaceTokens {
  readonly baseRgb: readonly [number, number, number];
  readonly spotRgb: readonly [number, number, number];
  readonly spotGain: number;
  readonly grainAmp: number;
  readonly paperStrength: number;
}

export interface ElevationStyle {
  readonly shadowColor: string;
  readonly shadowOffset: { readonly width: number; readonly height: number };
  readonly shadowOpacity: number;
  readonly shadowRadius: number;
  readonly elevation: number;
}

export type ElevationLevel = 'surface' | 'raised' | 'cta' | 'floating';

export interface EditorialPalette {
  readonly mode: ThemeMode;
  readonly well: string;
  readonly wellBorder: string;
  readonly ground: string;
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly surfaceSubtle: string;
  readonly surfaceGradient: readonly [string, string];
  readonly elevatedGradient: readonly [string, string];
  readonly specularRim: string;
  readonly bevelTop: string;
  readonly castShadow: string;
  readonly contactShadow: string;
  readonly foilSheen: string;
  readonly hairline: string;
  readonly hairlineStrong: string;
  readonly inkPrimary: string;
  readonly inkSecondary: string;
  readonly inkTertiary: string;
  readonly inkMuted: string;
  readonly ctaFill: string;
  readonly ctaInk: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly accentBorder: string;
  readonly sage: string;
  readonly sageSoft: string;
  readonly muscleLoaded: string;
  readonly muscleFresh: string;
  readonly anatomyNeutral: string;
  readonly anatomyRim: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly dangerBorder: string;
  readonly tabBarBg: string;
  readonly scrim: string;
  readonly blurScrim: string;
  readonly shadowColor: string;
  readonly toggleOffTrack: string;
  readonly toggleThumb: string;
  readonly shader: ShaderSurfaceTokens;
}

export const DARK_PALETTE: EditorialPalette = {
  mode: 'dark',
  well: '#0A0B0D',
  wellBorder: 'rgba(255, 255, 255, 0.065)',
  ground: '#0E0F11',
  canvas: '#0E0F11',
  surface: 'rgba(21, 22, 25, 0.90)',
  surfaceElevated: '#1C1E22',
  surfaceSubtle: 'rgba(255, 255, 255, 0.035)',
  surfaceGradient: ['#151619', '#151619'],
  elevatedGradient: ['#1C1E22', '#1C1E22'],
  specularRim: 'rgba(255, 255, 255, 0.07)',
  bevelTop: 'rgba(255, 255, 255, 0.075)',
  castShadow: '#000000',
  contactShadow: 'rgba(0, 0, 0, 0.52)',
  foilSheen: 'rgba(243, 241, 234, 0.14)',
  hairline: 'rgba(255, 255, 255, 0.08)',
  hairlineStrong: 'rgba(255, 255, 255, 0.15)',
  inkPrimary: '#F3F1EA',
  inkSecondary: '#C8C5BC',
  inkTertiary: '#9A9891',
  inkMuted: '#84827B',
  ctaFill: '#F3F1EA',
  ctaInk: '#0E0F11',
  accent: '#F3F1EA',
  accentSoft: 'rgba(243, 241, 234, 0.08)',
  accentBorder: 'rgba(243, 241, 234, 0.34)',
  sage: '#5E9474',
  sageSoft: 'rgba(94, 148, 116, 0.11)',
  muscleLoaded: '#D9535C',
  muscleFresh: '#5E9474',
  anatomyNeutral: '#23252A',
  anatomyRim: 'rgba(255, 255, 255, 0.15)',
  danger: '#D9535C',
  dangerSoft: 'rgba(217, 83, 92, 0.14)',
  dangerBorder: 'rgba(217, 83, 92, 0.34)',
  tabBarBg: 'rgba(14, 15, 17, 0.94)',
  scrim: 'rgba(6, 7, 9, 0.72)',
  blurScrim: 'rgba(21, 22, 25, 0.96)',
  shadowColor: '#000000',
  toggleOffTrack: 'rgba(243, 241, 234, 0.16)',
  toggleThumb: '#F3F1EA',
  shader: {
    baseRgb: [14 / 255, 15 / 255, 17 / 255],
    spotRgb: [243 / 255, 241 / 255, 234 / 255],
    spotGain: 0.05,
    grainAmp: 0.012,
    paperStrength: 0.0,
  },
};

export const LIGHT_PALETTE: EditorialPalette = {
  mode: 'light',
  well: '#E2DCD0',
  wellBorder: 'rgba(20, 21, 24, 0.085)',
  ground: '#F1EDE4',
  canvas: '#F1EDE4',
  surface: 'rgba(250, 248, 244, 0.90)',
  surfaceElevated: '#FFFFFF',
  surfaceSubtle: 'rgba(20, 21, 24, 0.035)',
  surfaceGradient: ['#FAF8F4', '#FAF8F4'],
  elevatedGradient: ['#FFFFFF', '#FFFFFF'],
  specularRim: 'rgba(255, 255, 255, 0.92)',
  bevelTop: 'rgba(255, 255, 255, 0.95)',
  castShadow: '#BDB4A0',
  contactShadow: 'rgba(20, 21, 24, 0.08)',
  foilSheen: 'rgba(255, 255, 255, 0.75)',
  hairline: 'rgba(20, 21, 24, 0.09)',
  hairlineStrong: 'rgba(20, 21, 24, 0.16)',
  inkPrimary: '#141518',
  inkSecondary: '#3E3C37',
  inkTertiary: '#5C5952',
  inkMuted: '#68645B',
  ctaFill: '#141518',
  ctaInk: '#FAF8F4',
  accent: '#141518',
  accentSoft: 'rgba(20, 21, 24, 0.07)',
  accentBorder: 'rgba(20, 21, 24, 0.34)',
  sage: '#2F6D4F',
  sageSoft: 'rgba(47, 109, 79, 0.11)',
  muscleLoaded: '#B83B42',
  muscleFresh: '#2F6D4F',
  anatomyNeutral: '#DDD6C7',
  anatomyRim: 'rgba(20, 21, 24, 0.18)',
  danger: '#B83B42',
  dangerSoft: 'rgba(184, 59, 66, 0.11)',
  dangerBorder: 'rgba(184, 59, 66, 0.32)',
  tabBarBg: 'rgba(241, 237, 228, 0.95)',
  scrim: 'rgba(20, 21, 24, 0.42)',
  blurScrim: 'rgba(250, 248, 244, 0.96)',
  shadowColor: '#8B826E',
  toggleOffTrack: 'rgba(20, 21, 24, 0.16)',
  toggleThumb: '#FFFFFF',
  shader: {
    baseRgb: [241 / 255, 237 / 255, 228 / 255],
    spotRgb: [255 / 255, 254 / 255, 250 / 255],
    spotGain: 0.05,
    grainAmp: 0.024,
    paperStrength: 1.0,
  },
};

export const FONT_FAMILIES = {
  displayRegular: 'Fraunces',
  displayMedium: 'Fraunces',
  displaySemiBold: 'Fraunces',
  sansRegular: 'Inter',
  sansMedium: 'Inter',
  sansSemiBold: 'Inter',
  sansBold: 'Inter',
  monoRegular: 'JetBrains Mono',
  monoMedium: 'JetBrains Mono',
  monoBold: 'JetBrains Mono',
} as const;

export const TYPE_SCALE = {
  heroTitle: { fontSize: 28, lineHeight: 34, letterSpacing: -0.45 },
  sheetTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  liftTitle: { fontSize: 24, lineHeight: 30, letterSpacing: -0.35 },
  numericHero: { fontSize: 32, lineHeight: 38, letterSpacing: -0.5 },
  statHero: { fontSize: 26, lineHeight: 32, letterSpacing: -0.35 },
  rowTitle: { fontSize: 15, lineHeight: 21, letterSpacing: -0.1 },
  ctaLabel: { fontSize: 14, lineHeight: 19, letterSpacing: 0 },
  body: { fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  meta: { fontSize: 12.5, lineHeight: 18, letterSpacing: 0 },
  monoMeta: { fontSize: 11.5, lineHeight: 16, letterSpacing: 0.2 },
  monoMicro: { fontSize: 10.5, lineHeight: 14, letterSpacing: 0.35 },
} as const;

export const SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 10,
  md: 16,
  lg: 20,
  sheet: 26,
  pill: 999,
} as const;

export const TOUCH_TARGETS = {
  min: 44,
  stepper: 48,
  primary: 54,
  toggleHit: 48,
  gapMin: 8,
  gapComfort: 12,
  edgeClearance: 20,
} as const;

export const MOTION = {
  durationMs: {
    tap: 90,
    fast: 160,
    base: 240,
    screen: 320,
    reveal: 580,
  },
} as const;

export function getElevationStyle(mode: ThemeMode, level: ElevationLevel): ElevationStyle {
  const shadowColor = mode === 'dark' ? DARK_PALETTE.shadowColor : LIGHT_PALETTE.shadowColor;
  const isDark = mode === 'dark';
  switch (level) {
    case 'surface':
      return {
        shadowColor,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: isDark ? 0.32 : 0.05,
        shadowRadius: isDark ? 6 : 14,
        elevation: isDark ? 0 : 1,
      };
    case 'raised':
      return {
        shadowColor,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: isDark ? 0.42 : 0.08,
        shadowRadius: 16,
        elevation: 1,
      };
    case 'cta':
      return {
        shadowColor,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: isDark ? 0.35 : 0.14,
        shadowRadius: 12,
        elevation: 1,
      };
    case 'floating':
      return {
        shadowColor,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: isDark ? 0.5 : 0.14,
        shadowRadius: 20,
        elevation: 2,
      };
  }
}

export interface ThemeTokens {
  readonly mode: ThemeMode;
  readonly palette: EditorialPalette;
  readonly fonts: typeof FONT_FAMILIES;
  readonly typeScale: typeof TYPE_SCALE;
  readonly spacing: typeof SPACING;
  readonly radii: typeof RADII;
  readonly targets: typeof TOUCH_TARGETS;
  readonly motion: typeof MOTION;
  readonly elevation: Readonly<Record<ElevationLevel, ElevationStyle>>;
}

export function getThemeTokens(mode: ThemeMode): ThemeTokens {
  return {
    mode,
    palette: mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE,
    fonts: FONT_FAMILIES,
    typeScale: TYPE_SCALE,
    spacing: SPACING,
    radii: RADII,
    targets: TOUCH_TARGETS,
    motion: MOTION,
    elevation: {
      surface: getElevationStyle(mode, 'surface'),
      raised: getElevationStyle(mode, 'raised'),
      cta: getElevationStyle(mode, 'cta'),
      floating: getElevationStyle(mode, 'floating'),
    },
  };
}
