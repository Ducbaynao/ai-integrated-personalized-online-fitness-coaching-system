import { Text } from '@/design-system/surfaces';
import React, { useLayoutEffect, useRef, useState } from 'react';

import { usePreventRemove } from 'expo-router';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

type ExitIntent = { resume: () => void };

/** Protect native Back/stack gestures as well as the screen's own Back button. */
export function useDraftDiscard(dirty: boolean, discard: () => void, scope: string, busy = false) {
  const live = useDiaryScope(scope);
  const [released, setReleased] = useState(false);
  const [intent, setIntent] = useState<ExitIntent | null>(null);
  const current = useRef<ExitIntent | null>(null);
  const releasedImmediately = useRef(false);
  const busyNow = useRef(busy);
  useLayoutEffect(() => { busyNow.current = busy; }, [busy]);
  usePreventRemove(dirty && !released, ({ repeat }) => {
    // Session invalidation must be free to remove an obsolete screen.
    if (releasedImmediately.current || !live()) { setReleased(true); repeat(); return; }
    if (current.current) return;
    const next = { resume: repeat };
    current.current = next;
    setIntent(next);
  });
  const cancel = () => {
    if (busyNow.current || !intent || current.current !== intent) return;
    current.current = null;
    setIntent(null);
  };
  const confirm = () => {
    if (busyNow.current || !intent || current.current !== intent || !live()) return;
    current.current = null;
    setIntent(null);
    setReleased(true);
    releasedImmediately.current = true;
    discard();
    // Expo 58 repeat disables prevention before replaying the exact action.
    intent.resume();
  };
  const release = (action: () => void) => {
    if (!live()) return;
    current.current = null; setIntent(null);
    releasedImmediately.current = true; setReleased(true);
    action();
  };
  const request = (action: () => void) => {
    if (!live() || busyNow.current || current.current) return;
    if (!dirty || releasedImmediately.current) { action(); return; }
    const next = { resume: action };
    current.current = next; setIntent(next);
  };
  return { open: Boolean(intent), cancel, confirm, release, request, busy };
}

export function DraftDiscardSheet({ guard }: { guard: ReturnType<typeof useDraftDiscard> }) {
  if (!guard.open) return null;
  return <GymStarSheet title="Bỏ bản nhập chưa lưu?" onClose={guard.cancel}>
    <Text style={{ ...typography.bodySmall, color: lightSemanticColors.textSecondary }}>Bản nhập này chưa được lưu. Dữ liệu và lịch sử đã lưu vẫn được giữ nguyên.</Text>
    {guard.busy ? <Text accessibilityLiveRegion="polite" style={{ ...typography.bodySmall, color: lightSemanticColors.textSecondary }}>Đang chờ kết quả lưu. Vui lòng chờ trước khi rời màn hình.</Text> : null}
    <AppButton label="Tiếp tục nhập" disabled={guard.busy} variant="secondary" onPress={guard.cancel} />
    <AppButton label="Bỏ bản nhập" disabled={guard.busy} onPress={guard.confirm} />
  </GymStarSheet>;
}
