import React, { createContext, useContext, useEffect } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, lightSemanticColors as c } from '@/design-system/tokens/colors';

export const PickerContext = createContext<React.Dispatch<React.SetStateAction<boolean>>>(() => {});
export const useChatPhotoPickerActivity = () => useContext(PickerContext);

// Keep the native navigator mounted. Only neutral shapes are visible until the
// session is verified, even if the selected images arrive before the response.
export function PhotoReturnCover() {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => back.remove();
  }, []);
  return <SafeAreaView testID="chat-photo-return" style={[StyleSheet.absoluteFill, cover.root]} accessibilityRole="progressbar"
    accessibilityLabel="Đang trở lại cuộc trò chuyện">
    <View style={cover.header}>
      <View style={cover.avatar} />
      <View style={cover.name} />
    </View>
    <View style={cover.body}>
      <View style={cover.received} />
      <View style={cover.sent} />
    </View>
    <View style={cover.tray}>
      <View style={cover.thumbnail}><ActivityIndicator size="small" color={c.primary} /></View>
    </View>
  </SafeAreaView>;
}

const cover = StyleSheet.create({
  root: { backgroundColor: c.canvas },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 50, height: 68, gap: 10, backgroundColor: colors.neutral[0] },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.chat.avatar },
  name: { width: 112, height: 12, borderRadius: 6, backgroundColor: colors.neutral[200] },
  body: { flex: 1, justifyContent: 'flex-end', gap: 12, padding: 16 },
  received: { width: '43%', height: 40, borderRadius: 19, backgroundColor: colors.chat.received },
  sent: { width: '32%', alignSelf: 'flex-end', height: 40, borderRadius: 19, backgroundColor: colors.brand[100] },
  tray: { padding: 16, paddingBottom: 68, backgroundColor: colors.neutral[0] },
  thumbnail: { width: 68, height: 68, borderRadius: 14, backgroundColor: colors.brand[50], justifyContent: 'center' },
});
