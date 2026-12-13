import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { CoachHeading } from './CoachHeading';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import React, { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { accessLevels, coachingApi, createCommandKey } from '@/services/coachingApi';
import { DataAccessLevel, PermissionSummaryItem, SharingDecision } from '@/types/coaching';
import { canEditSharing } from './coachingPolicy';
import { accessLevelLabels, coachingErrorMessage, coachingStatusLabels, dataScopeLabels, isStaleCoachingError, permissionStateLabels } from './coachingMessages';
import { coachingQueryKeys, useRelationshipDetail, useSharingSummary } from './coachingQueries';
import { coachingUiStyles as styles } from './components/CoachingUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { type AppIconName } from '@/design-system/components/AppIcon';

const scopeIcons: Record<PermissionSummaryItem['dataScope'], AppIconName> = {
  FITNESS_GOAL: 'goal', WORKOUT_PLAN: 'workout', WORKOUT_HISTORY: 'history', WORKOUT_PLAN_HISTORY: 'history',
  BODY_METRICS: 'measurement', PROGRESS_PHOTOS: 'photo', NUTRITION_LOGS: 'nutrition', NUTRITION_GOAL: 'nutrition', AI_RECOMMENDATIONS: 'knowledge',
};

function PermissionRow({ item, relationshipId, editable }: { item: PermissionSummaryItem; relationshipId: string; editable: boolean }) {
  const [chosen, choose] = useState(item.decision !== null && item.decision !== undefined);
  const [decision, setDecision] = useState<SharingDecision>(item.decision ?? 'ALLOW');
  const [level, setLevel] = useState<DataAccessLevel>(item.accessLevel ?? 'VIEW');
  const [confirmation, setConfirmation] = useState<'save' | 'revoke' | null>(null);
  const saveKey = useRef<string | null>(null);
  const revokeKey = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const refresh = async () => queryClient.invalidateQueries({ queryKey: coachingQueryKeys.sharing(relationshipId) });
  const save = useMutation({ mutationFn: () => {
    const commandKey = saveKey.current ?? createCommandKey();
    saveKey.current = commandKey;
    return coachingApi.setSharing(relationshipId, {
      dataScope: item.dataScope,
      decision,
      accessLevel: level,
      ...(item.version !== null ? { expectedPermissionVersion: item.version } : {}),
      ...(item.historyFrom ? { historyFrom: item.historyFrom } : {}),
      ...(item.historyUntil ? { historyUntil: item.historyUntil } : {}),
      ...(item.version !== null && item.validUntil ? { validUntil: item.validUntil } : {}),
    }, commandKey);
  }, onSuccess: async () => { saveKey.current = null; setConfirmation(null); await refresh(); }, onError: async (error) => { if (isStaleCoachingError(error)) { saveKey.current = null; setConfirmation(null); await refresh(); } } });
  const revoke = useMutation({ mutationFn: () => {
    const commandKey = revokeKey.current ?? createCommandKey();
    revokeKey.current = commandKey;
    return coachingApi.revokeSharing(relationshipId, item.permissionId!, item.version!, undefined, commandKey);
  }, onSuccess: async () => { revokeKey.current = null; setConfirmation(null); await refresh(); }, onError: async (error) => { if (isStaleCoachingError(error)) { revokeKey.current = null; setConfirmation(null); await refresh(); } } });
  const busy = save.isPending || revoke.isPending;
  const closeConfirmation = () => {
    if (busy) return;
    if (confirmation === 'save') saveKey.current = null;
    if (confirmation === 'revoke') revokeKey.current = null;
    save.reset(); revoke.reset(); setConfirmation(null);
  };
  return <AppCard testID={`permission-${item.dataScope}`} title={dataScopeLabels[item.dataScope]} icon={scopeIcons[item.dataScope]}>
    <Text accessibilityRole="text" style={[styles.label, { color: theme.textPrimary }]}>{permissionStateLabels[item.state]}{item.accessLevel ? ` · ${accessLevelLabels[item.accessLevel]}` : ''}</Text>
    {item.historyFrom || item.historyUntil ? <Text style={[styles.body, { color: theme.textSecondary }]}>Phạm vi lịch sử: {item.historyFrom ? (formatInstantVietnam(item.historyFrom) ?? 'Chưa rõ thời điểm') : 'từ đầu'} – {item.historyUntil ? (formatInstantVietnam(item.historyUntil) ?? 'Chưa rõ thời điểm') : 'hiện tại'}</Text> : null}
    {item.validUntil ? <Text style={[styles.body, { color: theme.textSecondary }]}>Có hiệu lực đến {(formatInstantVietnam(item.validUntil) ?? 'Chưa rõ thời điểm')}</Text> : null}
    {editable ? <>
      <Text style={[styles.label, { color: theme.textPrimary }]}>Quyết định chia sẻ</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Quyết định chia sẻ ${dataScopeLabels[item.dataScope]}`} style={styles.row}>
        {(['ALLOW', 'DENY'] as SharingDecision[]).map((value) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value === 'ALLOW' ? 'Cho phép' : 'Không chia sẻ'}
          accessibilityState={{ checked: chosen && decision === value, disabled: busy }} disabled={busy}
          onPress={() => { saveKey.current = null; choose(true); setDecision(value); }}
          style={({ pressed }) => [localStyles.option, { backgroundColor: pressed || chosen && decision === value ? theme.surfaceSubtle : theme.surface, borderColor: chosen && decision === value ? theme.primary : theme.border, borderWidth: chosen && decision === value ? 2 : 1 }]}>
          <AppIcon name={chosen && decision === value ? 'check' : 'info'} color={theme.primary} />
          <Text style={[styles.label, localStyles.optionLabel, { color: theme.textPrimary }]}>{value === 'ALLOW' ? 'Cho phép' : 'Không chia sẻ'}</Text>
        </Pressable>)}
      </View>
      <Text style={[styles.label, { color: theme.textPrimary }]}>Mức quyền</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Mức quyền ${dataScopeLabels[item.dataScope]}`} style={styles.row}>
        {accessLevels.map((value) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={accessLevelLabels[value]}
          accessibilityState={{ checked: level === value, disabled: busy }} disabled={busy}
          onPress={() => { saveKey.current = null; setLevel(value); }}
          style={({ pressed }) => [localStyles.option, { backgroundColor: pressed || level === value ? theme.surfaceSubtle : theme.surface, borderColor: level === value ? theme.primary : theme.border, borderWidth: level === value ? 2 : 1 }]}>
          <AppIcon name={level === value ? 'check' : 'info'} color={theme.primary} />
          <Text style={[styles.label, localStyles.optionLabel, { color: theme.textPrimary }]}>{accessLevelLabels[value]}</Text>
        </Pressable>)}
      </View>
      {(save.isError || revoke.isError) ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.dangerText }]}>{coachingErrorMessage(save.error ?? revoke.error)}</Text> : null}
      <View style={styles.row}><AppButton icon="check" label={item.version === null ? 'Thiết lập quyền' : 'Lưu thay đổi'} disabled={!chosen || busy || (item.version !== null && decision === item.decision && level === item.accessLevel)} onPress={() => { saveKey.current = createCommandKey(); setConfirmation('save'); }} />
      {item.permissionId && item.version !== null ? <AppButton icon="logout" label="Thu hồi" variant="secondary" tone="danger" disabled={busy} onPress={() => { revokeKey.current = createCommandKey(); setConfirmation('revoke'); }} /> : null}</View>
      <Modal visible={confirmation !== null} transparent animationType="fade" accessibilityViewIsModal onRequestClose={closeConfirmation}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#00000066' }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: spacing.lg }}>
          <AppCard testID={`sharing-confirmation-${item.dataScope}`} title={confirmation === 'revoke' ? 'Xác nhận thu hồi quyền' : 'Xác nhận thay đổi quyền'} icon="shield" style={{ width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }}>
            <Text style={[styles.label, { color: theme.textPrimary }]}>{dataScopeLabels[item.dataScope]}</Text>
            <Text style={[styles.body, { color: theme.textSecondary }]}>{confirmation === 'revoke' ? 'Huấn luyện viên sẽ không còn quyền trong phạm vi này sau khi hệ thống xác nhận.' : `Phạm vi sẽ được đặt thành ${decision === 'ALLOW' ? 'Cho phép' : 'Không chia sẻ'} với mức ${accessLevelLabels[level]}.`}</Text>
            {(save.isError || revoke.isError) ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.dangerText }]}>{coachingErrorMessage(save.error ?? revoke.error)}</Text> : null}
            <View style={styles.row}>
              <AppButton icon="back" label="Quay lại" variant="secondary" disabled={busy} onPress={closeConfirmation} />
              <AppButton icon={confirmation === 'revoke' ? 'logout' : 'check'} label={confirmation === 'revoke' ? (revoke.isPending ? 'Đang thu hồi' : 'Xác nhận thu hồi') : (save.isPending ? 'Đang lưu' : 'Xác nhận lưu quyền')} loading={busy} disabled={busy} variant={confirmation === 'revoke' ? 'danger' : 'primary'} onPress={() => confirmation === 'revoke' ? revoke.mutate() : save.mutate()} />
            </View>
          </AppCard>
        </ScrollView>
        </SafeAreaView>
      </Modal>
    </> : null}
  </AppCard>;
}

