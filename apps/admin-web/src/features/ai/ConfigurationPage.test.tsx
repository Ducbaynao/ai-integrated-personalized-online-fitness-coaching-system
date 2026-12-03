import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { ConfigurationPage } from './ConfigurationPage.tsx'
import { aiRunApi } from '../../services/aiRunApi.ts'
import { ApiError } from '../../services/apiClient.ts'
vi.mock('../../services/aiRunApi.ts', () => ({
  aiRunApi: { getF01FeatureStatus: vi.fn(), toggleF01Feature: vi.fn() },
}))
const feature = {
  featureCode: 'F01_GENERAL_KNOWLEDGE',
  enabled: true,
  description: 'Synthetic',
  updatedAt: '2026-12-03T00:00:00Z',
}
function show() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ConfigurationPage />
    </QueryClientProvider>,
  )
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(aiRunApi.getF01FeatureStatus).mockResolvedValue(feature)
})
it('requires reason and step-up and submits the reviewed version exactly once', async () => {
  show()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Tắt tính năng F01' }),
  )
  const confirm = screen.getByRole('button', { name: 'Xác nhận thay đổi' })
  expect(confirm).toBeDisabled()
  await userEvent.type(
    screen.getByLabelText('Lý do thay đổi'),
    'Synthetic maintenance',
  )
  await userEvent.type(
    screen.getByLabelText('Mật khẩu xác thực'),
    'fixture-password',
  )
  vi.mocked(aiRunApi.toggleF01Feature).mockResolvedValue({
    ...feature,
    enabled: false,
  })
  await userEvent.click(confirm)
  await waitFor(() =>
    expect(aiRunApi.toggleF01Feature).toHaveBeenCalledTimes(1),
  )
  expect(aiRunApi.toggleF01Feature).toHaveBeenCalledWith({
    enabled: false,
    reason: 'Synthetic maintenance',
    expectedEnabled: true,
    expectedUpdatedAt: feature.updatedAt,
    stepUpPassword: 'fixture-password',
  })
  expect(
    await screen.findByText(
      'Đã cập nhật cấu hình AI và ghi nhật ký kiểm toán.',
    ),
  ).toBeInTheDocument()
})
it('clears step-up input and requires review after a version conflict', async () => {
  show()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Tắt tính năng F01' }),
  )
  await userEvent.type(
    screen.getByLabelText('Lý do thay đổi'),
    'Synthetic maintenance',
  )
  await userEvent.type(
    screen.getByLabelText('Mật khẩu xác thực'),
    'fixture-password',
  )
  vi.mocked(aiRunApi.toggleF01Feature).mockRejectedValue(
    new ApiError(409, 'CONTENT_CONFLICT'),
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Xác nhận thay đổi' }),
  )
  await waitFor(() =>
    expect(screen.getByLabelText('Mật khẩu xác thực')).toHaveValue(''),
  )
  expect(
    screen.getByRole('button', { name: 'Xác nhận thay đổi' }),
  ).toBeDisabled()
})
