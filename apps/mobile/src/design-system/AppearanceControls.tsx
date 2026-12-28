import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppIcon } from './components/AppIcon';
import { useAppearance } from './appearance';
import { colors, getSemanticColors } from './tokens/colors';

export function AppearanceControls({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { dark, choose } = useAppearance();
  const c = getSemanticColors(dark);
  const accent = dark ? colors.brand[300] : c.primary;
  const button = ({ pressed }: { pressed: boolean }) => [
    styles.icon, { backgroundColor: pressed ? c.aiSurface : c.brandSoft },
  ];
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Giao diện tối"
        accessibilityState={{ checked: dark }}
        style={button}
        onPress={({ nativeEvent: e }) => choose(dark ? 'light' : 'dark', { x: e.pageX, y: e.pageY })}
      >
        <AppIcon name={dark ? 'moon' : 'sun'} size={22} color={accent} />
      </Pressable>
      <Pressable testID="profile-settings" accessibilityRole="button" accessibilityLabel="Cài đặt"
        style={button} onPress={onOpenSettings}>
        <AppIcon name="appearanceSettings" color={accent} size={22} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
