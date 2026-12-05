import { useEffect, useId, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { userAdminApi } from '../services/userAdminApi.ts'
import { enumLabel } from './adminPresentation.ts'
import { QueryErrorPanel } from './QueryErrorPanel.tsx'

// Uses the existing authorized, paginated directory. Only an explicit selection emits an ID.
export function UserSelect({ label, value, onChange, role, disabled = false }: {
  label: string; value: string; onChange: (id: string) => void; role?: string; disabled?: boolean
}) {
  const id = useId()
  const client = useQueryClient()
  const selectedRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const previousValue = useRef(value)
  useEffect(() => {
    if (previousValue.current !== value) {
      ;(value ? selectedRef.current : searchRef.current)?.focus()
      previousValue.current = value
    }
  }, [value])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [selection, setSelection] = useState<{ id: string; name: string } | null>(null)
  const searchSettled = search.trim() === query
  const selectedUser = useQuery({
    queryKey: ['admin-user-selection', value],
    queryFn: async () => {
      const user = await userAdminApi.getUserDetail(value)
      return { id: user.id, name: user.displayName || user.email || 'Chưa có tên hiển thị' }
    },
    // One authorized lookup for an existing selection, never one lookup per result row.
    enabled: Boolean(value) && selection?.id !== value && !disabled,
    retry: false,
  })
  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(0) }, 300); return () => clearTimeout(timer) }, [search])
  const result = useQuery({ queryKey: ['admin-user-select', query, role, page], queryFn: () => userAdminApi.getUsers({ search: query, role, status: role === 'ADMIN' ? 'ACTIVE' : undefined, page, size: 10 }), enabled: query.length >= 2 && !disabled && !value, retry: false })
  return <fieldset className="user-select" disabled={disabled}>
    <legend>{label}</legend>
    {value ? <>
      {selectedUser.isError && selection?.id !== value ? <QueryErrorPanel title="Không thể xác minh người đã chọn" error={selectedUser.error} onRetry={() => void selectedUser.refetch()} /> : <p>{selection?.id === value ? selection.name : selectedUser.data?.name ?? 'Đang tải danh tính người đã chọn…'}</p>}
      <button type="button" className="button-secondary" ref={selectedRef} onClick={() => { onChange(''); setSelection(null) }}>Chọn lại</button>
    </> : <>
      <label htmlFor={id}>Tìm theo tên, email hoặc số điện thoại</label>
      <input ref={searchRef} id={id} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Nhập ít nhất 2 ký tự…" autoComplete="off" />
      {search.trim().length >= 2 && (!searchSettled || result.isLoading) && <p role="status">Đang tìm người dùng…</p>}
      {searchSettled && query.length >= 2 && result.isError && <QueryErrorPanel title="Không thể tìm người dùng" error={result.error} onRetry={() => void result.refetch()} />}
      {searchSettled && query.length >= 2 && result.data && !result.isError && <>
        <p role="status">{result.data.totalElements === 0 ? 'Không tìm thấy người dùng phù hợp.' : `${result.data.totalElements} tài khoản phù hợp`}</p>
        <ul className="user-select__results">{result.data.content.map(user => <li key={user.id}><button type="button" className="button-secondary" aria-label={'Chọn ' + (user.displayName || 'tài khoản') + ' • ' + user.email} onClick={() => { const identity = { id: user.id, name: user.displayName || user.email }; setSelection(identity); client.setQueryData(['admin-user-selection', user.id], identity); onChange(user.id) }}><strong>{user.displayName || 'Chưa có tên hiển thị'}</strong><span>{user.email} · {enumLabel(user.status)}</span></button></li>)}</ul>
        {result.data.totalPages > 1 && <div className="inline-actions"><button type="button" className="button-secondary" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Trang trước</button><span>Trang {page + 1} / {result.data.totalPages}</span><button type="button" className="button-secondary" disabled={page + 1 >= result.data.totalPages} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>}
      </>}
    </>}
  </fieldset>
}
