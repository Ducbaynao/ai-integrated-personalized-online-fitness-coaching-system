import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { StatePanel } from '../../components/StatePanel.tsx'
import { aiRunApi, type AdminAiRunSummary } from '../../services/aiRunApi.ts'

const PAGE_SIZE = 15

export function AiOperationsPage() {
  const [urlParams] = useSearchParams()

  // AI Runs filter & pagination state
  const [statusFilter, setStatusFilter] = useState<string>(() => urlParams.get('status') ?? '')
  const [requestTypeFilter, setRequestTypeFilter] = useState<string>('')
  const [page, setPage] = useState(0)

  // Query AI Runs list
  const runsQuery = useQuery({
    queryKey: ['admin-ai-runs', page, statusFilter, requestTypeFilter],
    queryFn: () =>
      aiRunApi.listRuns({
        page,
        size: PAGE_SIZE,
        status: statusFilter || undefined,
        requestType: requestTypeFilter || undefined,
      }),
    retry: false,
  })

  const runsData = runsQuery.data
  const items: AdminAiRunSummary[] = runsData?.items ?? []
  const total = runsData?.total ?? 0

  return (
    <section className="page-stack">
      <header className="page-header">
        <h1>Vận hành AI</h1>
        <p>
          Kiểm soát tính khả dụng của dịch vụ AI và giám sát nhật ký thực thi (đã che thông tin nhạy cảm).
        </p>
      </header>

      <div className="section-header-row"><span className="privacy-badge">Metadata vận hành · dữ liệu riêng tư được giới hạn</span><Link to="/configuration">Cấu hình AI</Link></div>
      {/* SECTION 2: AI RUN MONITORING TABLE */}
      <div className="surface page-stack">
        <div className="section-header-row">
          <h2>Nhật ký thực thi AI</h2>
          <div className="privacy-badge">
            <span role="img" aria-label="Privacy Shield">&#128737;</span> Redacted: Không lưu prompt thô hoặc câu hỏi học viên
          </div>
        </div>

        {/* Filters */}
        <div className="filter-bar">
          <label>
            Trạng thái:
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(0)
              }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="SUCCEEDED">SUCCEEDED</option>
              <option value="FAILED">FAILED</option><option value="REJECTED_BY_VALIDATOR">REJECTED_BY_VALIDATOR</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="RUNNING">RUNNING</option>
              <option value="QUEUED">QUEUED</option>
            </select>
          </label>

          <label>
            Loại yêu cầu:
            <select
              value={requestTypeFilter}
              onChange={(e) => {
                setRequestTypeFilter(e.target.value)
                setPage(0)
              }}
            >
              <option value="">Tất cả loại yêu cầu</option>
              <option value="F01_GENERAL_KNOWLEDGE">Hỏi đáp tri thức</option><option value="F02_WORKOUT_PLAN_PROPOSAL">Tạo giáo án</option><option value="F03_WORKOUT_ADJUSTMENT_PROPOSAL">Điều chỉnh bài tập</option><option value="F04_PROGRESS_SUMMARY">Giải thích tiến độ</option><option value="F05_WORKOUT_RESCHEDULE_PROPOSAL">Sắp xếp lịch tập</option>
            </select>
          </label>

          <button
            className="button-secondary"
            onClick={() => {
              setStatusFilter('')
              setRequestTypeFilter('')
              setPage(0)
            }}
          >
            Đặt lại bộ lọc
          </button>
        </div>

        {runsQuery.isPending ? (
          <StatePanel title="Đang tải danh sách AI Runs…" />
        ) : runsQuery.isError ? (
          <StatePanel
            title="Không thể tải danh sách AI Runs"
            description="Vui lòng thử lại hoặc kiểm tra quyền truy cập."
            action={
              <button className="button-secondary" onClick={() => void runsQuery.refetch()}>
                Tải lại
              </button>
            }
            tone="danger"
          />
        ) : items.length === 0 ? (
          <StatePanel
            title="Không có bản ghi AI Run nào"
            description="Không tìm thấy bản ghi nào phù hợp với bộ lọc hiện tại."
          />
        ) : (
          <>
            <div className="table-scroll" role="region" aria-label="Bảng dữ liệu cuộn ngang" tabIndex={0}><table className="data-table" aria-label="Bảng nhật ký AI Runs">
              <thead>
                <tr>
                  <th>Run ID</th>
                  <th>Loại yêu cầu / Mục đích</th>
                  <th>Trạng thái</th>
                  <th>Token Usage</th>
                  <th>Độ trễ</th>
                  <th>Lỗi kỹ thuật</th>
                  <th>Thời gian</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {items.map((run) => (
                  <tr key={run.id}>
                    <td>
                      <code title={run.id}>{run.id ? `${run.id.substring(0, 8)}…` : '—'}</code>
                    </td>
                    <td>
                      <div><strong>{run.requestType}</strong></div>
                      <div className="text-muted small">{run.purpose || '—'}</div>
                    </td>
                    <td>
                      <span className={`status-badge status-badge--${run.status ? run.status.toLowerCase() : 'queued'}`}>
                        {run.status}
                      </span>
                      {run.evaluationOnly ? <span className="badge badge--warning small">Eval</span> : null}
                    </td>
                    <td>
                      {run.totalTokenCount !== null && run.totalTokenCount !== undefined ? (
                        <span>{run.totalTokenCount.toLocaleString()} tokens</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>{run.latencyMs !== null && run.latencyMs !== undefined ? `${run.latencyMs} ms` : <span className="text-muted">—</span>}</td>
                    <td>
                      {run.errorCode ? (
                        <div>
                          <strong className="text-danger small">{run.errorCode}</strong>
                        </div>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>{new Date(run.createdAt).toLocaleString()}</td>
                    <td>
                      <Link to={`/ai/runs/${run.id}`} className="button-link">
                        Xem chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>

            {/* Pagination */}
            <div className="pagination-bar">
              <span className="text-muted">
                Trang {runsData?.page !== undefined ? runsData.page + 1 : 1} / {runsData?.totalPages || 1} (Tổng số: {total} bản ghi)
              </span>
              <div className="button-group">
                <button
                  className="button-secondary"
                  disabled={page === 0}
                  onClick={() => setPage((prev) => Math.max(0, prev - 1))}
                >
                  Trang trước
                </button>
                <button
                  className="button-secondary"
                  disabled={runsData ? page + 1 >= runsData.totalPages : true}
                  onClick={() => setPage((prev) => prev + 1)}
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </div>

    </section>
  )
}
