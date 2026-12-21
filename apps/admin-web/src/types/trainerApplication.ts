export type TrainerVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'SUSPENDED'

export interface AdminTrainerApplicationResponse {
  id: string
  trainerName?: string | null
  hasCurrentCoach?: boolean | null
  statusHistory?: {
    id: string
    fromStatus: TrainerVerificationStatus | null
    toStatus: TrainerVerificationStatus
    changedBy: string | null
    changedByName: string | null
    reason: string | null
    changedAt: string
  }[] | null
  trainerId: string
  status: TrainerVerificationStatus
  submittedAt: string | null
  reviewedAt: string | null
  reviewedBy: string | null
  rejectionReason: string | null
  reviewNotes: string | null
  applicantNote: string | null
  fullName?: string | null
  dateOfBirth?: string | null
  gender?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  yearsExperience?: number | null
  specialties?: string | null
  bio?: string | null
  achievements?: string | null
  certificateTitle?: string | null
  certificateIds: string[]
  documentMediaIds: string[]
  documents?: AdminTrainerDocumentResponse[]
  createdAt: string
  updatedAt: string
}

export interface AdminTrainerApplicationPageResponse {
  items: AdminTrainerApplicationResponse[]
  page: number
  size: number
  totalItems: number
  totalPages: number
}

export interface DecideTrainerApplicationRequest {
  decision: 'APPROVE' | 'REJECT'
  rejectionReason?: string
  reviewNotes?: string
}

export interface AdminTrainerDocumentResponse {
  id: string
  originalFilename: string
  contentType: string
  sizeBytes: number
  scanStatus: string
  documentType?: string
  downloadUrl: string
  createdAt: string
}

export interface AdminTrainerCertificateResponse {
  id: string
  name: string
  issuer: string | null
  credentialNumber: string | null
  issuedOn: string | null
  expiresOn: string | null
  verificationStatus: string
  documentMediaId: string | null
  createdAt: string
}
