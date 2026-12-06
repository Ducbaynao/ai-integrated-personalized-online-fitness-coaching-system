import { genderLabels } from '@/localization/displayLabels';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { AppIcon } from '@/design-system/components/AppIcon';
import { AppButton } from '@/design-system/components/AppButton';
import { DateInputField } from '@/components/ui/DateInputField';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { studentProfileApi } from '@/services/studentProfileApi';
import { fitnessGoalApi } from '@/services/fitnessGoalApi';
import { shouldRetryQuery } from '@/services/queryClient';
import { ApiError } from '@/types/auth';
import { StudentProfileResponse } from '@/types/student';
import { BodyMap } from '@/features/measurements/BodyMap';
import { StudentLogoutAction } from './StudentLogoutAction';
import { createPersonalSaveIntent, executePersonalSave, isDefinitiveProfileFailure, personalDraft, personalInitials, PersonalSaveIntent, validatePersonalDraft } from './personalProfileData';

function PersonalEditor({ name, profile, actorId, onClose, onSaved, onOpenDetails }: { name: string; profile: StudentProfileResponse; actorId: string; onClose: () => void; onSaved: () => Promise<void>; onOpenDetails: () => void }) {
  const { refreshUser } = useAuth();
  const [draft, setDraft] = useState(() => personalDraft(name, profile));
  const [baselineName, setBaselineName] = useState(name);
  const [baselineProfile, setBaselineProfile] = useState(profile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const attemptedSave = useRef(false);
  const intent = useRef<PersonalSaveIntent | null>(null);
  const isLive = useDiaryScope(actorId + ':personal-editor');
  const close = () => {
    if (lock.current || !isLive()) return;
    // A partial/uncertain save can already be persisted. Reconcile when leaving the draft.
    if (attemptedSave.current) { void refreshUser().catch(() => undefined); void onSaved().catch(() => undefined); }
    onClose();
  };
  const save = async () => {
    if (lock.current || !isLive()) return;
    const invalid = validatePersonalDraft(draft);
    if (invalid) { setError(invalid); return; }
    lock.current = true; setBusy(true); setError(null);
    attemptedSave.current = true;
    const operation = intent.current ?? createPersonalSaveIntent(draft, baselineName, baselineProfile);
    intent.current = operation;
    try {
      await executePersonalSave(operation, isLive, saved => setBaselineProfile(saved));
      if (!isLive()) return;
      if (operation.nameDone && operation.name) setBaselineName(operation.name);
      await refreshUser();
      if (!isLive()) return;
      await onSaved();
      if (isLive()) onClose();
    } catch (failure) {
      if (!isLive()) return;
      if (operation.nameDone && operation.name) setBaselineName(operation.name);
      const definitive = isDefinitiveProfileFailure(failure) && !(operation.nameDone && operation.studentDone);
      if (definitive) intent.current = null;
      setUncertain(!definitive);
      setError(definitive ? 'Không lưu được hồ sơ. Kiểm tra thông tin và thử lại. Phần đã lưu thành công vẫn được giữ.' : operation.nameDone && operation.studentDone ? 'Đã lưu trên máy chủ nhưng chưa tải lại được. Thử lại để cập nhật hiển thị.' : 'Chưa xác nhận được kết quả. Thử lại với đúng nội dung đang chờ; tên và hồ sơ được lưu riêng.');
    } finally { lock.current = false; if (isLive()) setBusy(false); }
  };
  const disabled = busy || uncertain;
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Đóng chỉnh sửa hồ sơ" onPress={close} />
      <View accessibilityViewIsModal style={styles.modal} testID="personal-editor">
        <View style={styles.heading}><Text accessibilityRole="header" style={styles.sectionTitle}>Chỉnh sửa hồ sơ</Text><Pressable accessibilityRole="button" accessibilityLabel="Đóng chỉnh sửa" disabled={busy} onPress={close} style={styles.iconButton}><AppIcon name="close" color={palette.textPrimary} /></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
          <View style={styles.avatar}><Text style={styles.initials}>{personalInitials(draft.name)}</Text></View>
          <Text style={styles.note}>Ảnh đại diện và liên kết mạng xã hội sẽ được hỗ trợ sau.</Text>
          <Text style={styles.label}>Họ và tên</Text><TextInput testID="personal-name" accessibilityLabel="Họ và tên" style={styles.input} value={draft.name} maxLength={160} editable={!disabled} onChangeText={value => setDraft(previous => ({ ...previous, name: value }))} />
          <DateInputField isDark={false} testID="personal-dob" label="Ngày sinh" value={draft.dob} onChange={value => setDraft(previous => ({ ...previous, dob: value }))} allowClear disabled={disabled} maxDate={getTodayDateOnly()} />
          <Text style={styles.label}>Giới tính</Text><View style={styles.genderChoices}>{([{ value: null, label: 'Chưa cập nhật' }, { value: 'MALE', label: 'Nam' }, { value: 'FEMALE', label: 'Nữ' }, { value: 'NON_BINARY', label: 'Phi nhị nguyên' }, { value: 'OTHER', label: 'Khác' }, { value: 'PREFER_NOT_TO_SAY', label: 'Không muốn nêu' }] as const).map(option => <Pressable key={option.value ?? 'unknown'} accessibilityRole="radio" accessibilityLabel={`Giới tính: ${option.label}`} accessibilityState={{ selected: draft.gender === option.value, disabled }} disabled={disabled} onPress={() => setDraft(previous => ({ ...previous, gender: option.value }))} style={[styles.genderChoice, draft.gender === option.value && { borderColor: palette.primary, backgroundColor: palette.brandSoft }]}><Text style={styles.note}>{option.label}</Text></Pressable>)}</View>
          <Text style={styles.label}>Kinh nghiệm tập luyện (tháng)</Text><TextInput testID="personal-months" accessibilityLabel="Kinh nghiệm tập luyện (tháng)" style={styles.input} value={draft.months} placeholder="Chưa cập nhật" keyboardType="decimal-pad" editable={!disabled} onChangeText={value => setDraft(previous => ({ ...previous, months: value }))} />
          <Text style={styles.note}>Để trống nếu chưa có dữ liệu. Mục tiêu được quản lý tại mục Mục tiêu tập luyện, với lịch sử phiên bản riêng.</Text>
          <AppButton isDark={false} testID="personal-details" label="Thông tin hồ sơ chi tiết" variant="secondary" disabled={busy} onPress={onOpenDetails} />
        </ScrollView>
        {error ? <Text testID="personal-save-error" accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <View style={styles.actions}><View style={styles.action}><AppButton isDark={false} label="Hủy" testID="personal-cancel" variant="secondary" disabled={busy} onPress={close} /></View><View style={styles.action}><AppButton isDark={false} label={uncertain ? 'Thử lại' : 'Lưu'} testID="personal-save" loading={busy} onPress={save} /></View></View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function StudentPersonalScreen({ contentBottomInset = 0 }: { contentBottomInset?: number }) {
  const { user } = useAuth();
  const router = useRouter();
  const tabShell = useStudentTabShell();
  const [editing, setEditing] = useState(false);
  const profile = useQuery({ queryKey: ['personal-profile', user?.id], queryFn: () => studentProfileApi.getMyStudentProfile(), enabled: !!user?.id, retry: shouldRetryQuery });
  const goal = useQuery({ queryKey: ['personal-current-goal', user?.id], queryFn: () => fitnessGoalApi.getCurrentGoal(), enabled: !!user?.id, retry: shouldRetryQuery });
  const refetchProfile = profile.refetch;
  const refetchGoal = goal.refetch;
  useFocusEffect(useCallback(() => { void refetchProfile(); void refetchGoal(); }, [refetchProfile, refetchGoal]));
  useEffect(() => {
    if (!tabShell) return;
    if (editing) tabShell.acquireSwipeLock('personal-editor');
    else tabShell.releaseSwipeLock('personal-editor');
    return () => tabShell.releaseSwipeLock('personal-editor');
  }, [tabShell, editing]);
  const name = user?.displayName ?? '';
  const missingGoal = goal.error instanceof ApiError && goal.error.status === 404;
  const canCrossActivateTrainer = Boolean(user?.capabilities?.hasStudentProfile) && !user?.capabilities?.hasTrainerProfile;
  const resolvedBottomInset = tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : contentBottomInset;
  return <SafeAreaView edges={['top']} style={styles.root}><ScrollView testID="student-personal-screen" contentContainerStyle={[styles.content, { paddingBottom: resolvedBottomInset + spacing.xl }]}>
    <Text style={styles.eyebrow}>HÀNH TRÌNH CỦA BẠN</Text>
    <View style={styles.heading}><Text accessibilityRole="header" style={styles.title}>Cá nhân</Text><Pressable testID="personal-edit" accessibilityRole="button" accessibilityLabel="Chỉnh sửa hồ sơ" disabled={!profile.data || profile.isError} onPress={() => setEditing(true)} style={styles.edit}><AppIcon name="edit" color={palette.primary} size={18} /><Text style={styles.link}>Chỉnh sửa</Text></Pressable></View>
    <View style={styles.hero}><View style={[styles.avatar, user?.capabilities?.canCoach && { borderTopColor: colors.coachRing.top, borderRightColor: colors.coachRing.right, borderBottomColor: colors.coachRing.bottom, borderLeftColor: colors.coachRing.left }]}><Text style={styles.initials}>{personalInitials(name)}</Text></View><Text style={styles.name}>{name || 'Chưa cập nhật tên'}</Text><Text style={styles.note}>{!profile.isError && profile.data?.gender ? genderLabels[profile.data.gender] ?? 'Chưa cập nhật giới tính' : 'Chưa cập nhật giới tính'}</Text><Text style={styles.note}>Học viên</Text>{user?.capabilities?.canCoach ? <Text style={styles.coachBadge}>Huấn luyện viên đủ điều kiện</Text> : null}<View style={styles.socials}>{[['Zalo', 'Z'], ['Facebook', 'f'], ['Instagram', '◎']].map(([label, glyph]) => <View key={label} accessibilityLabel={label + ': chưa hỗ trợ liên kết'} accessibilityState={{ disabled: true }} style={styles.social}><Text style={styles.socialGlyph}>{glyph}</Text></View>)}</View><Text style={styles.note}>Ảnh đại diện và liên kết mạng xã hội sẽ được hỗ trợ sau.</Text></View>
    {profile.isPending ? <ActivityIndicator accessibilityLabel="Đang tải hồ sơ" color={palette.primary} /> : profile.isError ? <View accessibilityRole="alert"><Text style={styles.error}>Không tải được hồ sơ.</Text><AppButton isDark={false} label="Thử lại hồ sơ" variant="secondary" onPress={() => { void profile.refetch(); }} /></View> : profile.data ? <View style={styles.facts}><View style={styles.fact}><Text style={styles.note}>Ngày sinh</Text><Text style={styles.factValue}>{profile.data.dateOfBirth?.split('-').reverse().join('/') ?? 'Chưa cập nhật'}</Text></View><View style={styles.fact}><Text style={styles.note}>Kinh nghiệm tập luyện</Text><Text testID="personal-experience" style={styles.factValue}>{profile.data.trainingExperienceMonths === null ? 'Chưa cập nhật' : profile.data.trainingExperienceMonths + ' tháng'}</Text></View></View> : null}
    <View style={styles.goal}><View style={styles.goalHeading}><AppIcon name="goal" color={palette.primary} /><Text style={styles.sectionTitle}>Mục tiêu tập luyện</Text></View>{goal.isPending ? <ActivityIndicator color={palette.primary} /> : goal.isError && !missingGoal ? <View accessibilityRole="alert"><Text style={styles.error}>Chưa tải được mục tiêu.</Text><AppButton isDark={false} label="Thử lại mục tiêu" variant="secondary" onPress={() => { void goal.refetch(); }} /></View> : <Text style={styles.body}>{goal.data?.title ?? 'Chưa có mục tiêu hiện tại.'}{goal.data?.status === 'PAUSED' ? ' · Đang tạm dừng' : ''}</Text>}<AppButton isDark={false} testID="personal-goals" label="Quản lý mục tiêu và phiên bản" variant="secondary" onPress={() => router.push('/goals' as never)} /></View>
    {canCrossActivateTrainer ? <AppButton isDark={false} testID="personal-activate-trainer" label="Đăng ký làm huấn luyện viên" variant="secondary" icon="coaching" onPress={() => router.push('/coach-application' as never)} /> : null}
    {user?.capabilities?.hasTrainerProfile && !user.capabilities.canCoach ? <AppButton isDark={false} testID="personal-trainer-application" label="Hồ sơ đăng ký huấn luyện viên" variant="secondary" icon="coaching" onPress={() => router.push('/trainer-profile' as never)} /> : null}
    <BodyMap />
    <StudentLogoutAction isDark={false} />
  </ScrollView>{editing && profile.data && user ? <PersonalEditor name={name} profile={profile.data} actorId={user.id} onClose={() => setEditing(false)} onOpenDetails={() => { setEditing(false); router.push('/profile/details' as never); }} onSaved={async () => { await profile.refetch({ throwOnError: true }); }} /> : null}</SafeAreaView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas }, content: { paddingHorizontal: layout.mobileScreenPadding, paddingTop: spacing.xl, gap: spacing.lg },
  eyebrow: { ...typography.caption, color: palette.textSecondary, letterSpacing: 1.6 }, heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }, title: { ...typography.h1, fontSize: 32, color: palette.textPrimary },
  edit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }, link: { ...typography.label, color: palette.primary }, hero: { borderRadius: 23, backgroundColor: palette.brandSoft, paddingHorizontal: 20, paddingTop: 27, paddingBottom: 22, alignItems: 'center', gap: 10 },
  avatar: { width: 98, height: 98, borderRadius: 49, backgroundColor: palette.aiSurface, borderWidth: 4, borderColor: palette.surface, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h1, color: palette.primary }, name: { ...typography.h2, fontSize: 26, color: palette.textPrimary, textAlign: 'center' },
  coachBadge: { ...typography.caption, color: palette.primary, padding: 8, borderRadius: 20, backgroundColor: palette.surface },
  note: { ...typography.bodySmall, color: palette.textSecondary }, socials: { flexDirection: 'row', gap: 12 }, social: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, opacity: 0.55, alignItems: 'center', justifyContent: 'center' }, socialGlyph: { ...typography.h3, color: palette.textSecondary },
  facts: { flexDirection: 'row', gap: 12 }, fact: { flex: 1, borderRadius: 16, paddingVertical: 18, paddingHorizontal: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, gap: 8, alignItems: 'center' }, factValue: { ...typography.label, color: palette.textPrimary, textAlign: 'center' },
  goalHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goal: { padding: 20, borderRadius: 20, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, gap: 14 }, sectionTitle: { ...typography.h3, color: palette.textPrimary, flexShrink: 1 }, body: { ...typography.body, color: palette.textPrimary },
  backdrop: { flex: 1, backgroundColor: 'rgba(37,32,56,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 }, modal: { width: '100%', maxWidth: 430, maxHeight: '92%', backgroundColor: palette.surface, borderRadius: 23, padding: 20, gap: 12, flexShrink: 1 }, iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  genderChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, genderChoice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 12 },
  form: { gap: 12, paddingBottom: 12 }, label: { ...typography.label, color: palette.textPrimary }, input: { ...typography.body, minHeight: 50, borderWidth: 1, borderColor: palette.border, borderRadius: 14, paddingHorizontal: 14, color: palette.textPrimary }, error: { ...typography.bodySmall, color: palette.dangerText }, actions: { flexDirection: 'row', gap: 10 }, action: { flex: 1 },
});