export function SharingPermissionsScreen({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const [open, setOpen] = React.useState<string | null>(null);
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const query = useSharingSummary(relationshipId);
  const theme = getSemanticColors(useColorScheme() === 'dark');
  if (query.isPending || relationshipQuery.isPending) return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><View style={styles.content}><AppCard state="loading" title="Đang tải quyền chia sẻ" message="Hệ thống đang lấy trạng thái hiện tại." /></View></SafeAreaView>;
  if (query.isError || relationshipQuery.isError || !relationshipQuery.data?.relationship) return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><View style={styles.content}><AppCard state="error" testID="sharing-error" title="Không thể xem quyền chia sẻ" message={coachingErrorMessage(query.error ?? relationshipQuery.error)} onRetry={() => { query.refetch(); relationshipQuery.refetch(); }} /></View></SafeAreaView>;
  const editable = activeCapability === 'STUDENT' && Boolean(user) && canEditSharing(relationshipQuery.data.relationship, user!.id);
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="sharing-permissions-screen" style={styles.screen} contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    <CoachHeading title="Quyền chia sẻ" name={relationshipQuery.data.relationship.counterparty.displayName} back={'/coaching/' + relationshipId} />
    <Text style={[styles.label, {color: theme.textSecondary}]}>{coachingStatusLabels[query.data.relationshipStatus]}</Text>
    <>
      {query.data.relationshipStatus !== 'ACTIVE' ? <Text style={{color: theme.textSecondary}}>Các quyền đã cấp hiện không có hiệu lực.</Text> : null}
      <AppCard>{query.data.items.map(item => {
        const active = query.data.relationshipStatus === 'ACTIVE' && item.state === 'ALLOWED' && item.accessLevel;
        return <React.Fragment key={item.dataScope}><Pressable testID={`permission-${item.dataScope}`} accessibilityRole="button"
          accessibilityState={{expanded: open === item.dataScope}} onPress={() => setOpen(open === item.dataScope ? null : item.dataScope)}
          style={{minHeight: 48, justifyContent: 'center', gap: 6}}>
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
            <AppIcon name={scopeIcons[item.dataScope]} color={theme.primary} />
            <Text style={[styles.label, {flex: 1, color: theme.textPrimary}]}>{dataScopeLabels[item.dataScope]}</Text>
            <Text style={{color: active ? theme.primary : theme.textSecondary, backgroundColor: theme.surfaceSubtle, padding: 6, borderRadius: 10}}>
              {active ? accessLevelLabels[active] : item.state === 'ALLOWED' ? 'Tạm ngưng' : permissionStateLabels[item.state]}
            </Text><AppIcon name="chevron" color={theme.textSecondary} />
          </View>
          {!editable && open === item.dataScope ? <Text style={[styles.body, {color: theme.textSecondary}]}>
            {[item.accessLevel && 'Mức đã cấp · ' + accessLevelLabels[item.accessLevel], item.historyFrom && 'Từ ' + formatInstantVietnam(item.historyFrom),
              item.historyUntil && 'Đến ' + formatInstantVietnam(item.historyUntil), item.validUntil && 'Hết hạn ' + formatInstantVietnam(item.validUntil)].filter(Boolean).join('\n') || permissionStateLabels[item.state]}
          </Text> : null}
        </Pressable>{editable && open === item.dataScope ? <GymStarSheet title={dataScopeLabels[item.dataScope]} onClose={() => setOpen(null)}><PermissionRow key={relationshipId+item.dataScope} item={item} relationshipId={relationshipId} editable /></GymStarSheet> : null}</React.Fragment>;
      })}</AppCard>
    </>
  </ScrollView></SafeAreaView>;
}

const localStyles = StyleSheet.create({
  option: { flexBasis: '45%', flexGrow: 1, minWidth: layout.minimumTouchTarget, minHeight: layout.minimumTouchTarget,
    borderRadius: radius.md, padding: spacing.md, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  optionLabel: { flex: 1, minWidth: 0 },
});
