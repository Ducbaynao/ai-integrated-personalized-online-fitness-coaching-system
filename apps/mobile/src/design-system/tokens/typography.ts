import { Platform, type TextStyle } from 'react-native';

/** GymStar 3.10 follows the prototype's system-font stack. No proprietary font is bundled. */
const system = Platform.select({ web: '"Segoe UI", Arial, sans-serif', ios: 'System', default: 'sans-serif' });
export const fontFamily = {
  regular: system, medium: system, semiBold: system, bold: system,
  regularItalic: system, mediumItalic: system,
} as const;
export const typography = {
  display: { fontFamily: system, fontWeight: '700', fontSize: 32, lineHeight: 38 },
  h1: { fontFamily: system, fontWeight: '700', fontSize: 28, lineHeight: 34 },
  h2: { fontFamily: system, fontWeight: '700', fontSize: 22, lineHeight: 28 },
  h3: { fontFamily: system, fontWeight: '600', fontSize: 18, lineHeight: 24 },
  body: { fontFamily: system, fontWeight: '400', fontSize: 16, lineHeight: 24 },
  bodySmall: { fontFamily: system, fontWeight: '400', fontSize: 14, lineHeight: 20 },
  label: { fontFamily: system, fontWeight: '600', fontSize: 14, lineHeight: 18 },
  caption: { fontFamily: system, fontWeight: '500', fontSize: 12, lineHeight: 16 },
} satisfies Record<string, TextStyle>;
