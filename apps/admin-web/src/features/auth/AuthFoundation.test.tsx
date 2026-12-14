import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { render as renderUI, screen, waitFor, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.tsx'
import { writeSession } from '../../services/sessionStorage.ts'
import { createCurrentUser, createTokenPair } from '../../test/testData.ts'

function renderApp(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
    </MemoryRouter>,
  )
}

describe('authenticated admin foundation', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('redirects an unauthenticated request to the Vietnamese login screen', async () => {
    renderApp('/exercises')

    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument()
  })

  it('does not infer catalog permission from the ADMIN role', async () => {
    const user = createCurrentUser({ roles: ['ADMIN'], permissions: [] })
    writeSession(createTokenPair(user))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))

    renderApp('/exercises')

    expect(await screen.findByRole('heading', { name: 'Bạn không có quyền truy cập' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Bài tập' })).not.toBeInTheDocument()
  })

  it.each(['/exercises/new', '/exercises/2c5f9430-c360-4b32-b70a-d6f92b76bfd4/edit'])(
    'guards the direct draft route %s by effective permission',
    async (path) => {
      const user = createCurrentUser({ roles: ['ADMIN'], permissions: [] })
      writeSession(createTokenPair(user))
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))

      renderApp(path)

      expect(await screen.findByRole('heading', { name: 'Bạn không có quyền truy cập' })).toBeInTheDocument()
      expect(screen.queryByRole('form')).not.toBeInTheDocument()
    },
  )

  const retired = [
    '/nutrition/catalog', '/support-cases', '/support-cases/1',
    '/moderation-cases', '/moderation-cases/1', '/data-corrections',
    '/data-corrections/new', '/privileged-access', '/audit-logs',
    '/configuration', '/operations', '/operations/jobs', '/ai/operations', '/ai/runs/1',
  ]
  const all = ['TRAINER_VERIFY', 'CATALOG_MANAGE', 'SUPPORT_MANAGE', 'MODERATION_MANAGE',
    'DATA_CORRECTION_EXECUTE', 'PRIVILEGED_ACCESS_MANAGE', 'AUDIT_VIEW',
    'SYSTEM_CONFIG_MANAGE', 'AI_RUN_VIEW']

  it('checks authentication before handling retired URLs', async () => {
    renderApp('/ai/runs/1')
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument()
  })

  describe.each([{ permissions: [] }, { permissions: all }])('retired routes with $permissions', ({ permissions }) => {
    it.each(retired)('never mounts or requests retired data on %s', async path => {
      const user = createCurrentUser({ permissions })
      writeSession(createTokenPair(user))
      const fetcher = vi.fn(async () => Response.json(user))
      vi.stubGlobal('fetch', fetcher)
      renderApp(path)
      expect(await screen.findByRole('heading', { name: 'Không tìm thấy trang' })).toBeInTheDocument()
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('link', { name: 'Về trang tổng quan' })).toHaveAttribute('href', '/')
    })
  })

  it('keeps five links and only queries the summary on refresh', async () => {
    const user = createCurrentUser({ permissions: all })
    writeSession(createTokenPair(user))
    const fetcher = vi.fn(async (url: string) => Response.json(
      String(url).endsWith('/dashboard/summary') ? { totalUsers: 197, pendingTrainerApplications: 5 } : user,
    ))
    vi.stubGlobal('fetch', fetcher)
    renderApp('/')
    await screen.findByText('197')
    const links = () => within(screen.getByRole('navigation')).getAllByRole('link').map(l => l.getAttribute('href'))
    expect(links()).toEqual(['/', '/users', '/trainer-applications', '/exercises', '/knowledge'])
    fireEvent.click(screen.getByLabelText('Thu gọn thanh điều hướng'))
    fireEvent.click(screen.getByLabelText('Mở điều hướng'))
    expect(links()).toHaveLength(5)
    expect(screen.getAllByText('Mở hàng đợi')).toHaveLength(1)
    fireEvent.click(screen.getByText('Làm mới'))
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
    expect(fetcher.mock.calls.slice(1).every(([url]) => String(url).endsWith('/dashboard/summary'))).toBe(true)
  })

  it('shows catalog navigation only with the effective CATALOG_MANAGE permission', async () => {
    const user = createCurrentUser({ permissions: ['CATALOG_MANAGE'] })
    writeSession(createTokenPair(user))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))

    renderApp('/')

    expect(await screen.findByRole('link', { name: 'Bài tập' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Hồ sơ HLV' })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Trang quản trị' })).toBeInTheDocument())
  })

  it.each(['/trainer-applications', '/trainer-applications/2c5f9430-c360-4b32-b70a-d6f92b76bfd4'])(
    'does not infer trainer verification permission from the ADMIN role on %s',
    async (path) => {
      const user = createCurrentUser({ roles: ['ADMIN'], permissions: [] })
      writeSession(createTokenPair(user))
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))

      renderApp(path)

      expect(await screen.findByRole('heading', { name: 'Bạn không có quyền truy cập' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Hồ sơ HLV' })).not.toBeInTheDocument()
    },
  )

  it('shows trainer verification navigation only with the effective TRAINER_VERIFY permission', async () => {
    const user = createCurrentUser({ permissions: ['TRAINER_VERIFY'] })
    writeSession(createTokenPair(user))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))

    renderApp('/')

    expect(await screen.findByRole('link', { name: 'Hồ sơ HLV' })).toBeInTheDocument()
  })
})

function render(ui: ReactNode) { return renderUI(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>) }
