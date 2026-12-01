import React, { useCallback, useEffect, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useAuth } from '../../src/context/AuthContext'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import {
  alertsApi,
  devicesApi,
  isServiceUnavailableError,
  normalizeAlert,
  normalizeDevice,
  normalizeTelemetry,
  telemetryApi,
  unwrapList,
} from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { MetricCard } from '../../src/components/ui/MetricCard'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { LoadingScreen } from '../../src/components/ui/LoadingScreen'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { Colors } from '../../src/constants/Colors'

export default function OwnerDashboard() {
  const { user } = useAuth()
  const router = useRouter()
  const { farms, selectedFarm, selectedFarmId, setSelectedFarmId, loading: farmsLoading, error: farmsError, refetch: refetchFarms } = useOwnerFarms()

  const [telemetry, setTelemetry] = useState(null)
  const [devices, setDevices] = useState([])
  const [alerts, setAlerts] = useState([])
  const [serviceNote, setServiceNote] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const fetchFarmContext = useCallback(async (farmId) => {
    if (!farmId) {
      setTelemetry(null)
      setDevices([])
      setAlerts([])
      return
    }

    setServiceNote('')
    const [teleRes, devRes, alertRes] = await Promise.allSettled([
      telemetryApi.getFarmLatest(farmId),
      devicesApi.list({ farm_id: farmId }),
      alertsApi.list({ farmId }),
    ])

    if (teleRes.status === 'fulfilled') {
      setTelemetry(normalizeTelemetry(teleRes.value))
    } else {
      setTelemetry(null)
      if (isServiceUnavailableError(teleRes.reason)) {
        setServiceNote('IoT / Notification Service chưa bật — hiển thị dữ liệu Management hiện có.')
      }
    }

    if (devRes.status === 'fulfilled') {
      setDevices(unwrapList(devRes.value).map((d) => normalizeDevice(d)).filter(Boolean))
    } else {
      setDevices([])
    }

    if (alertRes.status === 'fulfilled') {
      setAlerts(unwrapList(alertRes.value).map(normalizeAlert).filter(Boolean))
    } else {
      setAlerts([])
      if (isServiceUnavailableError(alertRes.reason)) {
        setServiceNote('Một số dịch vụ mở rộng (IoT / Cảnh báo) chưa khả dụng trên Gateway.')
      }
    }
  }, [])

  useEffect(() => {
    fetchFarmContext(selectedFarmId)
  }, [selectedFarmId, fetchFarmContext])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refetchFarms()
    if (selectedFarmId) await fetchFarmContext(selectedFarmId)
    setRefreshing(false)
  }, [refetchFarms, fetchFarmContext, selectedFarmId])

  if (farmsLoading && farms.length === 0) {
    return <LoadingScreen message="Đang tải tổng quan nhà yến..." />
  }

  const openAlerts = alerts.filter((a) => a.status !== 'RESOLVED')
  const criticalAlerts = openAlerts.filter((a) => a.severity === 'CRITICAL')
  const onlineDevices = devices.filter((d) => d.status === 'ONLINE').length

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      {/* Hero Greeting Card */}
      <Card style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>FARM OWNER WORKSPACE</Text>
        <Text style={styles.heroTitle}>Xin chào, {user?.name || 'Chủ nhà yến'}</Text>
        <Text style={styles.heroSub}>
          Đang quản lý {farms.length} nhà yến · {devices.length} thiết bị tại nhà yến đang chọn
        </Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push('/(owner)/environment')}>
            <Ionicons name="options-outline" size={15} color={Colors.gold400} />
            <Text style={styles.quickBtnText}>Điều khiển</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push('/(owner)/farms')}>
            <Ionicons name="add-circle-outline" size={15} color={Colors.gold400} />
            <Text style={styles.quickBtnText}>Quản lý nhà yến</Text>
          </TouchableOpacity>
        </View>
      </Card>

      {farmsError ? <ServiceBanner variant="error" title="Lỗi tải nhà yến" message={farmsError} onRetry={onRefresh} /> : null}
      {serviceNote ? <ServiceBanner variant="info" title="Trạng thái dịch vụ" message={serviceNote} /> : null}

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {criticalAlerts.length > 0 ? (
        <TouchableOpacity style={styles.alertBanner} onPress={() => router.push('/(owner)/alerts')}>
          <Ionicons name="warning" size={18} color={Colors.white} />
          <Text style={styles.alertBannerText}>{criticalAlerts.length} cảnh báo nghiêm trọng cần xử lý</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.white} />
        </TouchableOpacity>
      ) : null}

      {/* Microclimate Metrics */}
      <SectionHeader
        eyebrow="TELEMETRY"
        title="Môi trường hiện tại"
        onSeeAll={() => router.push('/(owner)/environment')}
        seeAllLabel="Chi tiết"
      />
      <View style={styles.metricsGrid}>
        <MetricCard
          icon="thermometer-outline"
          label="Nhiệt độ"
          value={telemetry?.temperature != null ? telemetry.temperature.toFixed(1) : '--'}
          unit="°C"
          color={Colors.danger}
        />
        <MetricCard
          icon="water-outline"
          label="Độ ẩm"
          value={telemetry?.humidity != null ? Math.round(telemetry.humidity) : '--'}
          unit="%"
          color={Colors.info}
        />
      </View>
      <View style={styles.metricsGrid}>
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

      {/* Devices Snapshot */}
      <SectionHeader
        eyebrow="DEVICES"
        title={`Thiết bị (${onlineDevices}/${devices.length} online)`}
        onSeeAll={() => router.push('/(owner)/devices')}
      />
      {devices.length === 0 ? (
        <EmptyState
          icon="hardware-chip-outline"
          title="Chưa có thiết bị nào"
          message={selectedFarm ? `Chưa có thiết bị đăng ký cho ${selectedFarm.name}.` : 'Hãy chọn hoặc đăng ký nhà yến.'}
          actionLabel="Mở Thiết bị"
          onAction={() => router.push('/(owner)/devices')}
        />
      ) : (
        devices.slice(0, 3).map((d) => (
          <Card key={d.id} style={styles.compactCard}>
            <View style={styles.rowBetween}>
              <View style={styles.iconPill}>
                <Ionicons name="hardware-chip-outline" size={18} color={Colors.navy900} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{d.name}</Text>
                <Text style={styles.itemSub}>{d.nodeId} · {d.zoneName}</Text>
              </View>
              <StatusBadge status={d.status} />
            </View>
          </Card>
        ))
      )}

      {/* Farms List */}
      <SectionHeader eyebrow="FARMS" title="Nhà yến của tôi" onSeeAll={() => router.push('/(owner)/farms')} />
      {farms.length === 0 ? (
        <EmptyState
          icon="business-outline"
          title="Chưa có nhà yến"
          message="Đăng ký nhà yến đầu tiên để bắt đầu quản lý khu vực và thiết bị."
          actionLabel="Đăng ký nhà yến"
          onAction={() => router.push('/(owner)/farms')}
        />
      ) : (
        farms.map((farm) => (
          <TouchableOpacity key={farm.id} onPress={() => { setSelectedFarmId(farm.id); router.push('/(owner)/farms') }}>
            <Card style={farm.id === selectedFarmId ? styles.selectedFarmCard : null}>
              <View style={styles.rowBetween}>
                <View style={styles.iconPill}>
                  <Ionicons name="business-outline" size={18} color={Colors.navy900} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{farm.name}</Text>
                  <Text style={styles.itemSub} numberOfLines={1}>{farm.code} · {farm.address}</Text>
                </View>
                <StatusBadge status={farm.approvalStatus !== 'APPROVED' ? farm.approvalStatus : farm.status} />
              </View>
              <View style={styles.farmStatsRow}>
                <Text style={styles.farmStatText}>{farm.zoneCount} khu vực</Text>
                <Text style={styles.farmStatText}>•</Text>
                <Text style={styles.farmStatText}>{farm.deviceCount} thiết bị</Text>
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {/* Recent Alerts */}
      {openAlerts.length > 0 ? (
        <>
          <SectionHeader eyebrow="ALERTS" title="Cảnh báo gần đây" onSeeAll={() => router.push('/(owner)/alerts')} />
          {openAlerts.slice(0, 3).map((alert) => (
            <Card key={alert.id} style={styles.compactCard}>
              <View style={styles.rowBetween}>
                <Ionicons
                  name={alert.severity === 'CRITICAL' ? 'warning' : 'alert-circle-outline'}
                  size={19}
                  color={alert.severity === 'CRITICAL' ? Colors.danger : Colors.warning}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={2}>{alert.message}</Text>
                  <Text style={styles.itemSub}>
                    {alert.farmName} · {new Date(alert.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
                <StatusBadge status={alert.severity} />
              </View>
            </Card>
          ))}
        </>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  heroCard: {
    backgroundColor: Colors.navy900,
    borderColor: Colors.navy800,
    marginBottom: 14,
  },
  heroEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: Colors.gold400,
    marginBottom: 4,
  },
  heroTitle: { fontSize: 19, fontWeight: '800', color: Colors.white },
  heroSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.74)', marginTop: 4 },
  quickRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  quickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(213,164,58,0.35)',
  },
  quickBtnText: { fontSize: 12, fontWeight: '700', color: Colors.white },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.danger,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  alertBannerText: { flex: 1, color: Colors.white, fontSize: 13, fontWeight: '700' },
  metricsGrid: { flexDirection: 'row', marginHorizontal: -4 },
  compactCard: { marginBottom: 8, padding: 13 },
  selectedFarmCard: { borderColor: Colors.navy900, borderWidth: 1.5 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconPill: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemTitle: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  itemSub: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  farmStatsRow: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: Colors.border },
  farmStatText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
})
