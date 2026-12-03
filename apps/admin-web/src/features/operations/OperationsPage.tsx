import { useQuery } from '@tanstack/react-query'
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom'
import { StatePanel } from '../../components/StatePanel.tsx'
import { operationsApi } from '../../services/operationsApi.ts'
const sources: Record<
  string,
  { title: string; description: string; statuses: string[]; source: string }
> = {
  health: {
    title: 'Sức khỏe tích hợp',
    description:
      'Kiểm tra kết nối PostgreSQL, object storage và bộ quét media tại thời điểm tải. Chưa cấu hình được giữ là UNKNOWN.',
    statuses: ['UP', 'DOWN', 'UNKNOWN', 'OUT_OF_SERVICE'],
    source: 'Health indicators của backend · chỉ trạng thái kết nối',
  },
  jobs: {
    title: 'Tác vụ nền',
    description:
      'Theo dõi xử lý và lập chỉ mục tri thức. Worker tự thực hiện retry theo lease và giới hạn lần thử.',
    statuses: ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED'],
    source: 'Knowledge processing · PostgreSQL',
  },
  deliveries: {
    title: 'Giao thông báo',
    description:
      'Theo dõi trạng thái giao và số lần thử. Nội dung, người nhận và thiết bị được giữ riêng tư.',
    statuses: [
      'PENDING',
      'SENT',
      'DELIVERED',
      'FAILED',
      'SKIPPED',
      'CANCELLED',
    ],
    source: 'Notification deliveries · PostgreSQL',
  },
  media: {
    title: 'Quét media',
    description:
      'Tổng hợp kết quả quét các tệp chưa bị xóa. Mở tài liệu theo từng hồ sơ và quyền tương ứng.',
    statuses: ['PENDING', 'CLEAN', 'REJECTED', 'FAILED'],
    source: 'Media files · PostgreSQL · không bao gồm tệp đã xóa',
  },
}
export function OperationsPage() {
  const { kind = 'jobs' } = useParams()
  const config = sources[kind]
  const compact = kind === 'media' || kind === 'health'
  const [params, setParams] = useSearchParams()
  const page = Math.max(0, Number(params.get('page')) || 0)
  const status = params.get('status') ?? ''
  const query = useQuery({
    queryKey: ['admin-operations', kind, page, status],
    queryFn: () => operationsApi.list(kind, page, status),
    enabled: Boolean(config),
    retry: false,
  })
  const date = (v: string | null) =>
    v ? new Date(v).toLocaleString('vi-VN') : 'Chưa có dữ liệu'
  const update = (p: number, s = status) =>
    setParams({ page: String(p), ...(s ? { status: s } : {}) })
  if (!config)
    return (
      <StatePanel
        title="Không tìm thấy nguồn vận hành"
        action={<Link to="/operations/jobs">Mở tác vụ nền</Link>}
      />
    )
  return (
    <section className="page-stack">
      <header className="page-header">
        <p className="page-kicker">VẬN HÀNH NỀN TẢNG</p>
        <h1>{config.title}</h1>
        <p>{config.description}</p>
      </header>
      <nav className="page-tabs" aria-label="Các nhóm vận hành">
        {Object.entries(sources).map(([key, value]) => (
          <NavLink key={key} to={`/operations/${key}`}>
            {value.title}
          </NavLink>
        ))}
      </nav>
      <div className="toolbar">
        <label className="toolbar-group">
          Trạng thái
          <select value={status} onChange={(e) => update(0, e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            {config.statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button
          className="button-secondary"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          Làm mới
        </button>
      </div>
      {query.isPending ? (
        <StatePanel title="Đang tải dữ liệu vận hành…" />
      ) : query.isError ? (
        <StatePanel
          tone="danger"
          title="Không thể tải dữ liệu vận hành"
          description="Kiểm tra kết nối và quyền truy cập rồi thử lại."
          action={<button onClick={() => void query.refetch()}>Thử lại</button>}
        />
      ) : (
        <>
          <div className="surface table-surface">
            <div className="table-summary">
              <strong>
                {query.data.total.toLocaleString('vi-VN')}{' '}
                {kind === 'media' ? 'nhóm trạng thái' : 'bản ghi'}
              </strong>
              <span className="muted small">
                Cập nhật {date(query.data.observedAt)}
              </span>
            </div>
            {!query.data.items.length ? (
              <StatePanel
                title="Chưa có bản ghi phù hợp"
                description="Thử trạng thái khác hoặc làm mới khi có hoạt động mới."
                action={
                  status ? (
                    <button
                      className="button-secondary"
                      onClick={() => update(0, '')}
                    >
                      Xóa bộ lọc
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div
                className="table-scroll"
                role="region"
                aria-label={config.title}
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th>{compact ? 'Nguồn' : 'Tác vụ / kênh'}</th>
                      <th>Trạng thái</th>
                      <th>
                        {kind === 'health'
                          ? 'Thời điểm kiểm tra'
                          : kind === 'media'
                            ? 'Số tệp'
                            : 'Lần thử'}
                      </th>
                      {!compact && (
                        <>
                          <th>Lần thử tiếp</th>
                          <th>Thời điểm ghi nhận</th>
                          <th>Tham chiếu</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((row) => (
                      <tr key={row.id ?? row.kind + row.status}>
                        <td>
                          <strong>{row.kind}</strong>
                          {row.id && (
                            <small className="cell-detail" title={row.id}>
                              {row.id.slice(0, 8)}
                            </small>
                          )}
                        </td>
                        <td>
                          <span
                            className={`status-badge status-badge--${row.status.toLowerCase()}`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td>
                          {kind === 'health'
                            ? date(query.data.observedAt)
                            : (row.count ??
                              (row.attemptCount === null
                                ? 'Chưa có dữ liệu'
                                : `${row.attemptCount}${row.maxAttempts === null ? '' : ` / ${row.maxAttempts}`}`))}
                        </td>
                        {!compact && (
                          <>
                            <td>{date(row.nextAttemptAt)}</td>
                            <td>{date(row.createdAt)}</td>
                            <td>
                              {row.relatedId ? (
                                <details>
                                  <summary>Xem mã liên quan</summary>
                                  <code>{row.relatedId}</code>
                                </details>
                              ) : (
                                'Chưa có dữ liệu'
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {query.data.totalPages > 1 && (
              <div className="pagination">
                <button
                  className="button-secondary"
                  disabled={page === 0}
                  onClick={() => update(page - 1)}
                >
                  Trang trước
                </button>
                <span>
                  Trang {page + 1} / {query.data.totalPages}
                </span>
                <button
                  className="button-secondary"
                  disabled={page + 1 >= query.data.totalPages}
                  onClick={() => update(page + 1)}
                >
                  Trang sau
                </button>
              </div>
            )}
          </div>
          <p className="muted small">
            Nguồn: {config.source}. Chỉ xem metadata; tác vụ được điều khiển bởi
            workflow nghiệp vụ hiện hành.
          </p>
        </>
      )}
    </section>
  )
}
