import React, { useMemo, useState } from 'react'
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAdminWorkspace } from '../../src/hooks/useAdminWorkspace'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField, OptionChips } from '../../src/components/ui/FormField'
import { Colors } from '../../src/constants/Colors'

const DEVICE_TYPES = [
  { value: 'ENVIRONMENT_MONITOR', label: 'Cảm biến môi trường' },
  { value: 'CONTROLLER', label: 'ESP32 Controller' },
  { value: 'CAMERA', label: 'AI Camera' },
  { value: 'ACTUATOR', label: 'Thiết bị chấp hành' },
  { value: 'AUDIO_MONITOR', label: 'Giám sát âm thanh' },
]

export default function AdminDevicesPage() {
  const { farms, devices, refetch, createDevice, updateDevice, deleteDevice } = useAdminWorkspace()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const [detail, setDetail] = useState(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [nodeId, setNodeId] = useState('')
  const [name, setName] = useState('')
  const [deviceType, setDeviceType] = useState('ENVIRONMENT_MONITOR')
  const [farmId, setFarmId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return devices.filter((d) => {
      const matchStatus =
        statusFilter === 'ALL' || (statusFilter === 'ONLINE' ? d.status === 'ONLINE' : d.status !== 'ONLINE')
      const matchSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.nodeId.toLowerCase().includes(q) ||
        d.farmName.toLowerCase().includes(q)
      return matchStatus && matchSearch
    })
  }, [devices, search, statusFilter])

  const openCreate = () => {
    setEditing(null)
    setNodeId('')
    setName('')
    setDeviceType('ENVIRONMENT_MONITOR')
    setFarmId(farms[0]?.id || '')
    setActionError('')
    setModalOpen(true)
  }

  const openEdit = (d) => {
    setEditing(d)
    setNodeId(d.nodeId)
    setName(d.name)
    setDeviceType(d.rawType || d.type)
    setFarmId(d.farmId)
    setActionError('')
    setModalOpen(true)
  }

  const handleSave = async () => {
    setActionError('')
    setNotice('')
    if (!name.trim() || (!editing && (!nodeId.trim() || !farmId))) {
      setActionError('Vui lòng nhập Node ID, tên thiết bị và chọn nhà yến.')
      return
    }
    setSubmitting(true)
    const res = editing
      ? await updateDevice(editing.id, { name: name.trim(), device_type: deviceType })
      : await createDevice({ node_id: nodeId.trim(), name: name.trim(), device_type: deviceType, farm_id: farmId })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(editing ? `Đã cập nhật "${name.trim()}".` : `Đã đăng ký thiết bị "${name.trim()}".`)
    setModalOpen(false)
  }

  const confirmDelete = (d) => {
    Alert.alert('Xác nhận xóa', `Xóa thiết bị "${d.name}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteDevice(d.id)
          if (!res.success) setActionError(res.error)
          else setDetail(null)
        },
      },
    ])
  }

  const farmOptions = farms.map((f) => ({ value: f.id, label: `${f.name} (${f.code})` }))

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>DEVICE REGISTRY</Text>
          <Text style={styles.title}>Thiết bị toàn hệ thống ({devices.length})</Text>
        </View>
        {farms.length > 0 ? (
          <TouchableOpacity style={styles.addBtn} onPress={openCreate}>
            <Ionicons name="add" size={18} color={Colors.white} />
            <Text style={styles.addBtnText}>Thêm</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {notice ? <ServiceBanner variant="success" title="Thành công" message={notice} /> : null}
      {actionError ? <ServiceBanner variant="error" title="Thao tác thất bại" message={actionError} /> : null}

      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={17} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Tìm theo tên, Node ID, nhà yến..."
          placeholderTextColor={Colors.textSubtle}
        />
      </View>

      <View style={styles.tabs}>
        {[
          ['ALL', `Tất cả (${devices.length})`],
          ['ONLINE', `Online (${devices.filter((d) => d.status === 'ONLINE').length})`],
          ['OFFLINE', `Offline (${devices.filter((d) => d.status !== 'ONLINE').length})`],
        ].map(([v, label]) => (
          <TouchableOpacity key={v} style={[styles.tab, statusFilter === v && styles.tabActive]} onPress={() => setStatusFilter(v)}>
            <Text style={[styles.tabText, statusFilter === v && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {filtered.length === 0 ? (
        <EmptyState icon="hardware-chip-outline" title="Không có thiết bị phù hợp" />
      ) : (
        filtered.map((d) => (
          <TouchableOpacity key={d.id} onPress={() => setDetail(d)}>
            <Card style={styles.card}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons name="hardware-chip-outline" size={20} color={Colors.navy900} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{d.name}</Text>
                  <Text style={styles.meta}>{d.nodeId} · {d.typeLabel}</Text>
                  <Text style={styles.farmTag}>{d.farmName} · {d.zoneName}</Text>
                </View>
                <StatusBadge status={d.status} />
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {/* Detail Modal */}
      <ModalSheet
        visible={Boolean(detail)}
        title={detail?.name || 'Chi tiết thiết bị'}
        subtitle={detail?.nodeId}
        onClose={() => setDetail(null)}
        footer={
          detail ? (
            <>
              <TouchableOpacity style={styles.delBtn} onPress={() => confirmDelete(detail)}>
                <Text style={styles.delBtnText}>Xóa</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSave}
                onPress={() => {
                  const target = detail
                  setDetail(null)
                  openEdit(target)
                }}
              >
                <Text style={styles.modalSaveText}>Chỉnh sửa</Text>
              </TouchableOpacity>
            </>
          ) : null
        }
      >
        {detail ? (
          <View style={styles.detailList}>
            <View style={styles.detailRow}><Text style={styles.dk}>Trạng thái</Text><StatusBadge status={detail.status} /></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Nhà yến</Text><Text style={styles.dv}>{detail.farmName}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Khu vực</Text><Text style={styles.dv}>{detail.zoneName}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Loại</Text><Text style={styles.dv}>{detail.typeLabel}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Firmware</Text><Text style={styles.dv}>{detail.firmwareVersion}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>IP</Text><Text style={styles.dv}>{detail.ipAddress}</Text></View>
          </View>
        ) : null}
      </ModalSheet>

      {/* Create / Edit Modal */}
      <ModalSheet
        visible={modalOpen}
        title={editing ? 'Cập nhật thiết bị' : 'Đăng ký thiết bị'}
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
        {!editing ? (
          <>
            <OptionChips label="Nhà yến" options={farmOptions} value={farmId} onChange={setFarmId} />
            <FormField label="Hardware Node ID" required value={nodeId} onChangeText={setNodeId} placeholder="VD: SWC-NODE-010" autoCapitalize="characters" />
          </>
        ) : null}
        <FormField label="Tên thiết bị" required value={name} onChangeText={setName} placeholder="Tên thiết bị" />
        <OptionChips label="Loại thiết bị" options={DEVICE_TYPES} value={deviceType} onChange={setDeviceType} />
      </ModalSheet>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 19, fontWeight: '800', color: Colors.navy900 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.navy900, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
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
  tabs: { flexDirection: 'row', backgroundColor: Colors.cream200, borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: Colors.white },
  tabText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  tabTextActive: { color: Colors.navy900, fontWeight: '800' },
  card: { marginBottom: 10, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, backgroundColor: Colors.cream100, borderWidth: 1, borderColor: Colors.border, justifyContent: 'center', alignItems: 'center' },
  name: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  meta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  farmTag: { fontSize: 11.5, color: Colors.gold700, fontWeight: '600', marginTop: 2 },
  detailList: { gap: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: Colors.border },
  dk: { fontSize: 13, color: Colors.textSecondary },
  dv: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  delBtn: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.dangerSoft, alignItems: 'center', borderWidth: 1, borderColor: '#f3c6c2' },
  delBtnText: { fontSize: 13, fontWeight: '700', color: Colors.dangerStrong },
})
