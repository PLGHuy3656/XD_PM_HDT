import React, { useState } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { devicesApi, isServiceUnavailableError, normalizeTelemetry, telemetryApi } from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { Colors } from '../../src/constants/Colors'

export default function TechDiagnosticsPage() {
  const { farms, selectedFarmId, setSelectedFarmId, devices, refetch } = useTechnicianFarms()
  const [selected, setSelected] = useState(null)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState(null)
  const [diagError, setDiagError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const runDiagnostic = async () => {
    if (!selected) return
    setTesting(true)
    setResult(null)
    setDiagError('')

    const devKey = selected.nodeId || selected.id
    const [presRes, teleRes, cmdRes] = await Promise.allSettled([
      devicesApi.getPresence(devKey),
      telemetryApi.getDeviceLatest(devKey),
      devicesApi.getCommands(devKey, 3),
    ])

    const presOk = presRes.status === 'fulfilled'
    const teleOk = teleRes.status === 'fulfilled'
    const pres = presOk ? presRes.value : null
    const tele = teleOk ? normalizeTelemetry(teleRes.value) : null
    const cmds = cmdRes.status === 'fulfilled' && Array.isArray(cmdRes.value) ? cmdRes.value : []

    if (!presOk && isServiceUnavailableError(presRes.reason)) {
      setDiagError('IoT Service chưa hoạt động (503) — hiển thị thông tin đăng ký từ Management.')
    }

    const isOnline = pres?.status === 'ONLINE' || selected.status === 'ONLINE'
    setResult({
      presenceOk: presOk && pres?.status === 'ONLINE',
      telemetryOk: teleOk && Boolean(tele),
      zoneAssigned: selected.isZoneAssigned,
      firmware: selected.firmwareVersion || '--',
      ip: pres?.ip || selected.ipAddress || '--',
      lastSeen: pres?.lastSeen || selected.lastSeen,
      uptime: pres?.uptime != null ? `${Math.round(pres.uptime / 60)} phút` : isOnline ? 'Đang hoạt động' : 'N/A',
      recentCommands: cmds.length,
    })
    setTesting(false)
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>TECHNICIAN DIAGNOSTICS</Text>
      <Text style={styles.title}>Chẩn đoán thiết bị</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={(fid) => { setSelectedFarmId(fid); setSelected(null); setResult(null) }} />

      {diagError ? <ServiceBanner variant="warning" title="Trạng thái IoT" message={diagError} /> : null}

      {devices.length === 0 ? (
        <EmptyState icon="pulse-outline" title="Chưa có thiết bị để chẩn đoán" />
      ) : (
        devices.map((d) => (
          <TouchableOpacity key={d.id} onPress={() => { setSelected(d); setResult(null); setDiagError('') }}>
            <Card style={selected?.id === d.id ? styles.selectedCard : styles.card}>
              <View style={styles.row}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={20}
                  color={selected?.id === d.id ? Colors.navy900 : Colors.textSecondary}
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.deviceName}>{d.name}</Text>
                  <Text style={styles.deviceMeta}>{d.nodeId} · {d.zoneName}</Text>
                </View>
                <StatusBadge status={d.status} />
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {selected ? (
        <TouchableOpacity style={styles.diagBtn} onPress={runDiagnostic} disabled={testing}>
          {testing ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <>
              <Ionicons name="pulse" size={18} color={Colors.gold400} />
              <Text style={styles.diagBtnText}>Kiểm tra kết nối & Telemetry</Text>
            </>
          )}
        </TouchableOpacity>
      ) : null}

      {result ? (
        <Card style={styles.resultCard}>
          <Text style={styles.resultTitle}>Kết quả chẩn đoán · {selected?.nodeId}</Text>
          {[
            { label: 'IoT Presence / MQTT', ok: result.presenceOk },
            { label: 'Telemetry gần nhất', ok: result.telemetryOk },
            { label: 'Phân bổ Khu vực (Zone)', ok: result.zoneAssigned },
          ].map(({ label, ok }) => (
            <View key={label} style={styles.checkRow}>
              <Ionicons name={ok ? 'checkmark-circle' : 'close-circle'} size={18} color={ok ? Colors.success : Colors.danger} />
              <Text style={styles.checkLabel}>{label}</Text>
              <StatusBadge status={ok ? 'ONLINE' : 'OFFLINE'} label={ok ? 'Đạt' : 'Chưa đạt'} />
            </View>
          ))}
          <View style={styles.infoRow}><Text style={styles.infoLabel}>IP / Firmware:</Text><Text style={styles.infoValue}>{result.ip} · {result.firmware}</Text></View>
          <View style={styles.infoRow}><Text style={styles.infoLabel}>Uptime:</Text><Text style={styles.infoValue}>{result.uptime}</Text></View>
          <View style={styles.infoRow}><Text style={styles.infoLabel}>Lệnh gần đây:</Text><Text style={styles.infoValue}>{result.recentCommands} bản ghi</Text></View>
        </Card>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  card: { marginBottom: 8, padding: 13 },
  selectedCard: { marginBottom: 8, padding: 13, borderWidth: 1.8, borderColor: Colors.navy900 },
  row: { flexDirection: 'row', alignItems: 'center' },
  deviceName: { fontSize: 13.5, fontWeight: '800', color: Colors.navy900 },
  deviceMeta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  diagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.navy900,
    borderRadius: 14,
    padding: 14,
    marginVertical: 14,
  },
  diagBtnText: { color: Colors.white, fontSize: 14, fontWeight: '800' },
  resultCard: { borderLeftWidth: 4, borderLeftColor: Colors.gold500 },
  resultTitle: { fontSize: 14.5, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 9 },
  checkLabel: { flex: 1, fontSize: 13, fontWeight: '600', color: Colors.navy900 },
  infoRow: { flexDirection: 'row', marginTop: 6 },
  infoLabel: { fontSize: 12.5, color: Colors.textSecondary, width: 110 },
  infoValue: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900, flex: 1 },
})
