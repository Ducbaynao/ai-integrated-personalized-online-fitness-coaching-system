import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/authContextValue.ts'
import { userAdminApi } from '../../services/userAdminApi.ts'
import {
  supportApi,
  moderationApi,
} from '../../services/supportModerationAuditApi.ts'
import { aiRunApi } from '../../services/aiRunApi.ts'
import { StatePanel } from '../../components/StatePanel.tsx'
import { AdminIcon, type IconName } from '../../components/AdminIcon.tsx'
export function DashboardPage() {
  const { user } = useAuth()
  const can = (p: string) => Boolean(user?.permissions.includes(p))
  const summary = useQuery({
    queryKey: ['admin-dashboard-summary'],
    queryFn: userAdminApi.getDashboardSummary,
    retry: false,
  })
  const support = useQuery({
    queryKey: ['dashboard-support-open'],
    queryFn: () => supportApi.getSupportCases({ status: 'OPEN', size: 1 }),
    enabled: can('SUPPORT_MANAGE'),
    retry: false,
  })
  const moderation = useQuery({
    queryKey: ['dashboard-moderation-open'],
    queryFn: () =>
      moderationApi.getModerationCases({ status: 'OPEN', size: 1 }),
    enabled: can('MODERATION_MANAGE'),
    retry: false,
  })
  const ai = useQuery({
    queryKey: ['dashboard-ai-failed'],
    queryFn: () => aiRunApi.listRuns({ status: 'FAILED', size: 1 }),
    enabled: can('AI_RUN_VIEW') || can('SYSTEM_CONFIG_MANAGE'),
    retry: false,
  })
  const queues: {
    label: string
    icon: IconName
    count: number | undefined
    pending: boolean
    failed: boolean
    to: string
    description: string
    source: string
  }[] = []
  if (can('TRAINER_VERIFY'))
    queues.push({
      label: 'Hồ sơ HLV chờ duyệt',
      icon: 'trainer',
      count: summary.data?.pendingTrainerApplications,
      pending: summary.isPending,
      failed: summary.isError,
      to: '/trainer-applications?status=PENDING',
      description: 'Xác minh hồ sơ, chứng chỉ và đưa ra quyết định xét duyệt.',
      source: 'Tổng hợp hồ sơ HLV từ dashboard API',
    })
  if (can('SUPPORT_MANAGE'))
    queues.push({
      label: 'Yêu cầu hỗ trợ mới',
      icon: 'support',
      count: support.data?.totalElements,
      pending: support.isPending,
      failed: support.isError,
      to: '/support-cases?status=OPEN',
      description: 'Tiếp nhận yêu cầu và phân công người phụ trách.',
      source: 'Support cases · trạng thái OPEN',
    })
  if (can('MODERATION_MANAGE'))
    queues.push({
      label: 'Nội dung cần kiểm duyệt',
      icon: 'shield',
      count: moderation.data?.totalElements,
      pending: moderation.isPending,
      failed: moderation.isError,
      to: '/moderation-cases?status=OPEN',
      description: 'Xem báo cáo, bằng chứng được phép và lịch sử xử lý.',
      source: 'Moderation cases · trạng thái OPEN',
    })
  if (can('AI_RUN_VIEW') || can('SYSTEM_CONFIG_MANAGE'))
    queues.push({
      label: 'Lượt AI thất bại',
      icon: 'ai',
      count: ai.data?.total,
      pending: ai.isPending,
      failed: ai.isError,
      to: '/ai/operations?status=FAILED',
      description: 'Tra cứu lỗi và kết quả kiểm định để xác định bước xử lý.',
      source: 'AI runs · trạng thái FAILED · toàn bộ lịch sử',
    })
  const s = summary.data
  return (
    <section className="page-stack">
      <header className="page-header">
        <p className="page-kicker">KHÔNG GIAN QUẢN TRỊ GYMSTAR</p>
        <div className="section-header-row">
          <div>
            <h1>Trang quản trị</h1>
            <p>Theo dõi công việc và duy trì chất lượng nền tảng mỗi ngày.</p>
          </div>
          <button
            className="button-secondary"
            onClick={() => {
              void summary.refetch()
              if (can('SUPPORT_MANAGE')) void support.refetch()
              if (can('MODERATION_MANAGE')) void moderation.refetch()
              if (can('AI_RUN_VIEW') || can('SYSTEM_CONFIG_MANAGE'))
                void ai.refetch()
            }}
          >
            Làm mới
          </button>
        </div>
      </header>
      <div className="section-title">
        <h2>Công việc cần xử lý</h2>
        <span className="muted small">Theo quyền truy cập của bạn</span>
      </div>
      {queues.length ? (
        <div className="queue-grid">
          {queues.map((q) => (
            <article className="queue-card" key={q.label}>
              <header>
                <span>
                  <AdminIcon name={q.icon} />
                </span>
                <h3>{q.label}</h3>
                <strong>
                  {q.pending
                    ? '…'
                    : q.failed || q.count === undefined
                      ? '—'
                      : q.count.toLocaleString('vi-VN')}
                </strong>
              </header>
              <p>
                {q.failed
                  ? 'Chưa tải được dữ liệu. Chọn Làm mới để thử lại.'
                  : q.description}
              </p>
              <small>
                {q.failed || q.count === undefined ? 'Chưa khả dụng' : q.source}
              </small>
              <Link className="button-secondary" to={q.to}>
                Mở hàng đợi
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="surface">
          <p>
            Bạn chưa có quyền xử lý hàng đợi. Các mục được cấp quyền sẽ xuất
            hiện tại đây.
          </p>
        </div>
      )}
      <div className="section-title">
        <h2>Tổng quan tài khoản</h2>
        <span className="muted small">Số lượng hiện tại · PostgreSQL</span>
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
            ['Đang hoạt động', s.activeUsers, 'Trạng thái ACTIVE'],
            [
              'Chờ xác thực',
              s.pendingVerificationUsers,
              'PENDING_VERIFICATION',
            ],
            ['Tạm đình chỉ', s.suspendedUsers, 'Trạng thái SUSPENDED'],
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
