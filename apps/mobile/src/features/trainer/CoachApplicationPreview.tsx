import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { studentProfileApi } from '@/services/studentProfileApi';
import { AppButton } from '@/design-system/components/AppButton';
import { DateInputField } from '@/components/ui/DateInputField';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { DraftDiscardSheet, useDraftDiscard } from '@/features/shared/useDraftDiscard';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import { personalAge } from '@/features/student/personalProfileData';
import { genderLabels } from '@/localization/displayLabels';
import { PlannerField } from '@/features/daily-diary/components/PlannerDayEditor';

/** Full design surface for unsupported application fields. Existing verification stays authoritative. */
function ApplicationDraft({ name, email, birth, gender, today, onContinue }: { name: string; email: string; birth: string; gender: string; today: string; onContinue: () => void }) {
  const [initialDraft] = useState(() => ({ name, email, birth, gender, phone: '', experience: '', specialties: '', description: '', achievements: '', certificate: '' }));
  const [draft, setDraft] = useState(initialDraft);
  const age = personalAge(draft.birth, today);
  const dirty = (Object.keys(draft) as (keyof typeof draft)[]).some(key => draft[key] !== initialDraft[key]);
  const discardGuard = useDraftDiscard(dirty, () => setDraft(initialDraft), 'coach-application-draft');
  const [confirm, setConfirm] = useState(false);
  const field = (key: keyof typeof draft, label: string, multiline = false) => <PlannerField label={label} value={draft[key]} multiline={multiline} numeric={key === 'experience'} onChange={value => setDraft(previous => ({ ...previous, [key]: value }))} />;
  return <>
    <View style={styles.card}><Text style={styles.heading}>01 · Thông tin cá nhân</Text>{field('name', 'Họ và tên')}<DateInputField isDark={false} label="Ngày sinh" value={draft.birth} onChange={value => setDraft(previous => ({ ...previous, birth: value }))} /><Text style={styles.note}>Tuổi: {age === null ? 'Chưa rõ' : age}</Text><Text style={styles.note}>Giới tính</Text><View style={styles.choices}>{Object.entries(genderLabels).map(([value, label]) => <AppButton key={value} label={label} variant={draft.gender === value ? 'primary' : 'secondary'} onPress={() => setDraft(previous => ({ ...previous, gender: value }))} />)}</View>{field('email', 'Email liên hệ')}{field('phone', 'Số điện thoại')}</View>
    <View style={styles.card}><Text style={styles.heading}>02 · Chuyên môn & kinh nghiệm</Text>{field('experience', 'Kinh nghiệm PT (năm)')}{field('specialties', 'Chuyên môn')}{field('description', 'Giới thiệu', true)}{field('achievements', 'Thành tích', true)}</View>
    <View style={styles.card}><Text style={styles.heading}>03 · Bằng cấp & chứng chỉ</Text>{field('certificate', 'Tên bằng cấp / chứng chỉ')}<AppButton label="Đính kèm tài liệu" variant="secondary" disabled onPress={() => undefined} /><Text style={styles.note}>Tải PDF, PNG, JPEG trong quy trình xác minh hiện tại sau khi có hồ sơ HLV. Chưa tải tệp từ bản soạn này.</Text></View>
    <Text style={styles.note}>Bản soạn chưa lưu. Gửi hồ sơ đầy đủ sẽ được hỗ trợ sau; bạn vẫn có thể dùng quy trình xác minh hiện tại.</Text>
    <AppButton label="Gửi hồ sơ đăng ký" disabled onPress={() => undefined} />
    <AppButton label="Mở quy trình xác minh hiện tại" variant="secondary" onPress={() => setConfirm(true)} />
    <DraftDiscardSheet guard={discardGuard} />
    {confirm ? <GymStarSheet title="Tiếp tục xác minh hồ sơ HLV?" onClose={() => setConfirm(false)}><Text style={styles.note}>Quy trình hiện tại hỗ trợ hồ sơ chuyên môn, kinh nghiệm PT theo năm và tài liệu xác minh. Bản soạn ở đây chưa được chuyển hoặc nộp. Chỉ quản trị viên được xét duyệt quyền huấn luyện.</Text><AppButton label="Hủy" variant="secondary" onPress={() => setConfirm(false)} /><AppButton label="Tiếp tục" onPress={onContinue} /></GymStarSheet> : null}
  </>;
}
export function CoachApplicationPreview() {
  const { user } = useAuth();
  const router = useRouter();
  const profile = useQuery({ queryKey: ['personal-profile', user?.id], enabled: !!user?.id, queryFn: () => studentProfileApi.getMyStudentProfile() });
  return <SafeAreaView style={styles.root}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets><AppButton label="Quay lại Cá nhân" variant="ghost" onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/profile' as never); }} /><Text accessibilityRole="header" style={styles.title}>Trở thành huấn luyện viên</Text><Text style={styles.note}>Chuẩn bị thông tin và tài liệu để quản trị viên xét duyệt.</Text>{profile.isPending ? <Text style={styles.note}>Đang tải thông tin…</Text> : profile.isError ? <><Text accessibilityRole="alert" style={styles.note}>Không tải được thông tin cá nhân.</Text><AppButton label="Thử lại" onPress={() => void profile.refetch()} /></> : <ApplicationDraft key={user?.id} name={user?.displayName ?? ''} email={user?.email ?? ''} birth={profile.data?.dateOfBirth ?? ''} gender={profile.data?.gender ?? ''} today={getTodayDateOnly(user?.timezone)} onContinue={() => router.push('/(onboarding)/trainer' as never)} />}</ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: palette.canvas }, content: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center', padding: 22, paddingBottom: 40, gap: 16 }, title: { ...typography.h1, fontSize: 26, color: palette.textPrimary }, heading: { ...typography.h3, color: palette.textPrimary }, note: { ...typography.bodySmall, color: palette.textSecondary }, card: { padding: 20, borderRadius: 20, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, gap: 15 }, choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' } });
