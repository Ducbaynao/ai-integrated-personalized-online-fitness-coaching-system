import { useState } from 'react'

export function TechnicalDetails({ items, title = 'Thông tin kỹ thuật' }: { title?: string; items: { label: string; value: string | null | undefined }[] }) {
  const [feedback, setFeedback] = useState('')
  return <details className="technical-details">
    <summary>{title}</summary>
    <dl className="technical-list">{items.map(({ label, value }) => <div key={label}>
      <dt>{label}</dt><dd><code>{value ?? 'Chưa có dữ liệu'}</code>{value && <button type="button" className="button-secondary" aria-label={`Sao chép ${label}`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setFeedback(`Đã sao chép ${label}.`) }
        catch { setFeedback('Không thể sao chép. Bạn có thể chọn mã và sao chép thủ công.') }
      }}>Sao chép</button>}</dd>
    </div>)}</dl><p className="text-muted" role="status">{feedback}</p>
  </details>
}
