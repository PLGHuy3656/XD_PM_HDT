import React, { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useAuth } from '../../src/context/AuthContext'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { LoadingScreen } from '../../src/components/ui/LoadingScreen'
import { Colors } from '../../src/constants/Colors'

export default function TechnicianDashboard() {
  const { user } = useAuth()
  const router = useRouter()
  const {
    dashboard,
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    devices,
    alerts,
    loading,
    error,
    refetch,
  } = useTechnicianFarms()

  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  if (loading && farms.length === 0) {
    return <LoadingScreen message="Đang tải không gian Kỹ thuật viên..." />
  }

  const onlineCount = devices.filter((d) => d.status === 'ONLINE').length
  const offlineCount = devices.filter((d) => d.status !== 'ONLINE').length
  const unassignedCount = devices.filter((d) => !d.isZoneAssigned).length
  const activeAlerts = alerts.filter((a) => a.status !== 'RESOLVED')

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Card style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>TECHNICIAN WORKSPACE</Text>
        <Text style={styles.heroTitle}>{user?.name || 'Kỹ thuật viên'}</Text>
        <Text style={styles.heroSub}>
          Được phân công {dashboard?.assigned_farms ?? farms.length} nhà yến · {devices.length} thiết bị tại nhà yến đang chọn
        </Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push('/(technician)/installation')}>
            <Ionicons name="construct-outline" size={15} color={Colors.gold400} />
            <Text style={styles.quickBtnText}>Lắp đặt ({unassignedCount} chờ gán)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtn} onPress={() => router.push('/(technician)/diagnostics')}>
            <Ionicons name="pulse-outline" size={15} color={Colors.gold400} />
            <Text style={styles.quickBtnText}>Chẩn đoán</Text>
          </TouchableOpacity>
        </View>
      </Card>

      {error ? <ServiceBanner variant="error" title="Lỗi tải dữ liệu" message={error} onRetry={onRefresh} /> : null}

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} label="Nhà yến phụ trách" />

      {/* Summary Strip */}
      <Card>
        <Text style={styles.summaryTitle}>
          Trạng thái thiết bị {selectedFarm ? `· ${selectedFarm.name}` : ''}
        </Text>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: Colors.success }]}>{onlineCount}</Text>
            <Text style={styles.summaryLabel}>Online</Text>
          </View>
          <View style={styles.vdivider} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: Colors.danger }]}>{offlineCount}</Text>
            <Text style={styles.summaryLabel}>Offline</Text>
          </View>
          <View style={styles.vdivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryNum}>{devices.length}</Text>
            <Text style={styles.summaryLabel}>Tổng</Text>
          </View>
        </View>
      </Card>

      {offlineCount > 0 ? (
        <TouchableOpacity style={styles.offlineBanner} onPress={() => router.push('/(technician)/devices')}>
          <Ionicons name="warning" size={18} color={Colors.white} />
          <Text style={styles.offlineBannerText}>{offlineCount} thiết bị chưa online cần kiểm tra</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.white} />
        </TouchableOpacity>
      ) : null}

      <SectionHeader eyebrow="ATTENTION" title="Thiết bị cần chú ý" onSeeAll={() => router.push('/(technician)/devices')} />
      {devices.length === 0 ? (
        <EmptyState icon="hardware-chip-outline" title="Chưa có thiết bị" message="Chuyển qua tab Lắp đặt để đăng ký thiết bị mới." />
      ) : (
        devices.slice(0, 4).map((d) => (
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

      {activeAlerts.length > 0 ? (
        <>
          <SectionHeader eyebrow="ALERTS" title={`Cảnh báo đang mở (${activeAlerts.length})`} onSeeAll={() => router.push('/(technician)/alerts')} />
          {activeAlerts.slice(0, 3).map((a) => (
            <Card key={a.id} style={styles.compactCard}>
              <View style={styles.rowBetween}>
                <Ionicons
                  name={a.severity === 'CRITICAL' ? 'warning' : 'alert-circle-outline'}
                  size={18}
                  color={a.severity === 'CRITICAL' ? Colors.danger : Colors.warning}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={2}>{a.message}</Text>
                  <Text style={styles.itemSub}>{a.farmName}</Text>
                </View>
                <StatusBadge status={a.severity} />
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
  heroCard: { backgroundColor: Colors.navy900, borderColor: Colors.navy800, marginBottom: 14 },
  heroEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.4, color: Colors.gold400, marginBottom: 4 },
  heroTitle: { fontSize: 19, fontWeight: '800', color: Colors.white },
  heroSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.75)', marginTop: 4 },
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
  summaryTitle: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginBottom: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-around' },
  summaryItem: { alignItems: 'center' },
  summaryNum: { fontSize: 26, fontWeight: '800', color: Colors.navy900 },
  summaryLabel: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  vdivider: { width: 1, backgroundColor: Colors.border },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.danger,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  offlineBannerText: { flex: 1, color: Colors.white, fontSize: 13, fontWeight: '700' },
  compactCard: { marginBottom: 8, padding: 13 },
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
})
