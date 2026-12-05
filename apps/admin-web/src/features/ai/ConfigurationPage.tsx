import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { aiRunApi } from '../../services/aiRunApi.ts'
import { ConfirmationDialog } from '../../components/ConfirmationDialog.tsx'
import { StatePanel } from '../../components/StatePanel.tsx'
import { ApiError } from '../../services/apiClient.ts'
export function ConfigurationPage() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['admin-ai-feature-f01'],
    queryFn: aiRunApi.getF01FeatureStatus,
    retry: false,
  })
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState(''),
    [password, setPassword] = useState('')
  const [message, setMessage] = useState<{ text: string; tone: string } | null>(
    null,
  )
  const feature = query.data
  const submit = async () => {
    if (!feature || busy || !reason.trim() || !password) return
    setBusy(true)
    setMessage(null)
    try {
      await aiRunApi.toggleF01Feature({
        enabled: !feature.enabled,
        reason: reason.trim(),
        expectedEnabled: feature.enabled,
        expectedUpdatedAt: feature.updatedAt ?? null,
        stepUpPassword: password,
      })
      setOpen(false)
      setPassword('')
      setReason('')
      setMessage({
        tone: 'success',
        text: 'Đã cập nhật cấu hình AI và ghi nhật ký kiểm toán.',
      })
      await client.invalidateQueries({ queryKey: ['admin-ai-feature-f01'] })
    } catch (e) {
      setPassword('')
      setMessage({
        tone: 'danger',
        text:
          e instanceof ApiError && e.status === 409
            ? 'Cấu hình đã thay đổi. Đóng xác nhận, làm mới và kiểm tra lại trước khi gửi.'
            : 'Không thể cập nhật cấu hình. Kiểm tra quyền, xác thực và kết nối rồi thử lại.',
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="page-stack">
      <header className="page-header">
        <p className="page-kicker">BẢO MẬT & CẤU HÌNH</p>
        <h1>Cấu hình AI</h1>
        <p>
          Kiểm soát tính khả dụng của tính năng AI với lý do, xác thực và lịch
          sử thay đổi.
        </p>
      </header>
      {message && (
        <div className={`banner banner--${message.tone}`} role="alert">
          {message.text}
        </div>
      )}
      {query.isPending ? (
        <StatePanel title="Đang tải cấu hình…" />
      ) : query.isError || !feature ? (
        <QueryErrorPanel title="Không thể tải cấu hình" error={query.error} onRetry={()=>void query.refetch()} />
      ) : (
        <div className="surface page-stack">
          <div className="section-header-row">
            <div>
              <h2>Hỏi đáp tri thức thể hình</h2>
              <TechnicalDetails items={[{label:'Mã tính năng',value:feature.featureCode},{label:'Quyền kỹ thuật',value:'SYSTEM_CONFIG_MANAGE'},{label:'Mã người cập nhật',value:feature.updatedBy}]} />
            </div>
            <span
              className={`status-badge status-badge--${feature.enabled ? 'active' : 'archived'}`}
            >
              {feature.enabled ? 'Đang bật' : 'Đã tắt'}
            </span>
          </div>
          <p>
            Khi tắt, yêu cầu tri thức mới và kết quả đang xử lý bị chặn giao.
            Các chức năng tập luyện và ghi nhật ký thủ công vẫn tiếp tục hoạt
            động.
          </p>
          <dl className="detail-grid">
            <div>
              <dt>Cập nhật lần cuối</dt>
              <dd>
                {feature.updatedAt
                  ? new Date(feature.updatedAt).toLocaleString('vi-VN')
                  : 'Chưa có bản ghi thay đổi'}
              </dd>
            </div>
            <div>
              <dt>Phạm vi</dt>
              <dd>Hỏi đáp tri thức F01</dd>
            </div>
            <div>
              <dt>Quyền yêu cầu</dt>
              <dd>Quản lý cấu hình hệ thống</dd>
            </div>
          </dl>
          <div className="inline-actions">
            <button
              className="button-secondary"
              onClick={() => void query.refetch()}
            >
              Làm mới
            </button>
            <button
              className={feature.enabled ? 'button-danger' : ''}
              onClick={() => {
                setOpen(true)
                setReason('')
                setPassword('')
                setMessage(null)
              }}
            >
              {feature.enabled ? 'Tắt tính năng F01' : 'Bật tính năng F01'}
            </button>
          </div>
        </div>
      )}
      <ConfirmationDialog
        open={open}
        title="Xác nhận thay đổi cấu hình"
        description="Thay đổi có hiệu lực ngay. Hệ thống kiểm tra phiên bản, quyền, xác thực và ghi audit trước khi hoàn tất."
        confirmLabel="Xác nhận thay đổi"
        cancelLabel="Hủy"
        confirmDisabled={!reason.trim() || !password}
        busy={busy}
        destructive={feature?.enabled}
        onConfirm={() => void submit()}
        onCancel={() => {
          setOpen(false)
          setPassword('')
        }}
      >
        <label className="form-field">
          Lý do thay đổi
          <textarea
            maxLength={1000}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label className="form-field">
          Mật khẩu xác thực
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {message?.tone === 'danger' && (
          <p role="alert" className="form-error">
            {message.text}
          </p>
        )}
      </ConfirmationDialog>
    </section>
  )
}
