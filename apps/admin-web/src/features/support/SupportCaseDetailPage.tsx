import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { errorDescription } from '../../components/adminErrors.ts'
import { enumLabel, actionLabel, formatAdminDate } from '../../components/adminPresentation.ts'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { UserSelect } from '../../components/UserSelect.tsx'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supportApi } from '../../services/supportModerationAuditApi.ts'
import type { SupportCaseDetail } from '../../types/supportModerationAudit.ts'

export function SupportCaseDetailPage() {
  const { caseId } = useParams<{ caseId: string }>()

  // Actions state
  const [newStatus, setNewStatus] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [internalNote, setInternalNote] = useState('')
  const [assignAdminId, setAssignAdminId] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const client = useQueryClient()
  const queryKey = ['supportApi-detail', caseId]
  const query = useQuery({ queryKey, queryFn: () => supportApi.getSupportCaseDetail(caseId!), enabled: Boolean(caseId), retry: false })
  const detail = query.data
  const loading = query.isPending
  const error = query.error?.message
  const setDetail = (data: SupportCaseDetail) => client.setQueryData(queryKey, data)
  const loadCase = () => query.refetch()


  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!caseId || !newStatus || actionBusy) return
    setActionBusy(true)
    setActionError(null)
    try {
      const res = await supportApi.updateStatus(caseId, {
        status: newStatus,
        note: statusNote.trim() || undefined,
      })
      setDetail(res)
      setStatusNote('')
    } catch (err) {
      setActionError(errorDescription(err))
    } finally {
      setActionBusy(false)
    }
  }

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!caseId || !internalNote.trim() || actionBusy) return
    setActionBusy(true)
    setActionError(null)
    try {
      const res = await supportApi.addNote(caseId, { note: internalNote.trim() })
      setDetail(res)
      setInternalNote('')
    } catch (err) {
      setActionError(errorDescription(err))
    } finally {
      setActionBusy(false)
    }
  }

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!caseId || !assignAdminId.trim() || actionBusy) return
    setActionBusy(true)
    setActionError(null)
    try {
      const res = await supportApi.assignCase(caseId, { assignedToAdminId: assignAdminId.trim() })
      setDetail(res)
      setAssignAdminId('')
    } catch (err) {
      setActionError(errorDescription(err))
    } finally {
      setActionBusy(false)
    }
  }

  if (loading) return <div>Đang tải chi tiết phiếu hỗ trợ...</div>
  if (error || !detail) return <QueryErrorPanel title="Không thể tải phiếu hỗ trợ" error={query.error} onRetry={()=>void loadCase()} />

  const { summary, events } = detail

  return (
    <div className="support-case-detail-page">
      <div style={{ marginBottom: '1rem' }}>
        <Link to="/support-cases">Quay lại danh sách phiếu</Link>
      </div>

      <div className="section-header-row" style={{ marginBottom: '1.5rem' }}>
        <div>
          <h1>Phiếu hỗ trợ #{summary.caseNumber}</h1>

          <h4 style={{ margin: '0.25rem 0', color: '#374151' }}>{summary.subject}</h4>
          <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            Người yêu cầu: <strong>{summary.requesterName ?? 'Chưa có tên người yêu cầu'}</strong>
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <span
            style={{
              padding: '0.3rem 0.8rem',
              borderRadius: '6px',
              fontWeight: 'bold',
              backgroundColor: '#e0f2fe',
              color: '#0369a1',
            }}
          >
            {enumLabel(summary.status)}
          </span>
          <Link
            to={`/data-corrections?supportCaseId=${summary.id}`}
            className="button-primary"
            style={{ fontSize: '0.85rem' }}
          >
            Hiệu chỉnh dữ liệu cho phiếu này
          </Link>
        </div>
      </div>

      <TechnicalDetails items={[{label:'Mã phiếu',value:summary.id},{label:'Mã người yêu cầu',value:summary.requesterId}]} />
      {summary.description && <div className="surface"><h2>Nội dung yêu cầu</h2><p style={{ whiteSpace: 'pre-wrap' }}>{summary.description}</p></div>}

      {actionError && (
        <div style={{ padding: '0.75rem', backgroundColor: '#fee2e2', color: 'var(--color-danger)', borderRadius: '4px', marginBottom: '1rem' }}>
          {actionError}
        </div>
      )}

      <div className="detail-columns" style={{ display: 'grid', gap: '1.5rem' }}>
        {/* Left column: Event Timeline */}
        <div>
          <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3>Lịch sử xử lý và ghi chú</h3>
            {events.length === 0 && <p>Chưa có sự kiện nào.</p>}
            <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {events.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    padding: '0.75rem',
                    backgroundColor: '#f9fafb',
                    borderRadius: '6px',
                    borderLeft: '4px solid #3b82f6',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                    <strong>{actionLabel(ev.eventType)}</strong>
                    <span>{formatAdminDate(ev.occurredAt)}</span>
                  </div>
                  <div style={{ marginTop: '0.25rem', fontWeight: '500' }}>{ev.note}</div>
                  <div style={{ fontSize: '0.8rem', color: '#9ca3af', marginTop: '0.25rem' }}>
                    Bởi: {ev.actorName ?? 'Chưa có tên người thực hiện'}
                  </div>
                  <TechnicalDetails items={[{label:'Mã sự kiện',value:ev.id},{label:'Loại sự kiện',value:ev.eventType},{label:'Mã người thực hiện',value:ev.actorId}]} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right column: Action Controls */}
        <div>
          {/* Update Status Card */}
          <div className="card" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
            <h4>Chuyển trạng thái</h4>
            <form onSubmit={handleStatusUpdate} style={{ marginTop: '0.75rem' }}>
              <label htmlFor="support-status">Trạng thái mới</label>
              <select id="support-status"
                value={newStatus || detail?.summary.status || ''}
                onChange={(e) => setNewStatus(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
              >
                <option value="OPEN">Mở</option>
                <option value="IN_PROGRESS">Đang xử lý</option>
                <option value="RESOLVED">Đã giải quyết</option>
                <option value="CLOSED">Đã đóng</option>
              </select>
              <textarea
                aria-label="Ghi chú chuyển trạng thái" placeholder="Ghi chú chuyển trạng thái..."
                rows={2}
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
              />
              <button type="submit" className="button-secondary" disabled={actionBusy || !newStatus || newStatus === summary.status}>
                Cập nhật trạng thái
              </button>
            </form>
          </div>

          {/* Add Internal Note */}
          <div className="card" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
            <h4>Thêm ghi chú nội bộ</h4>
            <form onSubmit={handleAddNote} style={{ marginTop: '0.75rem' }}>
              <textarea
                aria-label="Nội dung ghi chú nội bộ" placeholder="Nội dung ghi chú..."
                rows={3}
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
              />
              <button type="submit" className="button-secondary" disabled={actionBusy || !internalNote.trim()}>
                Lưu ghi chú
              </button>
            </form>
          </div>

          {/* Assign Case */}
          <div className="card" style={{ padding: '1.25rem' }}>
            <h4>Phân công người phụ trách</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
              Hiện tại: {summary.assignedToAdminName ?? 'Chưa phân công'}
            </p>
            <form onSubmit={handleAssign} style={{ marginTop: '0.75rem' }}>
              <UserSelect label="Quản trị viên phụ trách" role="ADMIN" value={assignAdminId} onChange={setAssignAdminId} disabled={actionBusy} />
              <button type="submit" className="button-secondary" disabled={actionBusy || !assignAdminId.trim()}>
                Phân công
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
