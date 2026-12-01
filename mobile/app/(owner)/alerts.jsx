import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import { alertsApi, isServiceUnavailableError, normalizeAlert, unwrapList } from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField } from '../../src/components/ui/FormField'
import { Colors } from '../../src/constants/Colors'

const STATUS_FILTERS = [
  { label: 'Tất cả', value: 'ALL' },
  { label: 'Đang mở', value: 'OPEN' },
  { label: 'Đã nhận', value: 'ACKNOWLEDGED' },
  { label: 'Đã xử lý', value: 'RESOLVED' },
]

export default function OwnerAlertsPage() {
  const { farms, selectedFarmId, setSelectedFarmId } = useOwnerFarms()
  const [alerts, setAlerts] = useState([])
  const [filter, setFilter] = useState('ALL')
  const [serviceNote, setServiceNote] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const [resolveModal, setResolveModal] = useState(null) // { id, action: 'ack' | 'resolve' }
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const fetchAlerts = useCallback(async () => {
    if (!selectedFarmId) {
      setAlerts([])
      return
    }
    try {
      setServiceNote('')
      const resp = await alertsApi.list({ farmId: selectedFarmId })
      setAlerts(unwrapList(resp).map(normalizeAlert).filter(Boolean))
    } catch (err) {
      setAlerts([])
      if (isServiceUnavailableError(err)) {
        setServiceNote('Notification Service chưa khả dụng (503).')
      } else if (err?.status !== 403 && err?.status !== 404) {
        setServiceNote(err?.message || 'Không thể tải danh sách cảnh báo.')
      }
    }
  }, [selectedFarmId])

  useEffect(() => {
    fetchAlerts()
  }, [fetchAlerts])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchAlerts()
    setRefreshing(false)
  }

  const filtered = useMemo(() => {
    if (filter === 'ALL') return alerts
    return alerts.filter((a) => a.status === filter)
  }, [alerts, filter])

  const handleConfirmAction = async () => {
    if (!resolveModal) return
    setSubmitting(true)
    try {
      if (resolveModal.action === 'ack') {
        await alertsApi.acknowledge(resolveModal.id, { note: note.trim() || undefined })
      } else {
        await alertsApi.resolve(resolveModal.id, { note: note.trim() || undefined })
      }
      setResolveModal(null)
      setNote('')
      await fetchAlerts()
    } catch (err) {
      setServiceNote(err?.message || 'Không thể cập nhật trạng thái cảnh báo.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>ALERTS & INCIDENTS</Text>
      <Text style={styles.title}>Cảnh báo nhà yến</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {serviceNote ? <ServiceBanner variant="warning" title="Trạng thái cảnh báo" message={serviceNote} onRetry={fetchAlerts} /> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
        {STATUS_FILTERS.map((f) => (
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
        <EmptyState
          icon="checkmark-circle-outline"
          title="Không có cảnh báo"
          message="Hệ thống đang ổn định hoặc chưa phát sinh cảnh báo cho bộ lọc này."
        />
      ) : (
        filtered.map((alert) => (
          <Card key={alert.id}>
            <View style={styles.alertHeader}>
              <Ionicons
                name={alert.severity === 'CRITICAL' ? 'warning' : 'alert-circle-outline'}
                size={20}
                color={alert.severity === 'CRITICAL' ? Colors.danger : alert.severity === 'WARNING' ? Colors.warning : Colors.info}
              />
              <View style={styles.badges}>
                <StatusBadge status={alert.severity} />
                <StatusBadge status={alert.status} />
              </View>
            </View>

            <Text style={styles.alertTitle}>{alert.title}</Text>
            {alert.message !== alert.title ? <Text style={styles.alertDesc}>{alert.message}</Text> : null}
            <Text style={styles.alertMeta}>
              {alert.farmName} · {new Date(alert.createdAt).toLocaleString('vi-VN')}
            </Text>

            {alert.status !== 'RESOLVED' ? (
              <View style={styles.actions}>
                {alert.status === 'OPEN' ? (
                  <TouchableOpacity
                    style={styles.ackBtn}
                    onPress={() => {
                      setNote('')
                      setResolveModal({ id: alert.id, action: 'ack' })
                    }}
                  >
                    <Text style={styles.ackBtnText}>Xác nhận</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.resolveBtn}
                  onPress={() => {
                    setNote('')
                    setResolveModal({ id: alert.id, action: 'resolve' })
                  }}
                >
                  <Text style={styles.resolveBtnText}>Đánh dấu đã xử lý</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </Card>
        ))
      )}

      <ModalSheet
        visible={Boolean(resolveModal)}
        title={resolveModal?.action === 'ack' ? 'Xác nhận cảnh báo' : 'Đóng cảnh báo'}
        subtitle="Có thể đính kèm ghi chú xử lý cho lịch sử"
        onClose={() => setResolveModal(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setResolveModal(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleConfirmAction} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang gửi...' : 'Xác nhận'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        <FormField
          label="Ghi chú (tùy chọn)"
          value={note}
          onChangeText={setNote}
          placeholder="VD: Đã bật quạt thông gió kiểm tra..."
          multiline
        />
      </ModalSheet>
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
  alertHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  badges: { flexDirection: 'row', gap: 6 },
  alertTitle: { fontSize: 14, fontWeight: '800', color: Colors.navy900, marginBottom: 3 },
  alertDesc: { fontSize: 12.5, color: Colors.textSecondary, marginBottom: 6, lineHeight: 18 },
  alertMeta: { fontSize: 11.5, color: Colors.textMuted, marginBottom: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  ackBtn: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: Colors.cream100,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  ackBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900 },
  resolveBtn: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: Colors.success,
    borderRadius: 10,
    alignItems: 'center',
  },
  resolveBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.white },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
})
