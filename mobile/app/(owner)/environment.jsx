import React, { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import {
  devicesApi,
  getAuthToken,
  getWsBaseUrl,
  isMockMode,
  isServiceUnavailableError,
  normalizeDevice,
  normalizeTelemetry,
  telemetryApi,
  unwrapList,
} from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { MetricCard } from '../../src/components/ui/MetricCard'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FormField, OptionChips } from '../../src/components/ui/FormField'
import { Colors } from '../../src/constants/Colors'

const ACTUATORS = [
  { key: 'misting', label: 'Phun sương', sub: 'Duy trì độ ẩm 75–85%', icon: 'water-outline' },
  { key: 'fan', label: 'Quạt thông gió', sub: 'Lưu thông khí & giảm nhiệt', icon: 'aperture-outline' },
  { key: 'heater', label: 'Đèn / Sưởi ấm', sub: 'Giữ ấm khi nhiệt độ thấp', icon: 'flame-outline' },
  { key: 'alarm', label: 'Còi cảnh báo', sub: 'Cảnh báo khẩn cấp tại nhà yến', icon: 'megaphone-outline' },
]

export default function OwnerEnvironmentPage() {
  const { farms, selectedFarm, selectedFarmId, setSelectedFarmId, zones } = useOwnerFarms()

  const [activeTab, setActiveTab] = useState('monitor') // 'monitor' | 'control'
  const [telemetry, setTelemetry] = useState(null)
  const [history, setHistory] = useState([])
  const [wsStatus, setWsStatus] = useState('polling')
  const [iotError, setIotError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  // Control state
  const [devices, setDevices] = useState([])
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [isAutoMode, setIsAutoMode] = useState(true)
  const [targetTemp, setTargetTemp] = useState('28.5')
  const [targetHum, setTargetHum] = useState('80')
  const [actuators, setActuators] = useState({ misting: false, fan: false, heater: false, alarm: false })
  const [commands, setCommands] = useState([])
  const [ctrlNotice, setCtrlNotice] = useState('')
  const [ctrlError, setCtrlError] = useState('')
  const [sending, setSending] = useState(false)

  const wsRef = useRef(null)

  const fetchTelemetryAndHistory = useCallback(async (farmId) => {
    if (!farmId) {
      setTelemetry(null)
      setHistory([])
      return
    }
    try {
      setIotError('')
      const [latestRes, histRes] = await Promise.allSettled([
        telemetryApi.getFarmLatest(farmId),
        telemetryApi.getFarmHistory(farmId, { limit: 12 }),
      ])

      if (latestRes.status === 'fulfilled') {
        const raw = latestRes.value
        setTelemetry(normalizeTelemetry(raw))
        if (raw?.actuators) {
          setActuators({
            misting: Boolean(raw.actuators.misting),
            fan: Boolean(raw.actuators.fan),
            heater: Boolean(raw.actuators.heater),
            alarm: Boolean(raw.actuators.alarm),
          })
        }
        if (raw?.state) {
          if (typeof raw.state.isAutoMode === 'boolean') setIsAutoMode(raw.state.isAutoMode)
          else if (raw.state.mode) setIsAutoMode(raw.state.mode === 'AUTO')
        }
      } else {
        setTelemetry(null)
        if (isServiceUnavailableError(latestRes.reason)) {
          setIotError('IoT Service chưa hoạt động (503). Giao diện vẫn hiển thị khung giám sát & điều khiển.')
        } else if (latestRes.reason?.status !== 404) {
          setIotError(latestRes.reason?.message || 'Chưa có dữ liệu telemetry.')
        }
      }

      if (histRes.status === 'fulfilled') {
        setHistory(unwrapList(histRes.value).map(normalizeTelemetry).filter(Boolean).slice(0, 12))
      } else {
        setHistory([])
      }
    } catch (err) {
      setIotError(err?.message || 'Không thể tải telemetry.')
    }
  }, [])

  const fetchFarmDevices = useCallback(async (farmId) => {
    if (!farmId) {
      setDevices([])
      setSelectedDeviceId('')
      return
    }
    try {
      const resp = await devicesApi.list({ farm_id: farmId })
      const list = unwrapList(resp).map((d) => normalizeDevice(d)).filter(Boolean)
      const controllable = list.filter((d) => d.type !== 'CAMERA')
      const finalList = controllable.length > 0 ? controllable : list
      setDevices(finalList)
      setSelectedDeviceId((prev) => (prev && finalList.some((d) => d.id === prev) ? prev : finalList[0]?.id || ''))
    } catch {
      setDevices([])
    }
  }, [])

  const fetchCommandHistory = useCallback(async (deviceId) => {
    if (!deviceId) {
      setCommands([])
      return
    }
    try {
      const resp = await devicesApi.getCommands(deviceId, 8)
      setCommands(unwrapList(resp))
    } catch {
      setCommands([])
    }
  }, [])

  useEffect(() => {
    if (!selectedFarmId) return
    fetchTelemetryAndHistory(selectedFarmId)
    fetchFarmDevices(selectedFarmId)

    const pollMs = isMockMode() ? 4000 : 3000
    const pollId = setInterval(() => {
      fetchTelemetryAndHistory(selectedFarmId)
    }, pollMs)

    if (!isMockMode()) {
      const token = getAuthToken()
      const wsUrl = `${getWsBaseUrl()}/ws/telemetry?farm_id=${selectedFarmId}${token ? `&token=${token}` : ''}`
      try {
        wsRef.current = new WebSocket(wsUrl)
        wsRef.current.onopen = () => setWsStatus('connected')
        wsRef.current.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data)
            if (msg?.type === 'telemetry.updated' || msg?.type === 'telemetry') {
              setTelemetry(normalizeTelemetry(msg.data || msg))
            }
          } catch {}
        }
        wsRef.current.onclose = () => setWsStatus('polling')
        wsRef.current.onerror = () => setWsStatus('polling')
      } catch {}
    } else {
      setWsStatus('connected')
    }

    return () => {
      clearInterval(pollId)
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, [selectedFarmId, fetchTelemetryAndHistory, fetchFarmDevices])

  useEffect(() => {
    if (activeTab === 'control' && selectedDeviceId) {
      fetchCommandHistory(selectedDeviceId)
    }
  }, [activeTab, selectedDeviceId, fetchCommandHistory])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchTelemetryAndHistory(selectedFarmId)
    await fetchFarmDevices(selectedFarmId)
    if (selectedDeviceId) await fetchCommandHistory(selectedDeviceId)
    setRefreshing(false)
  }

  const handleSaveConfig = async (nextAuto = isAutoMode) => {
    setCtrlError('')
    setCtrlNotice('')
    const targetNode = devices.find((d) => d.id === selectedDeviceId)
    const devKey = targetNode?.nodeId || selectedDeviceId
    if (!devKey) {
      setCtrlError('Chưa có thiết bị điều khiển nào được đăng ký cho nhà yến này.')
      return
    }
    const tempNum = Number(targetTemp)
    const humNum = Number(targetHum)
    if (Number.isNaN(tempNum) || tempNum < -20 || tempNum > 60) {
      setCtrlError('Nhiệt độ mục tiêu phải nằm trong khoảng -20°C đến 60°C.')
      return
    }
    if (Number.isNaN(humNum) || humNum < 0 || humNum > 100) {
      setCtrlError('Độ ẩm mục tiêu phải nằm trong khoảng 0% đến 100%.')
      return
    }

    setSending(true)
    try {
      await devicesApi.sendConfigCommand(devKey, {
        targetTemp: tempNum,
        targetHum: humNum,
        isAutoMode: Boolean(nextAuto),
      })
      setIsAutoMode(Boolean(nextAuto))
      setCtrlNotice(`Đã gửi cấu hình ${nextAuto ? 'AUTO' : 'MANUAL'} (${tempNum}°C · ${humNum}%) tới ${devKey}.`)
      await fetchCommandHistory(devKey)
    } catch (err) {
      setCtrlError(err?.message || 'Không thể gửi lệnh cấu hình tới IoT Service.')
    } finally {
      setSending(false)
    }
  }

  const handleToggleRelay = async (targetKey, nextBool) => {
    setCtrlError('')
    setCtrlNotice('')
    const targetNode = devices.find((d) => d.id === selectedDeviceId)
    const devKey = targetNode?.nodeId || selectedDeviceId
    if (!devKey) {
      setCtrlError('Chưa chọn thiết bị điều khiển.')
      return
    }
    setSending(true)
    try {
      await devicesApi.sendRelayCommand(devKey, {
        target: targetKey,
        state: nextBool ? 1 : 0,
      })
      setActuators((prev) => ({ ...prev, [targetKey]: nextBool }))
      setCtrlNotice(`Đã gửi lệnh ${nextBool ? 'BẬT' : 'TẮT'} ${targetKey} tới ${devKey}.`)
      await fetchCommandHistory(devKey)
    } catch (err) {
      setCtrlError(err?.message || 'Không thể gửi lệnh điều khiển relay.')
    } finally {
      setSending(false)
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>ENVIRONMENT & ACTUATION</Text>
      <Text style={styles.title}>Môi trường nhà yến</Text>

      {/* Web-aligned Monitor / Control Switcher */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'monitor' && styles.tabBtnActive]}
          onPress={() => setActiveTab('monitor')}
        >
          <Ionicons name="pulse-outline" size={16} color={activeTab === 'monitor' ? Colors.white : Colors.textSecondary} />
          <Text style={[styles.tabText, activeTab === 'monitor' && styles.tabTextActive]}>Giám sát</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'control' && styles.tabBtnActive]}
          onPress={() => setActiveTab('control')}
        >
          <Ionicons name="options-outline" size={16} color={activeTab === 'control' ? Colors.white : Colors.textSecondary} />
          <Text style={[styles.tabText, activeTab === 'control' && styles.tabTextActive]}>Điều khiển</Text>
        </TouchableOpacity>
      </View>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {iotError ? <ServiceBanner variant="warning" title="Trạng thái IoT" message={iotError} onRetry={onRefresh} /> : null}

      {activeTab === 'monitor' ? (
        <>
          <View style={styles.wsRow}>
            <View style={[styles.wsDot, { backgroundColor: wsStatus === 'connected' ? Colors.success : Colors.warning }]} />
            <Text style={styles.wsText}>
              {wsStatus === 'connected' ? 'Dữ liệu trực tiếp (Realtime)' : 'Đang đồng bộ HTTP Polling (3s)'}
            </Text>
          </View>

          <View style={styles.grid}>
            <MetricCard
              icon="thermometer-outline"
              label="Nhiệt độ (chuẩn 27–30°C)"
              value={telemetry?.temperature != null ? telemetry.temperature.toFixed(1) : '--'}
              unit="°C"
              color={Colors.danger}
            />
            <MetricCard
              icon="water-outline"
              label="Độ ẩm (chuẩn 75–85%)"
              value={telemetry?.humidity != null ? Math.round(telemetry.humidity) : '--'}
              unit="%"
              color={Colors.info}
            />
          </View>
          <View style={styles.grid}>
            <MetricCard
              icon="cloud-outline"
              label="CO₂"
              value={telemetry?.co2 != null ? Math.round(telemetry.co2) : '--'}
              unit="ppm"
              color={Colors.warning}
            />
            <MetricCard
              icon="sunny-outline"
              label="Ánh sáng"
              value={telemetry?.light != null ? Math.round(telemetry.light) : '--'}
              unit="lux"
              color={Colors.gold600}
            />
          </View>

          {telemetry?.timestamp ? (
            <Text style={styles.updatedAt}>
              Cập nhật lúc {new Date(telemetry.timestamp).toLocaleTimeString('vi-VN')}
            </Text>
          ) : null}

          {zones.length > 0 ? (
            <>
              <SectionHeader eyebrow="ZONES" title={`Khu vực tại ${selectedFarm?.name || 'nhà yến'}`} />
              <Card>
                {zones.map((z, i) => (
                  <View key={z.id} style={[styles.zoneLine, i > 0 && styles.zoneLineBorder]}>
                    <Text style={styles.zoneLineName}>{z.name}</Text>
                    <StatusBadge status={z.status} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          <SectionHeader eyebrow="HISTORY" title="Lịch sử telemetry gần đây" />
          {history.length === 0 ? (
            <Card>
              <Text style={styles.emptyHist}>Chưa có bản ghi lịch sử telemetry cho nhà yến này.</Text>
            </Card>
          ) : (
            <Card>
              <View style={styles.tableHeader}>
                <Text style={[styles.tc, styles.th]}>Giờ</Text>
                <Text style={[styles.tc, styles.th]}>Nhiệt</Text>
                <Text style={[styles.tc, styles.th]}>Ẩm</Text>
                <Text style={[styles.tc, styles.th]}>CO₂</Text>
                <Text style={[styles.tc, styles.th]}>Lux</Text>
              </View>
              {history.map((h, i) => (
                <View key={i} style={[styles.tableRow, i % 2 === 1 && styles.tableAlt]}>
                  <Text style={styles.tc}>
                    {new Date(h.timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Text style={styles.tc}>{h.temperature != null ? `${h.temperature.toFixed(1)}°` : '--'}</Text>
                  <Text style={styles.tc}>{h.humidity != null ? `${Math.round(h.humidity)}%` : '--'}</Text>
                  <Text style={styles.tc}>{h.co2 != null ? Math.round(h.co2) : '--'}</Text>
                  <Text style={styles.tc}>{h.light != null ? Math.round(h.light) : '--'}</Text>
                </View>
              ))}
            </Card>
          )}
        </>
      ) : (
        <>
          {ctrlNotice ? <ServiceBanner variant="success" title="Đã gửi lệnh" message={ctrlNotice} /> : null}
          {ctrlError ? <ServiceBanner variant="error" title="Lỗi điều khiển" message={ctrlError} /> : null}

          <OptionChips
            label="Thiết bị điều khiển (ESP32 / Node)"
            options={
              devices.length > 0
                ? devices.map((d) => ({ value: d.id, label: `${d.name} (${d.nodeId})` }))
                : [{ value: '', label: 'Chưa có thiết bị' }]
            }
            value={selectedDeviceId}
            onChange={setSelectedDeviceId}
          />

          {/* Mode Selector */}
          <Card>
            <View style={styles.modeHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Chế độ vận hành</Text>
                <Text style={styles.cardSub}>
                  {isAutoMode ? 'AUTO: Tự động điều chỉnh theo ngưỡng mục tiêu' : 'MANUAL: Điều khiển relay thủ công trực tiếp'}
                </Text>
              </View>
              <StatusBadge status={isAutoMode ? 'ACTIVE' : 'WARNING'} label={isAutoMode ? 'AUTO' : 'MANUAL'} />
            </View>
            <View style={styles.modeBtns}>
              <TouchableOpacity
                style={[styles.modeBtn, isAutoMode && styles.modeBtnActive]}
                onPress={() => handleSaveConfig(true)}
                disabled={sending}
              >
                <Text style={[styles.modeBtnText, isAutoMode && styles.modeBtnTextActive]}>Chế độ AUTO</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeBtn, !isAutoMode && styles.modeBtnActive]}
                onPress={() => handleSaveConfig(false)}
                disabled={sending}
              >
                <Text style={[styles.modeBtnText, !isAutoMode && styles.modeBtnTextActive]}>Chế độ MANUAL</Text>
              </TouchableOpacity>
            </View>
          </Card>

          {/* Threshold Config */}
          <SectionHeader eyebrow="AUTO RULES" title="Ngưỡng môi trường mục tiêu" />
          <Card>
            <View style={styles.ruleInputs}>
              <FormField
                label="Nhiệt độ mục tiêu (°C)"
                value={targetTemp}
                onChangeText={setTargetTemp}
                keyboardType="decimal-pad"
                style={{ flex: 1 }}
              />
              <FormField
                label="Độ ẩm mục tiêu (%)"
                value={targetHum}
                onChangeText={setTargetHum}
                keyboardType="decimal-pad"
                style={{ flex: 1 }}
              />
            </View>
            <TouchableOpacity style={styles.saveRuleBtn} onPress={() => handleSaveConfig(isAutoMode)} disabled={sending}>
              <Ionicons name="cloud-upload-outline" size={17} color={Colors.white} />
              <Text style={styles.saveRuleText}>{sending ? 'Đang gửi...' : 'Áp dụng ngưỡng lên thiết bị'}</Text>
            </TouchableOpacity>
          </Card>

          {/* Relay Controls */}
          <SectionHeader eyebrow="ACTUATORS" title="Điều khiển thiết bị chấp hành (Relay)" />
          <Card>
            {ACTUATORS.map((act, idx) => (
              <View key={act.key} style={[styles.actRow, idx > 0 && styles.zoneLineBorder]}>
                <View style={styles.actIcon}>
                  <Ionicons name={act.icon} size={18} color={Colors.navy900} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.actLabel}>{act.label}</Text>
                  <Text style={styles.actSub}>{act.sub}</Text>
                </View>
                <Switch
                  value={Boolean(actuators[act.key])}
                  disabled={sending}
                  onValueChange={(val) => handleToggleRelay(act.key, val)}
                  trackColor={{ false: Colors.gray300, true: Colors.gold500 }}
                  thumbColor={Colors.navy900}
                />
              </View>
            ))}
          </Card>

          {/* Command History */}
          {commands.length > 0 ? (
            <>
              <SectionHeader eyebrow="COMMAND LOG" title="Lịch sử lệnh gần đây" />
              <Card>
                {commands.map((cmd, idx) => (
                  <View key={cmd.commandId || cmd.command_id || idx} style={[styles.cmdRow, idx > 0 && styles.zoneLineBorder]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cmdTitle}>{cmd.action || cmd.command_type || 'COMMAND'}</Text>
                      <Text style={styles.cmdTime}>
                        {cmd.createdAt || cmd.created_at
                          ? new Date(cmd.createdAt || cmd.created_at).toLocaleString('vi-VN')
                          : '--'}
                      </Text>
                    </View>
                    <StatusBadge status={cmd.status || cmd.ackStatus || 'INFO'} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.cream200,
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  tabBtnActive: { backgroundColor: Colors.navy900 },
  tabText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
  tabTextActive: { color: Colors.white },
  wsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  wsDot: { width: 8, height: 8, borderRadius: 4 },
  wsText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  grid: { flexDirection: 'row', marginHorizontal: -4 },
  updatedAt: { fontSize: 11, color: Colors.textMuted, textAlign: 'right', marginTop: 4, marginBottom: 8 },
  zoneLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  zoneLineBorder: { borderTopWidth: 1, borderTopColor: Colors.border },
  zoneLineName: { fontSize: 13.5, fontWeight: '600', color: Colors.navy900 },
  emptyHist: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', paddingVertical: 10 },
  tableHeader: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: Colors.border, paddingBottom: 8, marginBottom: 4 },
  tableRow: { flexDirection: 'row', paddingVertical: 7 },
  tableAlt: { backgroundColor: Colors.cream50 },
  tc: { flex: 1, fontSize: 11.5, color: Colors.navy900, textAlign: 'center' },
  th: { fontWeight: '800', color: Colors.textSecondary, fontSize: 11 },
  modeHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: Colors.navy900 },
  cardSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  modeBtns: { flexDirection: 'row', gap: 8 },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  modeBtnActive: { backgroundColor: Colors.navy900, borderColor: Colors.navy900 },
  modeBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900 },
  modeBtnTextActive: { color: Colors.white },
  ruleInputs: { flexDirection: 'row', gap: 10 },
  saveRuleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Colors.navy900,
    borderRadius: 12,
    paddingVertical: 12,
  },
  saveRuleText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  actRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  actIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.cream100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actLabel: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  actSub: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 1 },
  cmdRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  cmdTitle: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900 },
  cmdTime: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
})
