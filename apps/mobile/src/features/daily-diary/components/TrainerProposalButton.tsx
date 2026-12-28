import { Text } from '@/design-system/surfaces';
import React, { useRef, useState } from 'react';

import { useRouter } from 'expo-router';
import type { PlannerPerson } from '../plannerRoster';
import { useDiaryScope } from '../useDiaryScope';
import { PlannerButton, s as ui } from './PlannerUi';

type Props = {
  recipient: PlannerPerson;
  date?: string;
  blocked: boolean;
  verify: () => Promise<{ isSuccess: boolean; data?: PlannerPerson | null }>;
  onOpen: () => void;
};

/** Creating a proposal is independent of the inbox and the selected day's markers. */
export function TrainerProposalButton({ recipient, date, blocked, verify, onOpen }: Props) {
  const router = useRouter();
  const checking = useRef(false);
  const [busy, setBusy] = useState(false);
  const { id, trainerId, studentId, periodId, writable } = recipient;
  const live = useDiaryScope(JSON.stringify([id, trainerId, studentId, periodId, date]), writable && !blocked);
  const create = async () => {
    if (!live() || checking.current) return;
    checking.current = true;
    setBusy(true);
    try {
      const { isSuccess, data } = await verify();
      if (!live() || !isSuccess || !data?.writable || data.id !== id || data.studentId !== studentId ||
          data.trainerId !== trainerId || data.periodId !== periodId) return;
      onOpen();
      router.push(('/coaching/' + id + '/schedule-proposals/new' + (date ? '?date=' + date : '')) as never);
    } finally {
      checking.current = false;
      setBusy(false);
    }
  };
  return <>
    <PlannerButton testID="planner-create-proposal" label="Đề xuất giáo án" icon="plane"
      disabled={blocked || !writable} busy={busy} onPress={() => void create()} />
    {!writable && <Text style={ui.secondary}>Bạn chỉ có quyền xem kế hoạch tập luyện.</Text>}
  </>;
}
