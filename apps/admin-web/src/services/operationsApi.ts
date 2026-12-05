import { apiRequest } from './apiClient.ts'
export interface OperationalRecord {
  subjectName?: string | null
  subjectDocumentId?: string | null
  updatedAt?: string | null
  errorPresent?: boolean
  id: string | null
  kind: string
  status: string
  attemptCount: number | null
  maxAttempts: number | null
  nextAttemptAt: string | null
  createdAt: string | null
  relatedId: string | null
  count: number | null
}
export interface OperationalPage {
  items: OperationalRecord[]
  total: number
  page: number
  size: number
  totalPages: number
  observedAt: string
}
export const operationsApi = {
  list: (kind: string, page: number, status: string) =>
    apiRequest<OperationalPage>(
      `/admin/operations/${encodeURIComponent(kind)}?${new URLSearchParams({ page: String(page), size: '20', status })}`,
    ),
}
