import { Platform, type ViewStyle } from 'react-native';

type WebTouchStyle = ViewStyle & { touchAction?: 'pan-y' | 'none' };

export const panY: WebTouchStyle = Platform.OS === 'web' ? { touchAction: 'pan-y' } : {};
export const noTouch: WebTouchStyle = Platform.OS === 'web' ? { touchAction: 'none' } : {};
