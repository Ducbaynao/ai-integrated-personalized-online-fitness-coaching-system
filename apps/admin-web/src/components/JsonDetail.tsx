export function JsonDetail({ value }: { value: string | null | undefined }) {
  let formatted = 'Chưa có dữ liệu'
  if (value) {
    try {
      formatted = JSON.stringify(JSON.parse(value), null, 2)
    } catch {
      formatted = 'Không thể đọc dữ liệu chi tiết'
    }
  }
  return <pre>{formatted}</pre>
}
