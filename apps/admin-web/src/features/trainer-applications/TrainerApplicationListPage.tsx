import { useReviewTable } from '../../components/useChangeFeedback.ts'
import { useSearchParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { StatePanel } from '../../components/StatePanel.tsx'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'
import { enumLabel, statusBadgeClass, formatAdminDate } from '../../components/adminPresentation.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'

const PAGE_SIZE = 15

export function TrainerApplicationListPage() {
  const [urlParams, setParams] = useSearchParams()
  const statusFilter = urlParams.get('status') || 'ALL'
  const page = Math.max(0, Number.parseInt(urlParams.get('page') || '0', 10) || 0)
  const search = urlParams.get('q')?.trim() || ''
  const [searchInput, setSearchInput] = useState(search)

  function apply(q: string, status = statusFilter, offset = 0) {
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    if (status !== 'ALL') params.set('status', status)
    if (offset) params.set('page', String(offset))
    setParams(params, { replace: true })
  }

  useEffect(() => {
    if (searchInput.trim() === search) return
    const timer = window.setTimeout(() => apply(searchInput), 400)
    return () => window.clearTimeout(timer)
  }, [searchInput, search, statusFilter])

  function clearFilters() {
    setSearchInput('')
    apply('', 'ALL')
  }

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['admin-trainer-applications', page, statusFilter, search],
    queryFn: ({ signal }) =>
      trainerApplicationApi.getApplications({
        page,
        size: PAGE_SIZE,
        status: statusFilter || 'ALL',
        ...(search ? { q: search } : {}),
      }, signal),
    retry: false,
  })

  const table = useReviewTable(JSON.stringify([page, statusFilter, search]), isError ? undefined : data?.items)
  return (
    <div ref={table} className="page-container">
      <div className="page-header">
        <div>
          <h1 tabIndex={-1} className="page-title">Hồ sơ xác minh Huấn luyện viên</h1>
          <p className="page-subtitle">
            Hồ sơ mới nộp hiển thị trước.
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <form className="toolbar" aria-label="Bộ lọc hồ sơ HLV" onSubmit={e => { e.preventDefault(); apply(searchInput) }}>
        <label className="form-field toolbar-group">Tên hoặc email người nộp
          <input type="search" maxLength={200} value={searchInput} onChange={e => {
            const value = e.target.value
            if (!value.trim()) clearFilters()
            else setSearchInput(value)
          }} placeholder="Nhập tên hoặc email" />
        </label>
        <div className="toolbar-group">
          <label htmlFor="status-filter" className="field-label">
            Trạng thái:
          </label>
          <select
            id="status-filter"
            aria-label="Lọc theo trạng thái"
            value={statusFilter}
            onChange={e => apply(searchInput, e.target.value)}
            className="select-input"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="PENDING">Chờ xét duyệt</option>
            <option value="VERIFIED">Đã phê duyệt</option>
            <option value="REJECTED">Đã từ chối</option>
            <option value="SUSPENDED">Tạm đình chỉ</option>
          </select>
        </div>
        <button type="submit">Tìm kiếm</button>
        <button type="button" className="button-secondary" onClick={clearFilters}>Đặt lại bộ lọc</button>
        <button type="button" className="button-secondary" disabled={isFetching} onClick={() => {
          if (page) apply(searchInput)
          else void refetch()
        }}>{isFetching ? 'Đang tải…' : 'Làm mới'}</button>
      </form>

      {/* Content States */}
      {isLoading ? (
        <StatePanel title="Đang tải danh sách hồ sơ…" />
      ) : isError ? (
        <QueryErrorPanel title="Không thể tải danh sách hồ sơ" error={error} onRetry={() => void refetch()} />
      ) : !data || data.items.length === 0 ? (
        <StatePanel
          title="Không tìm thấy hồ sơ nào"
          description={
            statusFilter !== 'ALL' || search
              ? 'Không có hồ sơ nào phù hợp với bộ lọc hiện tại.'
              : 'Hiện chưa có hồ sơ đăng ký xác minh nào.'
          }
        />
      ) : (
        <>
          <div className="table-responsive">
            <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" aria-label="Danh sách hồ sơ HLV">
              <thead>
                <tr>
                  <th scope="col">Người nộp hồ sơ</th>
                  <th scope="col">Tham chiếu</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Ngày nộp</th>
                  <th scope="col">Ngày xét duyệt</th>
                  <th scope="col">Lý do từ chối</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((app) => (
                  <tr key={app.id}>
                    <td>
                      <strong>{app.fullName ?? app.trainerName ?? 'Chưa có tên người nộp'}</strong>
                      {app.fullName && app.trainerName && app.fullName !== app.trainerName &&
                        <div>Tài khoản · {app.trainerName}</div>}
                    </td>
                    <td>
                      <Link to={`/users/${app.trainerId}`}>Xem tài khoản HLV</Link>
                    </td>
                    <td>
                      <span className={`badge ${statusBadgeClass(app.status)}`}>
                        {enumLabel(app.status)}
                      </span>
                    </td>
                    <td>{app.submittedAt ? formatAdminDate(app.submittedAt) : 'Chưa ghi nhận'}</td>
                    <td>{app.reviewedAt ? formatAdminDate(app.reviewedAt) : 'Chưa xét duyệt'}</td>
                    <td>
                      {app.rejectionReason ? (
                        <span className="text-danger" title={app.rejectionReason}>
                          {app.rejectionReason.length > 40
                            ? `${app.rejectionReason.slice(0, 40)}…`
                            : app.rejectionReason}
                        </span>
                      ) : (
                        app.status === 'REJECTED' ? 'Chưa có dữ liệu' : 'Không áp dụng'
                      )}
                    </td>
                    <td>
                      <Link
                        to={`/trainer-applications/${app.id}`}
                        state={{ filters: urlParams.toString() }}
                        className="button-link"
                        aria-label={`Xem chi tiết hồ sơ ${app.fullName || app.trainerName || 'chưa có tên'}`}
                      >
                        Chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>

          {/* Pagination Controls */}
          {data.totalPages > 1 && (
            <div className="pagination" role="navigation" aria-label="Phân trang">
              <button
                className="button-secondary"
                disabled={page === 0}
                onClick={() => apply(search, statusFilter, page - 1)}
              >
                Trang trước
              </button>
              <span className="pagination-info">
                Trang {page + 1} / {data.totalPages} (Tổng {data.totalItems} hồ sơ)
              </span>
              <button
                className="button-secondary"
                disabled={page >= data.totalPages - 1}
                onClick={() => apply(search, statusFilter, page + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
