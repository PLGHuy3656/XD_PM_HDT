import { useCallback, useEffect, useMemo, useState } from 'react'

import AppLayout from '../../../components/layout/AppLayout'
import EnvironmentSelect from '../../../components/ui/Select'
import { LoadingSpinner, ErrorMessage, EmptyState } from '../../../components/common/feedback/index.js'

import { techniciansApi } from '../../../api/modules/techniciansApi.js'
import { USE_MOCK } from '../../../api/config.js'
import { useTechnicianData } from '../../../features/technicians/hooks/useTechnicianData'
import { formatFarmOptionLabel } from '../../../features/farms/adapters/farmAdapter.js'

import '../TechnicianWorkspace.css'

const DEVICE_TYPE_OPTIONS = [
  { value: 'ENVIRONMENT_MONITOR', label: 'Cảm biến môi trường (ENVIRONMENT_MONITOR)' },
  { value: 'CONTROLLER', label: 'Bộ điều khiển ESP32 (CONTROLLER)' },
  { value: 'CAMERA', label: 'Camera AI (CAMERA)' },
  { value: 'ACTUATOR', label: 'Thiết bị chấp hành (ACTUATOR)' },
  { value: 'AUDIO_MONITOR', label: 'Giám sát âm thanh (AUDIO_MONITOR)' },
]

const EMPTY_REGISTER_FORM = {
  node_id: '',
  name: '',
  device_type: 'ENVIRONMENT_MONITOR',
  zone_id: '',
}

