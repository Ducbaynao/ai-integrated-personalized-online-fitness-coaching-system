import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getAuthSessionBinding, ApiError } from '@/services/apiClient';
import { type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { contentApi, type Preview, type Selection, type Target } from '@/services/chatContentApi';
import { createCommandKey } from '@/services/coachingApi';
import { plannerLibraryApi } from '@/services/plannerLibraryApi';
import { useRouter } from 'expo-router';
import { chatReadIsUsable } from './chatReadState';
import { SharedSnapshotView } from './SharedSnapshotView';

export function TemplateSharePicker({ target, recipient, timezone, done, onSending }: {
  target: Target; recipient: string; timezone: string; done: () => void; onSending: (value: boolean) => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const binding = getAuthSessionBinding();
  const scope = useDiaryScope(`${target.channel}:${target.thread}:share-template`);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const live = () => alive.current && scope() && target.live();
  const [preview, setPreview] = useState<{ view: Preview; selection: Selection; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const lock = useRef(false);
  const query = useQuery({ queryKey: ['chat-share-templates', user?.id, binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread],
    queryFn: async () => {
      if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
      let rows: PlannerTemplate[];
      try { rows = await plannerLibraryApi.list(binding, false); }
      catch (cause) {
        if (live() && !chatReadIsUsable({ data: true, isError: true, error: cause })) {
          setPreview(null); setUncertain(false); onSending(false);
          if (cause instanceof ApiError && cause.status === 403) setDenied(true);
        }
        throw cause;
      }
      if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
      return rows;
    }, gcTime: 0, staleTime: 0 });
  const choose = async (template: PlannerTemplate) => {
    if (lock.current || !live() || denied) return;
    if (template.librarySource === 'NUTRITION') { setError('Giáo án dinh dưỡng này chưa hỗ trợ chia sẻ.'); return; }
    lock.current = true; setBusy(true); setError('');
    const selection: Selection = { kind: 'PLAN', timezone: template.templateKind === 'DATED_RANGE' && template.timezone ? template.timezone : timezone, templateId: template.id, templateVersion: template.version };
    try {
      const view = await contentApi.preview({ ...target, live }, selection);
      if (live()) { setPreview({ view, selection, key: createCommandKey() }); setUncertain(false); }
    } catch (e) {
      if (live()) {
        if (e instanceof ApiError && e.status === 403) { setDenied(true); setPreview(null); }
        setError(e instanceof ApiError && e.status === 409 ? 'Giáo án đã thay đổi. Hãy chọn lại bản mới.' : 'Chưa tải được giáo án. Hãy thử lại.');
        if (e instanceof ApiError && [404, 409].includes(e.status)) void query.refetch();
      }
    } finally { lock.current = false; if (live()) setBusy(false); }
  };
  const send = async () => {
    if (lock.current || !live() || !preview || denied) return;
    lock.current = true; setBusy(true); setError(''); onSending(true);
    let retryPending = false;
    try {
      await contentApi.share({ ...target, live }, preview.selection, preview.view.version, preview.key);
      if (live()) done();
    } catch (e) {
      if (live()) {
        const definitive = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status);
        if (e instanceof ApiError && e.status === 403) { setDenied(true); setPreview(null); }
        retryPending = !definitive;
        setUncertain(!definitive);
        if (e instanceof ApiError && [404, 409].includes(e.status)) {
          setPreview(null); void query.refetch();
          setError('Giáo án đã thay đổi hoặc không còn khả dụng. Hãy chọn lại trước khi gửi.');
        } else setError(definitive ? 'Không thể chia sẻ giáo án trong hội thoại này.' : 'Chưa xác nhận được kết quả gửi. Hãy thử gửi lại.');
      }
    } finally { lock.current = false; if (live()) { setBusy(false); onSending(retryPending); } }
  };
  const chooseAnother = () => {
    if (busy || uncertain || !live()) return;
    setPreview(null); setError('');
    void query.refetch({ cancelRefetch: false });
  };
  const libraryReadable = chatReadIsUsable(query);
  return <View style={{ gap: 12 }}>
    <Text>Người nhận · {recipient}</Text>
    {denied || !libraryReadable && preview ? <Text accessibilityRole="alert">Không còn quyền chia sẻ trong hội thoại này. Đóng và mở lại để kiểm tra quyền.</Text> : preview ? <>
      <SharedSnapshotView snapshot={preview.view.snapshot} />
      {uncertain ? <Text>Kết quả gửi chưa xác định. Giữ nguyên bản này và thử lại trước khi đóng.</Text> : null}
      <AppButton label={uncertain ? 'Thử gửi lại' : 'Gửi lịch'} disabled={busy} loading={busy} onPress={() => void send()} />
      {!uncertain ? <AppButton label="Chọn giáo án khác" variant="secondary" disabled={busy} onPress={chooseAnother} /> : null}
    </> : <>
      <Text>Giáo án đã lưu trong Kho</Text>
      {query.isPending || query.isFetching ? <ActivityIndicator accessibilityLabel="Đang tải kho giáo án" /> : query.isError ? <><Text accessibilityRole="alert">Chưa tải được Kho giáo án. Kiểm tra kết nối và quyền truy cập.</Text><AppButton label="Tải lại kho giáo án" onPress={() => void query.refetch()} /></> : query.data?.length ? query.data.map(template => <AppButton key={template.id} label={template.name} variant="secondary" disabled={busy} onPress={() => void choose(template)} />) : <><Text>Chưa có mẫu lịch ăn & tập đã lưu. Lịch đang áp dụng không tự động là mẫu trong Kho.</Text><AppButton label="Mở Kho giáo án" variant="secondary" onPress={() => router.push('/planner-library' as never)} /></>}
      <Text>Giáo án dinh dưỡng riêng chưa hỗ trợ chia sẻ qua hội thoại.</Text>
      {busy ? <ActivityIndicator accessibilityLabel="Đang tải giáo án" /> : null}
    </>}
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
  </View>;
}
