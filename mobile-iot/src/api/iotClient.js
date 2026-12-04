/**
 * SwiftletCare Mobile IoT API Client
 * Connects directly to INT04 API Gateway (/api/*) with seamless offline Demo Mode fallback.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/$/, '')
const TOKEN_KEY = 'swc_mobile_token'
const USER_KEY = 'swc_mobile_user'
const DEMO_KEY = 'swc_mobile_demo_mode'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function isDemoMode() {
  return localStorage.getItem(DEMO_KEY) === 'true'
}

export function saveSession({ token, user, demo = false }) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  localStorage.setItem(DEMO_KEY, demo ? 'true' : 'false')
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  localStorage.removeItem(DEMO_KEY)
}

async function request(path, options = {}) {
  const token = getToken()
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 10000)

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    })
    const text = await res.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = { detail: text }
    }
    if (!res.ok) {
      const msg = data?.detail || data?.message || `HTTP ${res.status}`
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

/* ---------- Demo Offline Dataset (matches INT04 Seed) ---------- */
export const DEMO_DATA = {
  user: {
    id: 'demo-owner-a',
    full_name: 'Chủ trại Demo A',
    email: 'owner.a.demo@nestmate.dev',
    role: 'FARM_OWNER',
  },
  farms: [
    { id: 'farm-demo-01', name: 'Nhà yến Demo 01', address: 'TP. Hồ Chí Minh' },
  ],
  zones: [
    { id: 'zone-t1', farm_id: 'farm-demo-01', name: 'Tầng 1' },
    { id: 'zone-t2', farm_id: 'farm-demo-01', name: 'Tầng 2' },
  ],
  devices: [
    {
      id: 'SWC-DEMO-NODE-001',
      device_id: 'SWC-DEMO-NODE-001',
      name: 'ESP32 Node Tầng 1',
      farm_id: 'farm-demo-01',
      zone_id: 'zone-t1',
      status: 'ONLINE',
    },
    {
      id: 'SWC-DEMO-NODE-002',
      device_id: 'SWC-DEMO-NODE-002',
      name: 'ESP32 Node Tầng 2',
      farm_id: 'farm-demo-01',
      zone_id: 'zone-t2',
      status: 'ONLINE',
    },
  ],
  alerts: [
    {
      id: 'al-1',
      severity: 'WARNING',
      status: 'OPEN',
      title: 'Độ ẩm Tầng 1 giảm dưới ngưỡng 77%',
      message: 'Cảm biến DHT22 ghi nhận độ ẩm 74.8%. Hệ thống AUTO đã tự động bật máy phun sương.',
      device_id: 'SWC-DEMO-NODE-001',
      created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    },
    {
      id: 'al-2',
      severity: 'INFO',
      status: 'ACKNOWLEDGED',
      title: 'ESP32 Node Tầng 1 kết nối qua WiFiManager',
      message: 'Thiết bị đang gửi telemetry định kỳ mỗi 5 giây qua MQTT Cloud Broker.',
      device_id: 'SWC-DEMO-NODE-001',
      created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    },
  ],
}

export function generateDemoHistory(range = '24h') {
  const count = range === '6h' ? 12 : range === '24h' ? 24 : 21
  const now = Date.now()
  const stepMs = range === '6h' ? 30 * 60 * 1000 : range === '24h' ? 60 * 60 * 1000 : 8 * 60 * 60 * 1000
  return Array.from({ length: count }, (_, idx) => {
    const t = new Date(now - (count - 1 - idx) * stepMs)
    const wave = Math.sin(idx * 0.55)
    return {
      timestamp: t.toISOString(),
      temperature: Number((28.6 + wave * 1.1 + (idx % 3) * 0.15).toFixed(2)),
      humidity: Number((81.5 - wave * 3.8 + ((idx + 1) % 2) * 0.4).toFixed(2)),
      co2: null,
      lux: null,
    }
  })
}

/* ---------- Live API Methods ---------- */
export const iotApi = {
  async login(email, password) {
    const data = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    const token = data?.access_token || data?.token
    const user = data?.user || { email, full_name: email.split('@')[0], role: 'FARM_OWNER' }
    saveSession({ token, user, demo: false })
    return { token, user }
  },

  async getMe() {
    return request('/api/auth/me')
  },

  async getFarms() {
    const data = await request('/api/farms')
    return Array.isArray(data) ? data : data?.items || data?.farms || []
  },

  async getZones(farmId) {
    const data = await request(`/api/farms/${farmId}/zones`)
    return Array.isArray(data) ? data : data?.items || data?.zones || []
  },

  async getDevices() {
    const data = await request('/api/devices')
    return Array.isArray(data) ? data : data?.items || data?.devices || []
  },

  async getPresence() {
    try {
      return await request('/api/iot/devices/presence')
    } catch {
      return null
    }
  },

  async getFarmLatestTelemetry(farmId) {
    return request(`/api/iot/farms/${farmId}/telemetry/latest`)
  },

  async getDeviceLatestTelemetry(deviceId) {
    return request(`/api/iot/devices/${deviceId}/telemetry/latest`)
  },

  async getDeviceHistory(deviceId, hours = 24) {
    const data = await request(`/api/iot/devices/${deviceId}/telemetry?limit=48&hours=${hours}`)
    return Array.isArray(data) ? data : data?.items || data?.records || data?.data || []
  },

  async sendRelayCommand(deviceId, target, state) {
    return request(`/api/iot/devices/${deviceId}/commands/relay`, {
      method: 'POST',
      body: JSON.stringify({ target, state: state ? 1 : 0 }),
    })
  },

  async sendThresholdConfig(deviceId, { targetTemp, targetHum, isAutoMode }) {
    return request(`/api/iot/devices/${deviceId}/commands/config`, {
      method: 'POST',
      body: JSON.stringify({
        targetTemp: Number(targetTemp),
        targetHum: Number(targetHum),
        isAutoMode: Boolean(isAutoMode),
      }),
    })
  },

  async getAlerts() {
    const data = await request('/api/v1/alerts')
    return Array.isArray(data) ? data : data?.items || data?.alerts || []
  },

  async acknowledgeAlert(alertId) {
    return request(`/api/v1/alerts/${alertId}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
  },

  async resolveAlert(alertId) {
    return request(`/api/v1/alerts/${alertId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
  },
}
