import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { UserSelect } from './UserSelect.tsx'
import { TechnicalDetails } from './TechnicalDetails.tsx'
import { formatOptionalNumber } from './adminPresentation.ts'
import { userAdminApi } from '../services/userAdminApi.ts'
import { ApiError } from '../services/apiClient.ts'
import { ManagedDialog } from './ManagedDialog.tsx'

vi.mock('../services/userAdminApi.ts')
beforeEach(() => vi.resetAllMocks())
function mountPicker() {
  function Picker() { const [id, setId] = useState(''); return <><UserSelect label="Người dùng" value={id} onChange={setId} /><output>{id}</output></> }
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Picker /></QueryClientProvider>)
}
it('preserves a measured zero separately from missing data', () => {
  expect(formatOptionalNumber(0, 'năm')).toBe('0 năm')
  expect(formatOptionalNumber(null, 'năm')).toBe('Chưa có dữ liệu')
})
it('searches by human identity and only submits the selected user ID', async () => {
  vi.mocked(userAdminApi.getUsers).mockResolvedValue({ content: [{ id: 'actual-user-id', email: 'test@example.test', displayName: 'Người kiểm thử', phoneNumber: null, status: 'ACTIVE', roles: [], hasStudentProfile: false, hasTrainerProfile: false, trainerVerificationStatus: null, createdAt: '2026-12-04T00:00:00Z', lastLoginAt: null }], page: 0, size: 10, totalElements: 1, totalPages: 1 })
  const user = userEvent.setup(); mountPicker()
  expect(userAdminApi.getUsers).not.toHaveBeenCalled()
  await user.type(screen.getByRole('searchbox'), 'Người')
  const match = await screen.findByRole('button', { name: /Chọn Người kiểm thử/ })
  expect(screen.queryByText('actual-user-id')).not.toBeInTheDocument()
  await user.click(match)
  expect(screen.getByText('actual-user-id')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Chọn lại' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Chọn lại' }))
  expect(screen.queryByText('actual-user-id')).not.toBeInTheDocument()
  expect(screen.getByRole('searchbox')).toHaveFocus()
})
it('shows directory denial instead of no results', async () => {
  vi.mocked(userAdminApi.getUsers).mockRejectedValue(new ApiError(403, 'ACCESS_DENIED'))
  const user = userEvent.setup(); mountPicker(); await user.type(screen.getByRole('searchbox'), 'Test')
  expect(await screen.findByText('Không có quyền truy cập')).toBeInTheDocument()
  expect(screen.queryByText('Không tìm thấy người dùng phù hợp.')).not.toBeInTheDocument()
})

it.each([401, 403])('hides a previously loaded directory result after HTTP %s on refresh', async (status) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.mocked(userAdminApi.getUsers).mockResolvedValue({ content: [{ id: 'private-person', email: 'fixture@example.test', displayName: 'Danh tính chỉ được xem khi có quyền', phoneNumber: null, status: 'ACTIVE', roles: [], hasStudentProfile: false, hasTrainerProfile: false, trainerVerificationStatus: null, createdAt: '2026-12-04T00:00:00Z', lastLoginAt: null }], page: 0, size: 10, totalElements: 1, totalPages: 1 })
  render(<QueryClientProvider client={client}><UserSelect label="Người dùng" value="" onChange={() => {}} /></QueryClientProvider>)
  await userEvent.setup().type(screen.getByRole('searchbox'), 'fixture')
  await screen.findByRole('button', { name: /Chọn Danh tính chỉ được xem khi có quyền/ })
  vi.mocked(userAdminApi.getUsers).mockRejectedValue(new ApiError(status, status === 401 ? 'UNAUTHENTICATED' : 'ACCESS_DENIED'))
  await act(async () => { await client.invalidateQueries({ queryKey: ['admin-user-select'] }) })
  expect(await screen.findByRole('heading', { name: status === 403 ? 'Không có quyền truy cập' : 'Không thể tìm người dùng' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Chọn Danh tính/ })).not.toBeInTheDocument()
  expect(screen.queryByText('fixture@example.test')).not.toBeInTheDocument()
  expect(screen.queryByText('Không tìm thấy người dùng phù hợp.')).not.toBeInTheDocument()
})

