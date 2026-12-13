import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { privilegedAccessApi } from '../../services/supportModerationAuditApi.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { formatAdminDate } from '../../components/adminPresentation.ts'
// This only narrows the choices. The server revalidates the grant on every command.
function matchesTargetType(scopeJson: string | null, targetType: string): boolean {
 if (!scopeJson?.trim()) return true
 try {
  const scope: unknown = JSON.parse(scopeJson)
  if (scope === null) return true
  if (typeof scope !== 'object' || Array.isArray(scope)) return false
  const matches = (value: unknown) => typeof value === 'string' && ['*', 'ALL', targetType.toUpperCase()].includes(value.trim().toUpperCase())
  return Object.entries(scope).every(([key, value]) => {
   if (key === 'targetType') return matches(value)
   if (key === 'domains' || key === 'targetTypes') return Array.isArray(value) && value.every(item => typeof item === 'string') && value.some(matches)
   return false
  })
 } catch { return false }
}
export function CorrectionGrantSelect({ value, onChange, targetUserId, caseId, targetType, disabled = false, onInvalidated }: { value: string; onChange: (id: string) => void; targetUserId?: string; caseId: string; targetType: string; disabled?: boolean; onInvalidated?: () => void }) {
 const [now, setNow] = useState(Date.now)
 const query = useQuery({ queryKey: ['my-active-correction-grants'], queryFn: privilegedAccessApi.getActiveCorrectionRequests, retry: false, refetchInterval: 15000, refetchOnWindowFocus: 'always' })
 useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(timer) }, [])
 const grants = query.isError ? [] : query.data?.filter(g => g.currentlyActive && !!g.expiresAt && Date.parse(g.expiresAt) > now && g.purpose === 'DATA_CORRECTION' && matchesTargetType(g.accessScopeJson, targetType) && (!caseId || !g.relatedSupportCaseId || g.relatedSupportCaseId === caseId) && (!targetUserId || g.targetUserId === targetUserId)) ?? []
 const selectedIsInvalid = !!value && !query.isPending && !grants.some(g => g.id === value)
 useEffect(() => { if (selectedIsInvalid) onInvalidated?.() }, [selectedIsInvalid, onInvalidated])
 return <div className="page-stack"><label>Quyền hiệu chỉnh đang hiệu lực<select value={grants.some(g=>g.id===value) ? value : ''} disabled={disabled || query.isPending || query.isError} required onChange={e=>onChange(e.target.value)}><option value="">Chọn quyền của bạn</option>{grants.map(g=><option key={g.id} value={g.id}>{g.targetUserName || 'Chưa có tên đối tượng'} · {g.supportCaseNumber || (g.relatedSupportCaseId ? 'Đã gắn phiếu hỗ trợ' : 'Không gắn phiếu riêng')} · Hết hạn {formatAdminDate(g.expiresAt)}</option>)}</select></label>
 {query.isPending ? <p role="status">Đang tải quyền hiệu chỉnh…</p> : query.isError ? <QueryErrorPanel title="Không tải được quyền hiệu chỉnh" error={query.error} onRetry={()=>void query.refetch()} /> : !grants.length ? <p>Chưa có quyền hiệu chỉnh còn hiệu lực phù hợp. Tạo quyền theo đúng đối tượng và phiếu hỗ trợ trước.</p> : <p className="muted">Chỉ liệt kê quyền của bạn; máy chủ kiểm lại phạm vi và hạn sử dụng khi xem trước và áp dụng.</p>}</div>
}
