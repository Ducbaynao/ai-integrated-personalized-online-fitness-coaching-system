import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { enumLabel, formatFileSize } from '../../components/adminPresentation.ts'
import { useAuth } from '../auth/authContextValue.ts'
import { useState } from 'react'
import { useParams, Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { StatePanel } from '../../components/StatePanel.tsx'
import { ConfirmationDialog } from '../../components/ConfirmationDialog.tsx'
import { knowledgeApi, type KnowledgeVersion } from '../../services/knowledgeApi.ts'
import { ApiError } from '../../services/apiClient.ts'

type VersionAction =
  | { kind: 'review'; version: KnowledgeVersion; decision: 'APPROVED' | 'REJECTED' }
  | { kind: 'publish'; version: KnowledgeVersion }
  | { kind: 'archive'; version: KnowledgeVersion }

export function KnowledgeDetailPage() {
  const { documentId } = useParams<{ documentId: string }>()
  const [searchParams] = useSearchParams()
  const listUrl = `/knowledge${searchParams.has('page') ? `?page=${encodeURIComponent(searchParams.get('page') ?? '0')}` : ''}`
  const client = useQueryClient()
  const { user } = useAuth()
  const allowed = (permission: string) => Boolean(user?.permissions.includes(permission))

  const [activeAction, setActiveAction] = useState<VersionAction | null>(null)
  const [actionReason, setActionReason] = useState('')
  const [stepUpPassword,setStepUpPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [readbackPending, setReadbackPending] = useState(false)
  const [alertMessage, setAlertMessage] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null)

  const docQuery = useQuery({
    queryKey: ['admin-knowledge-document', documentId],
    queryFn: () => knowledgeApi.getDocument(documentId!),
    enabled: Boolean(documentId),
    retry: false,
  })

  const versionsQuery = useQuery({
    queryKey: ['admin-knowledge-versions', documentId],
    queryFn: () => knowledgeApi.listVersions(documentId!),
    enabled: Boolean(documentId),
    retry: false,
  })

  const readBack = async () => {
    await Promise.all([
      ['admin-knowledge-versions', documentId], ['admin-knowledge-document', documentId],
      ['admin-knowledge-documents'], ['admin-knowledge-version'],
    ].map(queryKey => client.invalidateQueries({ queryKey }, { throwOnError: true })))
    setReadbackPending(false)
  }

  if (docQuery.isPending || versionsQuery.isPending) {
    return <StatePanel title="Đang tải thông tin tài liệu và phiên bản…" />
  }

  const readDenied = docQuery.error instanceof ApiError && [401, 403].includes(docQuery.error.status)
  if ((docQuery.isError && (!readbackPending || readDenied)) || !docQuery.data) {
    return (
      <StatePanel
        title="Không tìm thấy tài liệu tri thức"
        description="Tài liệu không tồn tại hoặc bạn không có quyền xem."
        action={
          <Link to={listUrl} className="button-secondary">
            Quay lại danh sách
          </Link>
        }
        tone="danger"
      />
    )
  }

  const doc = docQuery.data
  const versions = versionsQuery.data ?? []

  const handleConfirmAction = async () => {
    if (!activeAction || busy) return
    setBusy(true)
    setAlertMessage(null)

    try {
      if (activeAction.kind === 'review') {
        await knowledgeApi.reviewVersion(activeAction.version.id, {
          decision: activeAction.decision,
          notes: actionReason.trim() || undefined,
        })
        setAlertMessage({
          text: `Đã ${activeAction.decision === 'APPROVED' ? 'chấp thuận (APPROVE)' : 'từ chối (REJECT)'} phiên bản ${activeAction.version.versionLabel}.`,
          tone: 'success',
        })
      } else if (activeAction.kind === 'publish') {
        await knowledgeApi.publishVersion(activeAction.version.id, { reason: actionReason.trim(), expectedContentHash: activeAction.version.contentHash, stepUpPassword })
        setAlertMessage({
          text: `Đã công bố (PUBLISH) phiên bản ${activeAction.version.versionLabel} thành công. Kiểm tra tác vụ lập chỉ mục trước khi phục vụ AI.`,
          tone: 'success',
        })
      } else if (activeAction.kind === 'archive') {
        await knowledgeApi.archiveVersion(activeAction.version.id, {
          reason: actionReason.trim() || undefined,
        })
        setAlertMessage({
          text: `Đã lưu trữ (ARCHIVE) phiên bản ${activeAction.version.versionLabel}.`,
          tone: 'success',
        })
      }

      setActiveAction(null)
      setActionReason('')
      // The command is committed. A subsequent read failure must never invite resending it.
      setReadbackPending(true)
      try { await readBack() } catch { /* Show read-only reconciliation below. */ }
    } catch (error) {
      if (error instanceof ApiError) {
        setAlertMessage({
          text: `Lỗi thao tác: ${error.errorCode} (HTTP ${error.status})`,
          tone: 'danger',
        })
      } else {
        setAlertMessage({
          text: 'Đã xảy ra lỗi không xác định khi thực hiện thao tác.',
          tone: 'danger',
        })
      }
      setActiveAction(null)
      setActionReason('')
    } finally {
      setStepUpPassword('')
      setBusy(false)
    }
  }

  return (
    <section className="page-stack">
      <header className="page-header">
        <Link to={listUrl} className="back-link">
          Danh sách tài liệu
        </Link>
        <h1>{doc.title}</h1>
        <p>Mã tài liệu: <code>{doc.documentCode}</code></p>
      </header>

      {alertMessage ? (
        <div className={`banner banner--${alertMessage.tone}`} role="alert">
          {alertMessage.text}
        </div>
      ) : null}
      {(readbackPending || versionsQuery.isError) && <div className="banner banner--neutral" role="status">
        {readbackPending ? 'Thao tác đã thành công. Chưa xác nhận được trạng thái mới qua lần đọc lại; không thực hiện lại quyết định.' : 'Chưa tải được danh sách phiên bản.'}
        <button disabled={busy} onClick={() => { setBusy(true); void readBack().catch(() => {}).finally(() => setBusy(false)) }}>Đọc lại trạng thái</button>
      </div>}

      <div className="surface page-stack">
        <h2>Thông tin tài liệu nguồn</h2>
        <dl className="property-list">
          <div>
            <dt>Nguồn:</dt>
            <dd>
              {doc.sourceUrl ? (
                <a href={doc.sourceUrl} target="_blank" rel="noreferrer">
                  {doc.sourceName || doc.sourceUrl}
                </a>
              ) : (
                doc.sourceName || '—'
              )}
            </dd>
          </div>
          <div>
            <dt>Tác giả / Tổ chức:</dt>
            <dd>{doc.author || 'Chưa có dữ liệu tác giả / tổ chức'}</dd>
          </div>
          <div>
            <dt>Loại tài liệu:</dt>
            <dd>{enumLabel(doc.documentType)}</dd>
          </div>
          <div>
            <dt>Ngôn ngữ:</dt>
            <dd>{doc.language === 'vi' ? 'Tiếng Việt' : doc.language === 'en' ? 'Tiếng Anh' : doc.language || 'Chưa có dữ liệu ngôn ngữ'}</dd>
          </div>
          <div>
            <dt>Ngày ghi nhận:</dt>
            <dd>{new Date(doc.createdAt).toLocaleString()}</dd>
          </div>
        </dl>
      </div>

      <div className="surface page-stack">
        <h2>Lịch sử các phiên bản ({versions.length})</h2>
        {readbackPending || versionsQuery.isError ? <p>Đang chờ đọc lại trạng thái phiên bản. Các thao tác quyết định tạm khóa.</p> : versions.length === 0 ? (
          <p className="text-muted">Chưa có phiên bản nào cho tài liệu này.</p>
        ) : (
          <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" aria-label="Danh sách phiên bản tài liệu">
            <thead>
              <tr>
                <th>Phiên bản</th>
                <th>Trạng thái</th>
                <th>Kỹ thuật</th>
                <th>Dung lượng</th>
                <th>Thông tin kỹ thuật</th>
                <th>Ngày tạo</th>
                <th>Thao tác quản trị</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((ver) => {
                const canReview = !busy && allowed('KNOWLEDGE_REVIEW') && (ver.status === 'DRAFT' || ver.status === 'PENDING_REVIEW')
                const canPublish = !busy && allowed('KNOWLEDGE_PUBLISH') && (ver.status === 'DRAFT' || ver.status === 'APPROVED')
                const canArchive = !busy && allowed('KNOWLEDGE_ARCHIVE') && (ver.status === 'ACTIVE' || ver.status === 'PUBLISHED')

                return (
                  <tr key={ver.id}>
                    <td>
                      <strong>{ver.versionLabel}</strong> (v{ver.versionNumber})
                    </td>
                    <td>
                      <span className={`status-badge status-badge--${ver.status.toLowerCase()}`}>
                        {enumLabel(ver.status)}
                      </span>
                    </td>
                    <td>
                      {ver.technicalReadiness ? (
                        <span className={`status-badge status-badge--${ver.technicalReadiness.toLowerCase()}`}>
                          {enumLabel(ver.technicalReadiness)}
                        </span>
                      ) : (
                        '—'
                      )}
                      {ver.holdReason ? (
                        <div className="text-danger small">Lý do: {ver.holdReason}</div>
                      ) : null}
                    </td>
                    <td>{ver.sourceBytes == null ? 'Chưa có dữ liệu' : formatFileSize(ver.sourceBytes)}</td>
                    <td>
                      <TechnicalDetails items={[{label:'Hash nội dung',value:ver.contentHash},{label:'Mã phiên bản',value:ver.id}]} />
                    </td>
                    <td>{new Date(ver.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div className="button-group">
                        {canReview ? (
                          <>
                            <button
                              className="button-small"
                              onClick={() => {
                                setActiveAction({ kind: 'review', version: ver, decision: 'APPROVED' })
                                setActionReason('')
                              }}
                            >
                              Phê duyệt
                            </button>
                            <button
                              className="button-small button-danger"
                              onClick={() => {
                                setActiveAction({ kind: 'review', version: ver, decision: 'REJECTED' })
                                setActionReason('')
                              }}
                            >
                              Từ chối
                            </button>
                          </>
                        ) : null}

                        {canPublish ? (
                          <button
                            className="button-small button-primary"
                            onClick={() => {
                              setActiveAction({ kind: 'publish', version: ver })
                              setActionReason('')
                            }}
                          >
                            Công bố (Publish)
                          </button>
                        ) : null}

                        {canArchive ? (
                          <button
                            className="button-small button-secondary"
                            onClick={() => {
                              setActiveAction({ kind: 'archive', version: ver })
                              setActionReason('')
                            }}
                          >
                            Lưu trữ (Archive)
                          </button>
                        ) : null}

                        {!canReview && !canPublish && !canArchive ? (
                          <span className="text-muted small">Không khả dụng</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        )}
      </div>

      {activeAction ? (
        <ConfirmationDialog
          open={Boolean(activeAction)}
          title={
            activeAction.kind === 'review'
              ? activeAction.decision === 'APPROVED'
                ? `Chấp thuận phiên bản ${activeAction.version.versionLabel}`
                : `Từ chối phiên bản ${activeAction.version.versionLabel}`
              : activeAction.kind === 'publish'
                ? `Công bố phiên bản ${activeAction.version.versionLabel}`
                : `Lưu trữ phiên bản ${activeAction.version.versionLabel}`
          }
          description={
            activeAction.kind === 'review'
              ? 'Xác nhận kết quả thẩm định nội dung tri thức. Kết quả sẽ được ghi vết audit.'
              : activeAction.kind === 'publish'
                ? 'Công bố phiên bản này và xếp hàng lập chỉ mục. Chỉ có thể truy xuất khi tác vụ lập chỉ mục hoàn tất và các điều kiện sẵn sàng được xác nhận.'
                : 'Lưu trữ phiên bản này. Phiên bản sẽ không còn được sử dụng để trích xuất tri thức mới.'
          }
          confirmLabel={
            activeAction.kind === 'review'
              ? activeAction.decision === 'APPROVED' ? 'Xác nhận Duyệt' : 'Xác nhận Từ chối'
              : activeAction.kind === 'publish' ? 'Công bố ngay' : 'Xác nhận Lưu trữ'
          }
          destructive={activeAction.kind === 'archive' || (activeAction.kind === 'review' && activeAction.decision === 'REJECTED')}
          busy={busy}
          confirmDisabled={activeAction.kind === 'publish' && (!actionReason.trim() || !stepUpPassword)}
          onConfirm={() => void handleConfirmAction()}
          onCancel={() => {
            if (!busy) {
              setActiveAction(null)
              setStepUpPassword('')
              setActionReason('')
            }
          }}
        >
          {(
            <div className="form-group">
              <label htmlFor="action-reason">Ghi chú / Lý do quyết định:</label>
              <textarea
                id="action-reason"
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Nhập lý do thẩm định hoặc lý do lưu trữ..."
                disabled={busy}
              />
            </div>
          )}
          {activeAction.kind === 'publish' && <label className="form-field">Mật khẩu xác thực công bố<input type="password" autoComplete="current-password" value={stepUpPassword} onChange={e=>setStepUpPassword(e.target.value)} /></label>}
        </ConfirmationDialog>
      ) : null}
    </section>
  )
}
