import { apiBlobRequest, apiRequest } from './apiClient.ts'
import type {
  AdminTrainerApplicationPageResponse,
  AdminTrainerApplicationResponse,
  AdminTrainerCertificateResponse,
  AdminTrainerDocumentResponse,
  DecideTrainerApplicationRequest,
} from '../types/trainerApplication.ts'

export const trainerApplicationApi = {
  getApplications: (params?: { status?: string; page?: number; size?: number; q?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams()
    if (params?.status) searchParams.set('status', params.status)
    if (params?.q?.trim()) searchParams.set('q', params.q.trim())
    if (params?.page !== undefined) searchParams.set('page', params.page.toString())
    if (params?.size !== undefined) searchParams.set('size', params.size.toString())

    const query = searchParams.toString()
    const path = `/admin/trainer-applications${query ? `?${query}` : ''}`
    return signal ? apiRequest<AdminTrainerApplicationPageResponse>(path, { signal }) : apiRequest<AdminTrainerApplicationPageResponse>(path)
  },

  getApplicationDetail: (applicationId: string) =>
    apiRequest<AdminTrainerApplicationResponse>(`/admin/trainer-applications/${applicationId}`),

  getApplicationDocuments: (applicationId: string) =>
    apiRequest<AdminTrainerDocumentResponse[]>(`/admin/trainer-applications/${applicationId}/documents`),

  getApplicationCertificates: (applicationId: string) =>
    apiRequest<AdminTrainerCertificateResponse[]>(`/admin/trainer-applications/${applicationId}/certificates`),

  downloadDocument: (applicationId: string, mediaId: string, signal?: AbortSignal) => {
    const path = `/admin/trainer-applications/${applicationId}/documents/${mediaId}/download`
    return signal ? apiBlobRequest(path, { signal }) : apiBlobRequest(path)
  },

  decideApplication: (applicationId: string, payload: DecideTrainerApplicationRequest) =>
    apiRequest<AdminTrainerApplicationResponse>(`/admin/trainer-applications/${applicationId}/decisions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
}
