export const EXERCISE_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export function imageFileError(file: File): string | undefined {
  if (!['image/png', 'image/jpeg'].includes(file.type)) return 'Chỉ hỗ trợ ảnh PNG hoặc JPEG. GIF chưa được hỗ trợ.'
  if (!file.size || file.size > EXERCISE_IMAGE_MAX_BYTES) return 'Ảnh phải lớn hơn 0 và không quá 10 MiB.'
}
