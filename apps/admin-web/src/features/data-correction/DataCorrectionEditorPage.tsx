import { SupportCaseSelect } from '../../components/SupportCaseSelect.tsx'
import { CorrectionGrantSelect } from './CorrectionGrantSelect.tsx'
import { UserSelect } from '../../components/UserSelect.tsx'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AuthContext } from '../auth/authContextValue.ts'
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
  const auth = useContext(AuthContext)
  if (auth && (auth.status !== 'authenticated' || !auth.user?.permissions.includes('DATA_CORRECTION_EXECUTE'))) return <p role="alert">Bạn không có quyền hiệu chỉnh dữ liệu.</p>
  return <CorrectionEditor key={auth?.user?.id ?? 'standalone'} />
}
function CorrectionEditor() {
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
  const [contextNotice, setContextNotice] = useState('')
  const [readbackError, setReadbackError] = useState(false)
  const [committedAfterInvalidation, setCommittedAfterInvalidation] = useState(false)
  const mounted = useRef(true)
  const lock = useRef(false)
  const revision = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const invalidateGrant = useCallback(() => {
    revision.current++
    setGrant(''); setPreview(null); setPassword('')
    setContextNotice('Quyền không còn phù hợp hoặc đã hết hạn/thu hồi. Chọn lại quyền sau khi kiểm tra phiếu, đối tượng và loại dữ liệu.')
  }, [])
  const changeContext = () => {
    revision.current++
    setGrant(''); setPreview(null); setPassword('')
    setContextNotice('Phạm vi đã thay đổi. Cần chọn lại quyền và xem trước mới để tránh dùng xác thực cho dữ liệu cũ.')
  }
  async function refreshHistory() {
    try { await client.invalidateQueries({ queryKey: ['data-corrections'] }); if (mounted.current) setReadbackError(false) }
    catch { if (mounted.current) setReadbackError(true) }
  }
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
    if (lock.current) return
    if (apply && (!preview || !password)) return
    lock.current = true; setBusy(true)
    const requestRevision = revision.current
    setError('')
    try {
      if (apply) {
        const saved = await dataCorrectionApi.executeCorrection({
          ...body(),
          stepUpPassword: password,
          expectedBeforeDataJson: preview!.beforeDataJson ?? undefined,
        })
        if (!mounted.current) return
        if (requestRevision !== revision.current) {
          setCommittedAfterInvalidation(true)
          return
        }
        setResult(saved)
        setPreview(null)
        setPassword('')
        await refreshHistory()
      } else {
        setPreview(null)
        const reviewed = await dataCorrectionApi.previewCorrection(body())
        if (mounted.current && requestRevision === revision.current) setPreview(reviewed)
      }
    } catch (e) {
      if (!mounted.current) return
      setPreview(null)
      setPassword('')
      setError(
        e instanceof ApiError && e.status === 409
          ? 'Nguồn đã thay đổi sau khi xem trước. Hãy tải lại bản xem trước và xác nhận lại.'
          : 'Không thể thực hiện. Kiểm tra dữ liệu, phiếu hỗ trợ, phạm vi và thời hạn đặc quyền, quyền và xác thực.',
      )
    } finally {
      lock.current = false; if (mounted.current) setBusy(false)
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
      {committedAfterInvalidation ? <div className="surface page-stack" role="status">
        <p>Máy chủ đã xác nhận lưu hiệu chỉnh. Phạm vi quyền đã thay đổi trong lúc chờ; dữ liệu xem trước đã được ẩn. Không gửi lại thay đổi.</p>
        <Link to="/data-corrections">Tải lại lịch sử hiệu chỉnh theo quyền hiện tại</Link>
      </div> : result ? (
        <div className="surface page-stack">
          <div role="status" className="banner banner--success">
            Đã áp dụng hiệu chỉnh, lưu lịch sử và ghi audit.
          </div>
          <div className="correction-applied"><CorrectionComparison correction={result} reason={reason} /></div>
          {readbackError && <div role="alert">Chưa làm mới lịch sử. Hiệu chỉnh đã được lưu; chỉ tải lại dữ liệu, không áp dụng lần nữa.<button type="button" onClick={() => void refreshHistory()}>Tải lại lịch sử</button></div>}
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
              revision.current++
              setPreview(null)
              setPassword('')
            }}
          >
            <fieldset disabled={busy} className="page-stack">
            <h2>1. Phạm vi hiệu chỉnh</h2>
            <div className="form-grid">
              <SupportCaseSelect value={caseId} onChange={id => { setCaseId(id); changeContext() }} disabled={busy} />
              <label className="form-field">
                Loại dữ liệu
                <select disabled={busy} value={kind} onChange={(e) => { setKind(e.target.value); setTarget(''); changeContext() }}>
                  <option value="USER_PROFILE">Hồ sơ người dùng</option>
                  <option value="MEASUREMENT">Số đo</option>
                </select>
              </label>
              {kind === 'USER_PROFILE' ? <UserSelect label="Người dùng cần hiệu chỉnh hồ sơ" value={target} onChange={id => { setTarget(id); changeContext() }} disabled={busy} /> : (
              <label className="form-field">
                Mã bản ghi cần sửa
                <input
                  required
                  disabled={busy}
                  value={target}
                  onChange={(e) => { setTarget(e.target.value); changeContext() }}
                />
              </label>
              )}
            </div>
            <p id="grant-order-help" className="policy-note">Chọn phiếu hỗ trợ, loại dữ liệu và đối tượng trước; sau đó chọn quyền phù hợp. Thay các thông tin này sẽ xóa quyền đã chọn, bản xem trước và mật khẩu xác thực.</p>
            {contextNotice && <p role="status">{contextNotice}</p>}
            <CorrectionGrantSelect value={grant} onChange={id => { setGrant(id); setPreview(null); setPassword(''); setContextNotice('') }} onInvalidated={invalidateGrant} targetUserId={kind === 'USER_PROFILE' ? target : undefined} caseId={caseId} targetType={kind} disabled={busy || !caseId || !target.trim()} />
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
            </fieldset>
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
                  disabled={busy}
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
