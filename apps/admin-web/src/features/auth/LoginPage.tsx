import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { StatePanel } from '../../components/StatePanel.tsx'
import { ApiError } from '../../services/apiClient.ts'
import { useAuth } from './authContextValue.ts'

interface LoginLocationState {
  from?: { pathname?: string; search?: string }
}

export function LoginPage() {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  if (auth.status === 'loading') {
    return <StatePanel title="Đang kiểm tra phiên đăng nhập…" />
  }

  if (auth.status === 'error') {
    return (
      <StatePanel
        title="Không thể kiểm tra phiên đăng nhập"
        description="Vui lòng kiểm tra kết nối mạng rồi thử lại."
        action={<button onClick={auth.retryBootstrap}>Thử lại</button>}
        tone="danger"
      />
    )
  }

  if (auth.status === 'authenticated') {
    return <Navigate to="/" replace />
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setErrorMessage(null)
    try {
      await auth.signIn(email, password)
      const state = location.state as LoginLocationState | null
      const destination = state?.from?.pathname
        ? `${state.from.pathname}${state.from.search ?? ''}`
        : '/'
      navigate(destination, { replace: true })
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof ApiError && error.status === 0
          ? 'Không thể kết nối đến hệ thống. Vui lòng thử lại.'
          : 'Email hoặc mật khẩu không chính xác.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-intro"><a className="brand" href="/login"><img className="brand-mark" src="/gymstar.png" alt="" />GymStar Admin</a><p className="eyebrow">KHÔNG GIAN QUẢN TRỊ</p><h2>Vận hành tốt hơn.<br />Đồng hành xa hơn.</h2><p>Quản lý cộng đồng, nội dung và chất lượng dịch vụ GymStar trong một không gian thống nhất.</p><div className="login-principles"><span>Nội dung đáng tin cậy</span><span>Quyền truy cập rõ ràng</span><span>Lịch sử được bảo toàn</span></div></div><form className="login-card" onSubmit={handleSubmit}>
        <p className="eyebrow">GYMSTAR ADMIN</p>
        <h1>Đăng nhập</h1>
        <p className="muted">Chào mừng trở lại. Sử dụng tài khoản quản trị được cấp để tiếp tục.</p>

        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />

        <label htmlFor="password">Mật khẩu</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        {errorMessage ? <p className="form-error" role="alert">{errorMessage}</p> : null}
        <button type="submit" disabled={submitting}>
          {submitting ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
      </form>
    </main>
  )
}
