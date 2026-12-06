import { ConfirmationDialog } from '../../components/ConfirmationDialog.tsx'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { errorDescription } from '../../components/adminErrors.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { enumLabel } from '../../components/adminPresentation.ts'
import { SupportCaseSelect } from '../../components/SupportCaseSelect.tsx'
import { Link } from 'react-router-dom'
import { UserSelect } from '../../components/UserSelect.tsx'
import { useQuery } from '@tanstack/react-query'
import { ManagedDialog } from '../../components/ManagedDialog.tsx'
import { useState } from 'react'
import { privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'

export function PrivilegedAccessPage() {
  const [revokeTarget,setRevokeTarget] = useState<string | null>(null)
  const [revokeReason,setRevokeReason] = useState('')
  const [revokeError,setRevokeError] = useState('')
  const [revoking,setRevoking] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(0)

  // Create request modal state
  const [showModal, setShowModal] = useState(false)
  const [targetUserId, setTargetUserId] = useState('')
  const [purpose, setPurpose] = useState('DATA_CORRECTION')
  const [accessScope, setAccessScope] = useState('{"domains":["MEASUREMENT"]}')
  const [reason, setReason] = useState('')
  const [relatedSupportCaseId, setRelatedSupportCaseId] = useState('')
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [stepUpPassword, setStepUpPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const query = useQuery({ queryKey: ['requests-PrivilegedAccessPage', page, statusFilter], queryFn: () => privilegedAccessApi.getRequests({ status: statusFilter || undefined, page, size: 15 }), retry: false })
  const requests = query.data?.content ?? []
  const loading = query.isPending
  const error = query.error?.message
  const totalPages = query.data?.totalPages ?? 0
  const loadData = () => query.refetch()

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetUserId.trim()) { setModalError('Vui lòng tìm và chọn người dùng.'); return }
    setSubmitting(true)
    setModalError(null)
    try {
      await privilegedAccessApi.requestAccess({
        targetUserId: targetUserId.trim(),
        purpose: purpose.trim(),
        accessScope: accessScope.trim(),
        reason: reason.trim(),
        relatedSupportCaseId: relatedSupportCaseId.trim() || undefined,
        durationMinutes: Number(durationMinutes) || 60,
        stepUpPassword: stepUpPassword.trim() || undefined,
      })
      setShowModal(false)
      setTargetUserId('')
      setReason('')
      setStepUpPassword('')
      void loadData()
    } catch (err) {
      setModalError(errorDescription(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = (id: string) => { setRevokeTarget(id); setRevokeReason(''); setRevokeError('') }
  const confirmRevoke = async () => {
    if (!revokeTarget || !revokeReason.trim() || revoking) return
    setRevoking(true);setRevokeError('')
    try { await privilegedAccessApi.revokeAccess(revokeTarget,{reason:revokeReason.trim()});setRevokeTarget(null);await loadData() }
    catch(error) { setRevokeError(errorDescription(error)) }
    finally { setRevoking(false) }
  }

  return (
    <div className="privileged-access-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1>Truy cập đặc quyền</h1>
          <p style={{ color: 'var(--color-text-muted)' }}>
            Giám sát, yêu cầu và thu hồi các phiên truy cập dữ liệu nhạy cảm của người dùng có kiểm soát và giới hạn thời gian.
          </p>
        </div>
        <button className="button-primary" onClick={() => setShowModal(true)}>
          + Yêu cầu quyền truy cập
        </button>
      </div>

      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(0)
          }}
          aria-label="Lọc theo trạng thái"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="EXPIRED">Đã hết hạn</option>
          <option value="REVOKED">Đã thu hồi</option>
          <option value="REQUESTED">Đang chờ duyệt</option>
        </select>
        <button className="button-secondary" onClick={() => void loadData()}>
          Làm mới
        </button>
      </div>

      {loading && <p>Đang tải dữ liệu...</p>}
      {error && <QueryErrorPanel title="Không tải được dữ liệu" error={query.error} onRetry={() => void query.refetch()} />}

      {!loading && !error && requests.length === 0 && (
        <p>Không có yêu cầu truy cập đặc quyền nào.</p>
      )}

      {!loading && !error && requests.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', borderBottom: '2px solid #e5e7eb' }}>
              <th style={{ padding: '0.75rem' }}>Mục đích</th>
              <th style={{ padding: '0.75rem' }}>Admin yêu cầu</th>
              <th style={{ padding: '0.75rem' }}>Đối tượng học viên</th>
              <th style={{ padding: '0.75rem' }}>Phiếu hỗ trợ</th>
              <th style={{ padding: '0.75rem' }}>Trạng thái</th>
              <th style={{ padding: '0.75rem' }}>Hạn dùng</th>
              <th style={{ padding: '0.75rem' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((req) => (
              <tr key={req.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={{ padding: '0.75rem' }}>
                  <strong>{enumLabel(req.purpose)}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>{req.reason}</div><TechnicalDetails items={[{label:'Mã phiên truy cập',value:req.id},{label:'Mã đối tượng',value:req.targetUserId},{label:'Mục đích gốc',value:req.purpose},{label:'Phạm vi JSON',value:req.accessScopeJson}]} />
                </td>
                <td style={{ padding: '0.75rem' }}>{req.requestedByName ?? req.requestedByAdminName ?? 'Chưa có tên người yêu cầu'}</td>
                <td style={{ padding: '0.75rem' }}>{req.targetUserName ?? 'Chưa có tên đối tượng'}</td>
                <td style={{ padding: '0.75rem' }}>{req.relatedSupportCaseId ? <Link to={`/support-cases/${req.relatedSupportCaseId}`}>{req.supportCaseNumber || 'Xem phiếu hỗ trợ'}</Link> : 'Không gắn phiếu hỗ trợ'}</td>
                <td style={{ padding: '0.75rem' }}>
                  <span
                    style={{
                      padding: '0.2rem 0.5rem',
                      borderRadius: '4px',
                      fontSize: '0.75rem',
                      fontWeight: 'bold',
                      backgroundColor: req.currentlyActive ? '#dcfce7' : '#f3f4f6',
                      color: req.currentlyActive ? '#15803d' : '#4b5563',
                    }}
                  >
                    {enumLabel(req.status)} {req.currentlyActive ? '●' : ''}
                  </span>
                </td>
                <td style={{ padding: '0.75rem', fontSize: '0.85rem' }}>
                  {req.expiresAt ? new Date(req.expiresAt).toLocaleString() : '-'}
                </td>
                <td style={{ padding: '0.75rem' }}>
                  {req.currentlyActive && (
                    <button
                      className="button-danger"
                      style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem' }}
                      onClick={() => void handleRevoke(req.id)}
                    >
                      Thu hồi
                    </button>
                  )}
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

      {showModal && (
        <ManagedDialog
          role="dialog"
          aria-modal="true"
          aria-label="Yêu cầu truy cập đặc quyền"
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
            <h3>Yêu cầu quyền truy cập đặc quyền</h3>
            {modalError && <p style={{ color: 'var(--color-danger)' }}>{modalError}</p>}
            <form onSubmit={(e) => void handleCreateRequest(e)}>
              <div style={{ marginBottom: '1rem' }}>
                <UserSelect label="Người dùng cần truy cập" value={targetUserId} onChange={setTargetUserId} disabled={submitting} />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="PrivilegedAccessPage-field-2">Mục đích:</label>
                <select id="PrivilegedAccessPage-field-2"
                  style={{ width: '100%' }}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                >
                  <option value="DATA_CORRECTION">Hiệu chỉnh dữ liệu</option>
                  <option value="SUPPORT">Điều tra hỗ trợ</option>
                  <option value="SECURITY">Kiểm tra bảo mật</option>
                </select>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="PrivilegedAccessPage-field-3">Phạm vi truy cập:</label>
                <select id="PrivilegedAccessPage-field-3" value={accessScope} onChange={e => setAccessScope(e.target.value)}><option value={'{"domains":["MEASUREMENT"]}'}>Số đo học viên</option><option value={'{"domains":["USER_PROFILE"]}'}>Thông tin hồ sơ tài khoản</option></select>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="PrivilegedAccessPage-field-4">Lý do (bắt buộc):</label>
                <textarea id="PrivilegedAccessPage-field-4"
                  required
                  rows={3}
                  style={{ width: '100%' }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nêu rõ lý do cần mở quyền truy cập đặc quyền..."
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <SupportCaseSelect value={relatedSupportCaseId} onChange={setRelatedSupportCaseId} disabled={submitting} />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="PrivilegedAccessPage-field-6">Thời lượng (phút):</label>
                <input id="PrivilegedAccessPage-field-6"
                  type="number"
                  min={5}
                  max={240}
                  style={{ width: '100%' }}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label htmlFor="PrivilegedAccessPage-field-7">Mật khẩu xác thực lại:</label>
                <input id="PrivilegedAccessPage-field-7"
                  type="password"
                  required
                  style={{ width: '100%' }}
                  value={stepUpPassword}
                  onChange={(e) => setStepUpPassword(e.target.value)}
                  placeholder="Nhập mật khẩu admin..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={submitting}
                  onClick={() => setShowModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button-primary" disabled={submitting}>
                  {submitting ? 'Đang kích hoạt...' : 'Kích hoạt phiên'}
                </button>
              </div>
            </form>
          </div>
        </ManagedDialog>
      )}
      <ConfirmationDialog open={!!revokeTarget} title="Thu hồi quyền truy cập?" description="Phiên truy cập đã thu hồi không tiếp tục được dùng. Lịch sử và lý do được giữ lại." confirmLabel="Thu hồi quyền" busy={revoking} destructive confirmDisabled={!revokeReason.trim()} onCancel={()=>setRevokeTarget(null)} onConfirm={()=>void confirmRevoke()}>
        <label>Lý do thu hồi<textarea value={revokeReason} maxLength={1000} onChange={e=>setRevokeReason(e.target.value)} disabled={revoking} /></label>
        {revokeError&&<p role="alert">{revokeError}</p>}
      </ConfirmationDialog>
    </div>
  )
}
