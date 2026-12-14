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
      { to: '/knowledge', label: 'Cơ sở tri thức', icon: 'book' },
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
