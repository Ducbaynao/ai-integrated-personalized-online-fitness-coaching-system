import { SafeAreaView, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import React, { useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Platform } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { coachingErrorMessage, isStaleCoachingError } from './coachingMessages';
import { coachingQueryKeys, useRelationshipDetail } from './coachingQueries';
import { coachingUiStyles as styles } from './components/CoachingUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { removeStudentWorkoutPlanCache } from '@/features/workout-plan/workoutPlanCache';

export function CoachingActions({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <ActionList key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, relationshipId].join(':')} relationshipId={relationshipId} />;
}
function ActionList({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const live = useDiaryScope(user?.id + ':' + activeCapability + ':' + relationshipId);
  const scope = { ...getAuthSessionBinding(), shouldContinue: live };
  const submitting = useRef(false);
  const [hasFrozen, setHasFrozen] = useState(false);
  const frozen = useRef<{ version: number; reason: string; key: string; live: () => boolean; scope: typeof scope } | null>(null);
  const query = useRelationshipDetail(relationshipId, true);
  const queryClient = useQueryClient();
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const commandKey = useRef<string | null>(null);
  const relationship = query.data?.relationship ?? null;
  const mutation = useMutation({
    mutationFn: async (command: NonNullable<typeof frozen.current>) => {
      return coachingApi.relationshipAction(relationshipId, 'end', command.version, command.reason, command.key, command.scope);
    },
    onSuccess: async (result, command) => {
      if (!command.live()) return;
      frozen.current = null; setHasFrozen(false);
      setConfirming(false); setReason(''); commandKey.current = null;
      void queryClient.invalidateQueries({predicate:q=>['chat','social','friend-coaching','connection-list','connection-target','period-thread'].includes(String(q.queryKey[0]))});
      queryClient.setQueryData(coachingQueryKeys.detail(relationshipId), result);
      await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.relationships() });
      if (!command.live()) return;
      const updatedRelationship = result.relationship;
      if (updatedRelationship && updatedRelationship.trainerId === user?.id && updatedRelationship.status !== 'ACTIVE') {
        removeStudentWorkoutPlanCache(queryClient, updatedRelationship.studentId);
      }
      if (result.relationship?.trainerId === user?.id) {
        queryClient.removeQueries({ queryKey: coachingQueryKeys.detail(relationshipId) });
        queryClient.removeQueries({ queryKey: coachingQueryKeys.history(relationshipId) });
        queryClient.removeQueries({ queryKey: coachingQueryKeys.sharing(relationshipId) });
        router.replace('/messages' as never);
      } else {
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.history(relationshipId) });
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.sharing(relationshipId) });
      }
    },
    onError: async (error, command) => {
      if (!command.live()) return;
      if (isStaleCoachingError(error)) {
        setConfirming(false); commandKey.current = null; frozen.current = null; setHasFrozen(false);
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.detail(relationshipId) });
      }
    },
    onSettled: (_result, _error, command) => { if (command.live()) submitting.current = false; },
  });
  const openAction = () => {
    if (!live() || submitting.current) return;
    commandKey.current = createCommandKey();
    setConfirming(true);
  };
  const closeAction = () => { if (!mutation.isPending) { setConfirming(false); setReason(''); commandKey.current = null; frozen.current = null; setHasFrozen(false); } };
  if(query.isPending) return <Text>Đang tải…</Text>;
  if(query.isError || !relationship) return <AppCard state="error" title="Chưa tải được thông tin huấn luyện" message={coachingErrorMessage(query.error)} onRetry={()=>query.refetch()}/>;
  if (relationship.id !== relationshipId || !['ACTIVE','PAUSED'].includes(relationship.status)
      || !user || (activeCapability === 'TRAINER' ? relationship.trainerId : relationship.studentId) !== user.id) return null;
  const submitDisabled = mutation.isPending || !reason.trim();
  return <View>
    <Pressable accessibilityLabel="Kết thúc huấn luyện" accessibilityRole="button" disabled={mutation.isPending}
      onPress={openAction} style={({pressed})=>({flexDirection:'row',alignItems:'center',gap:12,minHeight:54,opacity:pressed?0.6:1})}>
      <View style={{width:34,height:34,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:'#FFE9ED'}}>
        <AppIcon name="logout" size={20} color="#B52E42"/>
      </View>
      <Text style={{flex:1,fontSize:15,fontWeight:'600',color:'#B52E42'}}>Kết thúc huấn luyện</Text>
      <AppIcon name="chevron" size={18} color="#85819A"/>
    </Pressable>
    {mutation.isError && !confirming && <Text accessibilityRole="alert" style={{color:theme.dangerText}}>{coachingErrorMessage(mutation.error)}</Text>}
    <Modal visible={confirming} transparent animationType="fade" accessibilityViewIsModal onRequestClose={closeAction}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#00000066' }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: spacing.lg }}>
        <AppCard testID="lifecycle-confirmation" title="Kết thúc huấn luyện?" icon="logout" style={{ width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>{relationship.counterparty.displayName}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>HLV sẽ mất quyền truy cập dữ liệu của học viên. Kế hoạch và lịch sử tập luyện đã lưu vẫn được giữ lại.</Text>
          {mutation.isError ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.dangerText }]}>{coachingErrorMessage(mutation.error)}</Text> : null}
          <Text style={[styles.label, { color: theme.textPrimary }]}>Lý do kết thúc</Text><TextInput testID="end-reason-input" accessibilityLabel="Lý do kết thúc huấn luyện" value={reason} editable={!hasFrozen} onChangeText={setReason} maxLength={500} multiline textAlignVertical="top" style={[styles.input, { minHeight: layout.buttonHeight * 2, paddingVertical: spacing.md }, { color: theme.textPrimary, borderColor: theme.border }]} />
          <View style={styles.row}><AppButton icon="back" label="Quay lại" variant="secondary" disabled={mutation.isPending} onPress={closeAction} /><AppButton testID="confirm-lifecycle-action" label={mutation.isPending ? 'Đang xử lý' : 'Xác nhận'} loading={mutation.isPending} disabled={submitDisabled} variant="danger" onPress={() => {
            if (!live() || submitting.current || !confirming || submitDisabled) return;
            const command = frozen.current ?? { version: relationship.version, reason: reason.trim(), key: commandKey.current ?? createCommandKey(), live, scope };
            frozen.current = command; setHasFrozen(true); submitting.current = true; mutation.mutate(command);
          }} /></View>
        </AppCard>
      </ScrollView>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  </View>;
}
