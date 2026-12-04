import React, { useState } from 'react'
import { ArrowRight, Eye, EyeOff, Wifi } from 'lucide-react'
import { DEMO_DATA, iotApi, saveSession } from '../api/iotClient.js'

export default function LoginPage({ onAuthenticated }) {
  const [email, setEmail] = useState('owner.a.demo@nestmate.dev')
  const [password, setPassword] = useState('owner_demo_password_2026')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const session = await iotApi.login(email.trim(), password)
      onAuthenticated({ user: session.user, demo: false })
    } catch (err) {
      setError(`Không kết nối được Gateway (${err.message}). Bạn có thể bật Docker INT05 (:58000) hoặc dùng chế độ Xem thử bên dưới.`)
    } finally {
      setLoading(false)
    }
  }

  const handleDemoEnter = () => {
    saveSession({ token: 'demo-token', user: DEMO_DATA.user, demo: true })
    onAuthenticated({ user: DEMO_DATA.user, demo: true })
  }

  return (
    <div className="login-screen">
      <div>
        <img src="/Logo.png" alt="NestMate" className="login-logo" />
        <div className="pill gold" style={{ marginTop: 10 }}>
          <Wifi size={12} /> IoT Mobile Controller
        </div>
      </div>

      <div>
        <h1 className="login-heading">Đăng nhập</h1>
        <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 4 }}>
          Giám sát cảm biến ESP32 & điều khiển thiết bị nhà yến từ xa.
        </p>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner.a.demo@nestmate.dev"
            required
          />
        </div>

        <div className="field">
          <label htmlFor="password">Mật khẩu</label>
          <div style={{ position: 'relative' }}>
            <input
              id="password"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ paddingRight: 44 }}
              required
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              aria-label="Hiện/ẩn mật khẩu"
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                border: 'none',
                background: 'transparent',
                color: 'var(--color-text-muted)',
                cursor: 'pointer',
              }}
            >
              {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? 'Đang kết nối...' : 'Đăng nhập'}
          {!loading && <ArrowRight size={17} />}
        </button>
      </form>

      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
        <button type="button" className="btn btn-outline" onClick={handleDemoEnter}>
          Xem thử giao diện Offline (Demo IoT)
        </button>
        <span style={{ fontSize: 11.5, color: 'var(--color-text-muted)' }}>
          Đồng bộ với hệ thống SwiftletCare INT05 (Gateway :58000)
        </span>
      </div>
    </div>
  )
}
