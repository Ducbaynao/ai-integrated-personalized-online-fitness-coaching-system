import { ActivityIndicator, Pressable, Text } from '@/design-system/surfaces';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { InbodyPreview } from './InbodyPreview';
import { prepareInbodyPdf, type PdfAction, type PreparedPdf } from './prepareInbodyPdf';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { AppIcon } from '@/design-system/components/AppIcon';
import { hasExportableMeasurement, savedInbodyData } from './inbodySavedData';
import { exportInbodyPdf } from './exportInbodyPdf';

type Saved = ReturnType<typeof savedInbodyData>;
export interface SavedInbodyTriggerProps {
  empty: boolean; request: () => void; busy: boolean; disabled: boolean; enabled: boolean; onOpen?: () => void;
}
/** One preview/export flow for the profile slider and the full form. */
export function SavedInbodyExport({ data, loading, failed, enabled = true, isCurrent, trigger: Trigger, onOpen, dirty }: {
  data: Saved; loading: boolean; failed: boolean; enabled?: boolean; isCurrent?: () => boolean;
  dirty?: boolean; trigger?: React.ComponentType<SavedInbodyTriggerProps>; onOpen?: () => void;
}) {
  const { user } = useAuth();
  const live = useDiaryScope(`inbody-export:${user?.id ?? ''}`, enabled);
  const owner = useDiaryScope(`inbody-export-owner:${user?.id ?? ''}`);
  const ready = enabled && !loading && !failed;
  const hasMeasurement = hasExportableMeasurement(data);
  const available = ready && hasMeasurement;
  const empty = ready && !hasMeasurement;
  const currentAvailability = useRef(available);
  useLayoutEffect(() => { currentAvailability.current = available; }, [available]);
  const shell = useTabCommands();
  const acquire = shell?.acquireSwipeLock, release = shell?.releaseSwipeLock;
  const [intent, setIntent] = useState<{ data: Saved; scope: typeof live } | null>(null);
  const current = useRef<typeof intent>(null);
  const [pdf, setPdf] = useState<PreparedPdf | null>(null);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const exporting = useRef(false);
  const valid = () => currentAvailability.current && live() && (!isCurrent || isCurrent());
  useEffect(() => {
    if (!intent || intent.scope !== live) return;
    acquire?.('inbody-export');
    return () => release?.('inbody-export');
  }, [intent, acquire, release, live]);
  const cancel = () => {
    current.current = null;
    setIntent(null);
    setPdf(null);
    setFailure('');
    setNotice('');
  };
  const request = () => {
    if (!valid() || exporting.current || !available) return;
    const next = { data, scope: live };
    current.current = next;
    setIntent(next);
    setPdf(null);
    setFailure('');
    setNotice('');
    const active = () => current.current === next && valid();
    void prepareInbodyPdf(data, active).then(prepared => {
      if (active() && prepared) setPdf(prepared);
    }).catch(() => {
      if (active()) setFailure('Chưa tạo được phiếu. Vui lòng thử lại.');
    });
  };
  const send = async (action: PdfAction) => {
    const active = () => !!intent && current.current === intent && valid();
    if (!pdf || !active() || exporting.current) return;
    exporting.current = true;
    setBusy(true);
    setNotice('');
    try {
      const result = await exportInbodyPdf(pdf, active, action);
      if (!active()) return;
      if (result === 'unsupported') setNotice('Thiết bị chưa hỗ trợ chia sẻ tệp. Bạn có thể tải PDF.');
      else if (result === 'exported' && action === 'download') setNotice('Đã gửi yêu cầu lưu PDF.');
    } catch {
      if (active()) setNotice('Chưa xuất được PDF. Vui lòng thử lại.');
    } finally {
      exporting.current = false;
      if (owner()) setBusy(false);
    }
  };
  const disabled = !available || busy;
  return <>
    {Trigger ? <Trigger empty={empty} request={request} busy={busy} disabled={disabled} enabled={enabled} onOpen={onOpen} /> : (
      <Pressable testID="inbody-pdf" accessibilityRole="button" accessibilityLabel="Xuất PDF từ số đo đã lưu"
        accessibilityHint={empty ? 'Lưu ít nhất một chỉ số để xuất PDF.' : undefined}
        accessibilityState={{ disabled, busy }} disabled={disabled} onPress={request}
        style={({ pressed }) => [styles.export, disabled && styles.locked, pressed && { opacity: 0.75 }]}>
        {busy ? <ActivityIndicator size="small" color={palette.primary} /> : (
          <AppIcon name={disabled ? 'plannerLock' : 'summary'} size={16}
            color={disabled ? palette.textSecondary : palette.primary} />
        )}
        <Text style={[styles.label, disabled && { color: palette.textSecondary }]}>Xuất PDF</Text>
      </Pressable>
    )}
    {intent && intent.scope === live && enabled ? (
      <InbodyPreview
        name={intent.data.name}
        date={String(intent.data.values.measuredAt ?? '').slice(0, 10).split('-').reverse().join('/')}
        pdf={available ? pdf : null}
        error={available ? failure : 'Chưa xác minh được số đo. Hãy đóng và thử lại.'}
        notice={notice}
        dirty={dirty}
        busy={busy}
        onClose={cancel}
        retry={request}
        send={send}
      />
    ) : null}
  </>;
}

const styles = StyleSheet.create({
  export: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    minHeight: 44, borderRadius: 22, paddingHorizontal: 11, backgroundColor: palette.brandSoft },
  locked: { backgroundColor: '#EEEDF4' },
  label: { ...typography.label, color: palette.primary, fontSize: 13, fontWeight: '600' },
});
