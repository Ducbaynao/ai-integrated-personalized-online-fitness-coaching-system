import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { TrainerApplicationDetailPage } from './TrainerApplicationDetailPage.tsx'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import type { AdminTrainerApplicationResponse } from '../../types/trainerApplication.ts'

vi.mock('../../services/trainerApplicationApi.ts')
const application: AdminTrainerApplicationResponse = { id: 'app-1', trainerId: 'trainer-1', trainerName: 'HLV kiểm thử', status: 'PENDING', submittedAt: '2026-12-04T00:00:00Z', reviewedAt: null, reviewedBy: null, rejectionReason: null, reviewNotes: null, applicantNote: null, certificateIds: ['cert-1'], documentMediaIds: ['doc-1'], createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z' }
function mount() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/trainer-applications/app-1']}><Routes><Route path="/trainer-applications/:applicationId" element={<TrainerApplicationDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(trainerApplicationApi.getApplicationDetail).mockResolvedValue(application)
    vi.mocked(trainerApplicationApi.getApplicationDocuments).mockResolvedValue([{
      id: 'doc-1', originalFilename: 'coach.pdf', contentType: 'application/pdf', documentType: 'VERIFICATION_DOCUMENT',
      sizeBytes: 1024, scanStatus: 'CLEAN', downloadUrl: '/documents/doc-1/download', createdAt: '2026-12-04T00:00:00Z',
    }])
  vi.mocked(trainerApplicationApi.getApplicationCertificates).mockResolvedValue([])
})
it('does not describe a denied document query or failed certificate query as empty', async () => {
  vi.mocked(trainerApplicationApi.getApplicationDocuments).mockRejectedValue(new ApiError(403, 'ACCESS_DENIED'))
  vi.mocked(trainerApplicationApi.getApplicationCertificates).mockRejectedValue(new ApiError(503, 'UNAVAILABLE'))
  mount()
  expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
  expect(await screen.findByText('Không thể tải chứng chỉ')).toBeInTheDocument()
  expect(screen.queryByText('Không có tài liệu đính kèm.')).not.toBeInTheDocument()
  expect(screen.queryByText('Không có chứng chỉ đính kèm.')).not.toBeInTheDocument()
  expect(trainerApplicationApi.downloadDocument).not.toHaveBeenCalled()
})
it('keeps retry errors and rejection draft inside the dialog, and prevents duplicate submission', async () => {
  vi.mocked(trainerApplicationApi.decideApplication).mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE'))
  const user = userEvent.setup(); mount()
  await user.click(await screen.findByRole('button', { name: 'Từ chối hồ sơ' }))
  await user.type(screen.getByLabelText('Lý do từ chối', { exact: true }), 'Cần tài liệu rõ hơn')
  await user.click(screen.getByRole('button', { name: 'Từ chối' }))
  const dialog = screen.getByRole('alertdialog')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Vui lòng thử lại')
  expect(screen.getByLabelText('Lý do từ chối', { exact: true })).toHaveValue('Cần tài liệu rõ hơn')
  vi.mocked(trainerApplicationApi.decideApplication).mockReturnValue(new Promise(() => {}))
  await user.dblClick(screen.getByRole('button', { name: 'Từ chối' }))
  expect(trainerApplicationApi.decideApplication).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('button', { name: 'Đang xử lý…' })).toBeDisabled()
})
it('refetches after a concurrent decision and does not offer a second decision', async () => {
  vi.mocked(trainerApplicationApi.decideApplication).mockRejectedValue(new ApiError(409, 'TRAINER_APPLICATION_ALREADY_DECIDED'))
  vi.mocked(trainerApplicationApi.getApplicationDetail).mockResolvedValueOnce(application).mockResolvedValue({ ...application, status: 'VERIFIED' })
  const user = userEvent.setup(); mount()
  await user.click(await screen.findByRole('button', { name: 'Phê duyệt hồ sơ' }))
  await user.click(screen.getByRole('button', { name: 'Phê duyệt' }))
  expect(await screen.findByText(/hồ sơ đã được người khác xử lý/)).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Phê duyệt hồ sơ' })).not.toBeInTheDocument())
  expect(trainerApplicationApi.decideApplication).toHaveBeenCalledTimes(1)
})
it('does not infer a perpetual certificate from a missing expiry date', async () => {
  vi.mocked(trainerApplicationApi.getApplicationCertificates).mockResolvedValue([{ id: 'cert-1', name: 'Chứng chỉ kiểm thử', issuer: null, credentialNumber: 'CPT-123', issuedOn: null, expiresOn: null, verificationStatus: 'PENDING', documentMediaId: null, createdAt: '2026-12-04T00:00:00Z' }])
  mount()
  expect(await screen.findByText(/Chưa cung cấp ngày hết hạn/)).toBeInTheDocument()
  expect(screen.queryByText('Vô thời hạn')).not.toBeInTheDocument()
  expect(screen.getByText('CPT-123')).toBeInTheDocument()
})

it('presents recorded history without inventing the actor of an unattributed transition', async () => {
  vi.mocked(trainerApplicationApi.getApplicationDetail).mockResolvedValue({ ...application, statusHistory: [{ id: 'history-1', fromStatus: 'NOT_SUBMITTED', toStatus: 'PENDING', changedBy: null, changedByName: null, reason: 'Original recorded reason', changedAt: '2026-12-04T00:00:00Z' }] })
  mount()
  expect(await screen.findByText('Original recorded reason')).toBeInTheDocument()
  expect(screen.getByText(/Chưa có thông tin người thực hiện/)).toBeInTheDocument()
  expect(screen.queryByText('Hệ thống')).not.toBeInTheDocument()
  expect(screen.queryByText(/Máy chủ chưa cung cấp lịch sử/)).not.toBeInTheDocument()
})

it('does not repopulate an auth-cleared cache when a decision finishes after unmount', async () => {
  let finish!: (result: AdminTrainerApplicationResponse) => void
  vi.mocked(trainerApplicationApi.decideApplication).mockReturnValue(new Promise(resolve => { finish = resolve }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/trainer-applications/app-1']}><Routes><Route path="/trainer-applications/:applicationId" element={<TrainerApplicationDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Phê duyệt hồ sơ' }))
  await user.click(screen.getByRole('button', { name: 'Phê duyệt' }))
  view.unmount()
  client.clear()
  await act(async () => { finish({ ...application, status: 'VERIFIED' }); await Promise.resolve() })
  expect(client.getQueryData(['admin-trainer-application', 'app-1'])).toBeUndefined()
})
