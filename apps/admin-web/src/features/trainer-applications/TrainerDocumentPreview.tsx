import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../services/apiClient.ts'
import { trainerApplicationApi } from '../../services/trainerApplicationApi.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { StatePanel } from '../../components/StatePanel.tsx'
import type { AdminTrainerDocumentResponse } from '../../types/trainerApplication.ts'

export function TrainerDocumentPreview({ applicationId, document, onClose }: { applicationId: string; document: AdminTrainerDocumentResponse; onClose: () => void }) {
  const [content, setContent] = useState<{ url: string; type: string } | null>(null)
  const panel = useRef<HTMLElement>(null)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const opener = window.document.activeElement as HTMLElement | null
    panel.current?.focus()
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  useEffect(() => {
    let active = true
    let objectUrl: string | undefined
    const request = new AbortController()
    void trainerApplicationApi.downloadDocument(applicationId, document.id, request.signal).then(blob => {
      if (!active) return
      if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) throw new Error('UNSUPPORTED_PREVIEW')
      objectUrl = URL.createObjectURL(blob)
      setContent({ url: objectUrl, type: blob.type })
    }).catch(error => { if (active) setError(error) })
    return () => { active = false; request.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [applicationId, document.id, attempt])
  const retry = () => { setContent(null); setError(null); setAttempt(n => n + 1) }
  const unavailable = error instanceof ApiError && error.status === 404
  return <section ref={panel} tabIndex={-1} className="card document-preview" aria-label="Xem tài liệu">
    <div className="card-header"><h2>{document.originalFilename || 'Tài liệu chưa có tên'}</h2><button type="button" className="button-secondary" onClick={onClose}>Đóng xem tài liệu</button></div>
    {error instanceof Error && error.message === 'UNSUPPORTED_PREVIEW' ? <StatePanel title="Chưa hỗ trợ xem loại tài liệu này" description="Dùng nút Tải xuống của tài liệu nếu bạn có quyền." /> : unavailable || error === 'decode' ? (
      <StatePanel
        tone="danger"
        title="Không thể xem tài liệu"
        description={unavailable
          ? 'Tệp xác minh hiện không khả dụng. Trạng thái quét chỉ phản ánh lần kiểm tra trước.'
          : 'Không đọc được ảnh xác minh.'}
        action={<button type="button" className="button-secondary" onClick={retry}>Thử lại</button>}
      />
    ) : error ? <QueryErrorPanel title="Không thể xem tài liệu" error={error} onRetry={retry} /> : !content ? <p role="status">Đang tải nội dung tài liệu…</p> : content.type === 'application/pdf' ? <>
      {/* Only authenticated, server-validated PDF blobs reach the native PDF viewer. HTML/SVG are never embedded. A sandbox without plugin support blocks Chrome's PDF renderer. */}
      <iframe title={document.originalFilename} src={content.url} referrerPolicy="no-referrer" />
    </> : <img onError={() => setError('decode')} src={content.url} alt={document.originalFilename} />}
  </section>
}
