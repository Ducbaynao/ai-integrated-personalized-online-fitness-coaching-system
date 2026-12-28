import { Text } from '@/design-system/surfaces';
import React, { useEffect, useState } from 'react';

import { request } from '@/services/apiClient';

type Impact = { hasCoach: boolean; hasPendingInvitations: boolean };

export function ApprovalNotice() {
  const [impact, setImpact] = useState<Impact | null>();
  useEffect(() => {
    let live = true;
    async function check() {
      try {
        const value = await request<Impact>('/trainer-applications/me/approval-impact', {
          method: 'GET', requiresAuth: true,
        });
        if (live) setImpact(value ?? null);
      } catch {
        if (live) setImpact(null);
      }
    }
    void check();
    return () => { live = false; };
  }, []);
  const warning = impact == null
    ? 'Khi được duyệt, quan hệ với HLV và lời mời đang chờ (nếu có) sẽ kết thúc.'
    : impact.hasCoach
      ? 'Khi được duyệt, bạn sẽ tự tập và kết thúc quan hệ với HLV hiện tại.' +
        (impact.hasPendingInvitations ? ' Các lời mời đang chờ cũng sẽ bị hủy.' : '')
      : impact.hasPendingInvitations ? 'Khi được duyệt, các lời mời huấn luyện đang chờ sẽ bị hủy.' : '';
  return <>
    <Text style={{ color: '#475569', fontSize: 15, lineHeight: 22, marginTop: 10 }}>
      Bạn xác nhận thông tin và chứng chỉ đã cung cấp là chính xác.
    </Text>
    {warning ? <Text accessibilityLiveRegion="polite" style={{ marginTop: 10, color: '#854D0E', fontSize: 14, lineHeight: 21 }}>{warning}</Text> : null}
  </>;
}
