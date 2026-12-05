import { ApiError } from '../services/apiClient.ts'
import { StatePanel } from './StatePanel.tsx'
import { TechnicalDetails } from './TechnicalDetails.tsx'

import { errorDescription } from './adminErrors.ts'

export function QueryErrorPanel({ error, title, onRetry }: { error: unknown; title: string; onRetry?: () => void }) {
  const denied = error instanceof ApiError && error.status === 403
  return <StatePanel title={denied ? 'Không có quyền truy cập' : title} description={errorDescription(error)} tone="danger" action={<>
    {!denied && onRetry && <button type="button" className="button-secondary" onClick={onRetry}>Thử lại</button>}
    {error instanceof ApiError && <TechnicalDetails items={[{ label: 'Mã lỗi', value: error.errorCode }]} />}
  </>} />
}
