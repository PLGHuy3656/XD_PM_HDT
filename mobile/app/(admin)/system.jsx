import React, { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAuth } from '../../src/context/AuthContext'
import { useAdminWorkspace } from '../../src/hooks/useAdminWorkspace'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { Colors } from '../../src/constants/Colors'

const TABS = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'settings', label: 'Cấu hình' },
  { id: 'audit', label: 'Nhật ký' },
]

export default function AdminSystemPage() {
  const { apiBaseUrl, isMockMode } = useAuth()
  const { services, alerts, refetch } = useAdminWorkspace()
  const [activeTab, setActiveTab] = useState('overview')
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const healthyCount = services.filter((s) => s.status === 'HEALTHY').length

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Card style={styles.heroCard}>
        <View style={styles.heroRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroEyebrow}>SYSTEM ADMINISTRATION</Text>
            <Text style={styles.heroTitle}>Hệ thống & Hạ tầng</Text>
            <Text style={styles.heroSub}>Giám sát sức khỏe microservices và nhật ký vận hành</Text>
          </View>
          <StatusBadge
            status={healthyCount > 0 ? 'HEALTHY' : 'DOWN'}
            label={`${healthyCount}/${services.length || 6} Active`}
          />
        </View>
      </Card>

      <View style={styles.tabRow}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            style={[styles.tabBtn, activeTab === t.id && styles.tabBtnActive]}
            onPress={() => setActiveTab(t.id)}
          >
            <Text style={[styles.tabText, activeTab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {activeTab === 'overview' ? (
        <>
          <SectionHeader eyebrow="MICROSERVICES" title="Trạng thái dịch vụ (Gateway /health)" />
          {services.map((svc) => (
            <Card key={svc.id} style={styles.svcCard}>
              <View style={styles.svcRow}>
                <View style={styles.svcIcon}>
                  <Ionicons name="server-outline" size={18} color={Colors.navy900} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.svcName}>{svc.name}</Text>
                  <Text style={styles.svcDesc}>{svc.description}</Text>
                </View>
                <StatusBadge status={svc.status} />
              </View>
            </Card>
          ))}

          <SectionHeader eyebrow="OBSERVABILITY" title="Monitoring Stack (Docker Integrated)" />
          <Card soft>
            <Text style={styles.monItem}>• Prometheus: http://localhost:9090</Text>
            <Text style={styles.monItem}>• Grafana: http://localhost:3001</Text>
            <Text style={styles.monItem}>• Loki: http://localhost:3100</Text>
            <Text style={styles.monItem}>• RabbitMQ UI: http://localhost:15672</Text>
          </Card>
        </>
      ) : null}

      {activeTab === 'settings' ? (
        <>
          <SectionHeader eyebrow="RUNTIME CONFIG" title="Thông số kết nối Mobile" />
          <Card>
            <View style={styles.cfgRow}>
              <Text style={styles.cfgKey}>Chế độ dữ liệu</Text>
              <StatusBadge status={isMockMode ? 'WARNING' : 'HEALTHY'} label={isMockMode ? 'Mock Demo' : 'Live API'} />
            </View>
            <View style={[styles.cfgRow, styles.borderTop]}>
              <Text style={styles.cfgKey}>Gateway Base URL</Text>
              <Text style={styles.cfgVal}>{apiBaseUrl}</Text>
            </View>
          </Card>

          <SectionHeader eyebrow="THRESHOLDS" title="Ngưỡng mặc định nhà yến" />
          <Card>
            <View style={styles.cfgRow}><Text style={styles.cfgKey}>Nhiệt độ chuẩn</Text><Text style={styles.cfgVal}>27.0 – 30.0 °C</Text></View>
            <View style={[styles.cfgRow, styles.borderTop]}><Text style={styles.cfgKey}>Độ ẩm chuẩn</Text><Text style={styles.cfgVal}>75 – 85 %</Text></View>
            <View style={[styles.cfgRow, styles.borderTop]}><Text style={styles.cfgKey}>CO₂ tối đa</Text><Text style={styles.cfgVal}>&lt; 1000 ppm</Text></View>
          </Card>
        </>
      ) : null}

      {activeTab === 'audit' ? (
        <>
          <SectionHeader eyebrow="AUDIT & ALERTS" title={`Sự kiện & Cảnh báo gần đây (${alerts.length})`} />
          {alerts.length === 0 ? (
            <EmptyState icon="document-text-outline" title="Chưa có nhật ký sự kiện" />
          ) : (
            alerts.slice(0, 15).map((a) => (
              <Card key={a.id} style={styles.svcCard}>
                <View style={styles.svcRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.svcName}>{a.title}</Text>
                    <Text style={styles.svcDesc}>
                      {a.farmName} · {new Date(a.createdAt).toLocaleString('vi-VN')}
                    </Text>
                  </View>
                  <StatusBadge status={a.severity} />
                </View>
              </Card>
            ))
          )}
        </>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  heroCard: { backgroundColor: Colors.navy900, borderColor: Colors.navy800, marginBottom: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: Colors.gold400, marginBottom: 4 },
  heroTitle: { fontSize: 18, fontWeight: '800', color: Colors.white },
  heroSub: { fontSize: 12, color: 'rgba(255,255,255,0.74)', marginTop: 3 },
  tabRow: { flexDirection: 'row', backgroundColor: Colors.cream200, borderRadius: 12, padding: 4, marginBottom: 14 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabBtnActive: { backgroundColor: Colors.white },
  tabText: { fontSize: 12.5, fontWeight: '600', color: Colors.textSecondary },
  tabTextActive: { color: Colors.navy900, fontWeight: '800' },
  svcCard: { marginBottom: 8, padding: 13 },
  svcRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  svcIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: Colors.cream100, borderWidth: 1, borderColor: Colors.border, justifyContent: 'center', alignItems: 'center' },
  svcName: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  svcDesc: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  monItem: { fontSize: 12.5, color: Colors.navy900, fontWeight: '600', marginBottom: 5 },
  cfgRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  borderTop: { borderTopWidth: 1, borderTopColor: Colors.border },
  cfgKey: { fontSize: 13, color: Colors.textSecondary, fontWeight: '600' },
  cfgVal: { fontSize: 13, color: Colors.navy900, fontWeight: '700' },
})
