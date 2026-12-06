import type { OperationalRecord } from '../../services/operationsApi.ts'
export const operationStates: Record<string,string> = {
 QUEUED:'Đang chờ xử lý', RUNNING:'Đang xử lý', SUCCEEDED:'Thành công', FAILED:'Thất bại',
 PENDING:'Đang chờ', SENT:'Đã gửi', DELIVERED:'Đã giao', SKIPPED:'Đã bỏ qua', CANCELLED:'Đã hủy',
 UP:'Kết nối tốt', DOWN:'Mất kết nối', UNKNOWN:'Chưa xác định', OUT_OF_SERVICE:'Tạm ngừng phục vụ',
 CLEAN:'Đã quét an toàn', REJECTED:'Không an toàn — bị từ chối',
}
const kinds: Record<string,string> = { IMPORT:'Nhập tài liệu tri thức', CHUNK:'Chia đoạn tài liệu', EMBED:'Lập chỉ mục ngữ nghĩa', REINDEX:'Cập nhật chỉ mục tri thức', VALIDATE:'Kiểm tra tài liệu', PUSH:'Thông báo ứng dụng', EMAIL:'Thư điện tử', IN_APP:'Thông báo trong ứng dụng', SMS:'Tin nhắn SMS', 'Media scanner':'Bộ quét an toàn tệp', 'Object storage':'Kho lưu trữ tệp', PostgreSQL:'Cơ sở dữ liệu', MEDIA:'Tệp đa phương tiện', MEDIA_SCAN:'Tổng hợp quét tệp' }
export const operationKind = (code: string) => kinds[code] ?? 'Loại tác vụ chưa có nhãn'
export function nextAttemptLabel(row: OperationalRecord, source: string): string {
 if (source !== 'jobs' || ['SUCCEEDED','CANCELLED','SKIPPED','CLEAN','REJECTED'].includes(row.status)) return 'Không áp dụng'
 if (row.nextAttemptAt) return new Date(row.nextAttemptAt).toLocaleString('vi-VN')
 return row.status === 'RUNNING' ? 'Đang xử lý lần hiện tại' : 'Chưa lên lịch thử lại'
}
export function operationNextAction(row: OperationalRecord, source: string): string {
 if (source === 'health') return row.status === 'UP' ? 'Tiếp tục theo dõi' : 'Kiểm tra cấu hình và kết nối dịch vụ'
 if (source === 'media') return row.status === 'CLEAN' ? 'Xem tệp trong hồ sơ có quyền truy cập' : 'Kiểm tra tệp trong hồ sơ và trạng thái bộ quét'
 if (row.status === 'FAILED') return source === 'jobs' ? 'Mở tài liệu để kiểm tra lỗi xử lý' : 'Kiểm tra kênh gửi và nhật ký vận hành'
 if (['SUCCEEDED','SENT','DELIVERED'].includes(row.status)) return 'Không cần thao tác'
 return 'Theo dõi và làm mới trạng thái'
}
