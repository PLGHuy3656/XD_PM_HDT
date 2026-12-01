import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { alertsApi } from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { Colors } from '../../src/constants/Colors'

const FILTERS = [
  { label: 'Tất cả', value: 'ALL' },
  { label: 'Đang mở', value: 'OPEN' },
  { label: 'Đã nhận', value: 'ACKNOWLEDGED' },
  { label: 'Đã xử lý', value: 'RESOLVED' },
]

export default function TechAlertsPage() {
  const { farms, selectedFarmId, setSelectedFarmId, alerts, refetch } = useTechnicianFarms()
  const [filter, setFilter] = useState('ALL')
  const [actionError, setActionError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const filtered = useMemo(() => {
    if (filter === 'ALL') return alerts
    return alerts.filter((a) => a.status === filter)
  }, [alerts, filter])

  const handleAction = async (id, type) => {
    setActionError('')
    try {
      if (type === 'ack') await alertsApi.acknowledge(id, {})
      else await alertsApi.resolve(id, {})
      await refetch()
    } catch (err) {
      setActionError(err?.message || 'Không thể cập nhật trạng thái cảnh báo.')
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>TECHNICIAN ALERTS</Text>
      <Text style={styles.title}>Cảnh báo kỹ thuật</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {actionError ? <ServiceBanner variant="error" title="Thao tác thất bại" message={actionError} /> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.value}
            style={[styles.filterChip, filter === f.value && styles.filterChipActive]}
            onPress={() => setFilter(f.value)}
          >
            <Text style={[styles.filterText, filter === f.value && styles.filterTextActive]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {filtered.length === 0 ? (
        <EmptyState icon="checkmark-circle-outline" title="Không có cảnh báo" message="Không phát sinh sự cố ở nhà yến này." />
      ) : (
        filtered.map((a) => (
          <Card key={a.id}>
            <View style={styles.header}>
              <Ionicons
                name={a.severity === 'CRITICAL' ? 'warning' : 'alert-circle-outline'}
                size={19}
                color={a.severity === 'CRITICAL' ? Colors.danger : Colors.warning}
              />
              <View style={styles.badges}>
                <StatusBadge status={a.severity} />
                <StatusBadge status={a.status} />
              </View>
            </View>
            <Text style={styles.msg}>{a.title}</Text>
            <Text style={styles.meta}>{a.farmName} · {new Date(a.createdAt).toLocaleString('vi-VN')}</Text>

            {a.status !== 'RESOLVED' ? (
              <View style={styles.actions}>
                {a.status === 'OPEN' ? (
                  <TouchableOpacity style={styles.ackBtn} onPress={() => handleAction(a.id, 'ack')}>
                    <Text style={styles.ackText}>Xác nhận xử lý</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={styles.resolveBtn} onPress={() => handleAction(a.id, 'resolve')}>
                  <Text style={styles.resolveText}>Hoàn tất</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </Card>
        ))
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  filterScroll: { marginBottom: 12 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    marginRight: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterChipActive: { backgroundColor: Colors.navy900, borderColor: Colors.navy900 },
  filterText: { fontSize: 12.5, fontWeight: '700', color: Colors.textSecondary },
  filterTextActive: { color: Colors.white },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  badges: { flexDirection: 'row', gap: 6 },
  msg: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900, marginBottom: 4 },
  meta: { fontSize: 11.5, color: Colors.textMuted, marginBottom: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  ackBtn: { flex: 1, paddingVertical: 10, backgroundColor: Colors.cream100, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, alignItems: 'center' },
  ackText: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900 },
  resolveBtn: { flex: 1, paddingVertical: 10, backgroundColor: Colors.success, borderRadius: 10, alignItems: 'center' },
  resolveText: { fontSize: 12.5, fontWeight: '700', color: Colors.white },
})
