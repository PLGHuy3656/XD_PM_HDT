import React, { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useAuth } from '../../src/context/AuthContext'
import { useAdminWorkspace } from '../../src/hooks/useAdminWorkspace'
import { Card } from '../../src/components/ui/Card'
import { MetricCard } from '../../src/components/ui/MetricCard'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { LoadingScreen } from '../../src/components/ui/LoadingScreen'
import { Colors, RoleLabels } from '../../src/constants/Colors'

export default function AdminDashboard() {
  const { user } = useAuth()
  const router = useRouter()
  const { farms, devices, users, services, loading, error, refetch } = useAdminWorkspace()
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  if (loading && farms.length === 0 && users.length === 0) {
    return <LoadingScreen message="Đang tải bảng điều khiển Quản trị..." />
  }

  const activeUsers = users.filter((u) => u.status === 'ACTIVE').length
  const onlineDevices = devices.filter((d) => d.status === 'ONLINE').length
  const pendingFarms = farms.filter((f) => f.approvalStatus === 'PENDING').length
  const healthyServices = services.filter((s) => s.status === 'HEALTHY').length

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Card style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>SYSTEM ADMINISTRATION</Text>
        <Text style={styles.heroTitle}>Xin chào, {user?.name || 'Quản trị viên'}</Text>
        <Text style={styles.heroSub}>
          {healthyServices}/{services.length || 6} microservices khả dụng · {farms.length} nhà yến · {users.length} tài khoản
        </Text>
      </Card>

      {error ? <ServiceBanner variant="error" title="Lỗi kết nối" message={error} onRetry={onRefresh} /> : null}

      {pendingFarms > 0 ? (
        <TouchableOpacity style={styles.pendingBanner} onPress={() => router.push('/(admin)/farms')}>
          <Ionicons name="time-outline" size={18} color={Colors.navy900} />
          <Text style={styles.pendingText}>{pendingFarms} nhà yến đang chờ phê duyệt</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.navy900} />
        </TouchableOpacity>
      ) : null}

      <SectionHeader eyebrow="OVERVIEW" title="Chỉ số toàn hệ thống" />
      <View style={styles.grid}>
        <MetricCard icon="people-outline" label={`Người dùng (${activeUsers} active)`} value={users.length} color={Colors.navy900} />
        <MetricCard icon="business-outline" label="Nhà yến" value={farms.length} color={Colors.gold600} />
      </View>
      <View style={styles.grid}>
        <MetricCard icon="hardware-chip-outline" label="Thiết bị" value={devices.length} color={Colors.info} />
        <MetricCard icon="wifi-outline" label="Thiết bị Online" value={onlineDevices} color={Colors.success} />
      </View>

      <SectionHeader eyebrow="ROLES" title="Phân bổ vai trò" onSeeAll={() => router.push('/(admin)/users')} />
      <Card>
        {[
          { role: 'FARM_OWNER', label: 'Chủ nhà yến', count: users.filter((u) => u.role === 'FARM_OWNER').length },
          { role: 'TECHNICIAN', label: 'Kỹ thuật viên', count: users.filter((u) => u.role === 'TECHNICIAN').length },
          { role: 'ADMIN', label: 'Quản trị viên', count: users.filter((u) => u.role === 'ADMIN').length },
        ].map((item, idx) => (
          <View key={item.role} style={[styles.roleRow, idx > 0 && styles.borderTop]}>
            <Text style={styles.roleLabel}>{item.label}</Text>
            <Text style={styles.roleCount}>{item.count}</Text>
          </View>
        ))}
      </Card>

      <SectionHeader eyebrow="SERVICES" title="Sức khỏe Microservices" onSeeAll={() => router.push('/(admin)/system')} />
      <Card>
        {services.map((svc, idx) => (
          <View key={svc.id} style={[styles.svcRow, idx > 0 && styles.borderTop]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.svcName}>{svc.name}</Text>
              <Text style={styles.svcDesc}>{svc.description}</Text>
            </View>
            <StatusBadge status={svc.status} />
          </View>
        ))}
      </Card>

      {users.length > 0 ? (
        <>
          <SectionHeader eyebrow="RECENT ACCOUNTS" title="Tài khoản gần đây" onSeeAll={() => router.push('/(admin)/users')} />
          <Card>
            {users.slice(0, 4).map((u, idx) => (
              <View key={u.id} style={[styles.roleRow, idx > 0 && styles.borderTop]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.svcName}>{u.name}</Text>
                  <Text style={styles.svcDesc}>{u.email} · {RoleLabels[u.role] || u.role}</Text>
                </View>
                <StatusBadge status={u.status} />
              </View>
            ))}
          </Card>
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
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.gold300,
    borderWidth: 1,
    borderColor: Colors.gold500,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  pendingText: { flex: 1, fontSize: 13, fontWeight: '800', color: Colors.navy900 },
  grid: { flexDirection: 'row', marginHorizontal: -4 },
  roleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  borderTop: { borderTopWidth: 1, borderTopColor: Colors.border },
  roleLabel: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  roleCount: { fontSize: 15, fontWeight: '800', color: Colors.gold700 },
  svcRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  svcName: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  svcDesc: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 1 },
})
