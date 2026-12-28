import { ActivityIndicator, Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { templateSubtitle } from '@/features/daily-diary/templatePeriod';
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
import { ShareSheetBody } from './ShareSheetBody';
import { SharedSnapshotView } from './SharedSnapshotView';

function TemplateRow({ template, disabled, onPress }: {
  template: PlannerTemplate; disabled: boolean; onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const period = templateSubtitle(template);
  const summary = Object.values(template.days ?? {}).filter(d=>d?.exercises?.length || d?.workoutSessions?.length).length;
  const caption = [period, summary ? summary+' ngày tập' : null].filter(Boolean).join(' · ');
  return <Pressable accessibilityRole="button" accessibilityLabel={[template.name, caption].filter(Boolean).join(', ')}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12,
      borderRadius: 16, borderWidth: 1, borderColor: focused ? colors.brand[500] : colors.neutral[200],
      backgroundColor: pressed || focused ? colors.brand[50] : colors.neutral[0] })}>
    <AppIcon name="calendar" size={22} color={colors.brand[600]} />
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Text style={{ ...typography.label, color: colors.neutral[900] }}>{template.name}</Text>
      {caption ? <Text style={{ ...typography.bodySmall, color: colors.neutral[700] }}>{caption}</Text> : null}
    </View>
    <AppIcon name="chevron" size={18} color={colors.neutral[500]} />
  </Pressable>;
}

export function TemplateSharePicker({ target, recipient, group, timezone, done, onSending }: {
  target: Target; recipient: string; group?: boolean; timezone: string; done: () => void; onSending: (value: boolean) => void;
}) {
  const { user } = useAuth();
  const [search,setSearch] = useState('');
  const normalize = (text:string)=>text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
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
  const filtered = query.data?.filter(t=>normalize(t.name).includes(normalize(search))) ?? [];
  const actions = preview && libraryReadable && !denied ? <>
      <AppButton label={uncertain ? 'Thử gửi lại' : 'Gửi lịch'} disabled={busy} loading={busy} onPress={() => void send()} />
      {!uncertain ? <AppButton label="Chọn giáo án khác" variant="secondary" disabled={busy} onPress={chooseAnother} /> : null}
    </> : null;
  return <ShareSheetBody key={preview ? 'preview' : 'picker'} actions={actions} error={error}>
    {group ? <Text style={typography.label}>Nhóm · {recipient}</Text> : null}
    {denied || !libraryReadable && preview ? <Text accessibilityRole="alert">Không còn quyền chia sẻ trong hội thoại này. Đóng và mở lại để kiểm tra quyền.</Text> : preview ? <>
      <SharedSnapshotView snapshot={preview.view.snapshot} />
      {uncertain ? <Text>Kết quả gửi chưa xác định. Giữ nguyên bản này và thử lại trước khi đóng.</Text> : null}
    </> : <>
      {query.isPending || query.isFetching ? <ActivityIndicator accessibilityLabel="Đang tải kho giáo án" />
        : query.isError ? <><Text accessibilityRole="alert">Chưa tải được Kho giáo án.</Text>
          <AppButton label="Tải lại kho giáo án" onPress={() => void query.refetch()} /></>
        : query.data?.length ? <>
          <TextInput accessibilityLabel="Tìm giáo án" placeholder="Tìm giáo án" placeholderTextColor={colors.neutral[600]} value={search} onChangeText={setSearch}
            style={{minHeight:44,paddingHorizontal:14,borderRadius:14,backgroundColor:colors.neutral[50],color:colors.neutral[900]}}/>
          {!filtered.length && <Text>Không tìm thấy giáo án.</Text>}
          {filtered.map(template =>
          <TemplateRow key={template.id} template={template} disabled={busy} onPress={() => void choose(template)} />)}</>
        : <><Text>Chưa có giáo án trong Kho.</Text>
          <AppButton label="Mở Kho giáo án" variant="secondary" onPress={() => router.push('/planner-library' as never)} /></>}
      {busy ? <ActivityIndicator accessibilityLabel="Đang tải giáo án" /> : null}
    </>}
  </ShareSheetBody>;
}
