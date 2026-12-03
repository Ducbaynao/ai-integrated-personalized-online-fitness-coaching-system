import {
  BeVietnamPro_400Regular,
  BeVietnamPro_400Regular_Italic,
  BeVietnamPro_500Medium,
  BeVietnamPro_500Medium_Italic,
  BeVietnamPro_600SemiBold,
  BeVietnamPro_700Bold,
} from '@expo-google-fonts/be-vietnam-pro';


/**
 * Retained Be Vietnam Pro assets for legacy compatibility and font coverage checks.
 * UI tokens use system fonts; embedded PDF fonts are configured independently.
 * Source: @expo-google-fonts/be-vietnam-pro (SIL OFL 1.1).
 */
export const legacyFontFamily = {
  regular: 'BeVietnamPro_400Regular', medium: 'BeVietnamPro_500Medium',
  semiBold: 'BeVietnamPro_600SemiBold', bold: 'BeVietnamPro_700Bold',
  regularItalic: 'BeVietnamPro_400Regular_Italic', mediumItalic: 'BeVietnamPro_500Medium_Italic',
} as const;

export const appFontAssets = {
  'BeVietnamPro_400Regular': BeVietnamPro_400Regular,
  'BeVietnamPro_500Medium': BeVietnamPro_500Medium,
  'BeVietnamPro_600SemiBold': BeVietnamPro_600SemiBold,
  'BeVietnamPro_700Bold': BeVietnamPro_700Bold,
  'BeVietnamPro_400Regular_Italic': BeVietnamPro_400Regular_Italic,
  'BeVietnamPro_500Medium_Italic': BeVietnamPro_500Medium_Italic,
};
