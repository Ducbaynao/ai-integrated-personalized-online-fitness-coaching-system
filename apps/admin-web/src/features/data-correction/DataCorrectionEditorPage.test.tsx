import { userAdminApi } from '../../services/userAdminApi.ts'
vi.mock('../../services/userAdminApi.ts')
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DataCorrectionEditorPage } from './DataCorrectionEditorPage.tsx'
import { dataCorrectionApi, supportApi, privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import type { DataCorrection } from '../../types/supportModerationAudit.ts'
vi.mock('../../services/supportModerationAuditApi.ts', () => ({
  dataCorrectionApi: { previewCorrection: vi.fn(), executeCorrection: vi.fn() },
  supportApi: { getSupportCaseDetail: vi.fn(), getSupportCases: vi.fn() },
  privilegedAccessApi: { getActiveCorrectionRequests: vi.fn() },
}))
const preview: DataCorrection = {
  id: '',
  supportCaseId: 'case-1',
  caseNumber: 'SUP-1',
  targetType: 'USER_PROFILE',
  targetId: 'fixture-1',
  beforeDataJson: '{"display_name":"Before"}',
  proposedDataJson: '{"displayName":"After"}',
  appliedDataJson: '{"displayName":"After"}',
  validationResultJson: '{"status":"PREVIEW_VALID"}',
  requestedBy: 'admin-1',
  requestedByName: null,
  appliedBy: null,
  appliedByName: null,
  createdAt: '2026-12-03T00:00:00Z',
  appliedAt: null,
}
async function setup() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter
        initialEntries={['/data-corrections/new?supportCaseId=case-1']}
      >
        <DataCorrectionEditorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByLabelText('Tìm theo tên, email hoặc số điện thoại'), { target: { value: 'Fixture' } })
  fireEvent.click(await screen.findByRole('button', { name: /Chọn Fixture/ }, { timeout: 5000 }))
  await screen.findByRole('option', { name: /Fixture.*SUP-1/ })
  fireEvent.change(screen.getByLabelText('Quyền hiệu chỉnh đang hiệu lực'), { target: { value: 'grant-1' } })
  fireEvent.change(screen.getByLabelText('Tên hiển thị mới'), {
    target: { value: 'After' },
  })
  fireEvent.change(screen.getByLabelText('Lý do và căn cứ'), {
    target: { value: 'Verified support request' },
  })
}
async function review() {
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra và xem trước' }))
  await screen.findByRole('heading', { name: '3. Kiểm tra trước / sau' })
}
describe('data correction review workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
    vi.mocked(supportApi.getSupportCaseDetail).mockResolvedValue({ summary: { id:'case-1', caseNumber:'SUP-1',subject:'Fixture support',requesterName:'Fixture' } as never,events:[] })
    vi.mocked(privilegedAccessApi.getActiveCorrectionRequests).mockResolvedValue([{id:'grant-1',targetUserId:'fixture-1',targetUserName:'Fixture',purpose:'DATA_CORRECTION',currentlyActive:true,relatedSupportCaseId:'case-1',supportCaseNumber:'SUP-1',expiresAt:'2026-12-31T00:00:00Z'} as never])
    vi.mocked(userAdminApi.getUsers).mockResolvedValue({ content: [{
      id: 'fixture-1', email: 'fixture@example.test', displayName: 'Fixture', phoneNumber: null, status: 'ACTIVE', roles: [], hasStudentProfile: false, hasTrainerProfile: false, trainerVerificationStatus: null, createdAt: '2026-12-04T00:00:00Z', lastLoginAt: null,
    }], page: 0, size: 10, totalElements: 1, totalPages: 1 })
    vi.mocked(dataCorrectionApi.previewCorrection).mockResolvedValue(preview)
  })
  it('conceals the open preview and clears step-up when the selected grant expires', async () => {
    const deadline = Date.now() + 30000
    vi.mocked(privilegedAccessApi.getActiveCorrectionRequests).mockResolvedValue([{id:'grant-1',targetUserId:'fixture-1',targetUserName:'Fixture',purpose:'DATA_CORRECTION',currentlyActive:true,relatedSupportCaseId:'case-1',supportCaseNumber:'SUP-1',expiresAt:new Date(deadline).toISOString()} as never])
    await setup(); await review()
    fireEvent.change(screen.getByLabelText('Mật khẩu xác thực'), { target: { value: 'test-only-password' } })
    vi.spyOn(Date, 'now').mockReturnValue(deadline + 1)
    await waitFor(() => expect(screen.queryByRole('heading', { name: '3. Kiểm tra trước / sau' })).not.toBeInTheDocument(), { timeout: 3500 })
    expect(screen.getByLabelText('Quyền hiệu chỉnh đang hiệu lực')).toHaveValue('')
    expect(screen.queryByLabelText('Mật khẩu xác thực')).not.toBeInTheDocument()
    expect(dataCorrectionApi.executeCorrection).not.toHaveBeenCalled()
  })
  it('keeps the committed result and offers readback only when list refresh fails', async () => {
    await setup(); await review()
    vi.mocked(dataCorrectionApi.executeCorrection).mockResolvedValue({...preview,id:'saved-1',appliedAt:'2026-12-03T00:01:00Z'})
    vi.spyOn(QueryClient.prototype,'invalidateQueries').mockRejectedValueOnce(new ApiError(503,'Readback unavailable'))
    fireEvent.change(screen.getByLabelText('Mật khẩu xác thực'), { target: { value: 'test-only-password' } })
    fireEvent.click(screen.getByRole('button', { name:'Xác nhận áp dụng' }))
    await screen.findByText('Đã áp dụng hiệu chỉnh, lưu lịch sử và ghi audit.')
    await waitFor(() => expect(screen.getByText(/Chưa làm mới lịch sử/)).toBeInTheDocument())
    expect(screen.queryByText(/Không thể thực hiện/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Xác nhận áp dụng'})).not.toBeInTheDocument()
    expect(dataCorrectionApi.executeCorrection).toHaveBeenCalledTimes(1)
  })
  it('acknowledges a delayed committed response without restoring private preview after grant expiry', async () => {
    const deadline = Date.now() + 30000
    vi.mocked(privilegedAccessApi.getActiveCorrectionRequests).mockResolvedValue([{id:'grant-1',targetUserId:'fixture-1',targetUserName:'Fixture',purpose:'DATA_CORRECTION',currentlyActive:true,relatedSupportCaseId:'case-1',supportCaseNumber:'SUP-1',expiresAt:new Date(deadline).toISOString()} as never])
    await setup(); await review()
    let resolveApply!: (saved: DataCorrection) => void
    vi.mocked(dataCorrectionApi.executeCorrection).mockImplementation(() => new Promise(resolve => { resolveApply = resolve }))
    fireEvent.change(screen.getByLabelText('Mật khẩu xác thực'), { target:{value:'test-only-password'} })
    fireEvent.click(screen.getByRole('button',{name:'Xác nhận áp dụng'}))
    vi.spyOn(Date,'now').mockReturnValue(deadline+1)
    await waitFor(() => expect(screen.queryByLabelText('Mật khẩu xác thực')).not.toBeInTheDocument(),{timeout:3500})
    resolveApply({...preview,id:'saved-delayed',appliedAt:'2026-12-06T00:00:00Z'})
    await screen.findByText(/Máy chủ đã xác nhận lưu hiệu chỉnh/)
    expect(screen.queryByRole('button',{name:'Kiểm tra và xem trước'})).not.toBeInTheDocument()
    expect(dataCorrectionApi.executeCorrection).toHaveBeenCalledTimes(1)
  })
  it('submits the reviewed snapshot only after a separate password confirmation', async () => {
    await setup()
    await review()
    expect(dataCorrectionApi.executeCorrection).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Xác nhận áp dụng' }),
    ).toBeDisabled()
    vi.mocked(dataCorrectionApi.executeCorrection).mockResolvedValue({
      ...preview,
      id: 'saved-1',
      appliedAt: '2026-12-03T00:01:00Z',
    })
    fireEvent.change(screen.getByLabelText('Mật khẩu xác thực'), {
      target: { value: 'test-only-password' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận áp dụng' }))
    await screen.findByText('Đã áp dụng hiệu chỉnh, lưu lịch sử và ghi audit.')
    expect(dataCorrectionApi.executeCorrection).toHaveBeenCalledWith(
      expect.objectContaining({
        supportCaseId: 'case-1',
        targetId: 'fixture-1',
        expectedBeforeDataJson: preview.beforeDataJson,
        stepUpPassword: 'test-only-password',
      }),
    )
  })
  it('invalidates the review when the proposed data changes', async () => {
    await setup()
    await review()
    fireEvent.change(screen.getByLabelText('Tên hiển thị mới'), {
      target: { value: 'Different proposal' },
    })
    expect(
      screen.queryByRole('button', { name: 'Xác nhận áp dụng' }),
    ).not.toBeInTheDocument()
    expect(dataCorrectionApi.executeCorrection).not.toHaveBeenCalled()
  })
  it('requires a fresh review after a source conflict', async () => {
    await setup()
    await review()
    vi.mocked(dataCorrectionApi.executeCorrection).mockRejectedValue(
      new ApiError(409, 'Conflict'),
    )
    fireEvent.change(screen.getByLabelText('Mật khẩu xác thực'), {
      target: { value: 'test-only-password' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận áp dụng' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Nguồn đã thay đổi'),
    )
    expect(
      screen.queryByRole('button', { name: 'Xác nhận áp dụng' }),
    ).not.toBeInTheDocument()
  })
})
