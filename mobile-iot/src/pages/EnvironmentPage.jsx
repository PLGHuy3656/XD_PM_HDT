import React, { useState } from 'react'
import { Droplets, Sun, Thermometer, Wind } from 'lucide-react'
import TrendChart from '../components/TrendChart.jsx'

const METRICS = [
  {
    key: 'temperature',
    label: 'Nhiệt độ',
    unit: '°C',
    rangeText: 'Ngưỡng 27–31°C',
    idealMin: 27,
    idealMax: 31,
    icon: Thermometer,
  },
  {
    key: 'humidity',
    label: 'Độ ẩm',
    unit: '%',
    rangeText: 'Ngưỡng 75–90%',
    idealMin: 75,
    idealMax: 90,
    icon: Droplets,
  },
  {
    key: 'co2',
    label: 'CO₂',
    unit: 'ppm',
    rangeText: 'Ngưỡng 400–1000 ppm',
    idealMin: 400,
    idealMax: 1000,
    icon: Wind,
  },
  {
    key: 'lux',
    label: 'Ánh sáng',
    unit: 'lux',
    rangeText: 'Ngưỡng 50–180 lux',
    idealMin: 50,
    idealMax: 180,
    icon: Sun,
  },
]

const RANGES = [
  { key: '6h', label: '6 giờ' },
  { key: '24h', label: '24 giờ' },
  { key: '7d', label: '7 ngày' },
]

export default function EnvironmentPage({ telemetry, history, timeRange, onTimeRangeChange }) {
  const [selectedMetric, setSelectedMetric] = useState('temperature')
  const activeMeta = METRICS.find((m) => m.key === selectedMetric) || METRICS[0]

  const getProvenanceLabel = (key) => {
    const prov = telemetry?.provenance?.sensors?.[key]
    if (prov === 'PHYSICAL') return { text: 'Cảm biến thật', tone: 'success' }
    if (prov === 'SIMULATED') return { text: 'Mô phỏng', tone: 'gold' }
    if (prov === 'UNAVAILABLE') return { text: 'Không có cảm biến', tone: 'muted' }
    return telemetry?.metrics?.[key] == null
      ? { text: 'Không có cảm biến', tone: 'muted' }
      : { text: 'Đang đo', tone: 'info' }
  }

  return (
    <>
      {/* 2x2 Metric Selector Cards (synced with Web Environment page) */}
      <div className="sensor-grid">
        {METRICS.map((m) => {
          const Icon = m.icon
          const val = telemetry?.metrics?.[m.key]
          const prov = getProvenanceLabel(m.key)
          const isSelected = selectedMetric === m.key
          return (
            <div
              key={m.key}
              className={`sensor-card ${isSelected ? 'active' : ''}`}
              onClick={() => setSelectedMetric(m.key)}
            >
              <div className="sensor-card-top">
                <span className="sensor-icon"><Icon size={16} /></span>
                <span className={`pill ${prov.tone}`}>{prov.text}</span>
              </div>
              <span className="sensor-label">{m.label}</span>
              <div className="sensor-value">
                {val == null ? '--' : m.key === 'co2' ? Math.round(val) : Number(val).toFixed(1)}
                <span className="unit">{m.unit}</span>
              </div>
              <span className="sensor-meta">{m.rangeText}</span>
            </div>
          )
        })}
      </div>

      {/* Trend Chart Card */}
      <div className="card">
        <div className="section-heading">
          <div>
            <h2>Xu hướng {activeMeta.label.toLowerCase()}</h2>
            <span className="sub">{activeMeta.rangeText} (vùng xanh lá là ngưỡng chuẩn)</span>
          </div>
        </div>

        <div className="segmented" style={{ marginBottom: 14 }}>
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              className={timeRange === r.key ? 'active' : ''}
              onClick={() => onTimeRangeChange(r.key)}
            >
              {r.label}
            </button>
          ))}
        </div>

        <TrendChart
          data={history}
          metricKey={activeMeta.key}
          unit={activeMeta.unit}
          idealMin={activeMeta.idealMin}
          idealMax={activeMeta.idealMax}
        />
      </div>

      {/* Sensor Hardware Note */}
      <div className="card card-gold" style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
        <strong style={{ color: 'var(--color-navy-950)' }}>Ghi chú phần cứng ESP32:</strong> Node hiện gắn cảm biến{' '}
        <strong>DHT22</strong> (đo Nhiệt độ & Độ ẩm). Khi không lắp cảm biến CO₂ hoặc Ánh sáng vật lý, hệ thống hiển thị{' '}
        <code>--</code> để đảm bảo trung thực dữ liệu.
      </div>
    </>
  )
}
