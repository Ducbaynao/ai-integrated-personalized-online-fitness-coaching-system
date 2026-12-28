import { ChangeCue } from '@/design-system/ChangeCue';
import { changeFeedback, useFeedback } from '@/design-system/feedback';
import React, { useState } from 'react';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppearance } from '@/design-system/appearance';
import { AppIcon } from '@/design-system/components/AppIcon';
import { GymStarLogo } from '@/design-system/components/GymStarLogo';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { screenBack } from '@/features/shared/screenBack';
import { StudentLogoutAction } from '@/features/student/StudentLogoutAction';
import appConfig from '../../../app.json';

const version = Constants.expoConfig?.version || appConfig.expo.version;
const modes = [
  ['light', 'Sáng', 'sun'],
  ['dark', 'Tối', 'moon'],
  ['system', 'Hệ thống', 'device'],
] as const;

export function AppearanceChoices() {
  const { mode, dark, choose, error } = useAppearance();
  const c = getSemanticColors(dark);
  const accent = dark ? colors.brand[300] : c.primaryPressed;
  return (
    <View style={[styles.card, styles.appearance, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Chế độ giao diện" style={styles.choices}>
        {modes.map(([key, label, icon]) => {
          const selected = key === mode;
          const foreground = selected ? accent : c.textPrimary;
          return (
            <Pressable key={key} testID={`settings-mode-${key}`} accessibilityRole="radio"
              accessibilityState={{ checked: selected }} accessibilityLabel={key === 'system' ? 'Theo hệ thống' : label}
              onPress={({ nativeEvent: e }) => choose(key, { x: e.pageX, y: e.pageY })}
              style={({ pressed }) => [styles.choice, {
                borderColor: selected ? accent : 'transparent',
                backgroundColor: pressed ? c.aiSurface : selected ? c.brandSoft : c.surfaceSubtle,
              }]}>
              <AppIcon name={icon} size={25} color={foreground} />
              <Text style={[styles.choiceText, { color: foreground }]}>{label}</Text>
              {selected && <ChangeCue enter kind="select" value={selected} style={[styles.tick, { backgroundColor: c.primaryPressed }]}>
                <AppIcon name="tick" size={13} color={c.textOnPrimary} />
              </ChangeCue>}
            </Pressable>
          );
        })}
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.note, {
        color: error ? (dark ? c.dangerText : c.dangerPressed) : (dark ? c.textSecondary : colors.dashboard.trendText),
      }]}>
        {error ? 'Không lưu được giao diện. Chạm lại để thử.' : mode === 'system'
          ? 'Tự đổi sáng, tối theo thiết bị.' : 'Áp dụng cho mọi tài khoản trên thiết bị này.'}
      </Text>
    </View>
  );
}

