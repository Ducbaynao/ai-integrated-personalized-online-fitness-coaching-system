export interface SupportCaseSummary {
  id: string
  caseNumber: string
  requesterId: string
  requesterName: string
  assignedToAdminId: string | null
  assignedToAdminName: string | null
  subject: string
  description?: string
  /** Legacy compatibility field; current support summaries do not include a category. */
  category?: string | null
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED'
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
  openedAt: string
  resolvedAt: string | null
  closedAt: string | null
  updatedAt: string
}

export interface SupportCaseEvent {
  id: string
  supportCaseId?: string
  eventType: string
  actorId: string | null
  actorName: string | null
  note: string | null
  metadataJson: string | null
  occurredAt: string
}

export interface SupportCaseDetail {
  summary: SupportCaseSummary
  events: SupportCaseEvent[]
}

export interface SupportCasePageResponse {
  content: SupportCaseSummary[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

export interface CreateSupportCaseRequest {
  requesterId: string
  subject: string
  description: string
  priority?: string
  category?: string
}

export interface UpdateSupportCaseStatusRequest {
  status: string
  note?: string
}

export interface AssignSupportCaseRequest {
  assignedToAdminId: string
}

export interface AddSupportCaseNoteRequest {
  note: string
}

export type ModerationStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'CLOSED'

export interface ModerationCaseSummary {
  resolution?: string | null
  id: string
  targetType: string
  targetId: string
  targetDisplayName: string | null
  assignedToAdminId: string | null
  assignedToAdminName: string | null
  status: ModerationStatus
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
  createdReason: string | null
  notes: string | null
  openedAt: string
  resolvedAt: string | null
  updatedAt: string
}

export interface ModerationAction {
  id: string
  actionType: 'WARNING' | 'SUSPENSION' | 'DISABLE' | 'CONTENT_REMOVAL' | 'NO_ACTION'
  targetUserId: string | null
  targetUserName: string | null
  performedByAdminId: string | null
  performedByAdminName: string | null
  reason: string
  metadataJson: string | null
  performedAt: string
}

export interface ModerationCaseDetail {
  summary: ModerationCaseSummary
  actions: ModerationAction[]
}

export interface ModerationCasePageResponse {
  content: ModerationCaseSummary[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

export interface CreateModerationCaseRequest {
  targetType: string
  targetId: string
  reason: string
  priority?: string
  notes?: string
}

export interface UpdateModerationStatusRequest {
  status: ModerationStatus
  resolution?: string
}

export interface PerformModerationActionRequest {
  actionType: string
  targetUserId?: string
  reason: string
  metadata?: Record<string, unknown>
  stepUpPassword?: string
  stepUpAuthenticationId?: string
}

export interface PrivilegedAccess {
  requestedByName?: string | null
  approvedByName?: string | null
  id: string
  requestedByAdminId: string | null
  requestedByAdminName: string | null
  approvedByAdminId: string | null
  approvedByAdminName: string | null
  targetUserId: string
  targetUserName: string | null
  purpose: string
  accessScopeJson: string | null
  reason: string
  relatedSupportCaseId: string | null
  supportCaseNumber: string | null
  status: 'REQUESTED' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'REJECTED'
  requestedAt: string
  approvedAt: string | null
  openedAt: string | null
  expiresAt: string | null
  revokedAt: string | null
  currentlyActive: boolean
}

export interface PrivilegedAccessPageResponse {
  content: PrivilegedAccess[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

export interface RequestPrivilegedAccessDto {
  targetUserId: string
  purpose: string
  accessScope: string
  reason: string
  relatedSupportCaseId?: string
  durationMinutes?: number
  stepUpPassword?: string
  stepUpAuthenticationId?: string
}

export interface RevokePrivilegedAccessDto {
  reason: string
}

export interface DataCorrection {
  reason?: string | null
  id: string
  supportCaseId: string
  caseNumber: string | null
  targetType: 'MEASUREMENT' | 'USER_PROFILE' | string
  targetId: string
  beforeDataJson: string
  proposedDataJson: string
  appliedDataJson: string
  validationResultJson: string
  requestedBy: string
  requestedByName: string | null
  appliedBy: string | null
  appliedByName: string | null
  createdAt: string
  appliedAt: string | null
}

export interface DataCorrectionPageResponse {
  content: DataCorrection[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}

export interface ExecuteDataCorrectionRequest {
  expectedBeforeDataJson?: string
  supportCaseId: string
  targetType: 'MEASUREMENT' | 'USER_PROFILE' | string
  targetId: string
  reason: string
  proposedData: Record<string, unknown>
  privilegedAccessRequestId: string
  stepUpPassword?: string
  stepUpAuthenticationId?: string
}

export interface AuditLogEntry {
  actorUserName?: string | null
  requestId?: string | null
  id: string
  actorUserId: string | null
  actorRole: string
  actorName: string | null
  action: string
  targetType: string
  targetId: string
  beforeDataJson: string | null
  afterDataJson: string | null
  metadataJson: string | null
  ipAddress: string | null
  userAgent: string | null
  occurredAt: string
}

export interface AuditLogPageResponse {
  content: AuditLogEntry[]
  totalElements: number
  totalPages: number
  number: number
  size: number
}
