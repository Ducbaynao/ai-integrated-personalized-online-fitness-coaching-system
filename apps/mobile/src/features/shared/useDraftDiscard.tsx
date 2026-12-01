import React, { useRef, useState } from 'react';
import { Text } from 'react-native';
import { usePreventRemove } from 'expo-router';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

type ExitIntent = { resume: () => void };

/** Protect native Back/stack gestures as well as the screen's own Back button. */
export function useDraftDiscard(dirty: boolean, discard: () => void, scope: string) {
  const live = useDiaryScope(scope);
  const [released, setReleased] = useState(false);
  const [intent, setIntent] = useState<ExitIntent | null>(null);
  const current = useRef<ExitIntent | null>(null);
  usePreventRemove(dirty && !released, ({ repeat }) => {
    // Session invalidation must be free to remove an obsolete screen.
    if (!live()) { setReleased(true); repeat(); return; }
    if (current.current) return;
    const next = { resume: repeat };
    current.current = next;
    setIntent(next);
  });
  const cancel = () => {
    if (!intent || current.current !== intent) return;
    current.current = null;
    setIntent(null);
  };
  const confirm = () => {
    if (!intent || current.current !== intent || !live()) return;
    current.current = null;
    setIntent(null);
    setReleased(true);
    discard();
    // Expo 58 repeat disables prevention before replaying the exact action.
    intent.resume();
  };
  return { open: Boolean(intent), cancel, confirm };
}

export function DraftDiscardSheet({ guard }: { guard: ReturnType<typeof useDraftDiscard> }) {
  if (!guard.open) return null;
  return <GymStarSheet title="Bỏ bản nhập chưa lưu?" onClose={guard.cancel}>
    <Text style={{ ...typography.bodySmall, color: lightSemanticColors.textSecondary }}>Bản nhập này chưa được lưu. Dữ liệu và lịch sử đã lưu vẫn được giữ nguyên.</Text>
    <AppButton label="Tiếp tục nhập" variant="secondary" onPress={guard.cancel} />
    <AppButton label="Bỏ bản nhập" onPress={guard.confirm} />
  </GymStarSheet>;
}
