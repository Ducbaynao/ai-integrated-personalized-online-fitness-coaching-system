// Presentation only: API values and domain transitions remain unchanged.
const labels: Record<string, string> = {
  OPEN: 'Mới tiếp nhận', IN_PROGRESS: 'Đang xử lý', IN_REVIEW: 'Đang xem xét', RESOLVED: 'Đã giải quyết', CLOSED: 'Đã đóng', DISMISSED: 'Đã bác bỏ', ESCALATED: 'Đã chuyển cấp', REQUESTED: 'Chờ xét duyệt',
  LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Khẩn cấp', INFO: 'Thông tin', WARNING: 'Cảnh báo',
  AI_RUN: 'Yêu cầu AI', SUPPORT_CASE: 'Phiếu hỗ trợ', MODERATION_CASE: 'Phiếu kiểm duyệt', FEATURE_FLAG: 'Cấu hình tính năng', KNOWLEDGE_DOCUMENT: 'Tài liệu tri thức', KNOWLEDGE_VERSION: 'Phiên bản tri thức', EXERCISE: 'Bài tập',
  USER: 'Người dùng', USER_PROFILE: 'Hồ sơ người dùng', MEASUREMENT: 'Số đo', DATA_CORRECTION: 'Hiệu chỉnh dữ liệu', SUPPORT: 'Hỗ trợ', SECURITY: 'Bảo mật', MODERATION: 'Kiểm duyệt', LEGAL: 'Pháp lý',
  DRAFT_STAGED: 'Bản nháp đã tiếp nhận', TECHNICAL_VERIFICATION_PASSED: 'Đã qua kiểm tra kỹ thuật', HELD_AS_DRAFT: 'Giữ ở bản nháp',
  DRAFT: 'Bản nháp', PUBLISHED: 'Đã công bố', ARCHIVED: 'Đã lưu trữ', READY: 'Sẵn sàng', PROCESSING: 'Đang xử lý', NOT_READY: 'Chưa sẵn sàng',
  ARTICLE: 'Bài viết', GUIDELINE: 'Hướng dẫn', BOOK: 'Sách', RESEARCH: 'Nghiên cứu', DOCUMENT: 'Tài liệu',
  ACTIVE: 'Hoạt động', SUSPENDED: 'Tạm đình chỉ', DISABLED: 'Vô hiệu hóa',
  PENDING_VERIFICATION: 'Chờ xác minh email', DELETION_PENDING: 'Chờ xóa', DELETED: 'Đã xóa',
  NOT_SUBMITTED: 'Chưa nộp', PENDING: 'Chờ xét duyệt', VERIFIED: 'Đã phê duyệt', REJECTED: 'Đã từ chối',
  STUDENT: 'Học viên', TRAINER: 'Huấn luyện viên', ADMIN: 'Quản trị viên',
  CONTENT_ADMIN: 'Quản trị nội dung', OPERATIONS_ADMIN: 'Quản trị vận hành',
  NON_BINARY: 'Phi nhị nguyên', MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác', PREFER_NOT_TO_SAY: 'Không muốn cung cấp',
  BEGINNER: 'Mới bắt đầu', INTERMEDIATE: 'Trung cấp', ADVANCED: 'Nâng cao',
  INACTIVE: 'Không hoạt động', PAUSED: 'Tạm ngưng', CLEAN: 'Đã quét an toàn',
  INFECTED: 'Phát hiện tệp không an toàn', QUARANTINED: 'Đã cách ly',
  SCANNING: 'Đang quét', FAILED: 'Thất bại', ERROR: 'Có lỗi', EXPIRED: 'Đã hết hạn',
  UNVERIFIED: 'Chưa xác minh', REVOKED: 'Đã thu hồi',
}

export function enumLabel(value: string | null | undefined): string {
  if (!value) return 'Chưa có dữ liệu'
  return labels[value] ?? 'Chưa có nhãn hiển thị'
}

