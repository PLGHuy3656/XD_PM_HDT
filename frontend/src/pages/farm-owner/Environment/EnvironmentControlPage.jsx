import { useState } from 'react'
import AppLayout from '../../../components/layout/AppLayout'
import EnvironmentTabs from '../../../components/features/farm-owner/environment/EnvironmentTabs'
import EnvironmentSelect from '../../../components/ui/Select'
import AutomaticRulesPanel from '../../../components/features/farm-owner/environment/AutomaticRulesPanel'
import ActuatorControlPanel from '../../../components/features/farm-owner/environment/ActuatorControlPanel'
import { ErrorMessage, EmptyState } from '../../../components/common/feedback/index.js'
import { controlFarms as defaultMockFarms } from '../../../components/features/farm-owner/environment/environmentMockData'
import { useFarms } from '../../../features/farms/hooks/useFarms'
import { useDevices } from '../../../features/devices/hooks/useDevices'
import { useZoneTelemetry } from '../../../features/telemetry/hooks/useZoneTelemetry'
import { USE_MOCK } from '../../../api/config.js'
import './EnvironmentControlPage.css'

const DEFAULT_ZONE_CONTROL_STATE = {
  mode: 'AUTO',
  rules: {
    temperature: { active: true, target: 28.5, min: 27, max: 31 },
    humidity: { active: true, target: 80, min: 75, max: 90 },
  },
  actuators: {
    misting: false,
    ventilation: false,
    heating: false,
  },
}

