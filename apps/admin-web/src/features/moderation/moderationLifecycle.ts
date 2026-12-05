import type { ModerationStatus } from '../../types/supportModerationAudit.ts'

export const moderationStatusLabels: Record<ModerationStatus, string> = {
  OPEN: 'Mở', IN_REVIEW: 'Đang xem xét', RESOLVED: 'Đã giải quyết', CLOSED: 'Đã đóng',
}
export const moderationTransitions: Record<ModerationStatus, readonly ModerationStatus[]> = {
  OPEN: ['IN_REVIEW', 'RESOLVED', 'CLOSED'],
  IN_REVIEW: ['RESOLVED', 'CLOSED'],
  RESOLVED: ['CLOSED'],
  CLOSED: [],
}
