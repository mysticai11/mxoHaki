/**
 * HAKI Native Bundled Typography Map (Phase 0)
 *
 * All 11 static upright TrueType cuts are bundled offline inside ./assets/fonts/
 * and preloaded via expo-font before hiding the native splash screen.
 */

export const HAKI_FONTS = {
  'Fraunces-Regular': require('../../assets/fonts/Fraunces-Regular.ttf'),
  'Fraunces-Medium': require('../../assets/fonts/Fraunces-Medium.ttf'),
  'Fraunces-SemiBold': require('../../assets/fonts/Fraunces-SemiBold.ttf'),
  'Inter-Regular': require('../../assets/fonts/Inter-Regular.ttf'),
  'Inter-Medium': require('../../assets/fonts/Inter-Medium.ttf'),
  'Inter-SemiBold': require('../../assets/fonts/Inter-SemiBold.ttf'),
  'Inter-Bold': require('../../assets/fonts/Inter-Bold.ttf'),
  'JetBrainsMono-Regular': require('../../assets/fonts/JetBrainsMono-Regular.ttf'),
  'JetBrainsMono-Medium': require('../../assets/fonts/JetBrainsMono-Medium.ttf'),
  'JetBrainsMono-SemiBold': require('../../assets/fonts/JetBrainsMono-SemiBold.ttf'),
  'JetBrainsMono-Bold': require('../../assets/fonts/JetBrainsMono-Bold.ttf'),
} as const;

export const FONT_FAMILY = {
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
