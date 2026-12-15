import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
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
  ID_CARD_FRONT: 'Mặt trước căn cước',
  ID_CARD_BACK: 'Mặt sau căn cước',
  FACE_CAPTURE: 'Ảnh khuôn mặt',
  VERIFICATION_DOCUMENT: 'Tài liệu xác minh',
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

  const required = ['ID_CARD_FRONT', 'ID_CARD_BACK', 'FACE_CAPTURE']
  const slots = documents.filter(doc => required.includes(doc.documentType ?? ''))
  const legacy = !application?.fullName && !slots.length
  const approvalIssue = isLoadingDocs ? 'Đang kiểm tra tài liệu…' : docsError
    ? 'Chưa tải được tài liệu xác thực.' : legacy ? ''
    : slots.length !== 3 || new Set(slots.map(doc => doc.id)).size !== 3 ||
      !required.every(type => slots.some(doc => doc.documentType === type))
      ? 'Hồ sơ cần đủ hai mặt căn cước và ảnh khuôn mặt.'
      : slots.some(doc => doc.scanStatus !== 'CLEAN' || !['image/jpeg', 'image/png'].includes(doc.contentType) || !doc.sizeBytes)
        ? 'Có ảnh chưa sẵn sàng để xét duyệt.' : ''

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
        text: 'Phê duyệt hồ sơ HLV thành công. Đã ghi nhận kết quả xét duyệt; quyền huấn luyện vẫn theo điều kiện hoạt động của hệ thống.',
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
        text: 'Đã từ chối hồ sơ HLV và ghi nhận lý do từ chối. Đã ghi vết audit.',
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
    <div className="page-container">
      {/* Navigation breadcrumbs */}
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/trainer-applications">Hồ sơ HLV</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">Chi tiết hồ sơ</span>
      </nav>

      <div className="page-header">
        <div>
          <p className="page-kicker">Chi tiết hồ sơ xác minh HLV</p>
          <h1 className="page-title">{application.fullName || application.trainerName || 'Chưa có tên người nộp'}</h1>
          <p className="page-subtitle"><Link to={'/users/' + application.trainerId}>Xem thông tin tài khoản và liên hệ</Link></p>
        </div>

        {application.status === 'PENDING' && (approvalIssue || legacy) && (
          <p role="status">{approvalIssue || 'Hồ sơ cũ không bắt buộc bộ ba ảnh. Hãy kiểm tra thông tin trước khi duyệt.'}</p>
        )}
        {/* Decision Actions for PENDING */}
        {application.status === 'PENDING' && !conflict && (
          <div className="header-actions">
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
            <button
              type="button"
              className="button-danger"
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
        )}
      </div>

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
        <section className="card">
          <h2>Hồ sơ và trạng thái xét duyệt</h2>
          <dl className="details-list">
            <dt>Trạng thái</dt><dd><span className={'badge ' + statusBadgeClass(application.status)}>{enumLabel(application.status)}</span></dd>
            <dt>Ngày nộp</dt><dd>{formatAdminDate(application.submittedAt, 'Chưa ghi nhận ngày nộp')}</dd>
            <dt>Ngày xét duyệt</dt><dd>{formatAdminDate(application.reviewedAt, application.status === 'PENDING' ? 'Chưa xét duyệt' : 'Chưa có dữ liệu')}</dd>
            <dt>Cập nhật gần nhất</dt><dd>{formatAdminDate(application.updatedAt)}</dd>
          </dl>
        </section>
        {/* Personal Snapshot Card */}
        {(application.fullName ||
          application.dateOfBirth ||
          application.gender ||
          application.contactEmail ||
          application.contactPhone) && (
          <section className="card" aria-labelledby="applicant-info-heading">
            <h2 id="applicant-info-heading" className="card-title">
              01 · Thông tin cá nhân ứng viên
            </h2>
            <dl className="details-list">
              <dt>Họ và tên:</dt>
                <dd>{application.fullName || '—'}</dd>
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
              02 · Kinh nghiệm & chuyên môn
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
              <dt>Giới thiệu bản thân:</dt>
                <dd className="pre-wrap-text">{application.bio || '—'}</dd>
              <dt>Thành tích:</dt>
                <dd className="pre-wrap-text">{application.achievements || '—'}</dd>
            </dl>
          </section>
        )}


        <section className="card">
          <h2>Ghi chú và kết quả</h2>
          <h3 className="section-subtitle">Ghi chú từ ứng viên</h3>
          <p className="pre-wrap-text">{application.applicantNote || 'Ứng viên chưa cung cấp ghi chú.'}</p>
          <h3 className="section-subtitle">Ghi chú xét duyệt nội bộ</h3>
          <p className="pre-wrap-text">{application.reviewNotes || (application.status === 'PENDING' ? 'Chưa xét duyệt.' : 'Không có ghi chú xét duyệt.')}</p>
          {application.status === 'REJECTED' && <><h3 className="section-subtitle text-danger">Lý do từ chối</h3><p className="pre-wrap-text">{application.rejectionReason || 'Chưa có dữ liệu lý do từ chối.'}</p></>}
        </section>
      </div>
      <section className="card">
        <h2>Chứng chỉ chuyên môn</h2>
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
        </div> : <p className="text-muted">{application.certificateIds.length ? 'Hồ sơ có tham chiếu chứng chỉ nhưng chưa có dữ liệu chi tiết để hiển thị.' : 'Không có chứng chỉ đính kèm.'}</p>}
      </section>
      <section className="card">
        <h2>Tài liệu xác thực</h2>
        {isLoadingDocs ? <p role="status">Đang tải danh sách tài liệu…</p> : docsError ? <QueryErrorPanel title="Không thể tải tài liệu" error={docsError} onRetry={() => void refetchDocs()} /> : documents.length ? <div className="table-scroll" role="region" aria-label="Bảng tài liệu cuộn ngang" tabIndex={0}>
          <table aria-label="Tài liệu xác thực"><thead><tr><th>Loại tài liệu</th><th>Tên tài liệu</th><th>Loại / Dung lượng</th><th>Trạng thái quét</th><th>Thao tác</th></tr></thead>
          <tbody>{documents.map(doc => <tr key={doc.id}>
            <td>{doc.documentType ? DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType : 'Tài liệu xác minh'}</td>
            <td>{doc.originalFilename || 'Chưa có tên tệp'}</td>
            <td>{doc.contentType === 'application/pdf' ? 'PDF' : doc.contentType.startsWith('image/') ? 'Hình ảnh' : 'Tệp đính kèm'}<span className="cell-detail">{formatFileSize(doc.sizeBytes)}</span></td>
            <td><span className={'badge ' + statusBadgeClass(doc.scanStatus)}>{scanStatusLabel(doc.scanStatus)}</span></td>
            <td><div className="inline-actions">
              {['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(doc.contentType) && <button type="button" className="button-secondary" onClick={() => setPreview(doc)} disabled={doc.scanStatus !== 'CLEAN'} aria-label={'Xem ' + doc.originalFilename}>Xem</button>}
              <button type="button" className="button-secondary" onClick={() => void handleDownloadDocument(doc)} disabled={Boolean(downloadingId) || doc.scanStatus !== 'CLEAN'} aria-label={'Tải xuống ' + doc.originalFilename}>{downloadingId === doc.id ? 'Đang tải…' : 'Tải xuống'}</button>
            </div></td>
          </tr>)}</tbody></table>
        </div> : <p className="text-muted">{application.documentMediaIds.length ? 'Hồ sơ có tham chiếu tài liệu nhưng chưa có dữ liệu chi tiết để hiển thị.' : 'Không có tài liệu đính kèm.'}</p>}
      </section>
      {preview && <TrainerDocumentPreview key={application.id + preview.id} applicationId={application.id} document={preview} onClose={() => setPreview(null)} />}
      <section className="card">
        <h2>Lịch sử xét duyệt</h2>
        {application.statusHistory == null ? <p className="text-muted">Máy chủ chưa cung cấp lịch sử xét duyệt. Không thể suy ra lịch sử từ trạng thái hiện tại.</p> : application.statusHistory.length === 0 ? <p className="text-muted">Chưa có chuyển trạng thái được ghi nhận.</p> : <ol className="review-timeline">{application.statusHistory.map(item => <li key={item.id}>
          <strong>{item.fromStatus ? enumLabel(item.fromStatus) : 'Chưa ghi nhận trạng thái trước'} → {enumLabel(item.toStatus)}</strong>
          <p>{formatAdminDate(item.changedAt)} · {item.changedByName || (item.changedBy ? 'Chưa có tên người thực hiện' : 'Chưa có thông tin người thực hiện')}</p>
          <p className="pre-wrap-text">{auditNote(item.reason)}</p>
        </li>)}</ol>}
      </section>
      <TechnicalDetails items={[
        { label: 'Mã hồ sơ', value: application.id },
        { label: 'Mã người dùng HLV', value: application.trainerId },
        { label: 'Người xét duyệt (mã)', value: application.reviewedBy },
        { label: 'Trạng thái API', value: application.status },
        ...application.certificateIds.map((value, index) => ({ label: 'Mã chứng chỉ ' + (index + 1), value })),
        ...application.documentMediaIds.map((value, index) => ({ label: 'Mã tài liệu ' + (index + 1), value })),
        ...certificates.map(cert => ({ label: 'Trạng thái chứng chỉ • ' + cert.id, value: cert.verificationStatus })),
        ...(application.statusHistory ?? []).map(item => ({ label: 'Người thực hiện • ' + item.id, value: item.changedBy })),
        ...documents.map(doc => ({ label: 'Trạng thái quét • ' + doc.id, value: doc.scanStatus })),
        ...documents.map(doc => ({ label: 'Loại MIME • ' + doc.id, value: doc.contentType })),
      ]} />

      {/* Approve Confirmation Dialog */}
      <ConfirmationDialog
        open={approveOpen && !approvalIssue && application.status === 'PENDING'}
        title="Phê duyệt hồ sơ huấn luyện viên"
        description="Bạn có chắc chắn muốn phê duyệt hồ sơ này? Kết quả được ghi vào lịch sử và nhật ký kiểm toán; quyền huấn luyện còn phụ thuộc điều kiện hoạt động của HLV."
        confirmLabel="Xác nhận phê duyệt"
        cancelLabel="Hủy bỏ"
        busy={isBusy}
        onConfirm={handleApprove}
        onCancel={() => setApproveOpen(false)}
      >
        {decisionError ? <div role="alert" className="field-error">{errorDescription(decisionError)}</div> : null}
        <div style={{ marginTop: '1rem' }}>
          <label htmlFor="approve-notes" className="field-label">
            Ghi chú xét duyệt (tùy chọn):
          </label>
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
        </div>
      </ConfirmationDialog>

      {/* Reject Confirmation Dialog */}
      <ConfirmationDialog
        open={rejectOpen}
        title="Từ chối hồ sơ huấn luyện viên"
        description="Vui lòng cung cấp lý do từ chối rõ ràng để HLV có thể hiểu nguyên nhân và khắc phục khi nộp lại."
        confirmLabel="Xác nhận từ chối"
        cancelLabel="Hủy bỏ"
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

          <div style={{ marginTop: '0.75rem' }}>
            <label htmlFor="reject-notes" className="field-label">
              Ghi chú nội bộ (tùy chọn):
            </label>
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
          </div>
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