export function statusBadgeClass(value: string): string {
  if (['ACTIVE', 'VERIFIED', 'CLEAN'].includes(value)) return 'badge-success'
  if (['DISABLED', 'DELETED', 'REJECTED', 'INFECTED', 'QUARANTINED', 'FAILED', 'ERROR'].includes(value)) return 'badge-danger'
  if (['PENDING', 'PENDING_VERIFICATION', 'SUSPENDED', 'SCANNING', 'DELETION_PENDING'].includes(value)) return 'badge-warning'
  return 'badge-neutral'
}

export function scanStatusLabel(value: string): string {
  return ({ PENDING: 'Chờ quét', CLEAN: 'Đã quét an toàn', REJECTED: 'Tệp không an toàn', FAILED: 'Quét thất bại', SCANNING: 'Đang quét', INFECTED: 'Phát hiện tệp không an toàn', QUARANTINED: 'Đã cách ly' } as Record<string, string>)[value] ?? 'Chưa có nhãn trạng thái quét'
}

export function formatAdminDate(value: string | null | undefined, missing = 'Chưa có dữ liệu', dateOnly = false): string {
  if (!value) return missing
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Thời gian không hợp lệ'
  return dateOnly ? date.toLocaleDateString('vi-VN') : date.toLocaleString('vi-VN')
}

export function formatOptionalNumber(value: number | null | undefined, unit: string): string {
  return value == null ? 'Chưa có dữ liệu' : `${value} ${unit}`
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Chưa có dữ liệu'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const actionLabels: Record<string,string> = {
 NO_ACTION:'Không áp dụng chế tài', WARNING:'Cảnh báo', SUSPEND_USER:'Tạm đình chỉ tài khoản', UNSUSPEND_USER:'Khôi phục tài khoản', DISABLE_USER:'Vô hiệu hóa tài khoản',
 CASE_CREATED:'Tạo phiếu', STATUS_CHANGED:'Chuyển trạng thái', ASSIGNED:'Phân công người phụ trách', CASE_ASSIGNED:'Phân công người phụ trách', NOTE_ADDED:'Thêm ghi chú', DATA_CORRECTION_APPLIED:'Áp dụng hiệu chỉnh dữ liệu',
 ADMIN_DATA_CORRECTION:'Hiệu chỉnh dữ liệu có kiểm soát', PREVIEW_DATA_CORRECTION:'Xem trước hiệu chỉnh', VIEW_AI_RUN_DETAIL:'Xem chi tiết yêu cầu AI',
 TRAINER_APPLICATION_APPROVED:'Phê duyệt hồ sơ HLV', TRAINER_APPLICATION_REJECTED:'Từ chối hồ sơ HLV',
 KNOWLEDGE_VERSION_IMPORTED:'Nhập phiên bản tri thức', KNOWLEDGE_VERSION_REVIEWED:'Kiểm định phiên bản tri thức', KNOWLEDGE_VERSION_PUBLISHED:'Công bố phiên bản tri thức', KNOWLEDGE_VERSION_ARCHIVED:'Lưu trữ phiên bản tri thức',
 EXERCISE_DRAFT_CREATED:'Tạo bản nháp bài tập', EXERCISE_DRAFT_UPDATED:'Sửa bản nháp bài tập', EXERCISE_ACTIVATED:'Kích hoạt bài tập', EXERCISE_ARCHIVED:'Lưu trữ bài tập', EXERCISE_MEDIA_REPLACED:'Thay ảnh bài tập', EXERCISE_MEDIA_DETACHED:'Gỡ liên kết ảnh bài tập',
 PRIVILEGED_ACCESS_REQUESTED:'Yêu cầu truy cập đặc quyền', PRIVILEGED_ACCESS_REVOKED:'Thu hồi truy cập đặc quyền',
}
export function actionLabel(code: string | null | undefined): string { return code ? actionLabels[code] ?? 'Thao tác chưa có nhãn; xem thông tin kỹ thuật' : 'Chưa có dữ liệu thao tác' }
