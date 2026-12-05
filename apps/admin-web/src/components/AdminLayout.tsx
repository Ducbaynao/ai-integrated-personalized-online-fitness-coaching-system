import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/authContextValue.ts'
import { PrivilegedAccessBanner } from '../features/privileged-access/PrivilegedAccessBanner.tsx'
import { AdminIcon } from './AdminIcon.tsx'
import { canNavigate, navigation } from './adminNavigation.ts'
export function AdminLayout() {
  const auth = useAuth()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [account, setAccount] = useState(false)
  const menuRef = useRef<HTMLButtonElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const accountRef = useRef<HTMLDivElement>(null)
  const current = navigation
    .flatMap((g) => g.items)
    .filter((i) => i.to !== '/' && (location.pathname.startsWith(i.to) || (i.to === '/ai/operations' && location.pathname.startsWith('/ai/runs/'))))
    .at(-1)
  const group =
    navigation.find((g) => g.items.some((i) => i === current))?.label ??
    'Tổng quan'
  useEffect(() => {
    if (!account) return
    const close = (event: MouseEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) setAccount(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [account])
  useEffect(() => {
    if (!drawer) return
    const previous = document.activeElement as HTMLElement | null
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    navRef.current?.querySelector<HTMLElement>('button, a')?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(false)
        return
      }
      if (e.key !== 'Tab') return
      const nodes = [
        ...(navRef.current?.querySelectorAll<HTMLElement>('button, a') ?? []),
      ].filter((node) => node.getClientRects().length > 0)
      const first = nodes[0],
        last = nodes.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', key)
      previous?.focus()
    }
  }, [drawer])
  return (
    <div
      className={`app-shell ${collapsed ? 'app-shell--collapsed' : ''} ${drawer ? 'app-shell--drawer' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setAccount(false)
      }}
    >
      <a className="skip-link" href="#main-content">
        Đến nội dung chính
      </a>
      {drawer && <div className="nav-scrim" onClick={() => setDrawer(false)} />}
      <aside
        className="sidebar"
        ref={navRef}
        aria-label="Thanh quản trị"
        {...(drawer ? { role: 'dialog', 'aria-modal': true } : {})}
      >
        <NavLink className="brand" to="/" aria-label="GymStar Admin">
          <span className="brand-mark">
            G<span>✦</span>
          </span>
          <span className="brand-text">
            GymStar<small>ADMIN WORKSPACE</small>
          </span>
        </NavLink>
        <button
          className="icon-button drawer-close"
          aria-label="Đóng điều hướng"
          onClick={() => setDrawer(false)}
        >
          <AdminIcon name="close" />
        </button>
        <nav aria-label="Điều hướng quản trị">
          {navigation.map((g) => {
            const items = g.items.filter((i) =>
              canNavigate(auth.user, i.permission),
            )
            return items.length ? (
              <div className="nav-group" key={g.label}>
                <p className="nav-group-label">{g.label}</p>
                {items.map((i) => (
                  <NavLink
                    onClick={() => {
                      setDrawer(false)
                      setAccount(false)
                    }}
                    key={i.to}
                    to={i.to}
                    end={i.to === '/'}
                    title={collapsed ? i.label : undefined}
                  >
                    <AdminIcon name={i.icon} />
                    <span>{i.label}</span>
                  </NavLink>
                ))}
              </div>
            ) : null
          })}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-caption">Không gian quản trị nền tảng</span>
          <button
            className="icon-button collapse-button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={
              collapsed
                ? 'Mở rộng thanh điều hướng'
                : 'Thu gọn thanh điều hướng'
            }
            aria-expanded={!collapsed}
          >
            <AdminIcon name="collapse" />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="app-header">
          <button
            ref={menuRef}
            className="icon-button drawer-toggle"
            aria-label="Mở điều hướng"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <AdminIcon name="menu" />
          </button>
          <div className="breadcrumb">
            <span>GymStar Admin</span>
            <span aria-hidden="true">/</span>
            <strong>{current?.label ?? group}</strong>
          </div>
          <div className="account-menu" ref={accountRef}>
            <button
              className="account-trigger"
              aria-expanded={account}
              aria-controls="account-panel"
              onClick={() => setAccount((v) => !v)}
            >
              <span className="avatar">
                {auth.user?.displayName?.slice(0, 1).toUpperCase()}
              </span>
              <span className="account-name">
                {auth.user?.displayName}
                <small>Quản trị viên</small>
              </span>
              <span aria-hidden="true">⌄</span>
            </button>
            {account && (
              <div id="account-panel" className="account-panel">
                <strong>{auth.user?.displayName}</strong>
                <p>{auth.user?.email}</p>
                <p className="muted">
                  {auth.user?.permissions.length} quyền hiệu lực
                </p>
                <button
                  className="button-secondary"
                  onClick={() => void auth.signOut()}
                >
                  <AdminIcon name="logout" /> Đăng xuất
                </button>
              </div>
            )}
          </div>
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          {auth.user?.permissions.includes('PRIVILEGED_ACCESS_MANAGE') && (
            <PrivilegedAccessBanner />
          )}
          <Outlet />
        </main>
        <footer className="workspace-footer">
          GymStar{' '}
          <span>
            Quản trị có kiểm soát · Mọi thay đổi nhạy cảm được ghi vết
          </span>
        </footer>
      </div>
    </div>
  )
}
