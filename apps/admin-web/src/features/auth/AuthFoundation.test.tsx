import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { render as renderUI, screen, waitFor } from '@testing-library/react'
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

  it.each(['/support-cases', '/moderation-cases', '/data-corrections', '/data-corrections/new', '/privileged-access', '/audit-logs', '/configuration', '/operations/jobs'])(
    'does not treat ADMIN as permission bypass on %s', async path => {
      const user = createCurrentUser({ permissions: [] })
      writeSession(createTokenPair(user))
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)))
      renderApp(path)
      expect(await screen.findByRole('heading', { name: 'Bạn không có quyền truy cập' })).toBeInTheDocument()
    },
  )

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
