import React, { useEffect, useState } from 'react'
import { BellRing, CloudFog, Cpu, Fan, Flame, Save, Sliders } from 'lucide-react'

const RELAYS = [
  { key: 'misting', label: 'Máy phun sương', pin: 'Relay 1 · GPIO 25', icon: CloudFog },
  { key: 'fan', label: 'Quạt thông gió', pin: 'Relay 2 · GPIO 26', icon: Fan },
  { key: 'heater', label: 'Đèn / Máy sưởi', pin: 'Relay 3 · GPIO 27', icon: Flame },
  { key: 'alarm', label: 'Còi báo động', pin: 'Relay 4 · GPIO 33', icon: BellRing },
]

export default function DevicesPage({
  activeDevice,
  telemetry,
  pendingRelay,
  savingConfig,
  onToggleRelay,
  onSaveConfig,
}) {
  const mode = telemetry?.state?.mode || 'AUTO'
  const [targetTemp, setTargetTemp] = useState(29.0)
  const [targetHum, setTargetHum] = useState(80.0)
  const [isAutoMode, setIsAutoMode] = useState(mode === 'AUTO')

  useEffect(() => {
    setIsAutoMode(mode === 'AUTO')
  }, [mode])

  const handleModeSwitch = (auto) => {
    setIsAutoMode(auto)
    onSaveConfig({ targetTemp, targetHum, isAutoMode: auto })
  }

  return (
    <>
      {/* Mode Switch Card */}
      <div className="card">
        <div className="section-heading">
          <div>
            <h2>Chế độ vận hành ESP32</h2>
            <span className="sub">
              {isAutoMode
                ? 'Tự động bật/tắt theo luật vi khí hậu trên mạch ESP32'
                : 'Thủ công — Bạn trực tiếp điều khiển từng Relay từ xa'}
            </span>
          </div>
          <span className={`pill ${isAutoMode ? 'success' : 'warning'}`}>
            {isAutoMode ? 'AUTO' : 'MANUAL'}
          </span>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={isAutoMode ? 'active' : ''}
            onClick={() => handleModeSwitch(true)}
            disabled={savingConfig}
          >
            Tự động (AUTO)
          </button>
          <button
            type="button"
            className={!isAutoMode ? 'active' : ''}
            onClick={() => handleModeSwitch(false)}
            disabled={savingConfig}
          >
            Thủ công (MANUAL)
          </button>
        </div>
      </div>

      {/* 4 Relay Controls */}
      <div>
        <div className="section-heading">
          <h2>Điều khiển 4 Relay</h2>
          <span className="sub">Gửi lệnh MQTT SET_RELAY</span>
        </div>

        <div className="relay-grid">
          {RELAYS.map(({ key, label, pin, icon: Icon }) => {
            const isOn = Boolean(telemetry?.actuators?.[key])
            const busy = pendingRelay === key
            return (
              <div key={key} className={`relay-card ${isOn ? 'is-on' : ''}`}>
                <div className="relay-top">
                  <span className="relay-icon">
                    <Icon size={18} />
                  </span>
                  <button
                    type="button"
                    className={`toggle ${isOn ? 'on' : ''}`}
                    disabled={busy}
                    onClick={() => onToggleRelay(key, !isOn)}
                    aria-label={`Bật/tắt ${label}`}
                  />
                </div>
                <div>
                  <div className="relay-name">{label}</div>
                  <div className="relay-pin">{busy ? 'Đang gửi lệnh...' : pin}</div>
                </div>
                <span className={`pill ${isOn ? 'success' : 'muted'}`} style={{ alignSelf: 'flex-start' }}>
                  {isOn ? 'ĐANG BẬT' : 'ĐANG TẮT'}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Threshold Settings */}
      <div className="card">
        <div className="section-heading">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={15} /> Ngưỡng điều khiển tự động
          </h2>
          <span className="sub">Lưu vào Flash NVS</span>
        </div>

        <div className="threshold-row">
          <div className="threshold-header">
            <span>Nhiệt độ mục tiêu</span>
            <span style={{ color: 'var(--color-gold-700)' }}>{targetTemp.toFixed(1)}°C</span>
          </div>
          <input
            type="range"
            min="25"
            max="33"
            step="0.5"
            value={targetTemp}
            onChange={(e) => setTargetTemp(Number(e.target.value))}
          />
          <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
            Bật quạt khi &gt; {(targetTemp + 1.5).toFixed(1)}°C · Bật sưởi khi &lt; 26.0°C
          </span>
        </div>

        <div className="threshold-row">
          <div className="threshold-header">
            <span>Độ ẩm mục tiêu</span>
            <span style={{ color: 'var(--color-gold-700)' }}>{targetHum.toFixed(0)}%</span>
          </div>
          <input
            type="range"
            min="70"
            max="92"
            step="1"
            value={targetHum}
            onChange={(e) => setTargetHum(Number(e.target.value))}
          />
          <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
            Bật phun sương khi &lt; {(targetHum - 3).toFixed(0)}% · Tắt khi đạt {targetHum.toFixed(0)}%
          </span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={savingConfig}
          onClick={() => onSaveConfig({ targetTemp, targetHum, isAutoMode })}
        >
          <Save size={16} />
          {savingConfig ? 'Đang gửi xuống ESP32...' : 'Lưu ngưỡng xuống ESP32'}
        </button>
      </div>

      {/* ESP32 Hardware Telemetry Info */}
      <div className="card">
        <div className="section-heading">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Cpu size={15} /> Thông số mạch ESP32
          </h2>
        </div>
        <div className="kv-list">
          <div className="kv-row">
            <span className="kv-key">Mã thiết bị (Device ID)</span>
            <span className="kv-val">{activeDevice?.device_id || 'SWC-DEMO-NODE-001'}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Cường độ Wi-Fi (RSSI)</span>
            <span className="kv-val">
              {telemetry?.state?.networkRssi != null ? `${telemetry.state.networkRssi} dBm` : '--'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Bộ nhớ RAM trống (Free Heap)</span>
            <span className="kv-val">
              {telemetry?.state?.freeHeap != null
                ? `${Math.round(telemetry.state.freeHeap / 1024)} KB`
                : '--'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Cập nhật lần cuối</span>
            <span className="kv-val">
              {telemetry?.timestamp
                ? new Date(telemetry.timestamp).toLocaleTimeString('vi-VN')
                : 'Chưa có dữ liệu'}
            </span>
          </div>
        </div>
      </div>
    </>
  )
}
