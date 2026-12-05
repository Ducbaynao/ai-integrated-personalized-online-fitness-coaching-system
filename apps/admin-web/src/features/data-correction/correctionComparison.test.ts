import { expect, it } from 'vitest'
import { compareCorrection } from './correctionComparison.ts'
it('compares typed DB snapshots and camelCase applied values without false deletes', () => {
 const rows = compareCorrection('USER_PROFILE', JSON.stringify({ display_name: { type: 'text', value: 'Lan' }, phone_number: null, email: { type: 'citext', value: 'private@example.test' } }), JSON.stringify({ displayName: 'Lan' }), JSON.stringify({ displayName: 'Lan', phoneNumber: null }))
 expect(rows.find(r => r.key === 'displayName')?.state).toBe('unchanged')
 expect(rows.find(r => r.key === 'phoneNumber')?.state).toBe('unchanged')
 expect(rows.some(r => r.key === 'email')).toBe(false)
})
it('keeps absent PATCH fields and distinguishes explicit null, blank deletion and unknown snapshot', () => {
 const before=JSON.stringify({ display_name: 'Lan', phone_number: '0123' })
 expect(compareCorrection('USER_PROFILE',before,'{"displayName":"Linh"}',null).find(r=>r.key==='phoneNumber')?.state).toBe('unchanged')
 expect(compareCorrection('USER_PROFILE',before,'{"phoneNumber":null}',null).find(r=>r.key==='phoneNumber')?.state).toBe('unchanged') // current API null means keep
 expect(compareCorrection('USER_PROFILE',before,'{"phoneNumber":""}','{"phoneNumber":null}').find(r=>r.key==='phoneNumber')?.state).toBe('cleared')
 expect(compareCorrection('USER_PROFILE','{}','{"displayName":"Lan"}',null).find(r=>r.key==='displayName')?.state).toBe('unknown')
})
it('normalizes measurement numeric and unit ID fields without comparing codes to IDs', () => {
 const rows=compareCorrection('MEASUREMENT','{"numeric_value":"70.000000","unit_id":1,"measured_at":"2026-12-04T00:00:00Z"}','{"value":70,"unit":"KG"}','{"value":70.0,"unitId":1,"measuredAt":"2026-12-04T00:00:00Z"}')
 expect(rows.every(r=>r.state==='unchanged')).toBe(true)
})
it('rejects malformed JSON rather than calling it unchanged', () => {
 expect(compareCorrection('USER_PROFILE','not json','{}',null).every(r=>r.state==='unknown')).toBe(true)
})
