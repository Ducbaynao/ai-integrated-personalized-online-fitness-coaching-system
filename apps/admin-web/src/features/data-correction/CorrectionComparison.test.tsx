import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { CorrectionComparison } from './CorrectionComparison.tsx'
import type { DataCorrection } from '../../types/supportModerationAudit.ts'
it('shows identity, real changes and unchanged null without exposing raw JSON by default', () => {
 const correction={id:'c1',targetType:'USER_PROFILE',targetId:'u1',supportCaseId:'s1',caseNumber:'SUP-1',beforeDataJson:'{"display_name":"Lan","phone_number":null,"email":{"type":"citext","value":"private@example.test"}}',proposedDataJson:'{"displayName":"Linh"}',appliedDataJson:'{"displayName":"Linh","phoneNumber":null}',validationResultJson:'{"status":"VALID"}',appliedByName:'Reviewer',createdAt:'2026-12-04T00:00:00Z',reason:'Verified request'} as DataCorrection
 render(<MemoryRouter><CorrectionComparison correction={correction} /></MemoryRouter>)
 expect(screen.getByRole('heading',{name:'Lan'})).toBeInTheDocument()
 expect(screen.getByRole('cell',{name:'Đã thay đổi'})).toBeInTheDocument()
 expect(screen.getByRole('cell',{name:'Giữ nguyên'})).toBeInTheDocument()
 expect(screen.getByText('Reviewer')).toBeInTheDocument()
 expect(screen.getByText('Verified request')).toBeInTheDocument()
 expect(screen.getByText('Dữ liệu hợp lệ')).toBeInTheDocument()
 expect(screen.getByText(/private@example.test/)).not.toBeVisible()
})
