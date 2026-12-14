import { ApiError } from '../../services/apiClient.ts'
import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { TrainerDocumentPreview } from './TrainerDocumentPreview.tsx'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'

vi.mock('../../services/trainerApplicationApi.ts')
const document = { id: 'doc-1', originalFilename: 'test.pdf', contentType: 'application/pdf', sizeBytes: 100, scanStatus: 'CLEAN', downloadUrl: '/private', createdAt: '2026-12-04T00:00:00Z' }
beforeEach(() => {
  vi.resetAllMocks()
  URL.createObjectURL = vi.fn().mockReturnValue('blob:test-private-document')
  URL.revokeObjectURL = vi.fn()
})
function Preview() { const [open, setOpen] = useState(false); return <><button onClick={() => setOpen(true)}>Xem bản nháp</button>{open && <TrainerDocumentPreview applicationId="app-1" document={document} onClose={() => setOpen(false)} />}</> }
it('focuses the inline preview, revokes its private URL, and returns to the opener', async () => {
  vi.mocked(trainerApplicationApi.downloadDocument).mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
  const user = userEvent.setup(); render(<Preview />)
  await user.click(screen.getByRole('button', { name: 'Xem bản nháp' }))
  await waitFor(() => expect(screen.getByTitle('test.pdf')).toBeInTheDocument())
  expect(screen.getByRole('region', { name: 'Xem tài liệu' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Đóng xem tài liệu' }))
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-private-document')
  expect(screen.getByRole('button', { name: 'Xem bản nháp' })).toHaveFocus()
})
it('never previews HTML returned from a document endpoint', async () => {
  vi.mocked(trainerApplicationApi.downloadDocument).mockResolvedValue(new Blob(['<script>bad()</script>'], { type: 'text/html' }))
  render(<TrainerDocumentPreview applicationId="app-1" document={document} onClose={() => {}} />)
  await screen.findByRole('heading', { name: /Không thể xem|Chưa hỗ trợ xem/ })
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})
it('discards a late download after the preview has closed', async () => {
  let resolve!: (blob: Blob) => void
  vi.mocked(trainerApplicationApi.downloadDocument).mockReturnValue(new Promise(done => { resolve = done }))
  const user = userEvent.setup(); render(<Preview />)
  await user.click(screen.getByRole('button', { name: 'Xem bản nháp' }))
  await user.click(screen.getByRole('button', { name: 'Đóng xem tài liệu' }))
  resolve(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Xem tài liệu' })).not.toBeInTheDocument())
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})

it('distinguishes unavailable files from unreadable images and retries safely', async () => {
  vi.mocked(trainerApplicationApi.downloadDocument)
    .mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND'))
    .mockResolvedValue(new Blob(['broken'], { type: 'image/png' }))
  render(<TrainerDocumentPreview applicationId="app-1" document={document} onClose={() => {}} />)
  await screen.findByText(/Tệp xác minh hiện không khả dụng/)
  await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
  fireEvent.error(await screen.findByRole('img'))
  await screen.findByText(/Không đọc được ảnh xác minh/)
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})
