import { ApiError } from '../../services/apiClient.ts'
import { formatAdminDate } from '../../components/adminPresentation.ts'
import type { ExerciseDifficulty, ExerciseLifecycleStatus } from '../../types/exercise.ts'

export const lifecycleLabels: Record<ExerciseLifecycleStatus, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang hoạt động',
  ARCHIVED: 'Đã lưu trữ',
}

export const difficultyLabels: Record<ExerciseDifficulty, string> = {
  BEGINNER: 'Cơ bản',
  INTERMEDIATE: 'Trung cấp',
  ADVANCED: 'Nâng cao',
}

export function formatDateTime(value: string): string {
  return formatAdminDate(value)
}

export interface ExerciseErrorContent {
  title: string
  description: string
  retryable: boolean
}

export function getExerciseErrorContent(
  error: unknown,
  context: 'list' | 'detail',
): ExerciseErrorContent {
  if (error instanceof ApiError) {
    if (
      ['SESSION_EXPIRED', 'UNAUTHENTICATED', 'UNAUTHORIZED', 'INVALID_REFRESH_TOKEN'].includes(
        error.errorCode,
      )
    ) {
      return {
        title: 'Phiên đăng nhập đã hết hạn',
        description: 'Vui lòng đăng nhập lại để tiếp tục.',
        retryable: false,
      }
    }
    if (
      ['ACCESS_DENIED', 'ACCOUNT_UNAVAILABLE', 'CATALOG_MANAGE_REQUIRED'].includes(
        error.errorCode,
      )
    ) {
      return {
        title: 'Bạn không có quyền truy cập',
        description: 'Quyền quản lý danh mục hiện không khả dụng.',
        retryable: false,
      }
    }
    if (error.errorCode === 'ADMIN_EXERCISE_NOT_FOUND' && context === 'detail') {
      return {
        title: 'Không tìm thấy bài tập',
        description: 'Bài tập này không tồn tại hoặc hiện không khả dụng.',
        retryable: false,
      }
    }
    if (error.errorCode === 'VALIDATION_FAILED') {
      return {
        title: 'Không thể tải dữ liệu',
        description: 'Yêu cầu không hợp lệ hoặc dữ liệu hiện không khả dụng.',
        retryable: false,
      }
    }
    if (error.status === 0) {
      return {
        title: 'Không thể kết nối đến hệ thống',
        description: 'Vui lòng kiểm tra kết nối mạng rồi thử lại.',
        retryable: true,
      }
    }
    if (error.status >= 500) {
      return {
        title: 'Hệ thống đang gặp sự cố',
        description: 'Dữ liệu chưa thể tải. Vui lòng thử lại sau.',
        retryable: true,
      }
    }
    if (error.status === 403) {
      return {
        title: 'Bạn không có quyền truy cập',
        description: 'Quyền quản lý danh mục hiện không khả dụng.',
        retryable: false,
      }
    }
    if (error.status === 404 && context === 'detail') {
      return {
        title: 'Không tìm thấy bài tập',
        description: 'Bài tập này không tồn tại hoặc hiện không khả dụng.',
        retryable: false,
      }
    }
    if (error.status === 401) {
      return {
        title: 'Phiên đăng nhập đã hết hạn',
        description: 'Vui lòng đăng nhập lại để tiếp tục.',
        retryable: false,
      }
    }
  }

  return {
    title: 'Không thể tải dữ liệu',
    description: 'Yêu cầu không hợp lệ hoặc dữ liệu hiện không khả dụng.',
    retryable: false,
  }
}

const catalogLabels: Record<string, string> = {
  CORE: 'Cơ trung tâm', FULL_BODY: 'Toàn thân', CHEST: 'Ngực', LEGS: 'Chân', GLUTES: 'Mông',
  ARMS: 'Tay', BACK: 'Lưng', SHOULDERS: 'Vai', ABS: 'Bụng', CALVES: 'Bắp chân',
  QUADRICEPS: 'Đùi trước', HAMSTRINGS: 'Đùi sau', BICEPS: 'Tay trước', TRICEPS: 'Tay sau',
  BODYWEIGHT: 'Trọng lượng cơ thể', BARBELL: 'Tạ đòn', DUMBBELL: 'Tạ đơn', BENCH: 'Ghế tập',
  MACHINE: 'Máy tập', CABLE: 'Cáp', KETTLEBELL: 'Tạ ấm', RESISTANCE_BAND: 'Dây kháng lực',
  SQUAT: 'Ngồi xổm', HINGE: 'Gập hông', LUNGE: 'Chùng chân', PUSH: 'Đẩy', PULL: 'Kéo',
  HIP_HINGE: 'Gập hông', LOADED_CARRY: 'Mang tải', CARRY: 'Mang tải', ROTATION: 'Xoay', CORE_STABILITY: 'Ổn định cơ trung tâm',
  LOCOMOTION: 'Di chuyển', ISOLATION: 'Cô lập', MOBILITY: 'Linh hoạt', BALANCE: 'Thăng bằng',
  PRIMARY: 'Chính', SECONDARY: 'Phụ', STABILIZER: 'Ổn định', REQUIRED: 'Bắt buộc', OPTIONAL: 'Tùy chọn', ALTERNATIVE: 'Thay thế',
}
export function exerciseCatalogLabel(code: string | null | undefined, fallback?: string): string {
  return code ? catalogLabels[code] ?? fallback ?? `Chưa có nhãn (${code})` : 'Chưa có dữ liệu'
}
