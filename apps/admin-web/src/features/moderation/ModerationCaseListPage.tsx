import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { enumLabel } from '../../components/adminPresentation.ts'
import { UserSelect } from '../../components/UserSelect.tsx'
import { useQuery } from '@tanstack/react-query'
import { ManagedDialog } from '../../components/ManagedDialog.tsx'
import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { moderationStatusLabels } from './moderationLifecycle.ts'
import type { ModerationStatus } from '../../types/supportModerationAudit.ts'
import { moderationApi } from '../../services/supportModerationAuditApi.ts'

export function ModerationCaseListPage() {
  const [urlParams] = useSearchParams()
  const [statusFilter, setStatusFilter] = useState(() => urlParams.get('status') ?? '')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [page, setPage] = useState(0)

  // Create phiếu modal
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [targetId, setTargetId] = useState('')
  const [reason, setReason] = useState('')
  const [priority, setPriority] = useState('MEDIUM')
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const query = useQuery({ queryKey: ['cases-ModerationCaseListPage', page, statusFilter, priorityFilter], queryFn: () => moderationApi.getModerationCases({ status: statusFilter || undefined, priority: priorityFilter || undefined, page, size: 15 }), retry: false })
  const cases = query.data?.content ?? []
  const loading = query.isPending
  const error = query.error?.message
  const totalPages = query.data?.totalPages ?? 0
  const loadData = () => query.refetch()

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetId.trim()) { setModalError('Vui lòng tìm và chọn người dùng.'); return }
    setSubmitting(true)
    setModalError(null)
    try {
      await moderationApi.createModerationCase({
        targetType: 'USER',
        targetId: targetId.trim(),
        reason: reason.trim(),
        priority,
      })
      setShowCreateModal(false)
      setTargetId('')
      setReason('')
      void loadData()
    } catch (err) {
      setModalError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="moderation-case-list-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1>Kiểm duyệt</h1>
          <p style={{ color: 'var(--color-text-muted)' }}>
            Xử lý báo cáo vi phạm, cảnh cáo, tạm dừng hoặc vô hiệu hóa tài khoản và lưu lịch sử xử lý.
          </p>
        </div>
        <button className="button-primary" onClick={() => setShowCreateModal(true)}>
          + Tạo phiếu kiểm duyệt
        </button>
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(0)
          }}
          aria-label="Lọc theo trạng thái"
        >
          <option value="">Tất cả trạng thái</option>
          {(Object.keys(moderationStatusLabels) as ModerationStatus[]).map(status => <option key={status} value={status}>{moderationStatusLabels[status]}</option>)}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value)
            setPage(0)
          }}
          aria-label="Lọc theo mức độ ưu tiên"
        >
          <option value="">Tất cả mức ưu tiên</option>
          <option value="LOW">Thấp</option>
          <option value="MEDIUM">Trung bình</option>
          <option value="HIGH">Cao</option>
          <option value="CRITICAL">Khẩn cấp</option>
        </select>

        <button className="button-secondary" onClick={() => void loadData()}>
          Làm mới
        </button>
      </div>

      {loading && <p>Đang tải danh sách phiếu kiểm duyệt...</p>}
      {error && <QueryErrorPanel title="Không tải được dữ liệu" error={query.error} onRetry={() => void query.refetch()} />}

      {!loading && !error && cases.length === 0 && (
        <p>Không có phiếu kiểm duyệt nào.</p>
      )}

      {!loading && !error && cases.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '2px solid #e5e7eb' }}>
              <th style={{ padding: '0.75rem' }}>Đối tượng</th>
              <th style={{ padding: '0.75rem' }}>Kết luận xử lý</th>
              <th style={{ padding: '0.75rem' }}>Trạng thái</th>
              <th style={{ padding: '0.75rem' }}>Mức ưu tiên</th>
              <th style={{ padding: '0.75rem' }}>Người phụ trách</th>
              <th style={{ padding: '0.75rem' }}>Thời gian mở</th>
              <th style={{ padding: '0.75rem' }}>Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '0.75rem' }}>
                  <strong>{enumLabel(c.targetType)}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                    {c.targetDisplayName ?? 'Chưa có tên đối tượng'}<TechnicalDetails items={[{label:'Mã đối tượng',value:c.targetId},{label:'Mã phiếu kiểm duyệt',value:c.id}]} />
                  </div>
                </td>
                <td style={{ padding: '0.75rem' }}>
                  {c.resolution ?? 'Chưa có kết luận'}
                  {c.notes && <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{c.notes}</div>}
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <span
                    style={{
                      padding: '0.2rem 0.5rem',
                      borderRadius: '4px',
                      fontSize: '0.75rem',
                      fontWeight: 'bold',
                      backgroundColor:
                        c.status === 'OPEN'
                          ? '#fef3c7'
                          : c.status === 'IN_REVIEW'
                            ? '#dbeafe'
                            : c.status === 'RESOLVED'
                              ? '#dcfce7'
                              : '#f3f4f6',
                      color:
                        c.status === 'OPEN'
                          ? '#92400e'
                          : c.status === 'IN_REVIEW'
                            ? '#1e40af'
                            : c.status === 'RESOLVED'
                              ? '#15803d'
                              : '#4b5563',
                    }}
                  >
                    {moderationStatusLabels[c.status]}
                  </span>
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <span
                    style={{
                      color:
                        c.priority === 'CRITICAL' || c.priority === 'HIGH'
                          ? 'var(--color-danger)'
                          : '#4b5563',
                      fontWeight: c.priority === 'CRITICAL' ? 'bold' : 'normal',
                    }}
                  >
                    {enumLabel(c.priority)}
                  </span>
                </td>
                <td style={{ padding: '0.75rem' }}>{c.assignedToAdminName ?? 'Chưa phân công'}</td>
                <td style={{ padding: '0.75rem', fontSize: '0.85rem' }}>
                  {new Date(c.openedAt).toLocaleString()}
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <Link to={`/moderation-cases/${c.id}`} className="button-secondary" style={{ fontSize: '0.85rem' }}>
                    Xem & Xử lý
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {totalPages > 1 && (
        <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>
            Trang trước
          </button>
          <span>Trang {page + 1} / {totalPages}</span>
          <button disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
            Trang sau
          </button>
        </div>
      )}

      {showCreateModal && (
        <ManagedDialog
          role="dialog"
          aria-modal="true"
          aria-label="Tạo phiếu kiểm duyệt"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            style={{
              backgroundColor: '#fff',
              padding: '1.5rem',
              borderRadius: '8px',
              maxWidth: '500px',
              width: '100%',
            }}
          >
            <h3>Tạo phiếu kiểm duyệt mới</h3>
            {modalError && <p style={{ color: 'var(--color-danger)' }}>{modalError}</p>}
            <form onSubmit={(e) => void handleCreateCase(e)}>
              <p>Phiếu kiểm duyệt này áp dụng cho tài khoản người dùng. Lý do mở phiếu được lưu trong lịch sử.</p>

              <div style={{ marginBottom: '1rem' }}>
                <UserSelect label="Người dùng cần kiểm duyệt" value={targetId} onChange={setTargetId} disabled={submitting} />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="ModerationCaseListPage-field-3">Lý do mở phiếu:</label>
                <input id="ModerationCaseListPage-field-3"
                  type="text"
                  required
                  style={{ width: '100%' }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nêu nội dung cần kiểm tra và nguồn báo cáo..."
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="ModerationCaseListPage-field-4">Mức độ ưu tiên:</label>
                <select id="ModerationCaseListPage-field-4"
                  style={{ width: '100%' }}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="LOW">Thấp</option>
                  <option value="MEDIUM">Trung bình</option>
                  <option value="HIGH">Cao</option>
                  <option value="CRITICAL">Khẩn cấp</option>
                </select>
              </div>



              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={submitting}
                  onClick={() => setShowCreateModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button-primary" disabled={submitting}>
                  {submitting ? 'Đang tạo...' : 'Tạo phiếu'}
                </button>
              </div>
            </form>
          </div>
        </ManagedDialog>
      )}
    </div>
  )
}
