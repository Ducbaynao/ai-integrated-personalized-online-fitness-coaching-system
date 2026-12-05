import type { CurrentUser } from '../types/auth.ts'
import type { IconName } from './AdminIcon.tsx'
export const navigation: {
  label: string
  items: { to: string; label: string; icon: IconName; permission?: string }[]
}[] = [
  {
    label: 'Tổng quan',
    items: [{ to: '/', label: 'Trang tổng quan', icon: 'overview' }],
  },
  {
    label: 'Người dùng & HLV',
    items: [
      { to: '/users', label: 'Người dùng', icon: 'users' },
      {
        to: '/trainer-applications',
        label: 'Hồ sơ HLV',
        icon: 'trainer',
        permission: 'TRAINER_VERIFY',
      },
    ],
  },
  {
    label: 'Nội dung',
    items: [
      {
        to: '/exercises',
        label: 'Bài tập',
        icon: 'exercise',
        permission: 'CATALOG_MANAGE',
      },
      {
        to: '/nutrition/catalog',
        label: 'Danh mục thực phẩm',
        icon: 'food',
        permission: 'CATALOG_MANAGE',
      },
      { to: '/knowledge', label: 'Cơ sở tri thức', icon: 'book' },
    ],
  },
  {
    label: 'Hỗ trợ & Kiểm duyệt',
    items: [
      {
        to: '/support-cases',
        label: 'Hỗ trợ',
        icon: 'support',
        permission: 'SUPPORT_MANAGE',
      },
      {
        to: '/moderation-cases',
        label: 'Kiểm duyệt',
        icon: 'shield',
        permission: 'MODERATION_MANAGE',
      },
      {
        to: '/data-corrections',
        label: 'Hiệu chỉnh dữ liệu',
        icon: 'correction',
        permission: 'DATA_CORRECTION_EXECUTE',
      },
    ],
  },
  {
    label: 'Vận hành',
    items: [
      { to: '/ai/operations', label: 'Vận hành AI', icon: 'ai' },
      {
        to: '/operations',
        label: 'Hạ tầng & tác vụ',
        icon: 'jobs',
        permission: 'SYSTEM_CONFIG_MANAGE',
      },
    ],
  },
  {
    label: 'Bảo mật & Cấu hình',
    items: [
      {
        to: '/privileged-access',
        label: 'Truy cập đặc quyền',
        icon: 'shield',
        permission: 'PRIVILEGED_ACCESS_MANAGE',
      },
      {
        to: '/audit-logs',
        label: 'Nhật ký kiểm toán',
        icon: 'audit',
        permission: 'AUDIT_VIEW',
      },
      {
        to: '/configuration',
        label: 'Cấu hình AI',
        icon: 'settings',
        permission: 'SYSTEM_CONFIG_MANAGE',
      },
    ],
  },
]
// Reads without an explicit permission intentionally follow existing active-ADMIN backend policy.
// Never reuse this role rule for permission-governed mutations.
export function canNavigate(user: CurrentUser | null, permission?: string) {
  return Boolean(
    user?.roles.includes('ADMIN') &&
    (!permission || user.permissions.includes(permission)),
  )
}
