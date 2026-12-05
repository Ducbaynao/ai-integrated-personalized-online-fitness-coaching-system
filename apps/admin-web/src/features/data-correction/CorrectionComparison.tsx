import { Link } from 'react-router-dom'
import { compareCorrection, correctionIdentity, readCorrectionJson } from './correctionComparison.ts'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { JsonDetail } from '../../components/JsonDetail.tsx'
import { formatAdminDate } from '../../components/adminPresentation.ts'
import type { DataCorrection } from '../../types/supportModerationAudit.ts'
const stateLabels = { changed: 'Đã thay đổi', unchanged: 'Giữ nguyên', cleared: 'Xóa giá trị', unknown: 'Chưa đủ dữ liệu để so sánh' }
function display(value: unknown, key: string): string {
  if (value === undefined) return 'Thiếu dữ liệu trong bản ghi'
  if (value === null) return 'Chưa có giá trị (null)'
  if (value === '') return 'Giá trị trống'
  if (key === 'unitId') return 'Xem mã đơn vị trong thông tin kỹ thuật'
  if (key === 'measuredAt' && typeof value === 'string') return formatAdminDate(value)
  return typeof value === 'object' ? 'Kiểu dữ liệu chưa hỗ trợ trình bày' : String(value)
}
export function CorrectionComparison({ correction, reason }: { correction: DataCorrection; reason?: string }) {
  const rows = compareCorrection(correction.targetType, correction.beforeDataJson, correction.proposedDataJson, correction.appliedDataJson)
  const validation = readCorrectionJson(correction.validationResultJson)
  const validationLabel = validation?.status === 'VALID' ? 'Dữ liệu hợp lệ' : validation?.status === 'PREVIEW_VALID' ? 'Bản xem trước hợp lệ — chưa áp dụng' : 'Chưa có kết quả xác thực được hỗ trợ'
  return <div className="page-stack">
    <header><h3>{correctionIdentity(correction.targetType, correction.beforeDataJson)}</h3>
      <p>{correction.targetType === 'USER_PROFILE' ? 'Hồ sơ người dùng' : correction.targetType === 'MEASUREMENT' ? 'Số đo' : 'Chưa rõ loại dữ liệu'}</p></header>
    <dl className="details-list"><div><dt>Người thực hiện</dt><dd>{correction.appliedByName || correction.requestedByName || 'Chưa có tên người thực hiện'}</dd></div>
      <div><dt>Thời gian</dt><dd>{formatAdminDate(correction.appliedAt ?? correction.createdAt)}</dd></div>
      <div><dt>Phiếu hỗ trợ</dt><dd><Link to={`/support-cases/${correction.supportCaseId}`}>{correction.caseNumber || 'Mở phiếu hỗ trợ'}</Link></dd></div>
      <div><dt>Lý do</dt><dd>{reason || correction.reason || 'Lý do chưa được liên kết trong dữ liệu lịch sử; xem phiếu hỗ trợ.'}</dd></div></dl>
    <div className="table-scroll" role="region" tabIndex={0} aria-label="So sánh dữ liệu trước và sau"><table className="correction-comparison"><caption>Chỉ so sánh các trường thuộc loại dữ liệu được hiệu chỉnh</caption>
      <thead><tr><th>Thông tin</th><th>Trước thay đổi</th><th>Sau thay đổi</th><th>Kết quả</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.key} className={row.state === 'changed' || row.state === 'cleared' ? 'correction-row--changed' : undefined}><th scope="row">{row.label}</th><td>{display(row.before,row.key)}</td><td>{display(row.after,row.key)}</td><td>{stateLabels[row.state]}</td></tr>)}</tbody></table></div>
    {!rows.length && <p>Chưa hỗ trợ so sánh loại dữ liệu này. Không kết luận rằng dữ liệu giữ nguyên.</p>}
    <p role="status">{validationLabel}{typeof validation?.validatedAt === 'string' ? ` · ${formatAdminDate(validation.validatedAt)}` : ''}</p>
    <p className="muted">Trường vắng trong đề xuất được giữ nguyên theo hợp đồng API. Hồ sơ, số đo và lịch sử kiểm toán được bảo toàn.</p>
    <TechnicalDetails items={[{label:'Mã hiệu chỉnh',value:correction.id},{label:'Mã đối tượng',value:correction.targetId},{label:'Mã phiếu hỗ trợ',value:correction.supportCaseId}, ...rows.filter(r=>r.key==='unitId').flatMap(r=>[{label:'Mã đơn vị trước',value:r.before == null ? null : String(r.before)},{label:'Mã đơn vị sau',value:r.after == null ? null : String(r.after)}])]} />
    <details className="technical-details"><summary>Dữ liệu JSON kỹ thuật</summary><p className="muted">Dữ liệu lịch sử trong phạm vi quyền hiệu chỉnh, chỉ mở khi cần chẩn đoán.</p><h4>Trước thay đổi</h4><JsonDetail value={correction.beforeDataJson} /><h4>Đề xuất</h4><JsonDetail value={correction.proposedDataJson} /><h4>Sau thay đổi</h4><JsonDetail value={correction.appliedDataJson} /><h4>Kết quả xác thực</h4><JsonDetail value={correction.validationResultJson} /></details>
  </div>
}
