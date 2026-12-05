import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { exerciseMediaApi, exerciseQueryKeys, getAdminExerciseDetail } from '../../services/exerciseApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { formatFileSize, scanStatusLabel } from '../../components/adminPresentation.ts'
import { errorDescription } from '../../components/adminErrors.ts'
import type { AdminExerciseDetail } from '../../types/exercise.ts'

import { imageFileError } from './exerciseImageValidation.ts'
export function ExerciseImageInput({ file, onChange, disabled = false }: {
  file?: File; onChange: (file?: File) => void; disabled?: boolean
}) {
  const [error, setError] = useState<string>()
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    let active = true
    void Promise.resolve().then(() => { if (active) setPreview(url) })
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])
  return <div className="exercise-image-input">
    <label>Ảnh động tác mẫu<input type="file" accept="image/png,image/jpeg" disabled={disabled} onChange={(event) => {
      const selected = event.target.files?.[0]
      const issue = selected ? imageFileError(selected) : undefined
      setError(issue)
      onChange(issue ? undefined : selected)
      event.target.value = ''
    }} /></label>
    <p className="muted">PNG/JPEG, tối đa 10 MiB, 16 megapixel. Máy chủ kiểm nội dung và quét trước khi lưu. GIF chưa được hỗ trợ.</p>
    {error && <p role="alert">{error}</p>}
    {file && <><p>{file.name} · {formatFileSize(file.size)} · Chưa tải lên</p>
      {preview && <img className="exercise-image-preview" src={preview} alt="Xem trước tệp đã chọn, chưa lưu" />}
      <button type="button" className="button-secondary" disabled={disabled} onClick={() => onChange(undefined)}>Bỏ tệp đã chọn</button></>}
  </div>
}
export function ExerciseImage({ exerciseId, mediaId, compact = false }: { exerciseId: string; mediaId: string; compact?: boolean }) {
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | undefined
    void exerciseMediaApi.content(exerciseId, mediaId, controller.signal).then((blob) => {
      if (controller.signal.aborted) return
      if (!['image/png', 'image/jpeg'].includes(blob.type)) throw new Error('Unsupported image')
      objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); setError(false)
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); setUrl(undefined) }
  }, [exerciseId, mediaId, attempt])
  if (error) return <span>Không tải được ảnh <button type="button" className="button-secondary" onClick={() => { setError(false); setAttempt(attempt + 1) }}>Thử lại ảnh</button></span>
  return url ? <img className={compact ? 'exercise-thumbnail' : 'exercise-image-preview'} src={url} alt="Ảnh động tác mẫu đã lưu" /> : <span role="status">Đang tải ảnh…</span>
}
export function ExerciseMediaPanel({ exercise, initialFile }: { exercise: AdminExerciseDetail; initialFile?: File }) {
  const client = useQueryClient()
  const [savedVersion, setSavedVersion] = useState(exercise.version)
  const [retryVersion, setRetryVersion] = useState<number>()
  const version = retryVersion ?? Math.max(exercise.version, savedVersion)
  const [file, setFile] = useState<File | undefined>(initialFile)
  const [variation, setVariation] = useState(exercise.variations[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [message, setMessage] = useState<string>()
  const [readbackError, setReadbackError] = useState(false)
  const lock = useRef(false)
  const request = useRef<AbortController | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort() } }, [])
  const query = useQuery({ queryKey: [...exerciseQueryKeys.detail(exercise.id), 'media'], queryFn: () => exerciseMediaApi.list(exercise.id) })
  async function submit(remove: boolean) {
    if (lock.current || !variation || (!remove && !file)) return
    lock.current = true; setBusy(true); setError(undefined); setMessage(undefined)
    request.current = new AbortController()
    try {
      if (remove) await exerciseMediaApi.remove(exercise.id, variation, version, request.current.signal)
      else await exerciseMediaApi.upload(exercise.id, variation, version, file!, request.current.signal)
      if (!mounted.current) return
      setSavedVersion(version + 1); setFile(undefined); setMessage(remove ? 'Đã gỡ liên kết ảnh. Tệp lưu trữ được bảo toàn.' : 'Đã quét và lưu ảnh. Có thể tải lại trang để kiểm tra.')
      setRetryVersion(undefined)
      try { await client.invalidateQueries({ queryKey: exerciseQueryKeys.all }); if (mounted.current) setReadbackError(false) }
      catch { if (mounted.current) setReadbackError(true) }
    } catch (cause) {
      if (!mounted.current) return
      if (!(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500) setRetryVersion(version)
      setError(cause instanceof ApiError && cause.status === 409 ? 'Bài tập đã thay đổi. Tệp vẫn được giữ; tải lại chi tiết trước khi thử lại.' : errorDescription(cause))
    } finally { lock.current = false; if (mounted.current) setBusy(false) }
  }
  return <section className="surface page-stack" aria-labelledby="exercise-media-heading" aria-busy={busy}>
    <h2 id="exercise-media-heading">Ảnh động tác mẫu</h2>
    {query.isPending ? <p role="status">Đang tải tư liệu…</p> : query.isError ? <QueryErrorPanel title="Không tải được tư liệu" error={query.error} onRetry={() => void query.refetch()} /> :
      query.data?.length ? <div className="details-grid">{query.data.map((item) => <article key={item.mediaId}>
        <h3>{item.variationName}</h3><p>{item.filename || 'Chưa có tên tệp'} · {item.sizeBytes == null ? 'Chưa có dung lượng' : formatFileSize(item.sizeBytes)} · {scanStatusLabel(item.scanStatus)}</p>
        {item.scanStatus === 'CLEAN' ? <ExerciseImage exerciseId={exercise.id} mediaId={item.mediaId} /> : <p>Ảnh chưa sẵn sàng, không được sử dụng.</p>}
        <TechnicalDetails items={[{ label: 'Mã tư liệu', value: item.mediaId }, { label: 'Loại nội dung', value: item.contentType }]} />
      </article>)}</div> : <p className="muted">Chưa có ảnh động tác mẫu.</p>}
    {exercise.status === 'DRAFT' ? <fieldset disabled={busy || query.isPending || query.isError}>
      <label>Biến thể nhận ảnh<select value={variation} disabled={retryVersion !== undefined} onChange={(e) => setVariation(e.target.value)}>{exercise.variations.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
      {!variation && <p>Cần lưu ít nhất một biến thể trước khi thêm ảnh.</p>}
      <ExerciseImageInput file={file} onChange={next => { setFile(next); setRetryVersion(undefined); setError(undefined) }} disabled={busy} />
      {retryVersion !== undefined && <p role="alert">Chưa xác định máy chủ đã lưu hay chưa. Thử lại giữ nguyên phiên bản và tệp của lần gửi trước để tránh ghi trùng. Hãy tải lại và kiểm tra ảnh hiện hành trước khi chủ động chọn tệp cho một thay đổi mới.</p>}
      <div className="inline-actions"><button type="button" disabled={!file || !variation} onClick={() => void submit(false)}>Tải lên và lưu ảnh</button>
        <button type="button" className="button-secondary" disabled={!query.data?.some((m) => m.variationId === variation)} onClick={() => void submit(true)}>Gỡ ảnh của biến thể</button></div>
    </fieldset> : <p className="muted">Ảnh chỉ được thay hoặc gỡ trong bản nháp. Bài tập đã phát hành giữ tư liệu hiện có.</p>}
    {busy && <div role="status"><progress aria-label="Đang tải, quét và lưu ảnh" /><p>Đang tải, quét và lưu ảnh…</p></div>}
    {error && <div role="alert">{error}<button type="button" className="button-secondary" onClick={() => void client.fetchQuery({ queryKey: exerciseQueryKeys.detail(exercise.id), queryFn: () => getAdminExerciseDetail(exercise.id), staleTime: 0 }).then((latest) => { if (mounted.current) { setSavedVersion(latest.version); setError(undefined) } }).catch((cause) => { if (mounted.current) setError(errorDescription(cause)) })}>Tải lại chi tiết</button></div>}
    {message && <p role="status">{message}</p>}
    {readbackError && <div role="alert">Ảnh đã được lưu/gỡ nhưng chưa làm mới dữ liệu. Chỉ tải lại, không gửi lại thay đổi.<button type="button" onClick={() => void client.invalidateQueries({ queryKey: exerciseQueryKeys.all }).then(() => { if (mounted.current) setReadbackError(false) }).catch(() => {})}>Tải lại tư liệu</button></div>}
  </section>
}