export default function SettingsScreen() {
  const feedback = useFeedback();
  const router = useRouter();
  const { dark } = useAppearance();
  const [about, setAbout] = useState(false);
  const c = getSemanticColors(dark);
  const title = { color: c.textPrimary };
  const muted = dark ? c.textSecondary : colors.dashboard.trendText;
  const rowStyle = ({ pressed }: { pressed: boolean }) => [styles.row, pressed && { backgroundColor: c.surfaceSubtle }];
  return (
    <SafeAreaView testID="settings-screen" style={[styles.screen, { backgroundColor: c.canvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable accessibilityLabel="Quay lại" accessibilityRole="button"
            onPress={() => screenBack(router, '/(app)/(tabs)/profile')}
            style={({ pressed }) => [styles.back, { backgroundColor: pressed ? c.brandSoft : c.surface }]}>
            <AppIcon name="back" color={c.textPrimary} size={22} />
          </Pressable>
          <Text accessibilityRole="header" style={[styles.heading, title]}>Cài đặt</Text>
        </View>

        <Text accessibilityRole="header" style={[styles.section, title]}>Giao diện</Text>
        <AppearanceChoices />

        <Text accessibilityRole="header" style={[styles.section, title]}>Chuyển động và phản hồi</Text>
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          {(['motion', 'vibration'] as const).map(key => {
            const animation = key === 'motion';
            const label = animation ? 'Hiệu ứng chuyển động' : 'Rung khi tương tác';
            const note = animation && feedback.reduced ? 'Thiết bị đang bật giảm chuyển động.'
              : !animation && Platform.OS === 'web' ? 'Chỉ dùng trên điện thoại.' : '';
            return <View key={key} style={[styles.row, !animation && { borderTopWidth: 1, borderColor: c.border }]}>
              <View style={styles.description}>
                <Text style={[styles.label, title]}>{label}</Text>
                {!!note && <Text style={[styles.note, {color: muted}]}>{note}</Text>}
              </View>
              <Switch testID={'settings-' + key} accessibilityLabel={label}
                value={animation ? feedback.motion : feedback.vibration && Platform.OS !== 'web'}
                disabled={!feedback.ready || (!animation && Platform.OS === 'web')}
                thumbColor="#FFFFFF" trackColor={{ true: c.primary, false: '#83859B' }}
                {...(Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF', activeTrackColor: c.primary } : {})}
                onValueChange={value => void changeFeedback(key, value)} />
            </View>;
          })}
        </View>
        {feedback.error && <Text accessibilityRole="alert" style={{color: c.dangerText}}>Chưa lưu được tùy chọn trên thiết bị.</Text>}

        <Text accessibilityRole="header" style={[styles.section, title]}>Ứng dụng</Text>
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Thông báo và nhắc nhở"
            testID="settings-notifications" onPress={() => router.push('/notifications/push')} style={rowStyle}>
            <View style={[styles.symbol, { backgroundColor: c.brandSoft }]}>
              <AppIcon name="bell" color={dark ? colors.brand[300] : c.primaryPressed} size={23} />
            </View>
            <View style={styles.description}>
              <Text style={[styles.label, title]}>Thông báo &amp; nhắc nhở</Text>
              <Text style={[styles.note, { color: muted }]}>Buổi tập, tin nhắn, giờ yên tĩnh</Text>
            </View>
            <AppIcon name="chevron" color={muted} size={20} />
          </Pressable>
          <View style={[styles.line, { backgroundColor: c.border }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Giới thiệu GymStar"
            accessibilityHint={`Phiên bản ${version}`} testID="settings-about" onPress={() => setAbout(true)} style={rowStyle}>
            <View style={[styles.symbol, { backgroundColor: c.successSurface }]}>
              <AppIcon name="info" color={dark ? c.successText : '#08746D'} size={23} />
            </View>
            <View style={styles.description}>
              <Text style={[styles.label, title]}>Giới thiệu GymStar</Text>
              <Text style={[styles.note, { color: muted }]}>Phiên bản {version}</Text>
            </View>
            <AppIcon name="chevron" color={muted} size={20} />
          </Pressable>
        </View>
        <View style={styles.logout}>
          <StudentLogoutAction isDark={dark} />
        </View>
      </ScrollView>
      {about && (
        <GymStarSheet bottom swipeDown title="Giới thiệu GymStar" onClose={() => setAbout(false)}>
          <View testID="settings-about-detail" style={styles.about}>
            <GymStarLogo tone={dark ? 'white' : 'brand'} size={34} />
            <Text style={[styles.note, { color: muted }]}>Phiên bản {version}</Text>
            <Text style={[styles.body, title]}>
              GymStar giúp học viên và huấn luyện viên cùng lên lịch tập, theo dõi tiến độ và trao đổi sau mỗi buổi tập.
            </Text>
          </View>
        </GymStarSheet>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 18, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12, marginBottom: 4 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, fontSize: 26, fontWeight: '700' },
  section: { fontSize: 17, fontWeight: '700', marginTop: 24, marginBottom: 10 },
  card: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  appearance: { padding: 14, gap: 12 },
  choices: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 3,
    minHeight: 88, paddingVertical: 16, borderWidth: 1.5, borderRadius: 15 },
  choiceText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  tick: { width: 17, height: 17, borderRadius: 9, position: 'absolute', right: 5, top: 5,
    alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 76 },
  symbol: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  description: { flex: 1, gap: 4 },
  label: { fontSize: 16, fontWeight: '600' },
  note: { fontSize: 13, lineHeight: 19 },
  line: { height: 1, marginLeft: 70, marginRight: 16 },
  logout: { marginTop: 24 },
  about: { alignItems: 'center', gap: 10, paddingVertical: 16, paddingHorizontal: 8 },
  body: { marginTop: 6, fontSize: 15, lineHeight: 23, textAlign: 'center' },
});
