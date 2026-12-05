vi.mock('../../services/userAdminApi.ts')
import { userAdminApi } from '../../services/userAdminApi.ts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { SupportCaseListPage } from '../support/SupportCaseListPage.tsx'
import { ModerationCaseListPage } from './ModerationCaseListPage.tsx'
import { ModerationCaseDetailPage } from './ModerationCaseDetailPage.tsx'
import {
  supportApi,
  moderationApi,
} from '../../services/supportModerationAuditApi.ts'
vi.mock('../auth/authContextValue.ts', () => ({
  useAuth: () => ({
    user: { id: 'actor', permissions: ['MODERATION_MANAGE'] },
  }),
}))
vi.mock('../../services/supportModerationAuditApi.ts', () => ({
  supportApi: { getSupportCases: vi.fn(), createSupportCase: vi.fn() },
  moderationApi: {
    getModerationCases: vi.fn(),
    getModerationCaseDetail: vi.fn(),
    createModerationCase: vi.fn(),
  },
}))
const emptyPage = {
  content: [],
  totalElements: 0,
  totalPages: 0,
  number: 0,
  size: 15,
}
const summary = {
  id: 'case-1',
  targetType: 'USER',
  targetId: 'fixture-user',
  targetDisplayName: 'Fixture User',
  assignedToAdminId: null,
  assignedToAdminName: null,
  status: 'OPEN' as const,
  priority: 'LOW' as const,
  createdReason: null,
  notes: null,
  openedAt: '2026-12-03T00:00:00Z',
  resolvedAt: null,
  updatedAt: '2026-12-03T00:00:00Z',
  resolution: null,
}
function mount(component: React.ReactNode, path = '/') {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>{component}</MemoryRouter>
    </QueryClientProvider>,
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(userAdminApi.getUsers).mockResolvedValue({ content: [{
    id: '11111111-1111-4111-8111-111111111111', displayName: 'Fixture User', email: 'fixture@example.test', phoneNumber: null, status: 'ACTIVE', roles: ['STUDENT'], hasStudentProfile: true, hasTrainerProfile: false, trainerVerificationStatus: null, createdAt: '2026-12-04T00:00:00Z', lastLoginAt: null,
  }], page: 0, size: 10, totalElements: 1, totalPages: 1 })
  vi.mocked(supportApi.getSupportCases).mockResolvedValue(emptyPage)
  vi.mocked(moderationApi.getModerationCases).mockResolvedValue(emptyPage)
})
it('creates support cases without offering an ignored category field', async () => {
  vi.mocked(supportApi.createSupportCase).mockResolvedValue({
    id: 'support-1',
    caseNumber: 'SUP-1',
    requesterId: 'fixture-user',
    requesterName: 'Fixture User',
    assignedToAdminId: null,
    assignedToAdminName: null,
    subject: 'Fixture request',
    category: null,
    status: 'OPEN',
    priority: 'MEDIUM',
    openedAt: '2026-12-03T00:00:00Z',
    resolvedAt: null,
    closedAt: null,
    updatedAt: '2026-12-03T00:00:00Z',
  })
  mount(<SupportCaseListPage />)
  fireEvent.click(screen.getByRole('button', { name: '+ Tạo phiếu hỗ trợ' }))
  expect(screen.queryByLabelText('Phân loại:')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Tìm theo tên, email hoặc số điện thoại'), { target: { value: 'Fixture' } })
  fireEvent.click(await screen.findByRole('button', { name: /Chọn Fixture User/ }))
  fireEvent.change(screen.getByLabelText('Tiêu đề:'), {
    target: { value: 'Fixture request' },
  })
  fireEvent.change(screen.getByLabelText('Nội dung chi tiết:'), {
    target: { value: 'Verified support context' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Tạo phiếu' }))
  await waitFor(() => expect(supportApi.createSupportCase).toHaveBeenCalled())
  expect(
    vi.mocked(supportApi.createSupportCase).mock.calls[0][0],
  ).not.toHaveProperty('category')
})
it('offers supported user moderation without ignored target filtering or post/comment creation', async () => {
  mount(<ModerationCaseListPage />)
  expect(
    screen.queryByLabelText('Lọc theo loại đối tượng'),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '+ Tạo phiếu kiểm duyệt' }))
  expect(
    screen.queryByLabelText('Loại đối tượng vi phạm:'),
  ).not.toBeInTheDocument()
  expect(screen.getByLabelText('Tìm theo tên, email hoặc số điện thoại')).toBeInTheDocument()
  expect(screen.queryByLabelText('Ghi chú ban đầu:')).not.toBeInTheDocument()
})
it('does not invent a violation or expose record-only content removal and unauthorized account actions', async () => {
  vi.mocked(moderationApi.getModerationCaseDetail).mockResolvedValue({
    summary,
    actions: [],
  })
  mount(
    <Routes>
      <Route
        path="/moderation-cases/:caseId"
        element={<ModerationCaseDetailPage />}
      />
    </Routes>,
    '/moderation-cases/case-1',
  )
  await screen.findByText(/Chưa có kết luận/)
  expect(
    screen.queryByText('Vi phạm tiêu chuẩn cộng đồng', { exact: true }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('option', { name: /Gỡ bỏ nội dung/ }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('option', { name: /Tạm đình chỉ tài khoản/ }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('option', { name: /Vô hiệu hóa/ }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('option', {
      name: 'Ghi nhận không áp dụng chế tài',
    }),
  ).toBeInTheDocument()
})
