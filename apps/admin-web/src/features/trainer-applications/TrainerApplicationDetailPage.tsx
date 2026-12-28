import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import './trainerReview.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { StatePanel } from '../../components/StatePanel.tsx'
import { ConfirmationDialog } from '../../components/ConfirmationDialog.tsx'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { errorDescription } from '../../components/adminErrors.ts'
import { enumLabel, statusBadgeClass, formatAdminDate, formatFileSize, scanStatusLabel } from '../../components/adminPresentation.ts'
import { TrainerDocumentPreview } from './TrainerDocumentPreview.tsx'
import type {
  AdminTrainerDocumentResponse,
} from '../../types/trainerApplication.ts'

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  VERIFICATION_DOCUMENT: 'Chứng chỉ chuyên môn',
}

const GENDER_LABELS: Record<string, string> = {
  MALE: 'Nam',
  FEMALE: 'Nữ',
  NON_BINARY: 'Phi nhị nguyên giới',
  OTHER: 'Khác',
  PREFER_NOT_TO_SAY: 'Không muốn tiết lộ',
}

function formatBirthAndAge(dob?: string | null): string {
  if (!dob) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob.trim())
  if (!match) return dob
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const now = new Date()
  let age = now.getFullYear() - year
  const mDiff = now.getMonth() + 1 - month
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < day)) {
    age -= 1
  }
  const formatted = `${match[3]}/${match[2]}/${match[1]}`
  return age >= 0 && age <= 120 ? `${formatted} (${age} tuổi)` : formatted
}

export function TrainerApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>()
  return <TrainerApplicationDetail key={applicationId} />
}

