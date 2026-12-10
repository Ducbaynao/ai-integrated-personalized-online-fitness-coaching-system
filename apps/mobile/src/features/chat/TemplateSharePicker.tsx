import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getAuthSessionBinding, ApiError } from '@/services/apiClient';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { contentApi, type Preview, type Selection, type Target } from '@/services/chatContentApi';
import { createCommandKey } from '@/services/coachingApi';
import { SharedSnapshotView } from './SharedSnapshotView';

export function TemplateSharePicker({ target, recipient, timezone, done, onSending }: {
  target: Target; recipient: string; timezone: string; done: () => void; onSending: (value: boolean) => void;
}) {
  const { user } = useAuth();
  const binding = getAuthSessionBinding();
  const scope = useDiaryScope(`${target.channel}:${target.thread}:share-template`);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const live = () => alive.current && scope() && target.live();
  const query = useQuery({ queryKey: ['chat-share-templates', user?.id, binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread],
    queryFn: async () => {
      if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
      const rows = await monthlyPlannerApi.templates(binding);
      if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
      return rows;
    }, gcTime: 0 });
  const [preview, setPreview] = useState<{ view: Preview; selection: Selection; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const choose = async (template: PlannerTemplate) => {
    if (lock.current || !live()) return;
    lock.current = true; setBusy(true); setError('');
    const selection: Selection = { kind: 'PLAN', timezone, templateId: template.id, templateVersion: template.version };
    try {
      const view = await contentApi.preview({ ...target, live }, selection);
      if (live()) { setPreview({ view, selection, key: createCommandKey() }); setUncertain(false); }
    } catch (e) {
      if (live()) {
        setError(e instanceof ApiError && e.status === 409 ? 'Giáo án đã thay đổi. Hãy chọn lại bản mới.' : 'Chưa tải được giáo án. Hãy thử lại.');
        if (e instanceof ApiError && [404, 409].includes(e.status)) void query.refetch();
      }
    } finally { lock.current = false; if (live()) setBusy(false); }
  };
  const send = async () => {
    if (lock.current || !live() || !preview) return;
    lock.current = true; setBusy(true); setError(''); onSending(true);
    try {
      await contentApi.share({ ...target, live }, preview.selection, preview.view.version, preview.key);
      if (live()) done();
    } catch (e) {
      if (live()) {
        const definitive = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status);
        setUncertain(!definitive);
        if (e instanceof ApiError && [404, 409].includes(e.status)) {
          setPreview(null); void query.refetch();
          setError('Giáo án đã thay đổi hoặc không còn khả dụng. Hãy chọn lại trước khi gửi.');
        } else setError(definitive ? 'Không thể chia sẻ giáo án trong hội thoại này.' : 'Chưa xác nhận được kết quả gửi. Hãy thử gửi lại.');
      }
    } finally { lock.current = false; if (live()) setBusy(false); onSending(false); }
  };
  return <View style={{ gap: 12 }}>
    <Text>Người nhận · {recipient}</Text>
    {preview ? <>
      <SharedSnapshotView snapshot={preview.view.snapshot} />
      <AppButton label={uncertain ? 'Thử gửi lại' : 'Gửi lịch'} disabled={busy} loading={busy} onPress={() => void send()} />
      {!uncertain ? <AppButton label="Chọn giáo án khác" variant="secondary" disabled={busy} onPress={() => setPreview(null)} /> : null}
    </> : <>
      <Text>Kho giáo án · Chia sẻ toàn bộ 30 ngày</Text>
      {query.isPending ? <ActivityIndicator accessibilityLabel="Đang tải kho giáo án" /> : query.isError ? <AppButton label="Tải lại kho giáo án" onPress={() => void query.refetch()} /> : query.data?.length ? query.data.map(template => <AppButton key={template.id} label={template.name} variant="secondary" disabled={busy} onPress={() => void choose(template)} />) : <Text>Kho giáo án chưa có giáo án nào. Hãy lưu giáo án vào kho trước khi chia sẻ.</Text>}
      {busy ? <ActivityIndicator accessibilityLabel="Đang tải giáo án" /> : null}
    </>}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
  </View>;
}
