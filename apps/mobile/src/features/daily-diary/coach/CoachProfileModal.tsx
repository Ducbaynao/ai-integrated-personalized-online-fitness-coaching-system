import { useAppearance } from '@/design-system/appearance';
import { ActivityIndicator, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useRef, useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '../useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { CoachingOutcome, CoachingRelationship } from '@/types/coaching';
import { ApiError } from '@/types/auth';
import { coachingErrorMessage } from '@/features/coaching/coachingMessages';
import { personalInitials } from '@/features/student/personalProfileData';
import { verificationLabels } from '@/localization/displayLabels';
import { AppButton } from '@/design-system/components/AppButton';
import { CoachModal, coachPalette as palette, coachStyles as styles } from './CoachUi';

export function CoachProfileModal({ relationship, onClose, onEnded }: { relationship: CoachingRelationship; onClose: () => void; onEnded: (outcome: CoachingOutcome) => void }) {
  const { dark: appearanceDark } = useAppearance();
  const { user } = useAuth(); const router = useRouter();
  const isLive = useDiaryScope(`${user?.id}:coach-profile:${relationship.id}`);
  const [ending, setEnding] = useState(false); const [reason, setReason] = useState('');
  const [version, setVersion] = useState(relationship.version);
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [error, setError] = useState(''); const [reviewRequired, setReviewRequired] = useState(false);
  const [intent, setRetryIntent] = useState<Readonly<{ version: number; reason: string; key: string }> | null>(null);
  const profile = useQuery({ queryKey: ['coach-wave5', user?.id, 'public-profile', relationship.id], queryFn: () => coachingApi.counterpartyProfile(relationship.id, { ...getAuthSessionBinding(), shouldContinue: isLive }), retry: false });
  const trainer = profile.data?.trainerSummary;
  const end = async () => {
    if (lock.current || !isLive() || reviewRequired || !['ACTIVE','PAUSED'].includes(relationship.status)) return;
    if (!reason.trim()) { setError('Hãy nhập lý do kết thúc huấn luyện.'); return; }
    const command = intent ?? Object.freeze({ version, reason: reason.trim(), key: createCommandKey() }); setRetryIntent(command);
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await coachingApi.relationshipAction(relationship.id, 'end', command.version, command.reason, command.key, { ...getAuthSessionBinding(), shouldContinue: isLive });
      if (!isLive()) return;
      setRetryIntent(null); onEnded(result);
    } catch (failure) {
      if (!isLive()) return;
      setError(coachingErrorMessage(failure));
      const status = failure instanceof ApiError ? failure.status : undefined;
      if ([403,404,409].includes(status ?? -1)) { setRetryIntent(null); setReviewRequired(true); }
      else if (status && status >= 400 && status < 500 && ![408,429].includes(status)) setRetryIntent(null);
    } finally { lock.current = false; if (isLive()) setBusy(false); }
  };
  const refresh = async () => {
    if (lock.current || !isLive()) return;
    try {
      const result = await coachingApi.getRelationship(relationship.id);
      if (!isLive()) return;
      if (result.relationship?.status === 'ENDED') { onEnded(result); return; }
      if (!result.relationship || !['ACTIVE','PAUSED'].includes(result.relationship.status)) { setError('Quan hệ không còn cho phép kết thúc từ màn này.'); return; }
      setVersion(result.relationship.version); setReviewRequired(false); setError(''); setRetryIntent(null);
    } catch (failure) { if (isLive()) setError(coachingErrorMessage(failure)); }
  };
  return <>
    <CoachModal title="Hồ sơ huấn luyện viên" onClose={onClose} busy={busy} testID="coach-profile-modal">
      <View style={{ alignItems: 'center', gap: 12 }}><View style={styles.avatar}><Text style={styles.initials}>{personalInitials(relationship.counterparty.displayName)}</Text></View><Text style={styles.h2}>{profile.data?.displayName || relationship.counterparty.displayName}</Text><Text style={styles.body}>Huấn luyện viên của bạn</Text></View>
      {profile.isPending ? <ActivityIndicator color={palette.primary} /> : profile.isError ? <><Text accessibilityRole="alert" style={styles.error}>Chưa tải được hồ sơ công khai.</Text><AppButton isDark={appearanceDark} label="Thử lại hồ sơ" variant="secondary" onPress={() => { void profile.refetch(); }} /></> : <>
        <View style={styles.card}><Text style={styles.label}>Kinh nghiệm huấn luyện</Text><Text style={styles.body}>{trainer?.yearsExperience === null || trainer?.yearsExperience === undefined ? 'Chưa có thông tin công khai' : trainer.yearsExperience + ' năm'}</Text>{trainer ? <Text style={styles.body}>{verificationLabels[trainer.verificationStatus]}</Text> : null}<Text style={styles.body}>{trainer?.specialties.length ? trainer.specialties.join(' · ') : 'Chưa công bố chuyên môn'}</Text></View>
        <View style={styles.card}><Text style={styles.label}>Thông tin chưa được công bố</Text><Text style={styles.body}>Chưa có thông tin công khai về ảnh đại diện, ngày sinh, mô tả cá nhân, liên hệ hoặc điểm đánh giá.</Text></View>
      </>}
      <AppButton isDark={appearanceDark} label="Quan hệ và lịch sử" variant="secondary" onPress={() => { onClose(); router.push(`/coaching/${relationship.id}` as never); }} />
      {['ACTIVE','PAUSED'].includes(relationship.status) ? <AppButton isDark={appearanceDark} label="Hủy nhận huấn luyện" variant="danger" onPress={() => { setEnding(true); setError(''); }} /> : null}
    </CoachModal>
    {ending ? <CoachModal title="Hủy nhận huấn luyện?" onClose={() => { if (!busy) setEnding(false); }} busy={busy} testID="coach-end-confirm" footer={<>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {reviewRequired ? <AppButton isDark={appearanceDark} label="Tải lại quan hệ để xem lại" onPress={refresh} /> : null}
      <View style={styles.row}><View style={{ flex: 1 }}><AppButton isDark={appearanceDark} label="Không" variant="secondary" disabled={busy} onPress={() => setEnding(false)} /></View><View style={{ flex: 1 }}><AppButton isDark={appearanceDark} testID="coach-end-confirm-yes" label={intent && error ? 'Thử lại' : 'Có, hủy'} variant="danger" loading={busy} disabled={reviewRequired} onPress={end} /></View></View>
    </>}>
      <Text style={styles.body}>Bạn muốn kết thúc quan hệ với {relationship.counterparty.displayName}? HLV sẽ không còn xem được dữ liệu của bạn. Giáo án, lịch đã nhận và lịch sử của bạn vẫn được giữ.</Text>
      <Text style={styles.label}>Lý do kết thúc</Text><TextInput testID="coach-end-reason" accessibilityLabel="Lý do kết thúc huấn luyện" maxLength={500} multiline value={reason} editable={!busy && !intent} onChangeText={setReason} style={[styles.input, { minHeight: 88 }]} />
      {intent ? <Text style={styles.body}>Nếu chưa rõ kết quả, Thử lại gửi đúng lý do, phiên bản và mã lệnh đang chờ.</Text> : null}
    </CoachModal> : null}
  </>;
}
