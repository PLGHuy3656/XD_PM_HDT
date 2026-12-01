import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField, OptionChips } from '../../src/components/ui/FormField'
import { Colors } from '../../src/constants/Colors'

const DEVICE_TYPE_OPTIONS = [
  { value: 'ENVIRONMENT_MONITOR', label: 'Cảm biến môi trường' },
  { value: 'CONTROLLER', label: 'ESP32 Controller' },
  { value: 'CAMERA', label: 'AI Camera' },
  { value: 'ACTUATOR', label: 'Thiết bị chấp hành' },
  { value: 'AUDIO_MONITOR', label: 'Giám sát âm thanh' },
]

export default function TechInstallationPage() {
  const {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    devices,
    refetch,
    createDevice,
    updateDeviceZone,
  } = useTechnicianFarms()

  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  // Register device modal
  const [registerOpen, setRegisterOpen] = useState(false)
  const [nodeId, setNodeId] = useState('')
  const [name, setName] = useState('')
  const [deviceType, setDeviceType] = useState('ENVIRONMENT_MONITOR')
  const [regZoneId, setRegZoneId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Zone assignment modal
  const [assignDevice, setAssignDevice] = useState(null)
  const [nextZoneId, setNextZoneId] = useState('')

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
  const zoneOptions = [{ value: '', label: 'Chưa phân bổ Zone' }, ...zones.map((z) => ({ value: z.id, label: `${z.code} · ${z.name}` }))]

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const handleRegister = async () => {
    if (!selectedFarmId) return
    setActionError('')
    setNotice('')
    if (!nodeId.trim() || !name.trim()) {
      setActionError('Vui lòng nhập Hardware Node ID và tên thiết bị.')
      return
    }
    setSubmitting(true)
    const res = await createDevice({
      node_id: nodeId.trim(),
      name: name.trim(),
      device_type: deviceType,
      farm_id: selectedFarmId,
      zone_id: regZoneId || null,
    })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(`Đã đăng ký thiết bị "${name.trim()}" (${nodeId.trim()}) thành công.`)
    setRegisterOpen(false)
    setNodeId('')
    setName('')
    setRegZoneId('')
  }

  const handleAssignZone = async () => {
    if (!assignDevice) return
    setActionError('')
    setNotice('')
    setSubmitting(true)
    const res = await updateDeviceZone(assignDevice.id, nextZoneId || null)
    setSubmitting(false)
    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(`Đã cập nhật khu vực cho thiết bị "${assignDevice.name}".`)
    setAssignDevice(null)
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>TECHNICIAN INSTALLATION</Text>
          <Text style={styles.title}>Lắp đặt & Gán khu vực</Text>
        </View>
        {selectedFarmId ? (
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => {
              setActionError('')
              setRegisterOpen(true)
            }}
          >
            <Ionicons name="add" size={18} color={Colors.white} />
            <Text style={styles.addBtnText}>Đăng ký</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {notice ? <ServiceBanner variant="success" title="Hoàn tất" message={notice} /> : null}
      {actionError ? <ServiceBanner variant="error" title="Thao tác thất bại" message={actionError} /> : null}

      <Card soft style={styles.summaryCard}>
        <Text style={styles.summaryText}>
          Tổng thiết bị: <Text style={styles.bold}>{devices.length}</Text> · Chưa phân bổ Zone:{' '}
          <Text style={[styles.bold, { color: unassignedCount > 0 ? Colors.warningStrong : Colors.successStrong }]}>
            {unassignedCount}
          </Text>
        </Text>
      </Card>

      {sortedDevices.length === 0 ? (
        <EmptyState
          icon="construct-outline"
          title="Chưa có thiết bị nào"
          message="Nhấn Đăng ký để thêm Node phần cứng mới vào nhà yến."
        />
      ) : (
        sortedDevices.map((d) => (
          <Card key={d.id} style={!d.isZoneAssigned ? styles.unassignedCard : null}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.devName}>{d.name}</Text>
                <Text style={styles.devMeta}>{d.nodeId} · {d.typeLabel}</Text>
              </View>
              <StatusBadge status={d.isZoneAssigned ? 'APPROVED' : 'PENDING'} label={d.isZoneAssigned ? d.zoneName : 'Chưa gán Zone'} />
            </View>
            <TouchableOpacity
              style={styles.assignBtn}
              onPress={() => {
                setAssignDevice(d)
                setNextZoneId(d.zoneId || '')
              }}
            >
              <Ionicons name="location-outline" size={15} color={Colors.navy900} />
              <Text style={styles.assignBtnText}>Gán / Đổi khu vực</Text>
            </TouchableOpacity>
          </Card>
        ))
      )}

      {/* Register Modal */}
      <ModalSheet
        visible={registerOpen}
        title="Đăng ký thiết bị mới"
        subtitle={selectedFarm?.name}
        onClose={() => setRegisterOpen(false)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setRegisterOpen(false)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleRegister} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Đăng ký'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        <FormField label="Hardware Node ID" required value={nodeId} onChangeText={setNodeId} placeholder="VD: SWC-NODE-005" autoCapitalize="characters" />
        <FormField label="Tên thiết bị" required value={name} onChangeText={setName} placeholder="VD: Cảm biến Tầng 2" />
        <OptionChips label="Loại thiết bị" options={DEVICE_TYPE_OPTIONS} value={deviceType} onChange={setDeviceType} />
        <OptionChips label="Khu vực lắp đặt" options={zoneOptions} value={regZoneId} onChange={setRegZoneId} />
      </ModalSheet>

      {/* Reassign Zone Modal */}
      <ModalSheet
        visible={Boolean(assignDevice)}
        title="Phân bổ khu vực thiết bị"
        subtitle={assignDevice ? `${assignDevice.name} (${assignDevice.nodeId})` : ''}
        onClose={() => setAssignDevice(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setAssignDevice(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleAssignZone} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Cập nhật Zone'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        <OptionChips label="Chọn khu vực" options={zoneOptions} value={nextZoneId} onChange={setNextZoneId} />
      </ModalSheet>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.navy900, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  addBtnText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  summaryCard: { padding: 12, marginBottom: 12 },
  summaryText: { fontSize: 12.5, color: Colors.textSecondary },
  bold: { fontWeight: '800', color: Colors.navy900 },
  unassignedCard: { borderColor: Colors.warning, borderWidth: 1.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  devName: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  devMeta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  assignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  assignBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.navy900 },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
})
