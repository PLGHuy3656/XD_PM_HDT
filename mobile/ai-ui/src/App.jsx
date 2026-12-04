import { useCallback, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  ShieldCheck,
  VideoOff,
  X,
} from 'lucide-react'
import { useAuth } from './hooks/useAuth.js'
import { formatRelativeTime } from './hooks/useCameraAiRuntime.js'
import SwiftletsModule from './features/swiftlets/SwiftletsModule.jsx'

function getInitials(raw) {
  const parts = String(raw || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'U'
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function AccountSheet({ open, onClose, auth }) {
  const [email, setEmail] = useState('owner.a.demo@nestmate.dev')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)

  if (!open) return null

  async function handleSubmit(e) {
    e.preventDefault()
    const ok = await auth.login(email, password)
    if (ok) {
      setPassword('')
      onClose()
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        role="dialog"
        aria-label={auth.isAuthenticated ? 'Thông tin tài khoản' : 'Đăng nhập'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div>
            <h3>{auth.isAuthenticated ? 'Tài khoản Chủ trại' : 'Đăng nhập'}</h3>
            <p>
              {auth.isAuthenticated
                ? 'Đã xác thực JWT với API Gateway INT05'
                : 'Đăng nhập để kết nối Camera AI và sự kiện nhà yến'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn-ghost"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {auth.isAuthenticated && auth.user ? (
            <div className="account-info-box">
              <div className="account-row">
                <div className="avatar-lg">
                  {getInitials(auth.user.full_name || auth.user.email)}
                </div>
                <div>
                  <strong>{auth.user.full_name || auth.user.email}</strong>
                  <p>{auth.user.email}</p>
                </div>
              </div>
              <div className="role-pills">
                {(auth.user.roles || []).map((r) => (
                  <span key={r} className="role-pill">
                    {r}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="btn-danger-outline full-width"
                onClick={() => {
                  auth.logout()
                  onClose()
                }}
              >
                <LogOut size={16} />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <form className="login-form" onSubmit={handleSubmit}>
              <label className="field-group">
                <span>Email chủ trại</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner.a.demo@nestmate.dev"
                />
              </label>

              <label className="field-group">
                <span>Mật khẩu</span>
                <div className="pwd-input-wrap">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                  />
                  <button
                    type="button"
                    className="pwd-toggle"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    {showPwd ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>

              {auth.error && <div className="inline-note error">{auth.error}</div>}

              <button
                type="submit"
                className="btn-primary full-width"
                disabled={auth.loading}
              >
                {auth.loading ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}

function NotificationsSheet({ open, onClose, isAuthenticated, runtime, onRequestLogin }) {
  if (!open) return null

  const liveAlerts = runtime?.liveNotifications || []
  const running = Boolean(runtime?.running)

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        role="dialog"
        aria-label="Thông báo AI và thiên địch"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div>
            <h3>Thông báo AI & Thiên địch</h3>
            <p>Đồng bộ thời gian thực với phiên Camera AI đang chạy</p>
          </div>
          <button
            type="button"
            className="icon-btn-ghost"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {!isAuthenticated ? (
            <div className="state-box">
              <span>Đăng nhập để xem thông báo AI từ nhà yến của bạn.</span>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose()
                  onRequestLogin()
                }}
              >
                Đăng nhập ngay
              </button>
            </div>
          ) : !running ? (
            <div className="state-box">
              <VideoOff size={18} />
              <span>
                Chưa có phiên Camera AI đang chạy. Bấm nút (+) để chạy Video mẫu 15s, Video kiểm
                thử hoặc tải MP4 để nhận cảnh báo thiên địch thời gian thực.
              </span>
            </div>
          ) : liveAlerts.length === 0 ? (
            <div className="state-box success">
              <ShieldCheck size={18} />
              <span>
                Camera AI đang hoạt động ({runtime.sourceShort}) — chưa phát hiện thiên địch trong
                phiên này.
              </span>
            </div>
          ) : (
            <div className="notif-list">
              <div className="notif-list-head">
                <strong>Phát hiện phiên hiện tại ({liveAlerts.length})</strong>
                <button
                  type="button"
                  className="btn-dismiss"
                  onClick={() => runtime?.clearLive?.()}
                >
                  Đã hiểu tất cả
                </button>
              </div>
              {liveAlerts.map((a) => (
                <div key={a.id} className="predator-banner">
                  <AlertTriangle size={18} className="predator-icon" />
                  <div className="predator-text">
                    <strong>{a.title}</strong>
                    <span>
                      Độ tin cậy {a.confidence}%
                      {a.frameId != null ? ` · Frame #${a.frameId}` : ''} ·{' '}
                      {formatRelativeTime(a.capturedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function App() {
  const auth = useAuth()
  const [accountOpen, setAccountOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [runtimeSummary, setRuntimeSummary] = useState(null)

  const handleRuntimeChange = useCallback((summary) => {
    setRuntimeSummary(summary)
  }, [])

  const unreadCount = auth.isAuthenticated ? runtimeSummary?.unreadCount || 0 : 0

  return (
    <div className="app-viewport">
      <div className="app-shell">
        <header className="mobile-header">
          <div className="brand-left">
            <div className="brand-logo-box">
              <img src="/Logo.png" alt="SwiftletCare Logo" />
            </div>
            <div className="brand-titles">
              <span className="brand-eyebrow">AI VISION & AUDIO</span>
              <h1>Giám sát chim yến</h1>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className={`header-bell-btn ${unreadCount > 0 ? 'has-alert' : ''}`}
              onClick={() => {
                runtimeSummary?.markRead?.()
                setNotifOpen(true)
              }}
              aria-label="Thông báo AI và thiên địch"
            >
              <Bell size={19} />
              {unreadCount > 0 && (
                <span className="bell-badge">
                  {unreadCount > 9 ? '+9' : `+${unreadCount}`}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`header-account-btn ${auth.isAuthenticated ? 'logged-in' : ''}`}
              onClick={() => setAccountOpen(true)}
              aria-label={auth.isAuthenticated ? 'Tài khoản' : 'Đăng nhập'}
            >
              {auth.isAuthenticated && auth.user ? (
                <>
                  <span>{getInitials(auth.user.full_name || auth.user.email)}</span>
                  <i className="online-indicator" />
                </>
              ) : (
                <LogIn size={18} />
              )}
            </button>
          </div>
        </header>

        <main className="mobile-main">
          {auth.checking ? (
            <div className="loading-box">Đang kiểm tra phiên đăng nhập…</div>
          ) : !auth.isAuthenticated ? (
            <section className="card login-gate-card">
              <h2>Đăng nhập Chủ nhà yến</h2>
              <p>
                Đăng nhập để kết nối danh sách Nhà yến, Camera AI, số liệu đếm chim và hệ thống 2
                kênh loa nhà yến.
              </p>
              <button
                type="button"
                className="btn-primary full-width"
                onClick={() => setAccountOpen(true)}
              >
                <LogIn size={16} />
                <span>Đăng nhập ngay</span>
              </button>
            </section>
          ) : (
            <SwiftletsModule onAiRuntimeChange={handleRuntimeChange} />
          )}
        </main>

        <AccountSheet
          open={accountOpen}
          onClose={() => setAccountOpen(false)}
          auth={auth}
        />

        <NotificationsSheet
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          isAuthenticated={auth.isAuthenticated}
          runtime={runtimeSummary}
          onRequestLogin={() => setAccountOpen(true)}
        />
      </div>
    </div>
  )
}

export default App