function InstallationPage() {
  const {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    devices,
    telemetryError,
    loading,
    error,
    refetch,
    createDevice,
    updateDeviceZone,
  } = useTechnicianData()

  const [draftZones, setDraftZones] = useState({})
  const [savingId, setSavingId] = useState(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const [registerOpen, setRegisterOpen] = useState(false)
  const [registerForm, setRegisterForm] = useState(EMPTY_REGISTER_FORM)
  const [registerError, setRegisterError] = useState('')
  const [registerSubmitting, setRegisterSubmitting] = useState(false)

  // HW01-CP3: 5-stage installation workflow state
  const [installations, setInstallations] = useState([])
  const [installationsLoading, setInstallationsLoading] = useState(false)
  const [busyInstallId, setBusyInstallId] = useState(null)

  const loadInstallations = useCallback(async () => {
    if (USE_MOCK || !selectedFarmId) {
      setInstallations([])
      return
    }
    setInstallationsLoading(true)
    try {
      const data = await techniciansApi.listInstallations(selectedFarmId)
      setInstallations(Array.isArray(data) ? data : [])
    } catch {
      setInstallations([])
    } finally {
      setInstallationsLoading(false)
    }
  }, [selectedFarmId])

  useEffect(() => {
    loadInstallations()
  }, [loadInstallations])

  const installationByDeviceId = useMemo(() => {
    const map = {}
    for (const inst of installations) {
      if (inst?.device_id) map[String(inst.device_id)] = inst
    }
    return map
  }, [installations])

  const handleAttachExistingDevice = async (device) => {
    const devUuid = device.deviceId || device.id
    if (!selectedFarmId || !devUuid) return
    setBusyInstallId(devUuid)
    setActionError('')
    setNotice('')
    try {
      const created = await techniciansApi.createInstallation({
        existing_device_id: devUuid,
        farm_id: selectedFarmId,
        zone_id: device.zoneId || null,
      })
      setNotice(`Đã khởi tạo quy trình lắp đặt 5 bước cho thiết bị ${created.node_id} (REGISTERED).`)
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể gắn thiết bị vào quy trình lắp đặt.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const handleSaveInstConfig = async (inst) => {
    setBusyInstallId(inst.installation_id)
    setActionError('')
    setNotice('')
    try {
      await techniciansApi.saveInstallationConfiguration(inst.installation_id, {
        sampling_interval_sec: 5,
        zone_id: inst.zone_id,
      })
      setNotice(`Đã lưu cấu hình lắp đặt cho ${inst.node_id} (CONFIGURED).`)
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể lưu cấu hình lắp đặt.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const handleActivateInst = async (inst) => {
    setBusyInstallId(inst.installation_id)
    setActionError('')
    setNotice('')
    try {
      const res = await techniciansApi.activateInstallation(inst.installation_id)
      const pStatus = res?.validation_report?.provisioning?.status || 'PUBLISHED'
      setNotice(`Đã kích hoạt ${inst.node_id} và gửi lệnh PROVISION_DEVICE (${pStatus}). Hãy bấm "Kiểm tra" để xác nhận ACK.`)
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể kích hoạt và gửi lệnh PROVISION_DEVICE.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const handleRetryProvision = async (inst) => {
    setBusyInstallId(inst.installation_id)
    setActionError('')
    setNotice('')
    try {
      const res = await techniciansApi.retryInstallationProvisioning(inst.installation_id)
      const pStatus = res?.validation_report?.provisioning?.status || 'PUBLISHED'
      setNotice(`Đã gửi lại lệnh PROVISION_DEVICE cho ${inst.node_id} (${pStatus}).`)
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể gửi lại lệnh PROVISION_DEVICE.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const handleValidateInst = async (inst) => {
    setBusyInstallId(inst.installation_id)
    setActionError('')
    setNotice('')
    try {
      const res = await techniciansApi.validateInstallation(inst.installation_id)
      if (res?.passed) {
        setNotice(`Kiểm tra lắp đặt ${inst.node_id} ĐẠT (bao gồm ACK PROVISION_DEVICE). Sẵn sàng bàn giao.`)
      } else {
        setActionError(`Kiểm tra ${inst.node_id} chưa đạt: ${(res?.failure_reasons || []).join(', ')}`)
      }
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể kiểm tra trạng thái lắp đặt.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const handleHandoverInst = async (inst) => {
    setBusyInstallId(inst.installation_id)
    setActionError('')
    setNotice('')
    try {
      await techniciansApi.handoverInstallation(inst.installation_id)
      setNotice(`Đã hoàn tất bàn giao thiết bị ${inst.node_id} (HANDED_OVER).`)
      await loadInstallations()
    } catch (err) {
      setActionError(err?.message || 'Không thể bàn giao thiết bị.')
    } finally {
      setBusyInstallId(null)
    }
  }

  const zoneOptions = [
    { value: '', label: 'Chưa phân bổ Zone' },
    ...zones.map((z) => ({
      value: z.id,
      label: `${z.code && z.code !== '--' ? `${z.code} · ` : ''}${z.name}`,
    })),
  ]

  const sortedDevices = useMemo(
    () =>
      [...devices].sort((a, b) => {
        if (!a.isZoneAssigned && b.isZoneAssigned) return -1
        if (a.isZoneAssigned && !b.isZoneAssigned) return 1
        return String(a.nodeId || a.name).localeCompare(String(b.nodeId || b.name))
      }),
    [devices],
  )

  const unassignedCount = devices.filter((d) => !d.isZoneAssigned).length

  const handleOpenRegister = () => {
    setRegisterForm(EMPTY_REGISTER_FORM)
    setRegisterError('')
    setRegisterOpen(true)
  }

  const handleRegisterSubmit = async (event) => {
    event.preventDefault()
    if (!selectedFarmId) return
    setRegisterError('')
    setNotice('')

    const cleanNodeId = registerForm.node_id.trim()
    const cleanName = registerForm.name.trim()
    if (!cleanNodeId) {
      setRegisterError('Vui lòng nhập Hardware Node ID từ nhãn thiết bị thực tế.')
      return
    }
    if (!cleanName) {
      setRegisterError('Vui lòng nhập tên thiết bị.')
      return
    }

    setRegisterSubmitting(true)
    const res = await createDevice({
      node_id: cleanNodeId,
      name: cleanName,
      device_type: registerForm.device_type,
      farm_id: selectedFarmId,
      zone_id: registerForm.zone_id || null,
    })
    setRegisterSubmitting(false)

    if (!res?.success) {
      setRegisterError(res?.error || 'Không thể đăng ký thiết bị mới.')
      return
    }

    const assignedZone = zones.find((z) => z.id === registerForm.zone_id)
    setNotice(
      `Đã đăng ký thiết bị "${cleanName}" (Node ID: ${cleanNodeId}) tại ${selectedFarm?.name || 'nhà yến'} — ${assignedZone ? `Zone: ${assignedZone.name}` : 'Chưa phân bổ Zone'}.`,
    )
    setRegisterOpen(false)
    setRegisterForm(EMPTY_REGISTER_FORM)
  }

  const handleSaveZone = async (device) => {
    const nextZoneId =
      draftZones[device.id] !== undefined ? draftZones[device.id] : device.zoneId || ''
    setSavingId(device.id)
    setActionError('')
    setNotice('')
    const res = await updateDeviceZone(device.id, nextZoneId || null)
    setSavingId(null)
    if (!res?.success) {
      setActionError(res?.error || 'Không thể cập nhật phân bổ khu vực cho thiết bị.')
      return
    }
    const targetZone = zones.find((z) => z.id === nextZoneId)
    setNotice(
      `Đã lưu phân bổ khu vực cho ${device.name} (${device.nodeId}) → ${targetZone ? targetZone.name : 'Chưa phân bổ Zone'}.`,
    )
  }

  return (
    <AppLayout>
      <div className="tech-ws">
        <header className="tech-ws-header">
          <div className="tech-ws-header__copy">
            <span className="tech-ws-eyebrow">TECHNICIAN INSTALLATION & MAPPING</span>
            <h1>Lắp đặt & Đăng ký thiết bị</h1>
            <p>
              Đăng ký thiết bị phần cứng mới vào nhà yến được phân công và quản lý phân bổ khu vực (Zone).
            </p>
          </div>

          <div className="tech-ws-header__actions">
            {farms.length > 0 && (
              <div className="tech-ws-farm-picker">
                <span>Nhà yến phụ trách</span>
                <EnvironmentSelect
                  value={selectedFarmId || ''}
                  onChange={(nextId) => {
                    setSelectedFarmId(nextId)
                    setDraftZones({})
                    setNotice('')
                    setActionError('')
                  }}
                  options={farms.map((farm) => ({
                    value: farm.id,
                    label: formatFarmOptionLabel(farm),
                  }))}
                />
              </div>
            )}

            {selectedFarmId && (
              <button
                type="button"
                className="tech-ws-btn tech-ws-btn--primary"
                style={{ height: '42px' }}
                onClick={handleOpenRegister}
              >
                + Đăng ký thiết bị
              </button>
            )}
          </div>
        </header>

        {notice && <div className="tech-ws-notice">{notice}</div>}

        {(error || actionError) && (
          <ErrorMessage
            title="Lỗi thao tác lắp đặt"
            message={actionError || error}
            onRetry={refetch}
          />
        )}

        {telemetryError && (
          <ErrorMessage
            variant="warning"
            title="Chưa kết nối dịch vụ IoT"
            message="Đăng ký thiết bị lưu thông tin vào hệ thống quản lý và chỉ chuyển trạng thái trực tuyến khi nhận heartbeat MQTT thực tế từ IoT Service."
            onRetry={refetch}
          />
        )}

        {loading && farms.length === 0 ? (
          <div style={{ padding: '3rem', display: 'flex', justifyContent: 'center' }}>
            <LoadingSpinner size="lg" text="Đang tải dữ liệu lắp đặt..." />
          </div>
        ) : farms.length === 0 ? (
          <EmptyState
            title="Chưa có nhà yến được phân công"
            description="Admin cần phân công bạn vào một nhà yến đã được phê duyệt để đăng ký và phân bổ thiết bị."
          />
        ) : (
          <>
            <section className="tech-ws-kpi-grid">
              <article className="tech-ws-kpi-card">
                <span>Nhà yến đang chọn</span>
                <strong style={{ fontSize: '16px' }}>{selectedFarm?.name || '--'}</strong>
                <small>{selectedFarm?.code || '---'}</small>
              </article>
              <article className="tech-ws-kpi-card">
                <span>Khu vực khả dụng</span>
                <strong>{zones.length}</strong>
                <small>Zones thuộc nhà yến</small>
              </article>
              <article className="tech-ws-kpi-card">
                <span>Thiết bị đã đăng ký</span>
                <strong>{devices.length}</strong>
                <small>Trong hệ thống quản lý</small>
              </article>
              <article className="tech-ws-kpi-card">
                <span>Chưa phân bổ Zone</span>
                <strong style={{ color: unassignedCount > 0 ? '#b45309' : '#059669' }}>
                  {unassignedCount}
                </strong>
                <small>Ưu tiên gán khu vực</small>
              </article>
            </section>

            <section className="tech-ws-card" style={{ marginBottom: '16px' }}>
              <div className="tech-ws-card__head" style={{ marginBottom: 0 }}>
                <div>
                  <span className="tech-ws-eyebrow">01 · DEVICE REGISTRATION</span>
                  <h2>Đăng ký thiết bị phần cứng mới</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>
                    Nhập Hardware Node ID thực tế trên thiết bị ESP32/Camera để gắn vào nhà yến {selectedFarm ? formatFarmOptionLabel(selectedFarm) : ''}. Có thể gán Zone ngay hoặc để Chưa phân bổ.
                  </p>
                </div>
                <button
                  type="button"
                  className="tech-ws-btn tech-ws-btn--primary"
                  onClick={handleOpenRegister}
                >
                  + Đăng ký thiết bị
                </button>
              </div>
            </section>

            {sortedDevices.length === 0 ? (
              <EmptyState
                title="Chưa có thiết bị nào trong nhà yến này"
                description="Bấm '+ Đăng ký thiết bị' ở trên để đăng ký thiết bị phần cứng đầu tiên vào nhà yến."
              />
            ) : (
              <section className="tech-ws-card">
                <div className="tech-ws-card__head">
                  <div>
                    <span className="tech-ws-eyebrow">02 · DEVICE–ZONE ASSIGNMENT</span>
                    <h2>Phân bổ & thay đổi khu vực lắp đặt</h2>
                  </div>
                </div>
                <div className="tech-ws-table-wrap">
                  <table className="tech-ws-table">
                    <thead>
                      <tr>
                        <th>Thiết bị & Node ID</th>
                        <th>Loại</th>
                        <th>Trạng thái Zone</th>
                        <th style={{ minWidth: '220px' }}>Chọn khu vực (Zone)</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedDevices.map((device) => {
                        const currentDraft =
                          draftZones[device.id] !== undefined
                            ? draftZones[device.id]
                            : device.zoneId || ''
                        const isDirty = currentDraft !== (device.zoneId || '')
                        return (
                          <tr key={device.id}>
                            <td>
                              <strong style={{ display: 'block', color: '#102d3f' }}>
                                {device.nodeId || device.id}
                              </strong>
                              <small style={{ color: '#64748b', display: 'block' }}>{device.name}</small>
                              <small className="tech-ws-truncate" title={device.deviceId} style={{ color: '#94a3b8', fontSize: '11px' }}>
                                UUID: {device.deviceId}
                              </small>
                            </td>
                            <td>{device.typeLabel}</td>
                            <td>
                              <span
                                className={`tech-badge ${
                                  device.isZoneAssigned ? 'tech-badge--online' : 'tech-badge--warning'
                                }`}
                              >
                                {device.isZoneAssigned ? device.zoneName : 'Chưa phân bổ Zone'}
                              </span>
                            </td>
                            <td>
                              <EnvironmentSelect
                                value={currentDraft}
                                options={zoneOptions}
                                onChange={(val) =>
                                  setDraftZones((prev) => ({ ...prev, [device.id]: val }))
                                }
                              />
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="tech-ws-btn tech-ws-btn--primary"
                                  disabled={!isDirty || savingId === device.id}
                                  onClick={() => handleSaveZone(device)}
                                >
                                  {savingId === device.id ? 'Đang lưu...' : 'Lưu Zone'}
                                </button>
                                {!USE_MOCK &&
                                  device.type !== 'CAMERA' &&
                                  !installationByDeviceId[String(device.deviceId || device.id)] && (
                                    <button
                                      type="button"
                                      className="tech-ws-btn"
                                      disabled={busyInstallId === (device.deviceId || device.id)}
                                      onClick={() => handleAttachExistingDevice(device)}
                                    >
                                      {busyInstallId === (device.deviceId || device.id)
                                        ? 'Đang tạo...'
                                        : 'Lắp đặt (5 bước)'}
                                    </button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {!USE_MOCK && (
              <section className="tech-ws-card" style={{ marginTop: '16px' }} data-testid="tech-installation-workflow">
                <div className="tech-ws-card__head">
                  <div>
                    <span className="tech-ws-eyebrow">03 · 5-STAGE INSTALLATION &amp; PROVISIONING</span>
                    <h2>Quy trình lắp đặt, Provision MQTT &amp; Bàn giao</h2>
                  </div>
                  <button
                    type="button"
                    className="tech-ws-btn"
                    onClick={loadInstallations}
                    disabled={installationsLoading}
                  >
                    {installationsLoading ? 'Đang tải...' : 'Làm mới'}
                  </button>
                </div>

                {installations.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
                    Chưa có hồ sơ lắp đặt nào cho nhà yến này. Chọn &quot;Lắp đặt (5 bước)&quot; ở bảng trên để gắn thiết bị hiện có hoặc đăng ký thiết bị mới.
                  </p>
                ) : (
                  <div className="tech-ws-table-wrap">
                    <table className="tech-ws-table">
                      <thead>
                        <tr>
                          <th>Thiết bị</th>
                          <th>Giai đoạn</th>
                          <th>Provisioning MQTT</th>
                          <th>Checklist kiểm tra</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {installations.map((inst) => {
                          const prov = inst.validation_report?.provisioning || {}
                          const provStatus = prov.status || 'NOT_SENT'
                          const checks = inst.validation_report?.checks || {}
                          const canRetry =
                            inst.status === 'ACTIVATED' &&
                            ['FAILED', 'TIMEOUT', 'DISPATCH_FAILED', 'STALE_ACK', 'NOT_SENT'].includes(provStatus)
                          const isBusy = busyInstallId === inst.installation_id

                          return (
                            <tr key={inst.installation_id}>
                              <td>
                                <strong style={{ display: 'block', color: '#102d3f' }}>{inst.node_id}</strong>
                                <small style={{ color: '#64748b' }}>{inst.name || inst.device_type}</small>
                              </td>
                              <td>
                                <span
                                  className={`tech-badge ${
                                    inst.status === 'HANDED_OVER' || inst.status === 'VALIDATED'
                                      ? 'tech-badge--online'
                                      : 'tech-badge--warning'
                                  }`}
                                >
                                  {inst.status}
                                </span>
                              </td>
                              <td>
                                <strong style={{ display: 'block', fontSize: '12px' }}>{provStatus}</strong>
                                {prov.command_id && (
                                  <small style={{ color: '#64748b', fontSize: '11px' }}>
                                    CMD: {String(prov.command_id).slice(0, 8)}…
                                  </small>
                                )}
                                {prov.ack_message && (
                                  <small style={{ display: 'block', color: '#475569', fontSize: '11px' }}>
                                    {prov.ack_message}
                                  </small>
                                )}
                              </td>
                              <td style={{ fontSize: '11px', color: '#475569' }}>
                                {Object.keys(checks).length === 0 ? (
                                  <span>Chưa kiểm tra</span>
                                ) : (
                                  <div>
                                    <div>Kết nối IoT: {checks.connectivity ? 'Đạt' : 'Chưa đạt'}</div>
                                    <div>ACK Provision: {checks.provision_ack ? 'Đạt' : 'Chưa đạt'}</div>
                                  </div>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                  {(inst.status === 'REGISTERED' || inst.status === 'CONFIGURED') && (
                                    <button
                                      type="button"
                                      className="tech-ws-btn"
                                      disabled={isBusy}
                                      onClick={() => handleSaveInstConfig(inst)}
                                    >
                                      Lưu cấu hình
                                    </button>
                                  )}
                                  {inst.status === 'CONFIGURED' && (
                                    <button
                                      type="button"
                                      className="tech-ws-btn tech-ws-btn--primary"
                                      disabled={isBusy}
                                      onClick={() => handleActivateInst(inst)}
                                    >
                                      Kích hoạt &amp; Provision
                                    </button>
                                  )}
                                  {inst.status === 'ACTIVATED' && (
                                    <>
                                      <button
                                        type="button"
                                        className="tech-ws-btn tech-ws-btn--primary"
                                        disabled={isBusy}
                                        onClick={() => handleValidateInst(inst)}
                                      >
                                        Kiểm tra
                                      </button>
                                      {canRetry && (
                                        <button
                                          type="button"
                                          className="tech-ws-btn"
                                          disabled={isBusy}
                                          onClick={() => handleRetryProvision(inst)}
                                        >
                                          Gửi lại Provision
                                        </button>
                                      )}
                                    </>
                                  )}
                                  {inst.status === 'VALIDATED' && (
                                    <button
                                      type="button"
                                      className="tech-ws-btn tech-ws-btn--primary"
                                      disabled={isBusy}
                                      onClick={() => handleHandoverInst(inst)}
                                    >
                                      Bàn giao
                                    </button>
                                  )}
                                  {inst.status === 'HANDED_OVER' && (
                                    <span style={{ fontSize: '12px', color: '#059669', fontWeight: 600 }}>
                                      Đã bàn giao
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {registerOpen && (
          <div
            className="tech-ws-modal-backdrop"
            role="presentation"
            onMouseDown={() => !registerSubmitting && setRegisterOpen(false)}
          >
            <div
              className="tech-ws-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Đăng ký thiết bị mới"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="tech-ws-modal__head">
                <div>
                  <span className="tech-ws-eyebrow">DEVICE REGISTRATION</span>
                  <h2>Đăng ký thiết bị mới</h2>
                </div>
                <button
                  type="button"
                  className="tech-ws-modal__close"
                  onClick={() => setRegisterOpen(false)}
                  disabled={registerSubmitting}
                  aria-label="Đóng"
                >
                  ×
                </button>
              </div>

              <form className="tech-ws-form" onSubmit={handleRegisterSubmit}>
                <div className="tech-ws-form__field">
                  <label>Nhà yến được phân công</label>
                  <input
                    className="tech-ws-form__input"
                    value={selectedFarm ? formatFarmOptionLabel(selectedFarm) : ''}
                    disabled
                  />
                </div>

                <div className="tech-ws-form__field">
                  <label htmlFor="tech-reg-node-id">Hardware Node ID *</label>
                  <input
                    id="tech-reg-node-id"
                    className="tech-ws-form__input"
                    value={registerForm.node_id}
                    onChange={(e) => setRegisterForm((f) => ({ ...f, node_id: e.target.value }))}
                    placeholder="Ví dụ: ESP32-NODE-01 hoặc CAM-03"
                    disabled={registerSubmitting}
                  />
                  <span className="tech-ws-form__hint">
                    Nhập chính xác định danh phần cứng/MQTT trên thiết bị thực tế (duy nhất toàn hệ thống).
                  </span>
                </div>

                <div className="tech-ws-form__field">
                  <label htmlFor="tech-reg-name">Tên thiết bị *</label>
                  <input
                    id="tech-reg-name"
                    className="tech-ws-form__input"
                    value={registerForm.name}
                    onChange={(e) => setRegisterForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Ví dụ: Cảm biến môi trường Tầng 1"
                    disabled={registerSubmitting}
                  />
                </div>

                <div className="tech-ws-form__field">
                  <label>Loại thiết bị *</label>
                  <EnvironmentSelect
                    value={registerForm.device_type}
                    options={DEVICE_TYPE_OPTIONS}
                    onChange={(val) => setRegisterForm((f) => ({ ...f, device_type: val }))}
                  />
                </div>

                <div className="tech-ws-form__field">
                  <label>Khu vực lắp đặt (Zone)</label>
                  <EnvironmentSelect
                    value={registerForm.zone_id}
                    options={zoneOptions}
                    onChange={(val) => setRegisterForm((f) => ({ ...f, zone_id: val }))}
                  />
                  <span className="tech-ws-form__hint">
                    Có thể để &quot;Chưa phân bổ Zone&quot; và gán sau khi lắp đặt thực tế.
                  </span>
                </div>

                {registerError && (
                  <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', fontSize: '12px', fontWeight: 600 }}>
                    {registerError}
                  </div>
                )}

                <div className="tech-ws-modal__actions">
                  <button
                    type="button"
                    className="tech-ws-btn"
                    onClick={() => setRegisterOpen(false)}
                    disabled={registerSubmitting}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="tech-ws-btn tech-ws-btn--primary"
                    disabled={registerSubmitting}
                  >
                    {registerSubmitting ? 'Đang đăng ký...' : 'Xác nhận đăng ký'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}

export default InstallationPage
