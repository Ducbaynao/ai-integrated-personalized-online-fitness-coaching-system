import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { enumLabel, actionLabel } from '../../components/adminPresentation.ts'
import { useQuery } from '@tanstack/react-query'
import { ManagedDialog } from '../../components/ManagedDialog.tsx'
import { useState } from 'react'
import { auditApi } from '../../services/supportModerationAuditApi.ts'
import type { AuditLogEntry } from '../../types/supportModerationAudit.ts'

const filterGrid = {
  display: 'grid', gap: '0.75rem', marginBottom: '1rem',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))',
}

export function AuditLogListPage() {

  // Filters
  const [actionFilter, setActionFilter] = useState('')
  const [targetTypeFilter, setTargetTypeFilter] = useState('')
  const [actorIdFilter, setActorIdFilter] = useState('')
  const [fromFilter, setFromFilter] = useState('')
  const [toFilter, setToFilter] = useState('')
  const [targetIdFilter, setTargetIdFilter] = useState('')
  const [page, setPage] = useState(0)

  // Detail modal
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null)

  const query = useQuery({ queryKey: ['logs-AuditLogListPage', page, actionFilter, targetTypeFilter, targetIdFilter, actorIdFilter, fromFilter, toFilter], queryFn: () => auditApi.getAuditLogs({ action: actionFilter.trim() || undefined, targetType: targetTypeFilter.trim() || undefined, targetId: targetIdFilter.trim() || undefined, actorUserId: actorIdFilter.trim() || undefined, from: fromFilter ? new Date(fromFilter).toISOString() : undefined, to: toFilter ? new Date(toFilter).toISOString() : undefined, page, size: 20 }), retry: false })
  const logs = query.data?.content ?? []
  const loading = query.isPending
  const error = query.error?.message
  const totalPages = query.data?.totalPages ?? 0
  const loadData = () => query.refetch()

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(0)
    void loadData()
  }

  const formatJson = (jsonStr: string | null) => {
    if (!jsonStr) return 'null'
    try {
      return JSON.stringify(JSON.parse(jsonStr), null, 2)
    } catch {
      return jsonStr
    }
  }

  return (
    <div className="audit-log-list-page">
      <div style={{ marginBottom: '1.5rem' }}>
        <h1>Nhật ký kiểm toán</h1>
        <p style={{ color: 'var(--color-text-muted)' }}>
          Tra cứu thao tác quản trị. Nhật ký không thể sửa hoặc xóa. Thông tin nhạy cảm được che tự động.
        </p>
      </div>

      <form onSubmit={handleFilterSubmit} style={filterGrid}>
        <label className="form-field">Hành động<input placeholder="Mã hành động" value={actionFilter} onChange={e => { setActionFilter(e.target.value); setPage(0) }} /></label>
        <label className="form-field">Loại đối tượng<input placeholder="Ví dụ USER" value={targetTypeFilter} onChange={e => { setTargetTypeFilter(e.target.value); setPage(0) }} /></label>
        <details style={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <summary style={{ cursor: 'pointer', paddingBlock: 10 }}>Bộ lọc nâng cao</summary>
          <div style={filterGrid}>
            <label className="form-field">Mã đối tượng<input value={targetIdFilter} onChange={e => { setTargetIdFilter(e.target.value); setPage(0) }} /></label>
            <label className="form-field">Mã người thực hiện<input value={actorIdFilter} onChange={e => { setActorIdFilter(e.target.value); setPage(0) }} /></label>
            <label className="form-field">Từ thời điểm (giờ máy)<input type="datetime-local" value={fromFilter} onChange={e => { setFromFilter(e.target.value); setPage(0) }} /></label>
            <label className="form-field">Đến thời điểm (giờ máy)<input type="datetime-local" value={toFilter} onChange={e => { setToFilter(e.target.value); setPage(0) }} /></label>
          </div>
        </details>
        <button type="button" className="button-secondary" onClick={() => {
          setActionFilter(''); setTargetTypeFilter(''); setTargetIdFilter('')
          setActorIdFilter(''); setFromFilter(''); setToFilter(''); setPage(0)
        }}>Đặt lại</button>
        <button type="submit" className="button-secondary">Lọc kết quả</button>
      </form>

      {loading && <p>Đang tải nhật ký kiểm toán...</p>}
      {error && <QueryErrorPanel title="Không tải được dữ liệu" error={query.error} onRetry={() => void query.refetch()} />}

      {!loading && !error && logs.length === 0 && (
        <p>Không có bản ghi nhật ký kiểm toán nào khớp với bộ lọc.</p>
      )}

      {!loading && !error && logs.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '2px solid #e5e7eb' }}>
              <th style={{ padding: '0.75rem' }}>Thời gian</th>
              <th style={{ padding: '0.75rem' }}>Người thực hiện</th>
              <th style={{ padding: '0.75rem' }}>Vai trò</th>
              <th style={{ padding: '0.75rem' }}>Hành động</th>
              <th style={{ padding: '0.75rem' }}>Đối tượng</th>
              <th style={{ padding: '0.75rem' }}>Thông tin truy vết</th>
              <th style={{ padding: '0.75rem' }}>Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '0.75rem', fontSize: '0.85rem' }}>
                  {new Date(log.occurredAt).toLocaleString()}
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <strong>{(log.actorUserName ?? log.actorName) ?? 'Chưa xác định người thực hiện'}</strong>
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <span
                    style={{
                      padding: '0.2rem 0.5rem',
                      borderRadius: '4px',
                      fontSize: '0.75rem',
                      fontWeight: 'bold',
                      backgroundColor: log.actorRole === 'ADMIN' ? '#fee2e2' : '#f3f4f6',
                      color: log.actorRole === 'ADMIN' ? '#991b1b' : '#374151',
                    }}
                  >
                    {enumLabel(log.actorRole)}
                  </span>
                </td>
                <td style={{ padding: '0.75rem', fontWeight: '500' }}>{actionLabel(log.action)}</td>
                <td style={{ padding: '0.75rem', fontSize: '0.85rem' }}>
                  <div>{enumLabel(log.targetType)}</div>
                  <div style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem', fontFamily: 'monospace' }}>
                    <TechnicalDetails items={[{label:'Mã đối tượng',value:log.targetId},{label:'Mã hành động',value:log.action},{label:'Mã người thực hiện',value:log.actorUserId},{label:'Địa chỉ IP',value:log.ipAddress}]} />
                  </div>
                </td>
                <td style={{ padding: '0.75rem', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  Chỉ xem trong thông tin kỹ thuật
                </td>
                <td style={{ padding: '0.75rem' }}>
                  <button
                    className="button-secondary"
                    style={{ fontSize: '0.8rem' }}
                    onClick={() => setSelectedLog(log)}
                  >
                    Xem chi tiết
                  </button>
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

      {/* JSON Inspection Modal */}
      {selectedLog && (
        <ManagedDialog
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết bản ghi kiểm toán"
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
              maxWidth: '750px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <h3>Chi tiết bản ghi kiểm toán</h3>
            <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
              {actionLabel(selectedLog.action)} · {enumLabel(selectedLog.targetType)} · {new Date(selectedLog.occurredAt).toLocaleString()}
            </p>

            <details className="technical-details"><summary>Dữ liệu kỹ thuật kiểm toán</summary>
            <div style={{ marginTop: '1rem' }}>
              <p>Mã liên kết yêu cầu: <code>{selectedLog.requestId ?? 'Chưa có dữ liệu'}</code></p><h4>Dữ liệu trước:</h4>
              <pre
                style={{
                  backgroundColor: '#f3f4f6',
                  padding: '0.75rem',
                  borderRadius: '4px',
                  fontSize: '0.8rem',
                  overflowX: 'auto',
                }}
              >
                {formatJson(selectedLog.beforeDataJson)}
              </pre>
            </div>

            <div style={{ marginTop: '1rem' }}>
              <h4>Dữ liệu sau:</h4>
              <pre
                style={{
                  backgroundColor: '#f3f4f6',
                  padding: '0.75rem',
                  borderRadius: '4px',
                  fontSize: '0.8rem',
                  overflowX: 'auto',
                }}
              >
                {formatJson(selectedLog.afterDataJson)}
              </pre>
            </div>

            <div style={{ marginTop: '1rem' }}>
              <h4>Metadata / Thông tin bổ sung:</h4>
              <pre
                style={{
                  backgroundColor: '#f3f4f6',
                  padding: '0.75rem',
                  borderRadius: '4px',
                  fontSize: '0.8rem',
                  overflowX: 'auto',
                }}
              >
                {formatJson(selectedLog.metadataJson)}
              </pre>
            </div>

            </details>
            <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button className="button-secondary" onClick={() => setSelectedLog(null)}>
                Đóng
              </button>
            </div>
          </div>
        </ManagedDialog>
      )}
    </div>
  )
}
