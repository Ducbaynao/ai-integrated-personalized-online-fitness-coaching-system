import { SupportCaseSelect } from '../../components/SupportCaseSelect.tsx'
import { CorrectionGrantSelect } from './CorrectionGrantSelect.tsx'
import { UserSelect } from '../../components/UserSelect.tsx'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { dataCorrectionApi } from '../../services/supportModerationAuditApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import { CorrectionComparison } from './CorrectionComparison.tsx'
import type {
  DataCorrection,
  ExecuteDataCorrectionRequest,
} from '../../types/supportModerationAudit.ts'
export function DataCorrectionEditorPage() {
  const [params] = useSearchParams(),
    client = useQueryClient()
  const [caseId, setCaseId] = useState(params.get('supportCaseId') ?? ''),
    [grant, setGrant] = useState(''),
    [target, setTarget] = useState(''),
    [kind, setKind] = useState('USER_PROFILE'),
    [reason, setReason] = useState(''),
    [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [clearPhone, setClearPhone] = useState(false),
    [value, setValue] = useState(''),
    [unit, setUnit] = useState('KG'),
    [password, setPassword] = useState('')
  const [preview, setPreview] = useState<DataCorrection | null>(null),
    [result, setResult] = useState<DataCorrection | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const body = (): ExecuteDataCorrectionRequest => ({
    supportCaseId: caseId.trim(),
    privilegedAccessRequestId: grant.trim(),
    targetId: target.trim(),
    targetType: kind,
    reason: reason.trim(),
    proposedData:
      kind === 'MEASUREMENT'
        ? { value: Number(value), unit: unit.trim() }
        : {
            displayName: name.trim(),
            ...(clearPhone ? { phoneNumber: '' } : phone.trim() ? { phoneNumber: phone.trim() } : {}),
          },
  })
  const run = async (apply: boolean) => {
    if (busy) return
    if (apply && (!preview || !password)) return
    setBusy(true)
    setError('')
    try {
      if (apply) {
        const saved = await dataCorrectionApi.executeCorrection({
          ...body(),
          stepUpPassword: password,
          expectedBeforeDataJson: preview!.beforeDataJson ?? undefined,
        })
        setResult(saved)
        setPreview(null)
        setPassword('')
        await client.invalidateQueries({ queryKey: ['data-corrections'] })
      } else {
        setPreview(null)
        setPreview(await dataCorrectionApi.previewCorrection(body()))
      }
    } catch (e) {
      setPreview(null)
      setPassword('')
      setError(
        e instanceof ApiError && e.status === 409
          ? 'Nguồn đã thay đổi sau khi xem trước. Hãy tải lại bản xem trước và xác nhận lại.'
          : 'Không thể thực hiện. Kiểm tra dữ liệu, phiếu hỗ trợ, phạm vi và thời hạn đặc quyền, quyền và xác thực.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="page-stack">
      <Link className="back-link" to="/data-corrections">
        Lịch sử hiệu chỉnh
      </Link>
      <header className="page-header">
        <h1>Tạo hiệu chỉnh dữ liệu</h1>
        <p>
          Xác định hồ sơ hỗ trợ và phạm vi, xem trước dữ liệu rồi xác nhận thay
          đổi.
        </p>
      </header>
      {error && (
        <div role="alert" className="banner banner--danger">
          {error}
        </div>
      )}
      {result ? (
        <div className="surface page-stack">
          <div role="status" className="banner banner--success">
            Đã áp dụng hiệu chỉnh, lưu lịch sử và ghi audit.
          </div>
          <CorrectionComparison correction={result} reason={reason} />
          <Link to={`/support-cases/${result.supportCaseId}`}>
            Trở lại phiếu hỗ trợ
          </Link>
        </div>
      ) : (
        <>
          <form
            className="surface page-stack"
            onSubmit={(e) => {
              e.preventDefault()
              void run(false)
            }}
            onChange={() => {
              setPreview(null)
              setPassword('')
            }}
          >
            <h2>1. Phạm vi hiệu chỉnh</h2>
            <div className="form-grid">
              <SupportCaseSelect value={caseId} onChange={id => { setCaseId(id); setGrant(''); setPreview(null); setPassword('') }} disabled={busy} />
              <CorrectionGrantSelect value={grant} onChange={id => { setGrant(id); setPreview(null); setPassword('') }} targetUserId={kind === 'USER_PROFILE' ? target : undefined} caseId={caseId} targetType={kind} disabled={busy} />
              <label className="form-field">
                Loại dữ liệu
                <select value={kind} onChange={(e) => { setKind(e.target.value); setTarget(''); setGrant('') }}>
                  <option value="USER_PROFILE">Hồ sơ người dùng</option>
                  <option value="MEASUREMENT">Số đo</option>
                </select>
              </label>
              {kind === 'USER_PROFILE' ? <UserSelect label="Người dùng cần hiệu chỉnh hồ sơ" value={target} onChange={id => { setTarget(id); setGrant(''); setPreview(null); setPassword('') }} disabled={busy} /> : (
              <label className="form-field">
                Mã bản ghi cần sửa
                <input
                  required
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
              )}
            </div>
            <p className="muted small">
              Cần quyền có mục đích DATA_CORRECTION, còn hiệu lực và đúng đối
              tượng.{' '}
              <Link to="/privileged-access">Quản lý truy cập đặc quyền</Link>
            </p>
            <h2>2. Dữ liệu đề xuất</h2>
            <div className="form-grid">
              {kind === 'USER_PROFILE' ? (
                <>
                  <label className="form-field">
                    Tên hiển thị mới
                    <input
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    Số điện thoại mới (tùy chọn)
                    <input
                      value={phone}
                      disabled={clearPhone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </label>
                  <label className="checkbox-field"><input type="checkbox" checked={clearPhone} onChange={e => setClearPhone(e.target.checked)} />Xóa số điện thoại hiện có</label>
                  <p className="muted">Để trống số điện thoại mới sẽ giữ nguyên. Chọn Xóa để yêu cầu gỡ giá trị.</p>
                </>
              ) : (
                <>
                  <label className="form-field">
                    Giá trị mới
                    <input
                      type="number"
                      step="any"
                      min="0.001"
                      required
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    Đơn vị
                    <input
                      required
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
            <label className="form-field">
              Lý do và căn cứ
              <textarea
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="inline-actions">
              <button type="submit" disabled={busy || !target.trim() || !caseId || !grant}>
                {busy ? 'Đang kiểm tra…' : 'Kiểm tra và xem trước'}
              </button>
            </div>
          </form>
          {preview && (
            <div className="surface page-stack">
              <h2>3. Kiểm tra trước / sau</h2>
              <CorrectionComparison correction={preview} reason={reason} />
              <p className="policy-note">
                Bản xem trước đã qua kiểm tra. Hệ thống sẽ kiểm lại nguồn,
                quyền, phạm vi và thời hạn khi áp dụng. Lịch sử dữ liệu được giữ
                lại.
              </p>
              <label className="form-field">
                Mật khẩu xác thực
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <div className="inline-actions">
                <button
                  className="button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setPreview(null)
                    setPassword('')
                  }}
                >
                  Tiếp tục chỉnh sửa
                </button>
                <button
                  disabled={busy || !password}
                  onClick={() => void run(true)}
                >
                  {busy ? 'Đang áp dụng…' : 'Xác nhận áp dụng'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
