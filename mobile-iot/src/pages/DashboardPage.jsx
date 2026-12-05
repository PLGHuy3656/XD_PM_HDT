import React from 'react'
import {
  AlertTriangle,
  CloudFog,
  Cpu,
  Droplets,
  Fan,
  Flame,
  BellRing,
  Sun,
  Thermometer,
  Wifi,
  Wind,
} from 'lucide-react'

const ACTUATOR_META = [
  { key: 'misting', label: 'Phun sương', icon: CloudFog },
  { key: 'fan', label: 'Quạt hút', icon: Fan },
  { key: 'heater', label: 'Đèn sưởi', icon: Flame },
  { key: 'alarm', label: 'Báo động', icon: BellRing },
]

export default function DashboardPage({
  activeDevice,
  telemetry,
  alerts,
  demoMode,
  onNavigate,
}) {
  const isOnline = Boolean(telemetry?.online)
  const temp = telemetry?.metrics?.temperature
  const hum = telemetry?.metrics?.humidity
  const co2 = telemetry?.metrics?.co2
  const lux = telemetry?.metrics?.lux
  const mode = telemetry?.state?.mode || 'AUTO'
  const rssi = telemetry?.state?.networkRssi
  const source = telemetry?.provenance?.source

  const openAlerts = alerts.filter((a) => String(a.status || 'OPEN').toUpperCase() !== 'RESOLVED')

  return (
    <>
      {/* Hero Node Card */}
      <div className="card card-navy">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
              <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#f0ce8e', letterSpacing: '0.03em' }}>
                {isOnline ? 'ĐANG KẾT NỐI TRỰC TUYẾN' : 'CHƯA CÓ TÍN HIỆU'}
              </span>
            </div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>
              {activeDevice?.name || activeDevice?.device_id || 'ESP32 Node'}
            </div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 2 }}>
              ID: {activeDevice?.device_id || 'SWC-DEMO-NODE-001'}
            </div>
          </div>

          <span className="pill gold">{mode}</span>
        </div>

        <div
          style={{
            display: 'flex',
            gap: 12,
            marginTop: 14,
            paddingTop: 12,
            borderTop: '1px solid rgba(255,255,255,0.14)',
            fontSize: 11.5,
            color: 'rgba(255,255,255,0.85)',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Wifi size={13} color="#e7bd72" />
            RSSI: {rssi !== undefined && rssi !== null ? `${rssi} dBm` : '--'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Cpu size={13} color="#e7bd72" />
            Nguồn: {source === 'PHYSICAL' ? 'Cảm biến thật' : demoMode ? 'Demo Offline' : 'Mô phỏng ESP32'}
          </span>
        </div>
      </div>

      {/* Quick 4-Sensor Overview */}
      <div>
        <div className="section-heading">
          <h2>Chỉ số môi trường hiện tại</h2>
          <button
            type="button"
            onClick={() => onNavigate('environment')}
            style={{ border: 'none', background: 'none', color: 'var(--color-gold-700)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Xem biểu đồ →
          </button>
        </div>

        <div className="sensor-grid">
          <div className="sensor-card active" onClick={() => onNavigate('environment')}>
            <div className="sensor-card-top">
              <span className="sensor-icon"><Thermometer size={16} /></span>
              <span className={`pill ${getTempPill(temp).tone}`}>{getTempPill(temp).label}</span>
            </div>
            <span className="sensor-label">Nhiệt độ</span>
            <div className="sensor-value">
              {fmt(temp)}<span className="unit">°C</span>
            </div>
            <span className="sensor-meta">Ngưỡng 27–31°C</span>
          </div>

          <div className="sensor-card" onClick={() => onNavigate('environment')}>
            <div className="sensor-card-top">
              <span className="sensor-icon"><Droplets size={16} /></span>
              <span className={`pill ${getHumPill(hum).tone}`}>{getHumPill(hum).label}</span>
            </div>
            <span className="sensor-label">Độ ẩm</span>
            <div className="sensor-value">
              {fmt(hum)}<span className="unit">%</span>
            </div>
            <span className="sensor-meta">Ngưỡng 75–90%</span>
          </div>

          <div className="sensor-card" onClick={() => onNavigate('environment')}>
            <div className="sensor-card-top">
              <span className="sensor-icon"><Wind size={16} /></span>
              <span className="pill muted">{co2 == null ? 'Không có CB' : 'Ổn định'}</span>
            </div>
            <span className="sensor-label">CO₂</span>
            <div className="sensor-value">
              {co2 == null ? '--' : Math.round(co2)}<span className="unit">ppm</span>
            </div>
            <span className="sensor-meta">Ngưỡng 400–1000 ppm</span>
          </div>

          <div className="sensor-card" onClick={() => onNavigate('environment')}>
            <div className="sensor-card-top">
              <span className="sensor-icon"><Sun size={16} /></span>
              <span className="pill muted">{lux == null ? 'Không có CB' : 'Ổn định'}</span>
            </div>
            <span className="sensor-label">Ánh sáng</span>
            <div className="sensor-value">
              {lux == null ? '--' : Number(lux).toFixed(2)}<span className="unit">lux</span>
            </div>
            <span className="sensor-meta">Ngưỡng 50–180 lux</span>
          </div>
        </div>
      </div>

      {/* Actuators Summary */}
      <div className="card">
        <div className="section-heading">
          <h2>Trạng thái 4 thiết bị (Relay)</h2>
          <button
            type="button"
            onClick={() => onNavigate('devices')}
            style={{ border: 'none', background: 'none', color: 'var(--color-gold-700)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Điều khiển →
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {ACTUATOR_META.map(({ key, label, icon: Icon }) => {
            const on = Boolean(telemetry?.actuators?.[key])
            return (
              <div
                key={key}
                onClick={() => onNavigate('devices')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 11px',
                  borderRadius: 12,
                  background: on ? 'var(--color-gold-50)' : 'var(--color-cream-50)',
                  border: `1px solid ${on ? 'var(--border-gold)' : 'var(--border-warm)'}`,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700 }}>
                  <Icon size={15} color={on ? '#a96f16' : '#758696'} />
                  {label}
                </span>
                <span className={`pill ${on ? 'success' : 'muted'}`}>{on ? 'BẬT' : 'TẮT'}</span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Latest Alert Preview */}
      <div className="card">
        <div className="section-heading">
          <h2>Cảnh báo gần đây ({openAlerts.length})</h2>
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            style={{ border: 'none', background: 'none', color: 'var(--color-gold-700)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Tất cả →
          </button>
        </div>

        {openAlerts.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', padding: '6px 0' }}>
            Môi trường nhà yến ổn định, không có cảnh báo đang mở.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {openAlerts.slice(0, 2).map((a) => (
              <div
                key={a.id}
                onClick={() => onNavigate('alerts')}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: 10,
                  borderRadius: 12,
                  background: 'var(--color-warning-soft)',
                  cursor: 'pointer',
                }}
              >
                <AlertTriangle size={16} color="#945f15" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-navy-950)' }}>{a.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--color-text-secondary)', marginTop: 2 }}>{a.message}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

function fmt(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '--'
  return Number(v).toFixed(1)
}

function getTempPill(v) {
  if (v == null) return { label: 'Chưa có DL', tone: 'muted' }
  if (v >= 27 && v <= 31) return { label: 'Lý tưởng', tone: 'success' }
  return { label: 'Ngoài ngưỡng', tone: 'warning' }
}

function getHumPill(v) {
  if (v == null) return { label: 'Chưa có DL', tone: 'muted' }
  if (v >= 75 && v <= 90) return { label: 'Lý tưởng', tone: 'success' }
  return { label: 'Cần điều chỉnh', tone: 'warning' }
}
