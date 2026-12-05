import { useQuery } from '@tanstack/react-query'
import { privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { formatAdminDate } from '../../components/adminPresentation.ts'
export function CorrectionGrantSelect({ value, onChange, targetUserId, caseId, disabled = false }: { value: string; onChange: (id: string) => void; targetUserId?: string; caseId: string; disabled?: boolean }) {
 const query = useQuery({ queryKey: ['my-active-correction-grants'], queryFn: privilegedAccessApi.getActiveCorrectionRequests, retry: false })
 const grants = query.data?.filter(g => g.currentlyActive && g.purpose === 'DATA_CORRECTION' && (!caseId || !g.relatedSupportCaseId || g.relatedSupportCaseId === caseId) && (!targetUserId || g.targetUserId === targetUserId)) ?? []
 return <div className="page-stack"><label>Quyền hiệu chỉnh đang hiệu lực<select value={grants.some(g=>g.id===value) ? value : ''} disabled={disabled || query.isPending || query.isError} required onChange={e=>onChange(e.target.value)}><option value="">Chọn quyền của bạn</option>{grants.map(g=><option key={g.id} value={g.id}>{g.targetUserName || 'Chưa có tên đối tượng'} · {g.supportCaseNumber || (g.relatedSupportCaseId ? 'Đã gắn phiếu hỗ trợ' : 'Không gắn phiếu riêng')} · Hết hạn {formatAdminDate(g.expiresAt)}</option>)}</select></label>
 {query.isPending ? <p role="status">Đang tải quyền hiệu chỉnh…</p> : query.isError ? <QueryErrorPanel title="Không tải được quyền hiệu chỉnh" error={query.error} onRetry={()=>void query.refetch()} /> : !grants.length ? <p>Chưa có quyền hiệu chỉnh còn hiệu lực phù hợp. Tạo quyền theo đúng đối tượng và phiếu hỗ trợ trước.</p> : <p className="muted">Chỉ liệt kê quyền của bạn; máy chủ kiểm lại phạm vi và hạn sử dụng khi xem trước và áp dụng.</p>}</div>
}
