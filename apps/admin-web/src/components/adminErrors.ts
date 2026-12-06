import { ApiError } from '../services/apiClient.ts'

export function errorDescription(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    if (error.status === 403) return 'Bạn không có quyền thực hiện thao tác này. Liên hệ quản trị viên phụ trách nếu cần.'
    if (error.status === 404) return 'Dữ liệu không tồn tại hoặc không còn khả dụng.'
    if (error.status === 409) return 'Dữ liệu đã thay đổi hoặc hồ sơ đã được người khác xử lý. Tải lại để xem trạng thái mới nhất.'
    if (error.status === 400 || error.status === 422) return 'Thông tin chưa hợp lệ hoặc chưa đáp ứng điều kiện xử lý. Kiểm tra lại trước khi thử tiếp.'
  }
  return 'Không thể kết nối hoặc xử lý yêu cầu. Vui lòng thử lại.'
}