function EnvironmentControlPage() {
  const {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    error: farmsError,
  } = useFarms()

  const { devices } = useDevices(selectedFarmId, { requireFarmId: true })
  const {
    byZoneId,
    hasAnyData: hasTelemetry,
    allUnavailable,
    error: telemetryError,
    refetch: refetchTelemetry,
  } = useZoneTelemetry(selectedFarmId, zones, devices)

  const iotUnavailable = !USE_MOCK && allUnavailable
  const iotConnected = USE_MOCK || hasTelemetry
  // Actuator command execution requires a verified live IoT control API (or explicit mock mode)
  const iotControlAvailable = USE_MOCK

  const effectiveZones =
    zones.length > 0
      ? zones.map((z) => {
          const zEntry = byZoneId[String(z.id)] || null
          return {
            ...z,
            controller: zEntry?.nodeId || 'Chưa gán thiết bị',
            lastSync: !zEntry || zEntry.status === 'no_sensor'
              ? 'Chưa gán thiết bị cho khu vực'
              : zEntry.isLive
                ? `${zEntry.sourceLabel} · Trực tiếp`
                : zEntry.isStale
                  ? `${zEntry.sourceLabel} · Dữ liệu cũ (${zEntry.lastUpdatedText})`
                  : iotUnavailable
                    ? 'Chưa kết nối dịch vụ IoT'
                    : 'Chưa có dữ liệu bộ điều khiển',
          }
        })
      : selectedFarm?.zones || (USE_MOCK ? defaultMockFarms[0]?.zones : []) || []

  const [selectedZoneId, setSelectedZoneId] = useState('')
  // View tab (AUTO vs MANUAL) is purely for navigation/inspection — never sends commands on switch
  const [activeView, setActiveView] = useState('AUTO')
  const [commandStatus, setCommandStatus] = useState({})

  const [zoneState, setZoneState] = useState(() => {
    if (!USE_MOCK) return {}
    const state = {}
    defaultMockFarms.forEach((farm) => {
      farm.zones.forEach((zone) => {
        state[zone.id] = {
          mode: zone.mode,
          rules: {
            temperature: { ...zone.rules.temperature },
            humidity: { ...zone.rules.humidity },
          },
          actuators: { ...zone.actuators },
        }
      })
    })
    return state
  })

  const [manualConfirmOpen, setManualConfirmOpen] = useState(false)
  const [ruleNotice, setRuleNotice] = useState('')

  const activeZoneId = effectiveZones.some((z) => z.id === selectedZoneId)
    ? selectedZoneId
    : effectiveZones[0]?.id || ''

  const selectedZone =
    effectiveZones.find((zone) => zone.id === activeZoneId) || {
      id: 'default-zone',
      name: effectiveZones.length === 0 ? 'Chưa có khu vực' : 'Khu vực 1',
      controller: iotConnected ? 'ESP32-CTRL-01' : 'Chưa kết nối',
      lastSync: iotConnected
        ? 'Đã đồng bộ'
        : iotUnavailable
          ? 'Chưa kết nối dịch vụ IoT'
          : 'Chưa có dữ liệu bộ điều khiển',
    }

  const currentState = zoneState[selectedZone.id] || DEFAULT_ZONE_CONTROL_STATE
  // Verified controller mode is null when IoT control state has not been confirmed by API
  const verifiedMode = iotControlAvailable ? currentState.mode : null
  const isManualActive = verifiedMode === 'MANUAL'

  const handleModeAction = (targetMode) => {
    if (!iotControlAvailable || targetMode === verifiedMode) return

    if (targetMode === 'MANUAL') {
      setManualConfirmOpen(true)
      return
    }

    setZoneState((previous) => ({
      ...previous,
      [selectedZone.id]: {
        ...(previous[selectedZone.id] || DEFAULT_ZONE_CONTROL_STATE),
        mode: 'AUTO',
      },
    }))
    setActiveView('AUTO')
    setRuleNotice(
      `Đã chuyển ${selectedZone.name} về AUTO. Bộ điều khiển áp dụng lại quy tắc tự động.`,
    )
  }

  const confirmManualMode = () => {
    if (!iotControlAvailable) {
      setManualConfirmOpen(false)
      return
    }
    setZoneState((previous) => ({
      ...previous,
      [selectedZone.id]: {
        ...(previous[selectedZone.id] || DEFAULT_ZONE_CONTROL_STATE),
        mode: 'MANUAL',
      },
    }))
    setActiveView('MANUAL')
    setManualConfirmOpen(false)
    setRuleNotice(
      `${selectedZone.name} đã chuyển sang MANUAL. Quy tắc tự động tạm dừng.`,
    )
  }

  const updateActuator = (key, value) => {
    if (!iotControlAvailable || !isManualActive) return

    setCommandStatus((prev) => ({ ...prev, [key]: { state: 'pending' } }))
    setZoneState((previous) => ({
      ...previous,
      [selectedZone.id]: {
        ...(previous[selectedZone.id] || DEFAULT_ZONE_CONTROL_STATE),
        actuators: {
          ...(previous[selectedZone.id]?.actuators || DEFAULT_ZONE_CONTROL_STATE.actuators),
          [key]: value,
        },
      },
    }))
    setCommandStatus((prev) => ({ ...prev, [key]: { state: 'acked' } }))
  }

  const updateRule = (group, key, value) => {
    if (!iotControlAvailable) return
    setZoneState((previous) => ({
      ...previous,
      [selectedZone.id]: {
        ...(previous[selectedZone.id] || DEFAULT_ZONE_CONTROL_STATE),
        rules: {
          ...(previous[selectedZone.id]?.rules || DEFAULT_ZONE_CONTROL_STATE.rules),
          [group]: {
            ...(previous[selectedZone.id]?.rules?.[group] ||
              DEFAULT_ZONE_CONTROL_STATE.rules[group]),
            [key]: value,
          },
        },
      },
    }))
  }

  const handleSaveRules = () => {
    if (!iotControlAvailable) return
    setRuleNotice(`Đã lưu cấu hình quy tắc cho ${selectedZone.name}.`)
  }

  const modeBadgeLabel = verifiedMode
    ? isManualActive
      ? 'Đang vận hành: MANUAL'
      : 'Đang vận hành: AUTO'
    : iotUnavailable
      ? 'Chưa xác định chế độ · Chưa kết nối IoT'
      : 'Chưa xác minh trạng thái bộ điều khiển'

  return (
    <AppLayout>
      <div className="environment-control-page">
        <header className="control-header-row">
          <div className="control-header-copy">
            <span className="environment-control-eyebrow">ENVIRONMENT CONTROLS</span>
            <h1>Điều khiển môi trường</h1>
            <p>Cấu hình ngưỡng tự động hoặc điều khiển thủ công thiết bị theo khu vực.</p>
          </div>

          <EnvironmentTabs />
        </header>

        {farmsError && (
          <ErrorMessage title="Lỗi danh sách nhà yến" message={farmsError} />
        )}

        {iotUnavailable && (
          <ErrorMessage
            variant="warning"
            title="Chưa kết nối dịch vụ IoT"
            message={
              telemetryError && !/upstream|503|unreachable|network/i.test(String(telemetryError))
                ? telemetryError
                : 'Bạn vẫn có thể xem trước giao diện AUTO/MANUAL, nhưng mọi thao tác gửi lệnh điều khiển đang tạm khóa cho đến khi IoT Service hoạt động.'
            }
            onRetry={refetchTelemetry}
          />
        )}

        {!USE_MOCK && !iotUnavailable && iotState === SERVICE_STATE.AVAILABLE && (
          <ErrorMessage
            variant="info"
            title="Đã kết nối dịch vụ IoT"
            message={`Telemetry đang khả dụng cho ${selectedFarm?.name || 'nhà yến'}. Quyền gửi lệnh điều khiển sẽ mở khóa khi API điều khiển actuator được kích hoạt.`}
          />
        )}

        {farms.length === 0 ? (
          <EmptyState
            title="Chưa có nhà yến nào"
            description="Hãy đăng ký nhà yến và chờ Admin phê duyệt trước khi cấu hình điều khiển môi trường."
          />
        ) : (
          <>
            <section className="control-context-bar control-context-bar--compact">
              <div className="control-context-fields control-context-fields--compact">
                <EnvironmentSelect
                  label="Nhà yến"
                  value={selectedFarmId || ''}
                  options={farms.map((farm) => ({
                    value: farm.id,
                    label: farm.name,
                  }))}
                  onChange={(farmId) => {
                    setSelectedFarmId(farmId)
                    setSelectedZoneId('')
                    setRuleNotice('')
                    setCommandStatus({})
                  }}
                />

                <EnvironmentSelect
                  label="Khu vực"
                  value={activeZoneId}
                  options={
                    effectiveZones.length > 0
                      ? effectiveZones.map((zone) => ({
                          value: zone.id,
                          label: zone.name,
                        }))
                      : [{ value: '', label: 'Chưa có khu vực' }]
                  }
                  onChange={(zoneId) => {
                    setSelectedZoneId(zoneId)
                    setRuleNotice('')
                    setCommandStatus({})
                  }}
                />

                <div className="control-controller-field">
                  <span>Controller Node</span>
                  <strong>{selectedZone.controller}</strong>
                  <small>
                    <i className={iotConnected ? 'online-dot' : 'offline-dot'} />
                    {iotConnected
                      ? hasTelemetry
                        ? 'IoT đã kết nối'
                        : selectedZone.lastSync
                      : selectedZone.lastSync}
                  </small>
                </div>
              </div>
            </section>

            <section className="control-mode-bar" aria-label="Chọn chế độ xem điều khiển">
              <div className="control-mode-tabs" role="tablist" aria-label="Chế độ điều khiển">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeView === 'AUTO'}
                  className={`control-mode-tab ${activeView === 'AUTO' ? 'is-active' : ''}`}
                  onClick={() => setActiveView('AUTO')}
                >
                  <span className="control-mode-tab__icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3v3" />
                      <path d="M12 18v3" />
                      <path d="m4.2 4.2 2.1 2.1" />
                      <path d="m17.7 17.7 2.1 2.1" />
                      <path d="M3 12h3" />
                      <path d="M18 12h3" />
                      <path d="m4.2 19.8 2.1-2.1" />
                      <path d="m17.7 6.3 2.1-2.1" />
                      <circle cx="12" cy="12" r="4" />
                    </svg>
                  </span>
                  <span>
                    <strong>AUTO</strong>
                    <small>Quy tắc theo ngưỡng</small>
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeView === 'MANUAL'}
                  className={`control-mode-tab ${activeView === 'MANUAL' ? 'is-active is-manual' : ''}`}
                  onClick={() => setActiveView('MANUAL')}
                >
                  <span className="control-mode-tab__icon">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="5" y="11" width="14" height="10" rx="2" />
                      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                  </span>
                  <span>
                    <strong>MANUAL</strong>
                    <small>Bật/tắt thiết bị thủ công</small>
                  </span>
                </button>
              </div>

              <div className="control-mode-meta">
                <span
                  className={`mode-status-badge ${
                    !verifiedMode ? 'unknown' : isManualActive ? 'manual' : 'auto'
                  }`}
                >
                  <i />
                  {modeBadgeLabel}
                </span>

                {iotControlAvailable && verifiedMode !== activeView && (
                  <button
                    type="button"
                    className="control-mode-apply-btn"
                    onClick={() => handleModeAction(activeView)}
                  >
                    {activeView === 'MANUAL'
                      ? 'Kích hoạt MANUAL'
                      : 'Chuyển về AUTO'}
                  </button>
                )}
              </div>
            </section>

            {ruleNotice && (
              <div className="control-mode-note control-mode-note--inline">
                <span>i</span>
                <p>{ruleNotice}</p>
              </div>
            )}

            <div className="control-mode-stage" role="tabpanel">
              {activeView === 'AUTO' ? (
                <AutomaticRulesPanel
                  zone={selectedZone}
                  rules={currentState.rules}
                  disabled={!iotControlAvailable || isManualActive}
                  isConnected={iotConnected}
                  unavailableMessage={
                    !iotControlAvailable
                      ? iotUnavailable
                        ? 'Giá trị ngưỡng hiển thị là mức tham chiếu mặc định (chưa đồng bộ ESP32). Nút lưu sẽ mở khi IoT Service hoạt động.'
                        : 'Chưa xác minh đồng bộ với bộ điều khiển ESP32 cho khu vực này.'
                      : isManualActive
                        ? 'Khu vực đang ở chế độ MANUAL. Chuyển về AUTO để chỉnh sửa và áp dụng ngưỡng tự động.'
                        : null
                  }
                  onRuleChange={updateRule}
                  onSave={handleSaveRules}
                />
              ) : (
                <ActuatorControlPanel
                  actuators={currentState.actuators}
                  isManual={isManualActive}
                  disabled={!iotControlAvailable}
                  commandStatus={commandStatus}
                  onActuatorChange={updateActuator}
                />
              )}
            </div>
          </>
        )}

        {manualConfirmOpen && (
          <div className="manual-modal-backdrop">
            <div className="manual-modal" role="dialog" aria-modal="true">
              <div className="manual-modal-icon">!</div>

              <h2>Xác nhận chuyển sang điều khiển thủ công</h2>

              <p>
                Chế độ MANUAL sẽ <strong>tạm dừng quy tắc tự động</strong> của{' '}
                {selectedZone.name}. Thiết bị có thể hoạt động liên tục nếu bạn không chủ động tắt.
              </p>

              <div className="manual-modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setManualConfirmOpen(false)}
                >
                  Hủy bỏ
                </button>

                <button
                  type="button"
                  className="primary"
                  onClick={confirmManualMode}
                >
                  Xác nhận chuyển MANUAL
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}

export default EnvironmentControlPage
