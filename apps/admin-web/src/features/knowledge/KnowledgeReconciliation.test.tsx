import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { KnowledgeDetailPage } from './KnowledgeDetailPage.tsx'
import { knowledgeApi, type KnowledgeVersion } from '../../services/knowledgeApi.ts'
import { useAuth } from '../auth/authContextValue.ts'
import { createCurrentUser } from '../../test/testData.ts'
import { ApiError } from '../../services/apiClient.ts'

vi.mock('../auth/authContextValue.ts', () => ({ useAuth: vi.fn() }))
vi.mock('../../services/knowledgeApi.ts', () => ({ knowledgeApi: { getDocument: vi.fn(), listVersions: vi.fn(), publishVersion: vi.fn() } }))
const version: KnowledgeVersion = { id: 'version', knowledgeDocumentId: 'doc', versionNumber: 1, versionLabel: 'QA', status: 'DRAFT', technicalReadiness: 'TECHNICAL_VERIFICATION_PASSED', holdReason: null,
  contentHash: 'hash', contentPath: '', sourceBytes: 1, reviewEvidenceId: 'approved-evidence', lineageBaseDocumentId: null, lineageBaseVersion: null, content: null,
  reviewedBy: 'reviewer', reviewedAt: null, publishedBy: null, publishedAt: null, activatedAt: null, archivedAt: null, createdAt: '2026-12-03T01:00:00Z' }
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(useAuth).mockReturnValue({ status: 'authenticated', user: createCurrentUser({ permissions: ['KNOWLEDGE_PUBLISH'] }), signIn: vi.fn(), signOut: vi.fn(), retryBootstrap: vi.fn() })
  vi.mocked(knowledgeApi.getDocument).mockResolvedValue({ id: 'doc', documentCode: 'QA', title: 'Tri thức QA', sourceId: 'source', sourceName: 'Nguồn QA', sourceUrl: '', author: '', documentType: 'ARTICLE', language: 'vi', createdAt: version.createdAt })
})
it('after commit, failed readback blocks stale decisions and offers read-only recovery without republishing', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['admin-knowledge-documents', 0], [])
  client.setQueryData(['admin-knowledge-version', version.id], version)
  vi.mocked(knowledgeApi.listVersions).mockResolvedValueOnce([version]).mockRejectedValueOnce(new Error('read unavailable'))
    .mockResolvedValue([{ ...version, status: 'ACTIVE' }])
  vi.mocked(knowledgeApi.publishVersion).mockResolvedValue(undefined)
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/knowledge/doc']}><Routes><Route path="/knowledge/:documentId" element={<KnowledgeDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Công bố (Publish)' }))
  await userEvent.type(screen.getByLabelText('Ghi chú / Lý do quyết định:'), 'Công bố đúng thẩm quyền')
  await userEvent.type(screen.getByLabelText('Mật khẩu xác thực công bố'), 'test-only')
  await userEvent.click(screen.getByRole('button', { name: 'Công bố ngay' }))
  expect(await screen.findByText(/Thao tác đã thành công. Chưa xác nhận/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Công bố (Publish)' })).not.toBeInTheDocument()
  expect(screen.queryByText(/lỗi không xác định/)).not.toBeInTheDocument()
  expect(client.getQueryState(['admin-knowledge-documents', 0])?.isInvalidated).toBe(true)
  expect(client.getQueryState(['admin-knowledge-version', version.id])?.isInvalidated).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: 'Đọc lại trạng thái' }))
  expect(await screen.findByText('Hoạt động')).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByText(/Thao tác đã thành công. Chưa xác nhận/)).not.toBeInTheDocument())
  expect(knowledgeApi.publishVersion).toHaveBeenCalledTimes(1)
  expect(knowledgeApi.listVersions).toHaveBeenCalledTimes(3)
})

it('conceals cached document content if post-commit readback loses authorization', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const initialDocument = await knowledgeApi.getDocument('doc')
  vi.mocked(knowledgeApi.getDocument).mockResolvedValueOnce(initialDocument).mockRejectedValue(new ApiError(403, 'ACCESS_DENIED'))
  vi.mocked(knowledgeApi.listVersions).mockResolvedValue([version])
  vi.mocked(knowledgeApi.publishVersion).mockResolvedValue(undefined)
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/knowledge/doc']}><Routes><Route path="/knowledge/:documentId" element={<KnowledgeDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('button', { name: 'Công bố (Publish)' }))
  await userEvent.type(screen.getByLabelText('Ghi chú / Lý do quyết định:'), 'Kiểm tra mất quyền')
  await userEvent.type(screen.getByLabelText('Mật khẩu xác thực công bố'), 'test-only')
  await userEvent.click(screen.getByRole('button', { name: 'Công bố ngay' }))
  expect(await screen.findByText('Không tìm thấy tài liệu tri thức')).toBeInTheDocument()
  expect(screen.queryByText('Tri thức QA')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Công bố (Publish)' })).not.toBeInTheDocument()
  expect(knowledgeApi.publishVersion).toHaveBeenCalledTimes(1)
})