it('resolves the identity of a previously selected user when a form is reopened', async () => {
  vi.mocked(userAdminApi.getUserDetail).mockResolvedValue({ id: 'previous-selection', displayName: 'Người đã chọn trước', email: 'previous@example.test', phoneNumber: null, status: 'ACTIVE', preferredLocale: 'vi-VN', timezone: 'Asia/Bangkok', emailVerifiedAt: null, createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z', lastLoginAt: null, roles: [], permissions: [], studentProfile: null, trainerProfile: null, statusHistory: [] })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UserSelect label="Người đã chọn" value="previous-selection" onChange={() => {}} /></QueryClientProvider>)
  expect(await screen.findByText('Người đã chọn trước')).toBeInTheDocument()
  expect(userAdminApi.getUserDetail).toHaveBeenCalledTimes(1)
  expect(userAdminApi.getUserDetail).toHaveBeenCalledWith('previous-selection')
})

it('does not offer a previous search result while the user is entering another identity', async () => {
  vi.mocked(userAdminApi.getUsers).mockResolvedValue({ content: [{ id: 'person-an', email: 'an@example.test', displayName: 'An', phoneNumber: null, status: 'ACTIVE', roles: [], hasStudentProfile: false, hasTrainerProfile: false, trainerVerificationStatus: null, createdAt: '2026-12-04T00:00:00Z', lastLoginAt: null }], page: 0, size: 10, totalElements: 1, totalPages: 1 })
  const user = userEvent.setup(); mountPicker()
  await user.type(screen.getByRole('searchbox'), 'An')
  await screen.findByRole('button', { name: /Chọn An/ })
  await user.clear(screen.getByRole('searchbox'))
  await user.type(screen.getByRole('searchbox'), 'Bình')
  expect(screen.queryByRole('button', { name: /Chọn An/ })).not.toBeInTheDocument()
})
it('keeps technical IDs collapsed and supports copying without inventing an identity', async () => {
  const user = userEvent.setup()
  render(<TechnicalDetails items={[{ label: 'Mã hồ sơ', value: 'actual-record-id' }]} />)
  expect(screen.getByText('Thông tin kỹ thuật').closest('details')).not.toHaveAttribute('open')
  await user.click(screen.getByText('Thông tin kỹ thuật'))
  await user.click(screen.getByRole('button', { name: 'Sao chép Mã hồ sơ' }))
  expect(await navigator.clipboard.readText()).toBe('actual-record-id')
  expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép')
})

it('recovers keyboard focus inside a managed modal and restores its opener on Escape', async () => {
  function Dialog() {
    const [open, setOpen] = useState(false)
    return <><button onClick={() => setOpen(true)}>Mở hộp thoại</button><button>Ngoài hộp thoại</button>{open && <ManagedDialog role="dialog" aria-modal="true"><div><input aria-label="Nội dung" /><button onClick={() => setOpen(false)}>Hủy</button></div></ManagedDialog>}</>
  }
  const user = userEvent.setup(); render(<Dialog />)
  await user.click(screen.getByRole('button', { name: 'Mở hộp thoại' }))
  expect(screen.getByRole('textbox', { name: 'Nội dung' })).toHaveFocus()
  screen.getByRole('button', { name: 'Ngoài hộp thoại' }).focus()
  await user.tab()
  expect(screen.getByRole('textbox', { name: 'Nội dung' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Mở hộp thoại' })).toHaveFocus()
})

it('keeps focus on the dialog while its controls are disabled through a fieldset', async () => {
  render(<ManagedDialog role="dialog" aria-modal="true"><div><fieldset disabled><input aria-label="Đang xử lý" /></fieldset></div></ManagedDialog>)
  expect(screen.getByRole('dialog')).toHaveFocus()
  await userEvent.setup().tab()
  expect(screen.getByRole('dialog')).toHaveFocus()
})

it('focuses a collapsed disclosure header instead of its hidden copy control', async () => {
  render(<ManagedDialog role="dialog" aria-modal="true"><div><details><summary>Thông tin kỹ thuật</summary><button>Sao chép</button></details><button>Đóng</button></div></ManagedDialog>)
  expect(screen.getByText('Thông tin kỹ thuật')).toHaveFocus()
  screen.getByRole('button', { name: 'Đóng' }).focus()
  await userEvent.setup().tab()
  expect(screen.getByText('Thông tin kỹ thuật')).toHaveFocus()
})
