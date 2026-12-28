import { ScrollView, Text, TextInput } from '@/design-system/surfaces';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import React, { useRef, useState } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { coachingQueryKeys } from './coachingQueries';
import { coachingErrorMessage } from './coachingMessages';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from './components/CoachingUi';
import { getSemanticColors } from '@/design-system/tokens/colors';

export function StudentLookupScreen() {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <StudentLookupScreenContent key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':')} />;
}
function StudentLookupScreenContent() {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  const live = useDiaryScope(user?.id + ':' + activeCapability + ':lookup');
  const scope = { ...binding, shouldContinue: live }; const locked = useRef(false);
  const [email, setEmail] = useState('');
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const router = useRouter();
  const queryClient = useQueryClient();
  const invitationKey = useRef<string | null>(null);
  const lookup = useMutation({ mutationFn: () => { if (!live()) throw new Error('Phiên đã thay đổi.'); return coachingApi.lookupStudent(email); } });
  const invite = useMutation({ mutationFn: ({ studentId, commandKey, scope: captured }: { studentId: string; commandKey: string; scope: typeof scope }) => coachingApi.inviteStudent(studentId, commandKey, captured), onSuccess: async (result, intent) => {
    if (!intent.scope.shouldContinue()) return;
    invitationKey.current = null;
    await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.relationships() });
    if (intent.scope.shouldContinue() && result.relationship) router.replace(`/coaching/${result.relationship.id}` as never);
  }, onSettled: (_result, _error, intent) => { if (intent.scope.shouldContinue()) locked.current = false; }});
  const changeEmail = (value: string) => { if (locked.current) return; setEmail(value); invitationKey.current = null; lookup.reset(); invite.reset(); };
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return <ScrollView testID="student-lookup-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
    <Text style={[styles.title, { color: theme.textPrimary }]}>Mời học viên</Text>
    <Text style={[styles.body, { color: theme.textSecondary }]}>Nhập chính xác email. Hệ thống không cung cấp danh bạ học viên.</Text>
    <Text style={[styles.label, { color: theme.textPrimary }]}>Email học viên</Text>
    <TextInput testID="student-email-input" accessibilityLabel="Email chính xác của học viên" keyboardType="email-address" autoCapitalize="none"
      value={email} onChangeText={changeEmail} placeholder="hocvien@example.com" placeholderTextColor={theme.textSecondary}
      style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
    <CoachingButton testID="lookup-student-submit" label={lookup.isPending ? 'Đang kiểm tra' : 'Kiểm tra học viên'} busy={lookup.isPending} disabled={!valid || lookup.isPending || invite.isPending} onPress={() => lookup.mutate()} />
    {lookup.isError ? <CoachingState testID="student-lookup-error" title="Không thể xác nhận học viên" message={coachingErrorMessage(lookup.error)} /> : null}
    {invite.isError ? <CoachingState title="Chưa thể gửi lời mời" message={coachingErrorMessage(invite.error)} /> : null}
    {lookup.data ? <CoachingCard testID="student-lookup-result">
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{lookup.data.displayName}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Đã tìm thấy người dùng khả dụng cho lời mời huấn luyện.</Text>
      <CoachingButton label={`Gửi lời mời đến ${lookup.data.displayName}`} busy={invite.isPending} disabled={invite.isPending} onPress={() => {
        if (!live() || locked.current) return; locked.current = true;
        const commandKey = invitationKey.current ?? createCommandKey();
        invitationKey.current = commandKey;
        invite.mutate({ studentId: lookup.data!.studentId, commandKey, scope });
      }} />
    </CoachingCard> : null}
  </ScrollView>;
}