function TrainerApplicationDetail() {
  const { applicationId } = useParams<{ applicationId: string }>()
  const { state } = useLocation()
  const client = useQueryClient()
  const decisionLock = useRef(false)
  const downloadRequest = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; downloadRequest.current?.abort() }
  }, [])
  const [preview, setPreview] = useState<AdminTrainerDocumentResponse | null>(null)
  const [decisionError, setDecisionError] = useState<unknown>(null)
  const [conflict, setConflict] = useState(false)

  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reviewNotes, setReviewNotes] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')
  const [rejectionError, setRejectionError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [alertMessage, setAlertMessage] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null)

  const { data: application, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-trainer-application', applicationId],
    queryFn: () => trainerApplicationApi.getApplicationDetail(applicationId!),
    enabled: Boolean(applicationId),
    retry: false,
  })

  const { data: documents = [], isLoading: isLoadingDocs, error: docsError, refetch: refetchDocs } = useQuery({
    queryKey: ['admin-trainer-application-documents', applicationId],
    queryFn: () => trainerApplicationApi.getApplicationDocuments(applicationId!),
    enabled: Boolean(applicationId),
    retry: false,
  })

  const { data: certificates = [], isLoading: isLoadingCerts, error: certsError, refetch: refetchCerts } = useQuery({
    queryKey: ['admin-trainer-application-certificates', applicationId],
    queryFn: () => trainerApplicationApi.getApplicationCertificates(applicationId!),
    enabled: Boolean(applicationId),
    retry: false,
  })

  const handleDownloadDocument = async (doc: AdminTrainerDocumentResponse) => {
    if (!applicationId || downloadRequest.current) return
    const request = new AbortController()
    downloadRequest.current = request
    setDownloadingId(doc.id)
    try {
      const blob = await trainerApplicationApi.downloadDocument(applicationId, doc.id, request.signal)
      if (request.signal.aborted) return
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = doc.originalFilename || `trainer-doc-${doc.id}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (err) {
      if (!request.signal.aborted) setAlertMessage({ text: errorDescription(err), tone: 'danger' })
    } finally {
      setDownloadingId(null)
      downloadRequest.current = null
    }
  }

  const handleDecisionError = async (err: unknown) => {
    setDecisionError(err)
    if (err instanceof ApiError && err.status === 409) {
      setConflict(true)
      setApproveOpen(false)
      setRejectOpen(false)
      await client.invalidateQueries({ queryKey: ['admin-trainer-application', applicationId] })
      await client.invalidateQueries({ queryKey: ['admin-trainer-applications'] })
    }
  }

  const evidence = documents.filter(doc => doc.documentType === 'VERIFICATION_DOCUMENT')
  const approvalIssue = isLoadingDocs ? 'Đang kiểm tra chứng chỉ…' : docsError
    ? 'Chưa tải được chứng chỉ.' : !evidence.length
      ? 'Cần ít nhất một chứng chỉ chuyên môn. Hãy yêu cầu bổ sung trước khi duyệt.'
      : evidence.some(doc => doc.scanStatus !== 'CLEAN' || !['image/jpeg', 'image/png', 'application/pdf'].includes(doc.contentType) || !(doc.sizeBytes > 0))
        ? 'Có chứng chỉ chưa sẵn sàng để xét duyệt.' : ''
  const applicant = application?.fullName || application?.trainerName || 'ứng viên này'
  const handleApprove = async () => {
    if (approvalIssue || application?.status !== 'PENDING') return
    if (!applicationId || decisionLock.current || conflict) return
    decisionLock.current = true
    setIsBusy(true)
    setDecisionError(null)
    setAlertMessage(null)

    try {
      const updated = await trainerApplicationApi.decideApplication(applicationId, {
        decision: 'APPROVE',
        reviewNotes: reviewNotes.trim() || undefined,
      })
      if (!mounted.current) return
      client.setQueryData(['admin-trainer-application', applicationId], updated)
      setAlertMessage({
        text: `Đã phê duyệt hồ sơ của ${applicant}.`,
        tone: 'success',
      })
      setApproveOpen(false)
      setReviewNotes('')
      await client.invalidateQueries({ queryKey: ['admin-trainer-application', applicationId] })
      await client.invalidateQueries({ queryKey: ['admin-trainer-applications'] })
    } catch (err) {
      if (mounted.current) await handleDecisionError(err)
    } finally {
      decisionLock.current = false
      if (mounted.current) setIsBusy(false)
    }
  }

  const handleReject = async () => {
    if (!applicationId || decisionLock.current || conflict) return
    const trimmedReason = rejectionReason.trim()
    if (!trimmedReason) {
      setRejectionError('Lý do từ chối không được để trống.')
      return
    }

    decisionLock.current = true
    setIsBusy(true)
    setDecisionError(null)
    setAlertMessage(null)

    try {
      const updated = await trainerApplicationApi.decideApplication(applicationId, {
        decision: 'REJECT',
        rejectionReason: trimmedReason,
        reviewNotes: reviewNotes.trim() || undefined,
      })
      if (!mounted.current) return
      client.setQueryData(['admin-trainer-application', applicationId], updated)
      setAlertMessage({
        text: `Đã từ chối hồ sơ của ${applicant}.`,
        tone: 'success',
      })
      setRejectOpen(false)
      setRejectionReason('')
      setReviewNotes('')
      setRejectionError(null)
      await client.invalidateQueries({ queryKey: ['admin-trainer-application', applicationId] })
      await client.invalidateQueries({ queryKey: ['admin-trainer-applications'] })
    } catch (err) {
      if (mounted.current) await handleDecisionError(err)
    } finally {
      decisionLock.current = false
      if (mounted.current) setIsBusy(false)
    }
  }

  if (isLoading) {
    return <StatePanel title="Đang tải chi tiết hồ sơ…" />
  }

  if (isError || !application) {
    return (
      <QueryErrorPanel title="Không thể tải hồ sơ" error={error} onRetry={() => void refetch()} />
    )
  }

  return (
    <div className="page-container trainer-review">
      {/* Navigation breadcrumbs */}
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to={{ pathname: '/trainer-applications', search: state?.filters || '' }}>Hồ sơ HLV</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">Chi tiết hồ sơ</span>
      </nav>

      <header className="review-header">
        <div>
          <div className="review-heading">
            <h1 className="page-title">{application.fullName || application.trainerName || 'Chưa có tên người nộp'}</h1>
            <span key={application.status} data-reviewed={alertMessage?.tone === 'success'} className={'badge ' + statusBadgeClass(application.status)}>{enumLabel(application.status)}</span>
          </div>
          <p>Nộp lúc {formatAdminDate(application.submittedAt)} · <Link to={'/users/' + application.trainerId}>Xem tài khoản</Link></p>
        </div>
        {application.status === 'PENDING' && !conflict && <a href="#review-decision">Đến phần xét duyệt ↓</a>}
      </header>

      {alertMessage && (
        <div
          role="alert"
          className={`banner banner-${alertMessage.tone}`}
          style={{ marginBottom: '1.5rem' }}
        >
          {alertMessage.text}
        </div>
      )}

      {decisionError && !approveOpen && !rejectOpen ? <QueryErrorPanel title="Không thể xét duyệt hồ sơ" error={decisionError} onRetry={() => { void refetch().then(result => { if (result.isSuccess) { setConflict(false); setDecisionError(null) } }) }} /> : null}
      <div className="details-grid">
        {/* Personal Snapshot Card */}
        {(application.dateOfBirth ||
          application.gender ||
          application.contactEmail ||
          application.contactPhone) && (
          <section className="card" aria-labelledby="applicant-info-heading">
            <h2 id="applicant-info-heading" className="card-title">
              Thông tin cá nhân
            </h2>
            <dl className="details-list">
              <dt>Ngày sinh:</dt>
                <dd>{formatBirthAndAge(application.dateOfBirth)}</dd>
              <dt>Giới tính:</dt>
                <dd>{application.gender ? GENDER_LABELS[application.gender] ?? application.gender : '—'}</dd>
              <dt>Email liên hệ:</dt>
                <dd>{application.contactEmail || '—'}</dd>
              <dt>Số điện thoại:</dt>
                <dd>{application.contactPhone || '—'}</dd>
            </dl>
          </section>
        )}

        {/* Experience & Specialties Card */}
        {(application.yearsExperience !== null && application.yearsExperience !== undefined ||
          application.specialties ||
          application.bio ||
          application.achievements) && (
          <section className="card" aria-labelledby="experience-heading">
            <h2 id="experience-heading" className="card-title">
              Kinh nghiệm & chuyên môn
            </h2>
            <dl className="details-list">
              <dt>Kinh nghiệm làm PT:</dt>
                <dd>
                  {application.yearsExperience !== null && application.yearsExperience !== undefined
                    ? `${application.yearsExperience} năm`
                    : '—'}
                </dd>
              <dt>Chuyên môn:</dt>
                <dd>{application.specialties || '—'}</dd>
              {application.bio && <><dt>Giới thiệu</dt><dd className="pre-wrap-text">{application.bio}</dd></>}
              {application.achievements && <><dt>Thành tích</dt><dd className="pre-wrap-text">{application.achievements}</dd></>}
            </dl>
          </section>
        )}
      </div>
      {application.applicantNote && <section className="card">
        <h2>Ghi chú từ ứng viên</h2>
        <p className="pre-wrap-text">{application.applicantNote}</p>
      </section>}
      <section className="card">
        <h2>Chứng chỉ chuyên môn{!isLoadingDocs && !docsError && ` (${evidence.length})`}</h2>
        {application.certificateTitle && (
          <dl className="details-list">
            <dt>Tên chứng nhận khai báo:</dt>
            <dd>{application.certificateTitle}</dd>
          </dl>
        )}
        {isLoadingCerts ? <p role="status">Đang tải danh sách chứng chỉ…</p> : certsError ? <QueryErrorPanel title="Không thể tải chứng chỉ" error={certsError} onRetry={() => void refetchCerts()} /> : certificates.length ? <div className="table-scroll" role="region" aria-label="Bảng chứng chỉ cuộn ngang" tabIndex={0}>
          <table aria-label="Chứng chỉ chuyên môn"><thead><tr><th>Tên chứng chỉ / Đơn vị cấp</th><th>Số hiệu</th><th>Thời hạn</th><th>Trạng thái</th></tr></thead>
          <tbody>{certificates.map(cert => <tr key={cert.id}>
            <td><strong>{cert.name || 'Chưa có tên chứng chỉ'}</strong><span className="cell-detail">{cert.issuer || 'Chưa cung cấp đơn vị cấp'}</span></td>
            <td>{cert.credentialNumber || 'Chưa cung cấp'}</td>
            <td>{formatAdminDate(cert.issuedOn, 'Chưa có ngày cấp', true)} → {formatAdminDate(cert.expiresOn, 'Chưa cung cấp ngày hết hạn', true)}</td>
            <td><span className={'badge ' + statusBadgeClass(cert.verificationStatus)}>{enumLabel(cert.verificationStatus)}</span></td>
          </tr>)}</tbody></table>
        </div> : application.certificateIds.length ? <p>Chưa tải được thông tin chứng chỉ đã khai báo.</p> : null}
        {isLoadingDocs ? <p role="status">Đang tải danh sách tài liệu…</p> : docsError ? <QueryErrorPanel title="Không thể tải tài liệu" error={docsError} onRetry={() => void refetchDocs()} /> : evidence.length ? <div className="table-scroll" role="region" aria-label="Bảng tài liệu cuộn ngang" tabIndex={0}>
          <table aria-label="Tài liệu xác thực"><thead><tr><th>Loại tài liệu</th><th>Tên tài liệu</th><th>Loại / Dung lượng</th><th>Trạng thái quét</th><th>Thao tác</th></tr></thead>
          <tbody>{evidence.map(doc => <tr key={doc.id}>
            <td>{doc.documentType ? DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType : 'Chứng chỉ chuyên môn'}</td>
            <td>{doc.originalFilename || 'Chưa có tên tệp'}</td>
            <td>{doc.contentType === 'application/pdf' ? 'PDF' : doc.contentType.startsWith('image/') ? 'Hình ảnh' : 'Tệp đính kèm'}<span className="cell-detail">{formatFileSize(doc.sizeBytes)}</span></td>
            <td><span className={'badge ' + statusBadgeClass(doc.scanStatus)}>{scanStatusLabel(doc.scanStatus)}</span></td>
            <td><div className="inline-actions">
              {['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(doc.contentType) && <button type="button" className="button-secondary" onClick={() => setPreview(doc)} disabled={doc.scanStatus !== 'CLEAN'} aria-label={'Xem ' + doc.originalFilename}>Xem</button>}
              <button type="button" className="button-secondary" onClick={() => void handleDownloadDocument(doc)} disabled={Boolean(downloadingId) || doc.scanStatus !== 'CLEAN'} aria-label={'Tải xuống ' + doc.originalFilename}>{downloadingId === doc.id ? 'Đang tải…' : 'Tải xuống'}</button>
            </div></td>
          </tr>)}</tbody></table>
        </div> : <p className="text-muted">{application.documentMediaIds.length ? 'Chưa có chứng chỉ chuyên môn.' : 'Không có tài liệu đính kèm.'}</p>}
      </section>
      {preview && <TrainerDocumentPreview key={application.id + preview.id} applicationId={application.id} document={preview} onClose={() => setPreview(null)} />}
      {application.status === 'PENDING' ? !conflict && (
        <section className="card review-decision" id="review-decision">
          <div>
            <h2>Xét duyệt hồ sơ</h2>
            {approvalIssue && <p role="status">{approvalIssue}</p>}
          </div>
          <div className="header-actions">
            <button
              type="button"
              className="review-reject"
              disabled={isBusy}
              onClick={() => {
                setDecisionError(null)
                setReviewNotes('')
                setRejectionReason('')
                setRejectionError(null)
                setRejectOpen(true)
              }}
            >
              Từ chối hồ sơ
            </button>
          </div>
            <button
              type="button"
              className="button-primary"
              disabled={isBusy || Boolean(approvalIssue)}
              onClick={() => {
                setDecisionError(null)
                setReviewNotes('')
                setApproveOpen(true)
              }}
            >
              Phê duyệt hồ sơ
            </button>
        </section>
      ) : (
        <section className="card">
          <h2>Kết quả xét duyệt</h2>
          <p>{enumLabel(application.status)} · {formatAdminDate(application.reviewedAt)}</p>
          {application.rejectionReason && <p className="pre-wrap-text"><strong>Lý do từ chối</strong> · {application.rejectionReason}</p>}
          {application.reviewNotes && <p className="pre-wrap-text"><strong>Ghi chú nội bộ</strong> · {application.reviewNotes}</p>}
        </section>
      )}
      <details className="card">
        <summary>Lịch sử xét duyệt</summary>
        {application.statusHistory == null ? <p className="text-muted">Máy chủ chưa cung cấp lịch sử xét duyệt. Không thể suy ra lịch sử từ trạng thái hiện tại.</p> : application.statusHistory.length === 0 ? <p className="text-muted">Chưa có chuyển trạng thái được ghi nhận.</p> : <ol className="review-timeline">{application.statusHistory.map(item => <li key={item.id}>
          <strong>{item.fromStatus ? enumLabel(item.fromStatus) : 'Chưa ghi nhận trạng thái trước'} → {enumLabel(item.toStatus)}</strong>
          <p>{formatAdminDate(item.changedAt)} · {item.changedByName || (item.changedBy ? 'Chưa có tên người thực hiện' : 'Chưa có thông tin người thực hiện')}</p>
          <p className="pre-wrap-text">{auditNote(item.reason)}</p>
        </li>)}</ol>}
      </details>
      <TechnicalDetails items={[
        { label: 'Cập nhật gần nhất', value: formatAdminDate(application.updatedAt) },
        { label: 'Mã hồ sơ', value: application.id },
        { label: 'Mã người dùng HLV', value: application.trainerId },
        { label: 'Người xét duyệt (mã)', value: application.reviewedBy },
        { label: 'Trạng thái API', value: application.status },
        ...application.certificateIds.map((value, index) => ({ label: 'Mã chứng chỉ ' + (index + 1), value })),
        ...application.documentMediaIds.map((value, index) => ({ label: 'Mã tài liệu ' + (index + 1), value })),
        ...certificates.map(cert => ({ label: 'Trạng thái chứng chỉ • ' + cert.id, value: cert.verificationStatus })),
        ...(application.statusHistory ?? []).map(item => ({ label: 'Người thực hiện • ' + item.id, value: item.changedBy })),
        ...evidence.map(doc => ({ label: 'Trạng thái quét • ' + doc.id, value: doc.scanStatus })),
        ...evidence.map(doc => ({ label: 'Loại MIME • ' + doc.id, value: doc.contentType })),
      ]} />

      {/* Approve Confirmation Dialog */}
      <ConfirmationDialog
        open={approveOpen && !approvalIssue && application.status === 'PENDING'}
        title="Phê duyệt hồ sơ HLV?"
        description={`Xác nhận phê duyệt hồ sơ của ${applicant}?`}
        confirmLabel="Phê duyệt"
        cancelLabel="Hủy"
        busy={isBusy}
        onConfirm={handleApprove}
        onCancel={() => setApproveOpen(false)}
      >
        {decisionError ? <div role="alert" className="field-error">{errorDescription(decisionError)}</div> : null}
        {application.hasCurrentCoach && <p className="review-warning">Quan hệ huấn luyện hiện tại của ứng viên sẽ kết thúc.</p>}
        <details className="review-notes">
          <summary>Ghi chú nội bộ (tùy chọn)</summary>
          <textarea
            id="approve-notes"
            aria-label="Ghi chú xét duyệt"
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="Nhập ghi chú hoặc kết quả thẩm tra bằng cấp..."
            rows={3}
            className="textarea-input"
            disabled={isBusy}
            maxLength={2000}
          />
        </details>
      </ConfirmationDialog>

      {/* Reject Confirmation Dialog */}
      <ConfirmationDialog
        open={rejectOpen}
        title="Từ chối hồ sơ HLV?"
        description={applicant}
        confirmLabel="Từ chối"
        cancelLabel="Hủy"
        destructive
        confirmDisabled={!rejectionReason.trim()}
        busy={isBusy}
        onConfirm={handleReject}
        onCancel={() => setRejectOpen(false)}
      >
        {decisionError ? <div role="alert" className="field-error">{errorDescription(decisionError)}</div> : null}
        <div style={{ marginTop: '1rem' }}>
          <label htmlFor="reject-reason" className="field-label">
            Lý do từ chối <span className="text-danger">*</span>:
          </label>
          <textarea
            id="reject-reason"
            aria-label="Lý do từ chối"
            value={rejectionReason}
            onChange={(e) => {
              setRejectionReason(e.target.value)
              if (rejectionError) setRejectionError(null)
            }}
            placeholder="Ví dụ: Bằng cấp đã hết hạn, vui lòng nộp chứng chỉ còn hiệu lực..."
            rows={3}
            className={`textarea-input ${rejectionError ? 'input-error' : ''}`}
            required
            disabled={isBusy}
            maxLength={2000}
          />
          {rejectionError && <p className="field-error">{rejectionError}</p>}

          <details className="review-notes">
            <summary>Ghi chú nội bộ (tùy chọn)</summary>
            <textarea
              id="reject-notes"
              aria-label="Ghi chú nội bộ"
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="Ghi chú nội bộ dành cho đội ngũ admin..."
              rows={2}
              className="textarea-input"
              disabled={isBusy}
            maxLength={2000}
            />
          </details>
        </div>
      </ConfirmationDialog>
    </div>
  )
}

const actionLabels = new Map([
  ['Application submitted by trainer', 'HLV đã gửi hồ sơ'],
  ['Application approved by admin', 'Quản trị viên đã duyệt hồ sơ'],
  ['Application rejected by admin', 'Quản trị viên đã từ chối hồ sơ'],
  ['Application resubmitted by trainer', 'HLV đã gửi lại hồ sơ'],
  ['Additional information requested by admin', 'Quản trị viên yêu cầu bổ sung thông tin'],
]);

function auditNote(reason?: string | null) {
  return reason ? actionLabels.get(reason) ?? reason : 'Không có ghi chú.';
}
