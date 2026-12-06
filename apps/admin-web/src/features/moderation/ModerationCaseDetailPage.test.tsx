import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { ModerationCaseDetailPage } from './ModerationCaseDetailPage.tsx'
import { moderationApi } from '../../services/supportModerationAuditApi.ts'
import { useAuth } from '../auth/authContextValue.ts'
import { createCurrentUser } from '../../test/testData.ts'
import type { ModerationCaseDetail, ModerationStatus } from '../../types/supportModerationAudit.ts'

vi.mock('../auth/authContextValue.ts', () => ({ useAuth: vi.fn() }))
vi.mock('../../services/supportModerationAuditApi.ts', () => ({ moderationApi: { getModerationCaseDetail: vi.fn(), updateStatus: vi.fn(), performAction: vi.fn() } }))
const fixture = (status: ModerationStatus): ModerationCaseDetail => ({
  summary: { id: 'case', targetType: 'USER', targetId: 'subject', targetDisplayName: 'Người dùng QA', assignedToAdminId: null,
    assignedToAdminName: null, status, priority: 'MEDIUM', resolution: 'Giữ lịch sử', createdReason: null, notes: null,
    openedAt: '2026-12-03T01:00:00Z', resolvedAt: null, updatedAt: '2026-12-03T01:00:00Z' },
  actions: [{ id: 'decision', actionType: 'NO_ACTION', targetUserId: 'subject', targetUserName: 'Người dùng QA', performedByAdminId: 'admin',
    performedByAdminName: 'Quản trị viên', reason: 'Không áp dụng chế tài', metadataJson: '{}', performedAt: '2026-12-03T01:00:00Z' }],
})
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={['/moderation-cases/case']}><Routes><Route path="/moderation-cases/:caseId" element={<ModerationCaseDetailPage />} /></Routes></MemoryRouter>
</QueryClientProvider>)
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(useAuth).mockReturnValue({ status: 'authenticated', user: createCurrentUser({ permissions: ['MODERATION_MANAGE'] }), signIn: vi.fn(), signOut: vi.fn(), retryBootstrap: vi.fn() })
})
it('names the status control and sends the canonical enum/resolution, then removes invalid next transitions', async () => {
  vi.mocked(moderationApi.getModerationCaseDetail).mockResolvedValue(fixture('OPEN'))
  vi.mocked(moderationApi.updateStatus).mockResolvedValue({ ...fixture('RESOLVED'), summary: { ...fixture('RESOLVED').summary, resolution: 'Đã xem xét tiếng Việt' } })
  show()
  const control = await screen.findByRole('combobox', { name: 'Trạng thái mới' })
  expect(screen.queryByRole('option', { name: /DISMISSED|ACTIONED|INVESTIGATING/ })).not.toBeInTheDocument()
  await userEvent.selectOptions(control, 'RESOLVED')
  await userEvent.type(screen.getByLabelText('Kết luận / ghi chú trạng thái (không bắt buộc)'), 'Đã xem xét tiếng Việt')
  await userEvent.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }))
  await waitFor(() => expect(moderationApi.updateStatus).toHaveBeenCalledWith('case', { status: 'RESOLVED', resolution: 'Đã xem xét tiếng Việt' }))
  expect(await screen.findByText(/Kết luận: Đã xem xét tiếng Việt/)).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /IN_REVIEW|RESOLVED/ })).not.toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Đã đóng' })).toBeInTheDocument()
  expect(screen.getByText('Không áp dụng chế tài', { selector: 'strong' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /SUSPENSION|DISABLE/ })).not.toBeInTheDocument()
})
it('keeps a closed case terminal and exposes its label to keyboard users', async () => {
  vi.mocked(moderationApi.getModerationCaseDetail).mockResolvedValue(fixture('CLOSED'))
  show()
  expect(await screen.findByRole('combobox', { name: 'Trạng thái mới' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cập nhật trạng thái' })).toBeDisabled()
  expect(moderationApi.updateStatus).not.toHaveBeenCalled()
})

it('uses the semantic metadata token on the history surface', async () => {
  vi.mocked(moderationApi.getModerationCaseDetail).mockResolvedValue(fixture('OPEN'))
  show()
  const metadata = await screen.findByText(/Thực hiện bởi:/)
  expect(metadata.style.color).toBe('var(--color-text-muted)')
  expect(getComputedStyle(metadata.parentElement!).backgroundColor).toBe('rgb(249, 250, 251)')
})
