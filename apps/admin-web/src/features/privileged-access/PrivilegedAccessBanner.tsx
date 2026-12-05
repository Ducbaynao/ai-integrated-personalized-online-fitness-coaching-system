import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { enumLabel } from '../../components/adminPresentation.ts'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router-dom'
import { privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'
export function PrivilegedAccessBanner() {
  const location = useLocation()
  const query = useQuery({
    queryKey: ['active-privileged-access'],
    queryFn: () => privilegedAccessApi.getActive(),
    refetchInterval: 15000,
    retry: false,
  })
  const { refetch } = query
  useEffect(() => {
    void refetch()
  }, [location.pathname, refetch])
  const [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const access = query.data
  if (!access?.currentlyActive)
    return query.isError ? (
      <div className="banner banner--danger" role="alert">
        Không thể kiểm tra phiên đặc quyền. Không mở dữ liệu riêng tư cho tới
        khi kiểm tra lại.{' '}
        <button
          className="button-secondary"
          onClick={() => void query.refetch()}
        >
          Kiểm tra lại
        </button>
      </div>
    ) : null
  const revoke = async () => {
    if (!reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await privilegedAccessApi.revokeAccess(access.id, {
        reason: reason.trim(),
      })
      setReason('')
      await query.refetch()
    } catch {
      setError('Không thể thu hồi phiên. Kiểm tra lại kết nối và thử lại.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      role="alert"
      className="banner banner--neutral privileged-access-banner"
    >
      <div className="section-header-row">
        <div>
          <strong>Phiên truy cập đặc quyền</strong>
          <p>
            Mục đích: {enumLabel(access.purpose)} · Đối tượng:{' '}
            {access.targetUserName ?? 'Chưa có tên đối tượng'}
          </p>
          <p className="small">
            Hết hạn:{' '}
            {access.expiresAt
              ? new Date(access.expiresAt).toLocaleString('vi-VN')
              : 'Chưa xác định'}
          </p>
        </div>
        <TechnicalDetails items={[{label:'Mã đối tượng',value:access.targetUserId},{label:'Phạm vi được cấp',value:access.accessScopeJson},{label:'Mã mục đích',value:access.purpose}]} />
        <Link to="/privileged-access">Chi tiết quyền truy cập</Link>
      </div>
      <form
        className="inline-actions"
        onSubmit={(e) => {
          e.preventDefault()
          void revoke()
        }}
      >
        <label className="form-field">
          Lý do thu hồi
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button className="button-danger" disabled={busy || !reason.trim()}>
          {busy ? 'Đang thu hồi…' : 'Thu hồi phiên'}
        </button>
      </form>
      {(error || query.isError) && (
        <p className="form-error">
          {error ||
            'Chưa kiểm tra lại được phiên; kiểm tra quyền trước khi truy cập.'}
        </p>
      )}
    </div>
  )
}
