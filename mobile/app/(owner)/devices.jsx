import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import { devicesApi, normalizeDevice, unwrapList } from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField, OptionChips } from '../../src/components/ui/FormField'
import { Colors } from '../../src/constants/Colors'

const DEVICE_TYPES = [
  { value: 'ENVIRONMENT_MONITOR', label: 'Cảm biến môi trường' },
  { value: 'CONTROLLER', label: 'Bộ điều khiển ESP32' },
  { value: 'CAMERA', label: 'AI Camera' },
  { value: 'ACTUATOR', label: 'Thiết bị chấp hành' },
  { value: 'AUDIO_MONITOR', label: 'Giám sát âm thanh' },
]

export default function OwnerDevicesPage() {
  const { farms, selectedFarm, selectedFarmId, setSelectedFarmId, zones } = useOwnerFarms()

  const [devices, setDevices] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [detailDevice, setDetailDevice] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingDevice, setEditingDevice] = useState(null)
  const [nodeId, setNodeId] = useState('')
  const [name, setName] = useState('')
  const [deviceType, setDeviceType] = useState('ENVIRONMENT_MONITOR')
  const [zoneId, setZoneId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const fetchDevices = useCallback(async () => {
    if (!selectedFarmId) {
      setDevices([])
      return
    }
    try {
      setError('')
      const resp = await devicesApi.list({ farm_id: selectedFarmId })
      setDevices(unwrapList(resp).map((d) => normalizeDevice(d)).filter(Boolean))
    } catch (err) {
      setError(err?.message || 'Không thể tải danh sách thiết bị.')
    }
  }, [selectedFarmId])

  useEffect(() => {
    fetchDevices()
  }, [fetchDevices])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchDevices()
    setRefreshing(false)
  }

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase()
    return devices.filter((d) => {
      const matchStatus = statusFilter === 'ALL' || d.status === statusFilter
      const matchSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.nodeId.toLowerCase().includes(q) ||
        d.zoneName.toLowerCase().includes(q)
      return matchStatus && matchSearch
    })
  }, [devices, search, statusFilter])

  const openCreate = () => {
    setEditingDevice(null)
    setNodeId('')
    setName('')
    setDeviceType('ENVIRONMENT_MONITOR')
    setZoneId('')
    setNotice('')
    setError('')
    setModalOpen(true)
  }

  const openEdit = (dev) => {
    setEditingDevice(dev)
    setNodeId(dev.nodeId)
    setName(dev.name)
    setDeviceType(dev.rawType || dev.type)
    setZoneId(dev.zoneId || '')
    setNotice('')
    setError('')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!selectedFarmId) return
    if (!name.trim() || (!editingDevice && !nodeId.trim())) {
      setError('Vui lòng nhập đầy đủ Node ID và tên thiết bị.')
      return
    }
    setSubmitting(true)
    try {
      if (editingDevice) {
        await devicesApi.updateDevice(editingDevice.id, {
          name: name.trim(),
          device_type: deviceType,
          zone_id: zoneId || null,
        })
        setNotice(`Đã cập nhật thiết bị "${name.trim()}".`)
      } else {
        await devicesApi.createDevice({
          node_id: nodeId.trim(),
          name: name.trim(),
          device_type: deviceType,
          farm_id: selectedFarmId,
          zone_id: zoneId || null,
        })
        setNotice(`Đã đăng ký thiết bị "${name.trim()}".`)
      }
      setModalOpen(false)
      await fetchDevices()
    } catch (err) {
      setError(err?.message || 'Không thể lưu thiết bị.')
    } finally {
      setSubmitting(false)
    }
  }

  const confirmDelete = (dev) => {
    Alert.alert('Xác nhận xóa', `Xóa thiết bị "${dev.name}" (${dev.nodeId})?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          try {
            await devicesApi.deleteDevice(dev.id)
            setDetailDevice(null)
            await fetchDevices()
          } catch (err) {
            setError(err?.message || 'Không thể xóa thiết bị.')
          }
        },
      },
    ])
  }

  const isApproved = !selectedFarm || selectedFarm.approvalStatus === 'APPROVED'
  const zoneOptions = [{ value: '', label: 'Chưa gán khu vực' }, ...zones.map((z) => ({ value: z.id, label: z.name }))]

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>DEVICE REGISTRY</Text>
          <Text style={styles.title}>Thiết bị nhà yến</Text>
        </View>
        {isApproved && selectedFarmId ? (
          <TouchableOpacity style={styles.addBtn} onPress={openCreate}>
            <Ionicons name="add" size={18} color={Colors.white} />
            <Text style={styles.addBtnText}>Đăng ký</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {!isApproved ? (
        <ServiceBanner
          variant="warning"
          title="Nhà yến chưa duyệt"
          message="Cần Admin duyệt nhà yến trước khi đăng ký thiết bị mới."
        />
      ) : null}
      {notice ? <ServiceBanner variant="success" title="Thành công" message={notice} /> : null}
      {error ? <ServiceBanner variant="error" title="Lỗi thiết bị" message={error} onRetry={fetchDevices} /> : null}

      {/* Search & Status Tabs */}
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={17} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Tìm theo tên, Node ID, khu vực..."
          placeholderTextColor={Colors.textSubtle}
        />
      </View>

      <View style={styles.tabs}>
        {[
          { val: 'ALL', label: `Tất cả (${devices.length})` },
          { val: 'ONLINE', label: `Online (${devices.filter((d) => d.status === 'ONLINE').length})` },
          { val: 'OFFLINE', label: `Offline (${devices.filter((d) => d.status !== 'ONLINE').length})` },
        ].map((t) => (
          <TouchableOpacity
            key={t.val}
            style={[styles.tab, statusFilter === t.val && styles.tabActive]}
            onPress={() => setStatusFilter(t.val)}
          >
            <Text style={[styles.tabText, statusFilter === t.val && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {filteredDevices.length === 0 ? (
        <EmptyState icon="hardware-chip-outline" title="Không có thiết bị phù hợp" />
      ) : (
        filteredDevices.map((d) => (
          <TouchableOpacity key={d.id} onPress={() => setDetailDevice(d)}>
            <Card style={styles.deviceCard}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons
                    name={d.type === 'CAMERA' ? 'videocam-outline' : d.type === 'CONTROLLER' ? 'options-outline' : 'hardware-chip-outline'}
                    size={20}
                    color={Colors.navy900}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{d.name}</Text>
                  <Text style={styles.meta}>{d.nodeId} · {d.typeLabel}</Text>
                  <Text style={styles.zone}>Khu vực: {d.zoneName}</Text>
                </View>
                <StatusBadge status={d.status} />
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {/* Detail Modal */}
      <ModalSheet
        visible={Boolean(detailDevice)}
        title={detailDevice?.name || 'Chi tiết thiết bị'}
        subtitle={detailDevice?.nodeId}
        onClose={() => setDetailDevice(null)}
        footer={
          detailDevice ? (
            <>
              <TouchableOpacity style={styles.deleteBtn} onPress={() => confirmDelete(detailDevice)}>
                <Text style={styles.deleteBtnText}>Xóa</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSave}
                onPress={() => {
                  const target = detailDevice
                  setDetailDevice(null)
                  openEdit(target)
                }}
              >
                <Text style={styles.modalSaveText}>Chỉnh sửa</Text>
              </TouchableOpacity>
            </>
          ) : null
        }
      >
        {detailDevice ? (
          <View style={styles.detailList}>
            <View style={styles.detailRow}><Text style={styles.detailKey}>Trạng thái</Text><StatusBadge status={detailDevice.status} /></View>
            <View style={styles.detailRow}><Text style={styles.detailKey}>Loại thiết bị</Text><Text style={styles.detailVal}>{detailDevice.typeLabel}</Text></View>
            <View style={styles.detailRow}><Text style={styles.detailKey}>Khu vực</Text><Text style={styles.detailVal}>{detailDevice.zoneName}</Text></View>
            <View style={styles.detailRow}><Text style={styles.detailKey}>Firmware</Text><Text style={styles.detailVal}>{detailDevice.firmwareVersion}</Text></View>
            <View style={styles.detailRow}><Text style={styles.detailKey}>IP Address</Text><Text style={styles.detailVal}>{detailDevice.ipAddress}</Text></View>
          </View>
        ) : null}
      </ModalSheet>

      {/* Create / Edit Modal */}
      <ModalSheet
        visible={modalOpen}
        title={editingDevice ? 'Cập nhật thiết bị' : 'Đăng ký thiết bị mới'}
        subtitle={selectedFarm?.name}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setModalOpen(false)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSave} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Lưu'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        {!editingDevice ? (
          <FormField label="Hardware Node ID" required value={nodeId} onChangeText={setNodeId} placeholder="VD: SWC-NODE-003" autoCapitalize="characters" />
        ) : null}
        <FormField label="Tên thiết bị" required value={name} onChangeText={setName} placeholder="VD: Cảm biến Tầng 1" />
        <OptionChips label="Loại thiết bị" options={DEVICE_TYPES} value={deviceType} onChange={setDeviceType} />
        <OptionChips label="Phân bổ khu vực" options={zoneOptions} value={zoneId} onChange={setZoneId} />
      </ModalSheet>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.navy900,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  addBtnText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 13.5, color: Colors.navy900 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: Colors.cream200,
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
  },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: Colors.white },
  tabText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  tabTextActive: { color: Colors.navy900, fontWeight: '800' },
  deviceCard: { marginBottom: 10, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  name: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  meta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  zone: { fontSize: 11.5, color: Colors.gold700, fontWeight: '600', marginTop: 2 },
  detailList: { gap: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: Colors.border },
  detailKey: { fontSize: 13, color: Colors.textSecondary },
  detailVal: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  deleteBtn: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.dangerSoft, alignItems: 'center', borderWidth: 1, borderColor: '#f3c6c2' },
  deleteBtnText: { fontSize: 13, fontWeight: '700', color: Colors.dangerStrong },
})
