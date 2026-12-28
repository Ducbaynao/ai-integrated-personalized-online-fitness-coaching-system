import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import {AppIcon} from '@/design-system/components/AppIcon';
import {shortDay} from '../plannerDates';
import {GymStarSheet} from './GymStarSheet';
import {plannerColors as c} from './plannerColors';

function DraftAction({label, onPress, primary = false}: {
  label: string; onPress: () => void; primary?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({pressed}) => [styles.action, primary && styles.primary, pressed && styles.pressed]}>
      {primary && <AppIcon name="bookmark" size={18} color="#fff"/>}
      <Text style={[styles.label, primary && styles.primaryLabel]}>{label}</Text>
    </Pressable>
  );
}

export function DayDraftWarning({date, resume, keep, discard}: {
  date: string; resume: () => void; keep: () => void; discard: () => void;
}) {
  return (
    <GymStarSheet bottom swipeDown title="Chưa lưu thay đổi" onClose={resume}>
      <View style={styles.body}>
        <Text style={styles.note}>Giữ bản nháp để sửa tiếp lịch ngày {shortDay(date)}.</Text>
        <View style={styles.actions}>
          <DraftAction label="Bỏ thay đổi" onPress={discard}/>
          <DraftAction primary label="Giữ bản nháp" onPress={keep}/>
        </View>
      </View>
    </GymStarSheet>
  );
}

const styles = StyleSheet.create({
  body: {gap: 16, paddingHorizontal: 4, paddingBottom: 4},
  note: {color: c.dim, fontSize: 14, lineHeight: 20},
  actions: {flexDirection: 'row', gap: 12},
  action: {flex: 1, minHeight: 46, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 14,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6},
  primary: {flex: 1.35, backgroundColor: c.accent},
  pressed: {opacity: 0.76, transform: [{scale: 0.98}]},
  label: {flexShrink: 1, color: c.ink, fontSize: 14, fontWeight: '600', textAlign: 'center'},
  primaryLabel: {color: '#fff', fontWeight: '700'},
});
