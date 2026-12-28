import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { TrainerApplicationListPage } from './TrainerApplicationListPage.tsx'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'
import type { AdminTrainerApplicationPageResponse } from '../../types/trainerApplication.ts'
vi.mock('../../services/trainerApplicationApi.ts', () => ({ trainerApplicationApi: { getApplications: vi.fn() } }))
const page = (name: string): AdminTrainerApplicationPageResponse => ({ items: [{ id: name, trainerId: name, trainerName: name, status: 'PENDING' } as never], page: 0, size: 15, totalItems: 31, totalPages: 3 })
function setup() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TrainerApplicationListPage /></MemoryRouter></QueryClientProvider>)
}
function search(value: string) {
  fireEvent.change(screen.getByLabelText('Tên hoặc email người nộp'), { target: { value } })
  fireEvent.submit(screen.getByRole('form', { name: 'Bộ lọc hồ sơ HLV' }))
}
beforeEach(() => vi.resetAllMocks())
it('searches on the server with trimmed query, resets page for search/status and clears all filters', async () => {
  vi.mocked(trainerApplicationApi.getApplications).mockResolvedValue(page('Ứng viên synthetic'))
  setup(); await screen.findByText('Ứng viên synthetic')
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }))
  await waitFor(() => expect(trainerApplicationApi.getApplications).toHaveBeenLastCalledWith({ page: 1, size: 15, status: 'ALL' }, expect.any(AbortSignal)))
  search('  ứng viên@example.test  ')
  await waitFor(() => expect(trainerApplicationApi.getApplications).toHaveBeenLastCalledWith({ page: 0, size: 15, status: 'ALL', q: 'ứng viên@example.test' }, expect.any(AbortSignal)))
  fireEvent.change(screen.getByLabelText('Lọc theo trạng thái'), { target: { value: 'VERIFIED' } })
  await waitFor(() => expect(trainerApplicationApi.getApplications).toHaveBeenLastCalledWith({ page: 0, size: 15, status: 'VERIFIED', q: 'ứng viên@example.test' }, expect.any(AbortSignal)))
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }))
  await waitFor(() => expect(screen.getByLabelText('Tên hoặc email người nộp')).toHaveValue(''))
  expect(screen.getByLabelText('Lọc theo trạng thái')).toHaveValue('ALL')
})
it('ignores a late result for a previous submitted search even when transport ignores cancellation', async () => {
  let resolveOld!: (p: AdminTrainerApplicationPageResponse) => void
  vi.mocked(trainerApplicationApi.getApplications).mockResolvedValueOnce(page('Ban đầu'))
    .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    .mockResolvedValueOnce(page('Kết quả mới'))
  setup(); await screen.findByText('Ban đầu')
  search('old'); await waitFor(() => expect(trainerApplicationApi.getApplications).toHaveBeenCalledTimes(2))
  search('new'); await screen.findByText('Kết quả mới')
  await act(async () => resolveOld(page('Kết quả cũ')))
  expect(screen.queryByText('Kết quả cũ')).not.toBeInTheDocument()
  expect(screen.getByText('Kết quả mới')).toBeInTheDocument()
})
it('renders filter controls and table inside a single horizontal scroll wrapper while keeping link navigation', async () => {
  vi.mocked(trainerApplicationApi.getApplications).mockResolvedValue(page('Ứng viên synthetic'))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/trainer-applications']}>
        <Routes>
          <Route path="/trainer-applications" element={<TrainerApplicationListPage />} />
          <Route path="/users/:userId" element={<h1>Hồ sơ người dùng</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const trainerLink = await screen.findByRole('link', { name: 'Xem tài khoản HLV' })
  const tableRegion = screen.getByRole('region', { name: 'Bảng dữ liệu cuộn ngang' })
  expect(tableRegion).toContainElement(trainerLink)
  expect(screen.getByLabelText('Tên hoặc email người nộp').closest('label')).toHaveClass('toolbar-group')
  fireEvent.click(trainerLink)
  expect(await screen.findByRole('heading', { name: 'Hồ sơ người dùng' })).toBeInTheDocument()
})

it('debounces typing and immediately clears query, page and status on blank input', async () => {
  const api = vi.mocked(trainerApplicationApi.getApplications).mockResolvedValue(page('Hồ sơ mẫu'))
  setup()
  await screen.findByText('Hồ sơ mẫu')
  const input = screen.getByLabelText('Tên hoặc email người nộp')
  const filter = screen.getByLabelText('Lọc theo trạng thái')
  fireEvent.change(filter, { target: { value: 'PENDING' } })
  fireEvent.change(input, { target: { value: 'An' } })
  fireEvent.change(input, { target: { value: 'Anh' } })
  await waitFor(() => expect(api).toHaveBeenLastCalledWith({ q: 'Anh', status: 'PENDING', size: 15, page: 0 }, expect.any(AbortSignal)))
  expect(api.mock.calls.some(([args]) => args?.q === 'An')).toBe(false)
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }))
  fireEvent.change(input, { target: { value: '   ' } })
  expect(filter).toHaveValue('ALL')
  await waitFor(() => expect(api).toHaveBeenLastCalledWith({ status: 'ALL', size: 15, page: 0 }, expect.any(AbortSignal)))
  expect(input).toHaveValue('')
})
