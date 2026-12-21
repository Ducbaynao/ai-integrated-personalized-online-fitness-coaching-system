import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { savedInbodyData } from './inbodySavedData';
import { exportInbodyPdf } from './exportInbodyPdf';

type Saved = ReturnType<typeof savedInbodyData>;
export interface SavedInbodyTriggerProps {
  request: () => void; busy: boolean; disabled: boolean; enabled: boolean; onOpen?: () => void;
}
/** One confirmation/export flow for the profile hold action and the full form. */
export function SavedInbodyExport({ data, loading, failed, enabled = true, isCurrent, trigger: Trigger, onOpen, dirty }: {
  data: Saved; loading: boolean; failed: boolean; enabled?: boolean; isCurrent?: () => boolean;
  dirty?: boolean; trigger?: React.ComponentType<SavedInbodyTriggerProps>; onOpen?: () => void;
}) {
  const { user } = useAuth();
  const live = useDiaryScope(`inbody-export:${user?.id ?? ''}`, enabled);
  const owner = useDiaryScope(`inbody-export-owner:${user?.id ?? ''}`);
  const available = !failed && !loading && enabled && data.sources.length > 0;
  const currentAvailability = useRef(available);
  useLayoutEffect(() => { currentAvailability.current = available; }, [available]);
  const shell = useStudentTabShell();
  const acquire = shell?.acquireSwipeLock, release = shell?.releaseSwipeLock;
  const [intent, setIntent] = useState<{ data: Saved } | null>(null);
  const current = useRef<typeof intent>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const exporting = useRef(false);
  const valid = () => currentAvailability.current && live() && (!isCurrent || isCurrent());
  useEffect(() => {
    if (!intent) return;
    acquire?.('inbody-export');
    return () => release?.('inbody-export');
  }, [intent, acquire, release]);
  const cancel = () => {
    if (exporting.current) return;
    current.current = null; setIntent(null);
  };
  const request = () => {
    if (!valid() || exporting.current || loading || failed || !data.sources.length) return;
    const next = { data }; current.current = next; setIntent(next); setNotice('');
  };
  const confirm = async () => {
    if (!valid() || exporting.current || !intent || current.current !== intent) return;
    exporting.current = true; setBusy(true); setNotice('');
    try {
      const result = await exportInbodyPdf(intent.data, valid);
      if (!valid()) return;
      setNotice(result === 'unsupported' ? 'Thiết bị hiện chưa hỗ trợ chia sẻ PDF.' : result === 'exported' ? 'Đã mở thao tác xuất PDF từ số đo đã lưu.' : 'Đã hủy xuất PDF.');
      if (result !== 'unsupported') { current.current = null; setIntent(null); }
    } catch { if (valid()) setNotice('Chưa xuất được PDF. Kiểm tra kết nối và thử lại.'); }
    finally { exporting.current = false; if (owner()) setBusy(false); }
  };
  const disabled = !enabled || loading || failed || !data.sources.length;
  const note = { ...typography.bodySmall, color: palette.textSecondary };
  return <>
    {Trigger ? <Trigger request={request} busy={busy} disabled={disabled} enabled={enabled} onOpen={onOpen} /> : (
      <AppButton label="Xuất" icon="summary" variant="ghost" accessibilityLabel="Xuất PDF từ số đo đã lưu"
        testID="inbody-pdf" loading={busy} disabled={disabled} onPress={request} />
    )}
    {notice && !intent && Trigger ? <Text accessibilityRole="alert" style={note}>{notice}</Text> : null}
    {intent && enabled ? <GymStarSheet title="Xuất phiếu InBody?" onClose={cancel} maxWidth={360}>
      <Text style={note}>{dirty ? 'Các thay đổi chưa lưu sẽ không có trong PDF.' : 'Phiếu PDF chỉ gồm số đo đã lưu.'}</Text>
      {notice ? <Text accessibilityRole="alert" style={note}>{notice}</Text> : null}
      {!available ? <Text accessibilityRole="alert" style={note}>Chưa xác minh được số đo. Tải lại dữ liệu trước khi xuất.</Text> : null}
      <View style={{flexDirection: 'row', gap: 10}}>
      <AppButton style={{flex: 1}} label="Hủy" variant="secondary" disabled={busy} onPress={cancel} />
      <AppButton style={{flex: 1}} label={notice ? 'Thử xuất lại' : 'Xuất PDF'} disabled={!available} loading={busy} onPress={() => void confirm()} />
      </View>
    </GymStarSheet> : null}
  </>;
}
