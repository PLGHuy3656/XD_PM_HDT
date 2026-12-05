import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Cpu,
  Home,
  LogOut,
  RefreshCw,
  Thermometer,
} from 'lucide-react'
import {
  DEMO_DATA,
  clearSession,
  generateDemoHistory,
  getSavedUser,
  getToken,
  iotApi,
  isDemoMode,
} from './api/iotClient.js'
import LoginPage from './pages/LoginPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import EnvironmentPage from './pages/EnvironmentPage.jsx'
import DevicesPage from './pages/DevicesPage.jsx'
import AlertsPage from './pages/AlertsPage.jsx'

function normalizeTelemetry(raw, presence = null) {
  if (!raw) return null
  const metrics = raw.metrics || {
    temperature: raw.temperature ?? null,
    humidity: raw.humidity ?? null,
    co2: raw.co2 ?? null,
    lux: raw.lux ?? null,
  }
  const actuators = raw.actuators || {
    misting: Boolean(raw.misting),
    fan: Boolean(raw.fan),
    heater: Boolean(raw.heater),
    alarm: Boolean(raw.alarm),
  }
  const state = {
    mode: raw.state?.mode || raw.mode || 'AUTO',
    networkRssi: raw.state?.networkRssi ?? raw.networkRssi ?? raw.rssi ?? null,
    freeHeap: raw.state?.freeHeap ?? presence?.freeHeap ?? raw.freeHeap ?? null,
  }
  const sensors = raw.metricSources || raw.provenance?.sensors || {}
  const onlineFromPresence = presence?.status ? presence.status === 'ONLINE' : raw.online !== false
  return {
    online: onlineFromPresence,
    presenceStatus: presence?.status || (onlineFromPresence ? 'ONLINE' : 'OFFLINE'),
    timestamp: raw.receivedAt || raw.received_at || raw.timestamp || raw.recorded_at || null,
    metrics,
    actuators,
    state,
    provenance: {
      source: raw.provenance?.source || 'MIXED',
      sensors,
    },
  }
}

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getSavedUser() : null))
  const [demoMode, setDemoMode] = useState(() => isDemoMode())
  const [activeTab, setActiveTab] = useState('dashboard')

  const [farms, setFarms] = useState([])
  const [selectedFarmId, setSelectedFarmId] = useState('')
  const [zones, setZones] = useState([])
  const [selectedZoneId, setSelectedZoneId] = useState('')
  const [devices, setDevices] = useState([])

  const [telemetry, setTelemetry] = useState(null)
  const [history, setHistory] = useState([])
  const [timeRange, setTimeRange] = useState('24h')
  const [alerts, setAlerts] = useState([])

  const [refreshing, setRefreshing] = useState(false)
  const [pendingRelay, setPendingRelay] = useState('')
  const [savingConfig, setSavingConfig] = useState(false)
  const [toast, setToast] = useState(null)

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3200)
  }, [])

  const activeDevice = useMemo(() => {
    if (!devices.length) return null
    const inZone = devices.find((d) => String(d.zone_id) === String(selectedZoneId))
    if (inZone) return inZone
    const inFarm = devices.find((d) => String(d.farm_id) === String(selectedFarmId))
    return inFarm || devices[0]
  }, [devices, selectedFarmId, selectedZoneId])

  const activeDeviceId =
    activeDevice?.device_code ||
    activeDevice?.device_id ||
    activeDevice?.node_id ||
    activeDevice?.id ||
    'SWC-DEMO-NODE-001'

  /* ---------- Reload Zones when user switches Farm ---------- */
  useEffect(() => {
    if (!user || demoMode || !selectedFarmId) return
    let cancelled = false
    iotApi
      .getZones(selectedFarmId)
      .then((zoneList) => {
        if (cancelled) return
        setZones(zoneList)
        setSelectedZoneId((prev) =>
          zoneList.some((z) => String(z.id) === String(prev)) ? prev : zoneList[0]?.id || ''
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [user, demoMode, selectedFarmId])

  /* ---------- Load Farms / Zones / Devices ---------- */
  useEffect(() => {
    if (!user) return

    if (demoMode) {
      setFarms(DEMO_DATA.farms)
      setSelectedFarmId(DEMO_DATA.farms[0].id)
      setZones(DEMO_DATA.zones)
      setSelectedZoneId(DEMO_DATA.zones[0].id)
      setDevices(DEMO_DATA.devices)
      setAlerts(DEMO_DATA.alerts)
      setTelemetry({
        online: true,
        timestamp: new Date().toISOString(),
        metrics: { temperature: 28.4, humidity: 80.2, co2: null, lux: null },
        actuators: { misting: true, fan: false, heater: false, alarm: false },
        state: { mode: 'AUTO', networkRssi: -68, freeHeap: 221800 },
        provenance: {
          source: 'PHYSICAL',
          sensors: {
            temperature: 'PHYSICAL',
            humidity: 'PHYSICAL',
            co2: 'UNAVAILABLE',
            lux: 'UNAVAILABLE',
          },
        },
      })
      setHistory(generateDemoHistory(timeRange))
      return
    }

    let cancelled = false
    async function loadMeta() {
      try {
        const [farmList, deviceList, alertList] = await Promise.all([
          iotApi.getFarms(),
          iotApi.getDevices(),
          iotApi.getAlerts().catch(() => []),
        ])
        if (cancelled) return
        setFarms(farmList)
        setDevices(deviceList)
        setAlerts(alertList)
        if (farmList.length > 0) {
          const fid = farmList[0].id
          setSelectedFarmId(fid)
          const zoneList = await iotApi.getZones(fid).catch(() => [])
          if (!cancelled) {
            setZones(zoneList)
            if (zoneList.length > 0) setSelectedZoneId(zoneList[0].id)
          }
        }
      } catch (err) {
        if (!cancelled) showToast(`Lỗi tải dữ liệu: ${err.message}`, 'error')
      }
    }
    loadMeta()
    return () => {
      cancelled = true
    }
  }, [user, demoMode, showToast])

  /* ---------- Refresh Telemetry (every 5s, synced with ESP32 cycle) ---------- */
  const fetchTelemetry = useCallback(async () => {
    if (!user) return
    if (demoMode) {
      setTelemetry((prev) => {
        if (!prev) return prev
        const nextTemp = Number((prev.metrics.temperature + (Math.random() - 0.5) * 0.3).toFixed(2))
        const nextHum = Number((prev.metrics.humidity + (Math.random() - 0.5) * 0.6).toFixed(2))
        return {
          ...prev,
          timestamp: new Date().toISOString(),
          metrics: { ...prev.metrics, temperature: nextTemp, humidity: nextHum },
        }
      })
      return
    }

    if (!activeDeviceId) return
    setRefreshing(true)
    try {
      const hours = timeRange === '6h' ? 6 : timeRange === '7d' ? 168 : 24
      const [latest, hist, presenceAll] = await Promise.all([
        iotApi.getDeviceLatestTelemetry(activeDeviceId).catch(() => null),
        iotApi.getDeviceHistory(activeDeviceId, hours).catch(() => []),
        iotApi.getPresence().catch(() => null),
      ])
      const presenceList = Array.isArray(presenceAll)
        ? presenceAll
        : presenceAll?.devices || presenceAll?.items || []
      const devicePresence = presenceList.find(
        (p) => String(p.deviceId || p.device_id) === String(activeDeviceId)
      )
      if (latest) {
        setTelemetry(normalizeTelemetry(latest, devicePresence))
      } else {
        setTelemetry((prev) =>
          prev ? { ...prev, online: false } : { online: false, metrics: {}, actuators: {}, state: {} }
        )
      }
      if (Array.isArray(hist) && hist.length > 0) {
        setHistory(
          hist.map((row) => ({
            timestamp: row.receivedAt || row.received_at || row.timestamp || row.recorded_at,
            temperature: row.metrics?.temperature ?? row.temperature ?? null,
            humidity: row.metrics?.humidity ?? row.humidity ?? null,
            co2: row.metrics?.co2 ?? row.co2 ?? null,
            lux: row.metrics?.lux ?? row.lux ?? null,
          }))
        )
      }
    } finally {
      setRefreshing(false)
    }
  }, [user, demoMode, activeDeviceId, timeRange])

  useEffect(() => {
    if (!user) return
    if (demoMode) {
      setHistory(generateDemoHistory(timeRange))
    } else {
      fetchTelemetry()
    }
    const timer = setInterval(fetchTelemetry, 5000)
    return () => clearInterval(timer)
  }, [user, demoMode, timeRange, fetchTelemetry])

  /* ---------- Relay & Config Actions ---------- */
  const handleToggleRelay = async (target, nextState) => {
    setPendingRelay(target)
    try {
      if (!demoMode) {
        await iotApi.sendRelayCommand(activeDeviceId, target, nextState)
      }
      setTelemetry((prev) => ({
        ...prev,
        actuators: { ...(prev?.actuators || {}), [target]: nextState },
        state: { ...(prev?.state || {}), mode: 'MANUAL' },
      }))
      showToast(`Đã gửi lệnh ${nextState ? 'BẬT' : 'TẮT'} ${target} xuống ${activeDeviceId}`)
    } catch (err) {
      showToast(`Gửi lệnh thất bại: ${err.message}`, 'error')
    } finally {
      setPendingRelay('')
    }
  }

  const handleSaveConfig = async (cfg) => {
    setSavingConfig(true)
    try {
      if (!demoMode) {
        await iotApi.sendThresholdConfig(activeDeviceId, cfg)
      }
      setTelemetry((prev) => ({
        ...prev,
        state: { ...(prev?.state || {}), mode: cfg.isAutoMode ? 'AUTO' : 'MANUAL' },
      }))
      showToast(
        `Đã cập nhật chế độ ${cfg.isAutoMode ? 'AUTO' : 'MANUAL'} (${cfg.targetTemp}°C / ${cfg.targetHum}%)`
      )
    } catch (err) {
      showToast(`Lưu cấu hình thất bại: ${err.message}`, 'error')
    } finally {
      setSavingConfig(false)
    }
  }

  const handleAcknowledge = async (id) => {
    try {
      if (!demoMode) await iotApi.acknowledgeAlert(id)
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'ACKNOWLEDGED' } : a)))
      showToast('Đã xác nhận cảnh báo')
    } catch (err) {
      showToast(`Lỗi: ${err.message}`, 'error')
    }
  }

  const handleResolve = async (id) => {
    try {
      if (!demoMode) await iotApi.resolveAlert(id)
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'RESOLVED' } : a)))
      showToast('Đã đánh dấu xử lý xong')
    } catch (err) {
      showToast(`Lỗi: ${err.message}`, 'error')
    }
  }

  const handleLogout = () => {
    clearSession()
    setUser(null)
    setDemoMode(false)
    setActiveTab('dashboard')
  }

  if (!user) {
    return (
      <div className="app-shell">
        <LoginPage
          onAuthenticated={({ user: u, demo }) => {
            setUser(u)
            setDemoMode(demo)
          }}
        />
      </div>
    )
  }

  const openAlertCount = alerts.filter((a) => String(a.status || 'OPEN').toUpperCase() !== 'RESOLVED').length

  return (
    <div className="app-shell">
      {/* Sticky Top Header */}
      <header className="mobile-header">
        <div className="header-brand">
          <img src="/Logo.png" alt="NestMate" className="header-logo" />
          <div>
            <div className="header-title">NestMate IoT</div>
            <div className="header-sub">
              <span className={`status-dot ${telemetry?.online ? 'online' : 'offline'}`} />
              <span>{demoMode ? 'Chế độ Xem thử' : user.full_name || user.email}</span>
            </div>
          </div>
        </div>

        <div className="header-actions">
          <button type="button" className="icon-btn" onClick={fetchTelemetry} aria-label="Làm mới">
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          </button>
          <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Đăng xuất">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Toast */}
      {toast && <div className={`toast ${toast.type === 'error' ? 'error' : ''}`}>{toast.message}</div>}

      {/* Main Scrollable Content */}
      <main className="mobile-content">
        {/* Farm & Zone Selectors */}
        <div className="selector-strip">
          <div className="select-pill">
            <label htmlFor="farm-select">Nhà yến</label>
            <select
              id="farm-select"
              value={selectedFarmId}
              onChange={(e) => setSelectedFarmId(e.target.value)}
            >
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="select-pill">
            <label htmlFor="zone-select">Khu vực</label>
            <select
              id="zone-select"
              value={selectedZoneId}
              onChange={(e) => setSelectedZoneId(e.target.value)}
            >
              {zones.length > 0 ? (
                zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))
              ) : (
                <option value="">Tầng 1</option>
              )}
            </select>
          </div>
        </div>

        {activeTab === 'dashboard' && (
          <DashboardPage
            activeDevice={activeDevice}
            telemetry={telemetry}
            alerts={alerts}
            demoMode={demoMode}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'environment' && (
          <EnvironmentPage
            telemetry={telemetry}
            history={history}
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
          />
        )}

        {activeTab === 'devices' && (
          <DevicesPage
            activeDevice={activeDevice}
            telemetry={telemetry}
            pendingRelay={pendingRelay}
            savingConfig={savingConfig}
            onToggleRelay={handleToggleRelay}
            onSaveConfig={handleSaveConfig}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsPage
            alerts={alerts}
            onAcknowledge={handleAcknowledge}
            onResolve={handleResolve}
          />
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="bottom-nav" aria-label="Điều hướng chính">
        <button
          type="button"
          className={`nav-item ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <Home size={20} />
          <span>Tổng quan</span>
        </button>

        <button
          type="button"
          className={`nav-item ${activeTab === 'environment' ? 'active' : ''}`}
          onClick={() => setActiveTab('environment')}
        >
          <Thermometer size={20} />
          <span>Môi trường</span>
        </button>

        <button
          type="button"
          className={`nav-item ${activeTab === 'devices' ? 'active' : ''}`}
          onClick={() => setActiveTab('devices')}
        >
          <Cpu size={20} />
          <span>Thiết bị</span>
        </button>

        <button
          type="button"
          className={`nav-item ${activeTab === 'alerts' ? 'active' : ''}`}
          onClick={() => setActiveTab('alerts')}
        >
          <AlertTriangle size={20} />
          <span>Cảnh báo</span>
          {openAlertCount > 0 && <span className="nav-badge">{openAlertCount}</span>}
        </button>
      </nav>
    </div>
  )
}
