import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DashboardPage } from './DashboardPage.tsx'
import { userAdminApi } from '../../services/userAdminApi.ts'
import { useAuth } from '../auth/authContextValue.ts'
import { createCurrentUser } from '../../test/testData.ts'
vi.mock('../auth/authContextValue.ts', () => ({ useAuth: vi.fn() }))
vi.mock('../../services/userAdminApi.ts', () => ({ userAdminApi: { getDashboardSummary: vi.fn() } }))
function show() { render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><DashboardPage /></MemoryRouter></QueryClientProvider>) }
describe('DashboardPage', () => {
 beforeEach(() => { vi.clearAllMocks(); vi.mocked(useAuth).mockReturnValue({status:'authenticated',user:createCurrentUser({permissions:['TRAINER_VERIFY']}),signIn:vi.fn(),signOut:vi.fn(),retryBootstrap:vi.fn()}) })
 it('shows loading without fabricated counts', () => { vi.mocked(userAdminApi.getDashboardSummary).mockReturnValue(new Promise(()=>{}));show();expect(screen.getByText('Đang tải dữ liệu tổng quan…')).toBeInTheDocument();expect(screen.queryByText('0')).not.toBeInTheDocument() })
 it('renders real account totals and authorized queue with filtered destination', async () => { vi.mocked(userAdminApi.getDashboardSummary).mockResolvedValue({pendingTrainerApplications:4,totalUsers:150,activeUsers:130,suspendedUsers:3,disabledUsers:5,pendingVerificationUsers:12});show();expect(await screen.findByText('150')).toBeInTheDocument();expect(screen.getByText('4')).toBeInTheDocument();expect(screen.getByRole('link',{name:'Mở hàng đợi'})).toHaveAttribute('href','/trainer-applications?status=PENDING');expect(screen.queryByText('Yêu cầu hỗ trợ mới')).not.toBeInTheDocument() })
 it('keeps unavailable data unknown on API failure', async () => { vi.mocked(userAdminApi.getDashboardSummary).mockRejectedValue(new Error('Network error'));show();expect(await screen.findByText('Không thể tải bảng điều khiển')).toBeInTheDocument();expect(screen.queryByText('0')).not.toBeInTheDocument() })
})
