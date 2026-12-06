import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supportApi } from '../services/supportModerationAuditApi.ts'
import { QueryErrorPanel } from './QueryErrorPanel.tsx'
import { useDebouncedValue } from '../features/exercise/useDebouncedValue.ts'
export function SupportCaseSelect({ value, onChange, disabled = false, includeClosed = false }: { value: string; onChange: (id: string) => void; disabled?: boolean; includeClosed?: boolean }) {
  const [search, setSearch] = useState(''), [page, setPage] = useState(0)
  const debounced = useDebouncedValue(search, 300)
  const selected = useQuery({ queryKey: ['support-case-selection', value], queryFn: () => supportApi.getSupportCaseDetail(value), enabled: !!value, retry: false })
  const list = useQuery({ queryKey: ['support-case-options', debounced, page], queryFn: () => supportApi.getSupportCases({ search: debounced || undefined, page, size: 10 }), enabled: !value, retry: false })
  return <fieldset disabled={disabled}><legend>Phiếu hỗ trợ</legend>{value ? <>
    {selected.isPending ? <p role="status">Đang tải phiếu đã chọn…</p> : selected.isError ? <QueryErrorPanel title="Không tải được phiếu đã chọn" error={selected.error} onRetry={() => void selected.refetch()} /> : <p>{selected.data?.summary.caseNumber} · {selected.data?.summary.subject} · {selected.data?.summary.requesterName || 'Chưa có tên người yêu cầu'}</p>}
    <button type="button" className="button-secondary" onClick={() => onChange('')}>Chọn phiếu khác</button>
  </> : <><label>Tìm phiếu theo tiêu đề hoặc mã nghiệp vụ<input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(0) }} /></label>
    {list.isPending || search !== debounced ? <p role="status">Đang tìm phiếu…</p> : list.isError ? <QueryErrorPanel title="Không tìm được phiếu hỗ trợ" error={list.error} onRetry={() => void list.refetch()} /> : <>
      <ul className="selection-results">{list.data?.content.filter(c => includeClosed || c.status !== 'CLOSED').map(c => <li key={c.id}><strong>{c.caseNumber} · {c.subject}</strong><p>{c.requesterName || 'Chưa có tên người yêu cầu'}</p><button type="button" className="button-secondary" onClick={() => onChange(c.id)}>Chọn {c.caseNumber}</button></li>)}</ul>
      {!list.data?.content.some(c => includeClosed || c.status !== 'CLOSED') && <p>Không có phiếu phù hợp trong trang này.</p>}
      <div className="inline-actions"><button type="button" className="button-secondary" disabled={!page} onClick={() => setPage(page - 1)}>Trang phiếu trước</button><span>Trang {page + 1} / {Math.max(1, list.data?.totalPages ?? 0)}</span><button type="button" className="button-secondary" disabled={page + 1 >= (list.data?.totalPages ?? 0)} onClick={() => setPage(page + 1)}>Trang phiếu sau</button></div>
    </>}
  </>}</fieldset>
}
