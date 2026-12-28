import { useChangeFeedback } from '../../components/useChangeFeedback.ts'
import { errorDescription } from '../../components/adminErrors.ts'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { enumLabel, actionLabel } from '../../components/adminPresentation.ts'
import { useAuth } from '../auth/authContextValue.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { moderationApi } from '../../services/supportModerationAuditApi.ts'
import type { ModerationCaseDetail, ModerationStatus } from '../../types/supportModerationAudit.ts'
import { moderationStatusLabels, moderationTransitions } from './moderationLifecycle.ts'

export function ModerationCaseDetailPage() {
  const { caseId } = useParams<{ caseId: string }>()
  const auth = useAuth()
  const can = (permission: string) => Boolean(auth.user?.permissions.includes(permission))

  // Status update
  const [newStatus, setNewStatus] = useState<ModerationStatus | ''>('')
  const [statusNotes, setStatusNotes] = useState('')

  // Action form
  const [actionType, setActionType] = useState('WARNING')
  const [actionReason, setActionReason] = useState('')
  const [stepUpPassword, setStepUpPassword] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const client = useQueryClient()
  const queryKey = ['moderationApi-detail', caseId]
  const query = useQuery({ queryKey, queryFn: () => moderationApi.getModerationCaseDetail(caseId!), enabled: Boolean(caseId), retry: false })
  const detail = query.data
  const statusRef = useChangeFeedback<HTMLSpanElement>(caseId, detail?.summary.status)
  const loading = query.isPending
  const error = query.error?.message
  const setDetail = (data: ModerationCaseDetail) => client.setQueryData(queryKey, data)
  const loadCase = () => query.refetch()


  const handleStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!caseId || !newStatus || actionBusy || !detail || !moderationTransitions[detail.summary.status].includes(newStatus)) return
    setActionBusy(true)
    setActionError(null)
    try {
      const res = await moderationApi.updateStatus(caseId, {
        status: newStatus,
        resolution: statusNotes.trim() || undefined,
      })
      setDetail(res)
      setStatusNotes('')
      setNewStatus('')
      void client.invalidateQueries({ queryKey: ['cases-ModerationCaseListPage'] })
    } catch (err) {
      setActionError(errorDescription(err))
    } finally {
      setActionBusy(false)
    }
  }

  const handlePerformAction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!caseId || !actionReason.trim() || actionBusy) return
    setActionBusy(true)
    setActionError(null)
    try {
      await moderationApi.performAction(caseId, {
        actionType,
        targetUserId: detail?.summary.targetType === 'USER' ? detail.summary.targetId : undefined,
        reason: actionReason.trim(),
        stepUpPassword: stepUpPassword.trim() || undefined,
      })
      await loadCase()
      setActionReason('')
      setStepUpPassword('')
    } catch (err) {
      setActionError(errorDescription(err))
    } finally {
      setActionBusy(false)
    }
  }

  if (loading) return <div>Đang tải chi tiết phiếu kiểm duyệt...</div>
  if (error || !detail) return <QueryErrorPanel title="Không tải được phiếu kiểm duyệt" error={query.error} onRetry={()=>void query.refetch()} />

  const { summary, actions } = detail

  return (
    <div className="moderation-case-detail-page">
      <div style={{ marginBottom: '1rem' }}>
        <Link to="/moderation-cases">Quay lại danh sách phiếu kiểm duyệt</Link>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1>Phiếu kiểm duyệt: {enumLabel(summary.targetType)}</h1><TechnicalDetails items={[{label:'Mã đối tượng',value:summary.targetId},{label:'Mã phiếu kiểm duyệt',value:summary.id}]} />
          <h4 style={{ margin: '0.25rem 0', color: '#374151' }}>
            Đối tượng: <strong>{summary.targetDisplayName ?? 'Chưa có tên đối tượng'}</strong>
          </h4>
          <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            Kết luận: {summary.resolution ?? 'Chưa có kết luận. Xem lý do mở phiếu trong lịch sử bên dưới.'}
          </span>
        </div>
        <div>
          <span ref={statusRef}
            style={{
              padding: '0.3rem 0.8rem',
              borderRadius: '6px',
              fontWeight: 'bold',
              backgroundColor: '#fef3c7',
              color: '#92400e',
            }}
          >
            {moderationStatusLabels[summary.status]}
          </span>
        </div>
      </div>

      {actionError && (
        <div id="moderation-action-error" role="alert" style={{ padding: '0.75rem', backgroundColor: '#fee2e2', color: 'var(--color-danger)', borderRadius: '4px', marginBottom: '1rem' }}>
          {actionError}
        </div>
      )}

      <div className="detail-columns" style={{ display: 'grid', gap: '1.5rem' }}>
        {/* Left Column: Append-only Action Log */}
        <div>
          <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3>Lịch sử quyết định xử lý</h3>
            {actions.length === 0 && <p>Chưa có hành động xử lý nào.</p>}
            <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {actions.map((act) => (
                <div
                  key={act.id}
                  style={{
                    padding: '0.75rem',
                    backgroundColor: '#f9fafb',
                    borderRadius: '6px',
                    borderLeft: `4px solid ${
                      act.actionType === 'SUSPENSION' || act.actionType === 'DISABLE'
                        ? 'var(--color-danger)'
                        : act.actionType === 'WARNING'
                          ? '#f59e0b'
                          : '#10b981'
                    }`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                    <strong>{actionLabel(act.actionType)}</strong>
                    <span>{new Date(act.performedAt).toLocaleString()}</span>
                  </div>
                  <div style={{ marginTop: '0.25rem', fontWeight: '500' }}>{act.reason}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>
                    Thực hiện bởi: {act.performedByAdminName ?? 'Chưa có tên người thực hiện'}
                    {act.targetUserName && ` | Áp dụng cho: ${act.targetUserName}`}
                  </div>
                  <TechnicalDetails items={[{label:'Mã quyết định',value:act.id},{label:'Loại quyết định',value:act.actionType},{label:'Mã người thực hiện',value:act.performedByAdminId},{label:'Mã đối tượng',value:act.targetUserId}]} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Perform Action and Status Update */}
        <div>
          {/* Perform Moderation Action */}
          <div className="card" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
            <h4>Thực hiện hành động kiểm duyệt</h4>
            <form onSubmit={handlePerformAction} style={{ marginTop: '0.75rem' }}>
              <label htmlFor="ModerationCaseDetailPage-field-1" style={{ fontSize: '0.85rem' }}>Hành động:</label>
              <select id="ModerationCaseDetailPage-field-1"
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
              >
                <option value="WARNING">Cảnh cáo</option>
                {summary.targetId && summary.targetId !== auth.user?.id && can('USER_SUSPEND') && <option value="SUSPENSION">Tạm đình chỉ tài khoản</option>}
                {summary.targetId && summary.targetId !== auth.user?.id && can('USER_DISABLE') && <option value="DISABLE">Vô hiệu hóa tài khoản</option>}
                <option value="NO_ACTION">Ghi nhận không áp dụng chế tài</option>
              </select>

              <label htmlFor="ModerationCaseDetailPage-field-2" style={{ fontSize: '0.85rem' }}>Lý do (bắt buộc):</label>
              <textarea id="ModerationCaseDetailPage-field-2"
                placeholder="Nêu rõ lý do áp dụng chế tài..."
                rows={3}
                required
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
              />

              {(actionType === 'SUSPENSION' || actionType === 'DISABLE') && (
                <div style={{ marginBottom: '0.5rem' }}>
                  <label htmlFor="ModerationCaseDetailPage-field-3" style={{ fontSize: '0.85rem', color: 'var(--color-danger)' }}>Mật khẩu Admin (Step-Up):</label>
                  <input id="ModerationCaseDetailPage-field-3"
                    type="password"
                    placeholder="Xác thực mật khẩu quản trị..."
                    value={stepUpPassword}
                    onChange={(e) => setStepUpPassword(e.target.value)}
                    style={{ width: '100%' }}
                    disabled={actionBusy}
                  />
                </div>
              )}

              <button
                type="submit"
                className={actionType === 'DISABLE' || actionType === 'SUSPENSION' ? 'button-danger' : 'button-primary'}
                disabled={actionBusy || !actionReason.trim()}
              >
                Xác nhận hành động
              </button>
            </form>
          </div>

          {/* Update Status Card */}
          <div className="card" style={{ padding: '1.25rem' }}>
            <h4>Chuyển trạng thái phiếu</h4>
            <form onSubmit={handleStatusUpdate} style={{ marginTop: '0.75rem' }}>
              <label htmlFor="moderation-status">Trạng thái mới</label>
              <select id="moderation-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ModerationStatus | '')}
                aria-describedby={actionError ? 'moderation-action-error moderation-status-help' : 'moderation-status-help'}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy || !can('MODERATION_MANAGE') || moderationTransitions[summary.status].length === 0}
              >
                <option value="">Chọn trạng thái tiếp theo</option>
                {moderationTransitions[summary.status].map(status => <option key={status} value={status}>{moderationStatusLabels[status]}</option>)}
              </select>
              <p id="moderation-status-help" className="text-muted">{summary.status === 'CLOSED' ? 'Phiếu đã đóng, không thể chuyển trạng thái.' : 'Chỉ hiển thị bước tiếp theo hợp lệ. Quyết định NO_ACTION không tự đóng phiếu.'}</p>
              <label htmlFor="moderation-resolution">Kết luận / ghi chú trạng thái (không bắt buộc)</label>
              <textarea id="moderation-resolution"
                placeholder="Ghi chú trạng thái..."
                rows={2}
                value={statusNotes}
                onChange={(e) => setStatusNotes(e.target.value)}
                style={{ width: '100%', marginBottom: '0.5rem' }}
                disabled={actionBusy}
                aria-describedby={actionError ? 'moderation-action-error' : undefined}
              />
              <button type="submit" className="button-secondary" disabled={actionBusy || !can('MODERATION_MANAGE') || !newStatus || !moderationTransitions[summary.status].includes(newStatus)}>
                Cập nhật trạng thái
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
