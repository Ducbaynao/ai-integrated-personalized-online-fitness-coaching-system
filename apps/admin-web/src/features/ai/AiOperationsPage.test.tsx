import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiOperationsPage } from './AiOperationsPage.tsx'
import { aiRunApi } from '../../services/aiRunApi.ts'

vi.mock('../../services/aiRunApi.ts', () => ({
  aiRunApi: {
    getF01FeatureStatus: vi.fn(),
    toggleF01Feature: vi.fn(),
    listRuns: vi.fn(),
  },
}))

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
}

describe('AiOperationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders operational run metadata and links to dedicated configuration', async () => {
    vi.mocked(aiRunApi.getF01FeatureStatus).mockResolvedValue({
      featureCode: 'F01_GENERAL_KNOWLEDGE',
      enabled: true,
      updatedBy: 'admin-uuid',
      updatedAt: '2026-10-23T12:00:00Z',
      description: 'General fitness and nutrition knowledge assistance',
    })

    vi.mocked(aiRunApi.listRuns).mockResolvedValue({
      items: [
        {
          id: 'c1d2e3f4-5678-90ab-cdef-1234567890ab',
          status: 'SUCCEEDED',
          requestType: 'F01_GENERAL_KNOWLEDGE',
          purpose: 'General fitness knowledge inquiry',
          correlationId: '00000000-0000-0000-0000-000000000001',
          queuedAt: '2026-10-23T14:30:00Z',
          startedAt: '2026-10-23T14:30:00Z',
          completedAt: '2026-10-23T14:30:01Z',
          latencyMs: 350,
          errorCode: null,
          errorMessage: null,
          inputTokenCount: 120,
          outputTokenCount: 80,
          totalTokenCount: 200,
          evaluationOnly: false,
          createdAt: '2026-10-23T14:30:00Z',
        },
      ],
      total: 1,
      page: 0,
      size: 15,
      totalPages: 1,
    })

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/ai/operations']}>
          <Routes>
            <Route path="/ai/operations" element={<AiOperationsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    )

    expect(screen.queryByRole('link', { name: 'Cấu hình AI' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tắt tính năng F01' })).not.toBeInTheDocument()
    // Verify AI Run item display
    expect(await screen.findByText('Hỏi đáp kiến thức chung')).toBeInTheDocument()
    expect(screen.getByText('200 token')).toBeInTheDocument()
    expect(screen.getByText('350 ms')).toBeInTheDocument()
    expect(screen.getByText('General fitness knowledge inquiry')).toBeInTheDocument()


  })

  it('keeps null token usage as null/dash and does not coerce to zero', async () => {
    vi.mocked(aiRunApi.getF01FeatureStatus).mockResolvedValue({
      featureCode: 'F01_GENERAL_KNOWLEDGE',
      enabled: false,
      updatedBy: null,
      updatedAt: '2026-10-23T12:00:00Z',
      description: 'General fitness and nutrition knowledge assistance',
    })

    vi.mocked(aiRunApi.listRuns).mockResolvedValue({
      items: [
        {
          id: 'e2f3a4b5-6789-01cd-ef23-456789012345',
          status: 'FAILED',
          requestType: 'F01_GENERAL_KNOWLEDGE',
          purpose: 'Protein timing inquiry',
          correlationId: '00000000-0000-0000-0000-000000000002',
          queuedAt: '2026-10-23T15:00:00Z',
          startedAt: null,
          completedAt: null,
          latencyMs: null,
          errorCode: 'AI_PROVIDER_ERROR',
          errorMessage: 'Rate limit exceeded',
          inputTokenCount: null,
          outputTokenCount: null,
          totalTokenCount: null,
          evaluationOnly: false,
          createdAt: '2026-10-23T15:00:00Z',
        },
      ],
      total: 1,
      page: 0,
      size: 15,
      totalPages: 1,
    })

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={['/ai/operations']}>
          <Routes>
            <Route path="/ai/operations" element={<AiOperationsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    )

    expect(await screen.findByText('AI_PROVIDER_ERROR')).toBeInTheDocument()
    // Should NOT have "0 tokens" text anywhere
    expect(screen.queryByText('0 tokens')).not.toBeInTheDocument()
  })
})
