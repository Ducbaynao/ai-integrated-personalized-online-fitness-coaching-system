import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Href, useRouter } from 'expo-router';
import { AppIcon, type AppIconName } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';

type RouteParams = object | undefined;
const titles: Record<string, string> = {
  'coaching/index': 'Kết nối', 'coaching/trainers': 'Huấn luyện viên', 'coaching/invite': 'Kết nối',
  'coaching/qr': 'Quét QR', 'coaching/my-qr': 'QR của tôi', 'coaching/qr-profile': 'Kết nối',
  index: 'Kết nối', sharing: 'Chia sẻ dữ liệu', goal: 'Mục tiêu', program: 'Chương trình tập',
  'workout-history': 'Lịch sử tập', 'workout-schedule': 'Lịch tập', progress: 'Tiến độ',
  nutrition: 'Nhật ký ăn uống', 'nutrition-strategy': 'Mục tiêu dinh dưỡng', attention: 'Cần chú ý',
  'progress-summary': 'Tổng kết · AI', 'ai-knowledge': 'Kiến thức · AI',
  'trainer-profile': 'Hồ sơ huấn luyện viên',
};
const collectionTitles: Record<string, string> = {
  'schedule-proposals': 'Đề xuất lịch tập', 'change-proposals': 'Thay đổi lịch tập',
  'planned-workout-series': 'Lịch tập lặp', 'workout-plans': 'Giáo án',
};
const trainerSections: Record<string, string> = {
  'trainer-profile': 'Hồ sơ huấn luyện viên', appointments: 'Lịch hẹn', notifications: 'Thông báo',
  'ai-knowledge': 'Kiến thức · AI', 'progress-summary': 'Tổng kết · AI', students: 'Giáo án học viên',
};
const param = (params: RouteParams, key: string) => {
  const value = (params as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' && value ? encodeURIComponent(value) : '';
};

/** Route-level navigation stays available during loading, denial and errors as well as success. */
export function coachRouteNavigation(name: string, params: RouteParams, trainer: boolean): { title: string; fallback: string } | null {
  if (name.startsWith('coaching/')) {
    const relation = param(params, 'relationshipId');
    if (name.startsWith('coaching/[relationshipId]/')) {
      const tail = name.slice('coaching/[relationshipId]/'.length);
      const collection = tail.split('/')[0];
      const base = relation ? `/coaching/${relation}` : '/coaching';
      return { title: titles[tail] ?? collectionTitles[collection] ?? 'Học viên',
        fallback: tail === 'index' || !relation ? '/coaching' : collection === 'workout-plans' ? `${base}/program`
          : tail.includes('/') && !tail.endsWith('/index') ? `${base}/${collection}` : base };
    }
    return { title: titles[name] ?? 'Kết nối', fallback: name === 'coaching/index' ? '/(app)/(tabs)' : '/coaching' };
  }
  const section = name.split('/')[0];
  if (!trainer || !trainerSections[section]) return null;
  if (section === 'students') {
    const student = param(params, 'studentId'), plan = param(params, 'planId'), relation = param(params, 'relationshipId');
    const fallback = name.endsWith('/builder') && student && plan ? `/students/${student}/workout-plans/${plan}${relation ? `?relationshipId=${relation}` : ''}`
      : relation ? `/coaching/${relation}/program` : '/coaching';
    return { title: trainerSections.students, fallback };
  }
  return { title: trainerSections[section], fallback: name.endsWith('/index') || !name.includes('/') ? '/(app)/(tabs)' : `/${section}` };
}

export function coachPathHasHeader(pathname: string, trainer: boolean) {
  const name = pathname.replace(/^\//, '');
  return Boolean(coachRouteNavigation(name === 'coaching' ? 'coaching/index' : name, undefined, trainer));
}

export function CoachIconButton({ label, icon, onPress, testID, disabled = false, busy = false }: {
  label: string; icon: AppIconName; onPress: () => void; testID?: string; disabled?: boolean; busy?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled: disabled || busy, busy }} aria-busy={busy} disabled={disabled || busy} onPress={onPress}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.45 : 1,
      backgroundColor: pressed ? colors.brand[50] : colors.neutral[0], borderColor: focused ? colors.brand[500] : colors.neutral[200] }]}>
    {busy ? <ActivityIndicator color={colors.brand[500]} /> : <AppIcon name={icon} size={20} color={colors.brand[500]} />}
  </Pressable>;
}

export function CoachRouteHeader({ title, fallback }: { title: string; fallback: string }) {
  const router = useRouter();
  return <SafeAreaView edges={['top']} style={styles.headerSurface}>
    <View testID="coach-workspace-header" style={styles.header}>
      <CoachIconButton testID="coach-back" label="Quay lại" icon="back" onPress={() => {
        if (router.canGoBack()) router.back(); else router.replace(fallback as Href);
      }} />
      <Text numberOfLines={1} style={styles.headerTitle}>{title}</Text>
      <CoachIconButton testID="coach-home" label="Về Trang chủ" icon="home" onPress={() => router.dismissTo('/(app)/(tabs)')} />
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  headerSurface: { backgroundColor: colors.neutral[50] },
  header: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center',
    paddingHorizontal: layout.mobileScreenPadding, paddingVertical: spacing.sm, gap: spacing.md, flexDirection: 'row', alignItems: 'center' },
  headerTitle: { ...typography.label, color: colors.neutral[900], flex: 1, textAlign: 'center' },
  iconButton: { width: layout.minimumTouchTarget, height: layout.minimumTouchTarget,
    borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
