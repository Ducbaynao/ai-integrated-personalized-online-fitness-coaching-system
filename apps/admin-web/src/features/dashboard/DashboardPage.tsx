import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/authContextValue.ts'
import { userAdminApi } from '../../services/userAdminApi.ts'
import { StatePanel } from '../../components/StatePanel.tsx'
import { AdminIcon } from '../../components/AdminIcon.tsx'
export function DashboardPage() {
  const { user } = useAuth()
  const can = (p: string) => Boolean(user?.permissions.includes(p))
  const summary = useQuery({
    queryKey: ['admin-dashboard-summary'],
    queryFn: userAdminApi.getDashboardSummary,
    retry: false,
  })
  const s = summary.data
  return (
    <section className="page-stack">
      <header className="page-header">
        <p className="page-kicker">KHÔNG GIAN QUẢN TRỊ GYMSTAR</p>
        <div className="section-header-row">
          <div>
            <h1>Trang quản trị</h1>
            <p>Theo dõi tình trạng tài khoản và tra cứu người dùng.</p>
          </div>
          <button
            className="button-secondary"
            onClick={() => void summary.refetch()}
          >
            Làm mới
          </button>
        </div>
      </header>
      {can('TRAINER_VERIFY') && (
        <article className="queue-card">
          <header>
            <span><AdminIcon name="trainer" /></span>
            <h2>Hồ sơ HLV chờ duyệt</h2>
            <strong>
              {summary.isPending ? '…' : summary.isError ? '—' : s?.pendingTrainerApplications?.toLocaleString('vi-VN') ?? '—'}
            </strong>
          </header>
          <p>{summary.isError ? 'Chưa tải được số hồ sơ chờ duyệt.' : 'Xem tài liệu xác minh và xét duyệt hồ sơ huấn luyện viên.'}</p>
          <Link className="button-secondary" to="/trainer-applications?status=PENDING">
            Mở hàng đợi
          </Link>
        </article>
      )}
      <div className="section-title">
        <h2>Tổng quan tài khoản</h2>
        <span className="muted small">Số lượng hiện tại</span>
      </div>
      {summary.isPending ? (
        <StatePanel title="Đang tải dữ liệu tổng quan…" />
      ) : summary.isError || !s ? (
        <StatePanel
          title="Không thể tải bảng điều khiển"
          description="Chưa có dữ liệu tổng hợp. Thử tải lại khi kết nối được khôi phục."
          action={
            <button onClick={() => void summary.refetch()}>Thử lại</button>
          }
          tone="danger"
        />
      ) : (
        <div className="metric-grid">
          {[
            ['Tổng tài khoản', s.totalUsers, 'Tất cả trạng thái'],
            ['Đang hoạt động', s.activeUsers, 'Tài khoản đang hoạt động'],
            [
              'Chờ xác thực',
              s.pendingVerificationUsers,
              'Chưa xác minh email',
            ],
            ['Tạm đình chỉ', s.suspendedUsers, 'Tài khoản đang bị đình chỉ'],
          ].map(([label, count, definition]) => (
            <div className="metric-card" key={label}>
              <p>{label}</p>
              <strong>
                {typeof count === 'number'
                  ? count.toLocaleString('vi-VN')
                  : 'Chưa khả dụng'}
              </strong>
              <small>{definition}</small>
            </div>
          ))}
        </div>
      )}
      <div className="surface section-header-row">
        <div>
          <h2>Quản trị có kiểm soát</h2>
          <p className="muted">
            Tra cứu tài khoản, quyền hiệu lực và lịch sử. Thao tác nhạy cảm cần
            lý do và xác thực.
          </p>
        </div>
        <Link className="button-secondary" to="/users">
          Tra cứu người dùng
        </Link>
      </div>
    </section>
  )
}
