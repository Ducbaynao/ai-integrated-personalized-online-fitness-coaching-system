import { expect, it } from 'vitest'
import { nextAttemptLabel, operationNextAction, operationStates } from './operationsPresentation.ts'
import type { OperationalRecord } from '../../services/operationsApi.ts'
const base={id:'job',kind:'REINDEX',status:'QUEUED',attemptCount:0,maxAttempts:3,nextAttemptAt:null,createdAt:null,relatedId:'version',count:null} as OperationalRecord
it('keeps queued distinct from running, including zero attempts',()=>{
 expect(operationStates.QUEUED).toBe('Đang chờ xử lý')
 expect(operationStates.RUNNING).toBe('Đang xử lý')
 expect(nextAttemptLabel(base,'jobs')).toBe('Chưa lên lịch thử lại')
 expect(nextAttemptLabel({...base,status:'RUNNING'},'jobs')).toBe('Đang xử lý lần hiện tại')
})
it('separates unscheduled retries from non-applicable terminal or notification work',()=>{
 expect(nextAttemptLabel({...base,status:'SUCCEEDED'},'jobs')).toBe('Không áp dụng')
 expect(nextAttemptLabel(base,'deliveries')).toBe('Không áp dụng')
 expect(operationNextAction({...base,status:'FAILED'},'jobs')).toContain('Mở tài liệu')
})
