import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CorrectionGrantSelect } from './CorrectionGrantSelect.tsx'
import { privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'
import type { PrivilegedAccess } from '../../types/supportModerationAudit.ts'

vi.mock('../../services/supportModerationAuditApi.ts', () => ({
  privilegedAccessApi: { getActiveCorrectionRequests: vi.fn() },
}))

describe('correction grant scope selection', () => {
  it.each([
    ['measurement domain', '{"domains":["MEASUREMENT"]}', false],
    ['profile domain', '{"domains":["USER_PROFILE"]}', true],
    ['target types', '{"targetTypes":["MEASUREMENT"]}', false],
    ['single target type', '{"targetType":"USER_PROFILE"}', true],
    ['all constraints must match', '{"domains":["ALL"],"targetType":"MEASUREMENT"}', false],
    ['wildcard', '{"targetTypes":[" * "]}', true],
    ['case insensitive', '{"domains":[" user_profile "]}', true],
    ['unrestricted legacy grant', null, true],
    ['empty object', '{}', true],
    ['malformed JSON', '{', false],
    ['invalid scope shape', '{"domains":"USER_PROFILE"}', false],
    ['unrecognized constraint', '{"unknown":"USER_PROFILE"}', false],
  ])('offers only a compatible grant: %s', async (_name, accessScopeJson, compatible) => {
    vi.mocked(privilegedAccessApi.getActiveCorrectionRequests).mockResolvedValue([{
      id: 'candidate', targetUserId: 'subject', targetUserName: 'Người kiểm thử',
      purpose: 'DATA_CORRECTION', currentlyActive: true, relatedSupportCaseId: 'case',
      supportCaseNumber: 'SUP-TEST', expiresAt: '2026-12-31T00:00:00Z', accessScopeJson,
    } as PrivilegedAccess])
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CorrectionGrantSelect value="" onChange={vi.fn()} targetUserId="subject" caseId="case" targetType="USER_PROFILE" />
    </QueryClientProvider>)
    await screen.findByText(/Chỉ liệt kê quyền của bạn|Chưa có quyền hiệu chỉnh còn hiệu lực phù hợp/)
    expect(screen.queryByRole('option', { name: /Người kiểm thử/ }) !== null).toBe(compatible)
  })
})
