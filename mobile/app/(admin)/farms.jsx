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

const APPROVAL_FILTERS = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
]

export default function AdminFarmsPage() {
  const {
    farms,
    users,
    technicians,
    refetch,
    createFarm,
    updateFarm,
    deleteFarm,
    approveFarm,
    rejectFarm,
    assignTechnician,
    unassignTechnician,
  } = useAdminWorkspace()

  const [search, setSearch] = useState('')
  const [approvalFilter, setApprovalFilter] = useState('ALL')
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  // Create / Edit Farm modal
  const [farmModal, setFarmModal] = useState(null) // 'create' | 'edit' | null
  const [editingFarmId, setEditingFarmId] = useState(null)
  const [farmName, setFarmName] = useState('')
  const [farmAddress, setFarmAddress] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectReason, setRejectReason] = useState('')

  // Assign Technician modal
  const [assignTarget, setAssignTarget] = useState(null)
  const [selectedTechId, setSelectedTechId] = useState('')

  const owners = useMemo(
    () => users.filter((u) => u.role === 'FARM_OWNER' && u.status === 'ACTIVE'),
    [users],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return farms.filter((f) => {
      const matchApproval = approvalFilter === 'ALL' || f.approvalStatus === approvalFilter
      const matchSearch =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.code.toLowerCase().includes(q) ||
        f.address.toLowerCase().includes(q) ||
        (f.technicianName && f.technicianName.toLowerCase().includes(q))
      return matchApproval && matchSearch
    })
  }, [farms, search, approvalFilter])

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const openCreate = () => {
    setFarmModal('create')
    setEditingFarmId(null)
    setFarmName('')
    setFarmAddress('')
    setOwnerId(owners[0]?.id || '')
    setActionError('')
  }

  const openEdit = (f) => {
    setFarmModal('edit')
    setEditingFarmId(f.id)
    setFarmName(f.name)
    setFarmAddress(f.address === 'Chưa cập nhật địa chỉ' ? '' : f.address)
    setOwnerId(f.ownerId || '')
    setActionError('')
  }

  const handleSaveFarm = async () => {
    setActionError('')
    setNotice('')
    if (!farmName.trim()) {
      setActionError('Vui lòng nhập tên nhà yến.')
      return
    }
    setSubmitting(true)
    const res =
      farmModal === 'create'
        ? await createFarm({
            farm_name: farmName.trim(),
            address: farmAddress.trim() || null,
            owner_id: ownerId || null,
          })
        : await updateFarm(editingFarmId, {
            farm_name: farmName.trim(),
            address: farmAddress.trim() || null,
            owner_id: ownerId || null,
          })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(farmModal === 'create' ? `Đã tạo nhà yến "${farmName.trim()}".` : `Đã cập nhật "${farmName.trim()}".`)
    setFarmModal(null)
  }

  const handleApprove = async (f) => {
    setActionError('')
    setNotice('')
    const res = await approveFarm(f.id)
    if (!res.success) setActionError(res.error)
    else setNotice(`Đã phê duyệt nhà yến "${f.name}".`)
  }

  const handleReject = async () => {
    if (!rejectTarget) return
    if (!rejectReason.trim()) {
      setActionError('Vui lòng nhập lý do từ chối.')
      return
    }
    setSubmitting(true)
    const res = await rejectFarm(rejectTarget.id, rejectReason.trim())
    setSubmitting(false)
    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(`Đã từ chối nhà yến "${rejectTarget.name}".`)
    setRejectTarget(null)
    setRejectReason('')
  }

  const handleAssignTech = async () => {
    if (!assignTarget || !selectedTechId) return
    setSubmitting(true)
    const res = await assignTechnician(selectedTechId, assignTarget.id)
    setSubmitting(false)
    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(`Đã phân công kỹ thuật viên cho "${assignTarget.name}".`)
    setAssignTarget(null)
  }

  const handleUnassignTech = async (farm) => {
    if (!farm.technicianId) return
    const res = await unassignTechnician(farm.technicianId, farm.id)
    if (!res.success) setActionError(res.error)
    else setNotice(`Đã gỡ phân công kỹ thuật viên tại "${farm.name}".`)
  }

  const confirmDelete = (farm) => {
    Alert.alert('Xác nhận xóa', `Xóa nhà yến "${farm.name}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteFarm(farm.id)
          if (!res.success) setActionError(res.error)
        },
      },
    ])
  }

  const ownerOptions = [{ value: '', label: 'Mặc định (Admin)' }, ...owners.map((o) => ({ value: o.id, label: o.name }))]
  const techOptions = technicians.map((t) => ({ value: t.id, label: t.name }))

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>FARM GOVERNANCE</Text>
          <Text style={styles.title}>Quản lý nhà yến ({farms.length})</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openCreate}>
          <Ionicons name="add" size={18} color={Colors.white} />
          <Text style={styles.addBtnText}>Tạo mới</Text>
        </TouchableOpacity>
      </View>

      {notice ? <ServiceBanner variant="success" title="Thành công" message={notice} /> : null}
      {actionError ? <ServiceBanner variant="error" title="Thao tác thất bại" message={actionError} /> : null}

      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={17} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Tìm theo tên, mã FARM, địa chỉ, KTV..."
          placeholderTextColor={Colors.textSubtle}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
        {APPROVAL_FILTERS.map((f) => (
          <TouchableOpacity
            key={f.value}
            style={[styles.filterChip, approvalFilter === f.value && styles.filterChipActive]}
            onPress={() => setApprovalFilter(f.value)}
          >
            <Text style={[styles.filterText, approvalFilter === f.value && styles.filterTextActive]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {filtered.length === 0 ? (
        <EmptyState icon="business-outline" title="Không có nhà yến phù hợp" />
      ) : (
        filtered.map((farm) => (
          <Card key={farm.id}>
            <View style={styles.farmHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.farmName}>{farm.name}</Text>
                <Text style={styles.farmSub}>{farm.code} · {farm.address}</Text>
                <Text style={styles.farmMeta}>
                  {farm.zoneCount} khu · {farm.deviceCount} thiết bị
                  {farm.ownerName ? ` · Chủ: ${farm.ownerName}` : ''}
                </Text>
                <Text style={styles.farmTech}>
                  KTV phụ trách: {farm.technicianName || 'Chưa phân công'}
                </Text>
              </View>
              <StatusBadge status={farm.approvalStatus} />
            </View>

            {farm.approvalStatus === 'PENDING' ? (
              <View style={styles.approveRow}>
                <TouchableOpacity style={styles.approveBtn} onPress={() => handleApprove(farm)}>
                  <Ionicons name="checkmark" size={15} color={Colors.white} />
                  <Text style={styles.approveText}>Phê duyệt</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.rejectBtn}
                  onPress={() => {
                    setRejectReason('')
                    setRejectTarget(farm)
                  }}
                >
                  <Ionicons name="close" size={15} color={Colors.dangerStrong} />
                  <Text style={styles.rejectText}>Từ chối</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.actionsRow}>
              {farm.approvalStatus === 'APPROVED' ? (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => {
                    setSelectedTechId(farm.technicianId || technicians[0]?.id || '')
                    setAssignTarget(farm)
                  }}
                >
                  <Ionicons name="person-outline" size={14} color={Colors.navy900} />
                  <Text style={styles.actionText}>Gán KTV</Text>
                </TouchableOpacity>
              ) : null}
              {farm.technicianId ? (
                <TouchableOpacity style={styles.actionBtn} onPress={() => handleUnassignTech(farm)}>
                  <Text style={styles.actionText}>Gỡ KTV</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.actionBtn} onPress={() => openEdit(farm)}>
                <Ionicons name="create-outline" size={14} color={Colors.navy900} />
                <Text style={styles.actionText}>Sửa</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, styles.delBtn]} onPress={() => confirmDelete(farm)}>
                <Ionicons name="trash-outline" size={14} color={Colors.dangerStrong} />
              </TouchableOpacity>
            </View>
          </Card>
        ))
      )}

      {/* Create / Edit Farm Modal */}
      <ModalSheet
        visible={Boolean(farmModal)}
        title={farmModal === 'create' ? 'Tạo nhà yến mới' : 'Cập nhật nhà yến'}
        onClose={() => setFarmModal(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setFarmModal(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSaveFarm} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Lưu'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        <FormField label="Tên nhà yến" required value={farmName} onChangeText={setFarmName} placeholder="VD: Nhà yến Demo 03" />
        <FormField label="Địa chỉ" value={farmAddress} onChangeText={setFarmAddress} placeholder="Địa chỉ nhà yến" />
        <OptionChips label="Chủ sở hữu (Farm Owner)" options={ownerOptions} value={ownerId} onChange={setOwnerId} />
      </ModalSheet>

      {/* Reject Modal */}
      <ModalSheet
        visible={Boolean(rejectTarget)}
        title={`Từ chối "${rejectTarget?.name || ''}"`}
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setRejectTarget(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalRejectSave} onPress={handleReject} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang gửi...' : 'Xác nhận từ chối'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        <FormField label="Lý do từ chối" required value={rejectReason} onChangeText={setRejectReason} placeholder="Nhập lý do chi tiết..." multiline />
      </ModalSheet>

      {/* Assign Technician Modal */}
      <ModalSheet
        visible={Boolean(assignTarget)}
        title="Phân công Kỹ thuật viên"
        subtitle={assignTarget?.name}
        onClose={() => setAssignTarget(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setAssignTarget(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleAssignTech} disabled={submitting || !selectedTechId}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang gán...' : 'Phân công'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        {techOptions.length === 0 ? (
          <Text style={{ color: Colors.textSecondary }}>Chưa có tài khoản Technician đang hoạt động.</Text>
        ) : (
          <OptionChips label="Chọn Kỹ thuật viên" options={techOptions} value={selectedTechId} onChange={setSelectedTechId} />
        )}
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
  filterScroll: { marginBottom: 12 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.surface, marginRight: 8, borderWidth: 1, borderColor: Colors.border },
  filterChipActive: { backgroundColor: Colors.navy900, borderColor: Colors.navy900 },
  filterText: { fontSize: 12.5, fontWeight: '700', color: Colors.textSecondary },
  filterTextActive: { color: Colors.white },
  farmHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  farmName: { fontSize: 14.5, fontWeight: '800', color: Colors.navy900 },
  farmSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  farmMeta: { fontSize: 11.5, color: Colors.textMuted, marginTop: 3 },
  farmTech: { fontSize: 12, fontWeight: '700', color: Colors.gold700, marginTop: 4 },
  approveRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  approveBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 10, backgroundColor: Colors.success },
  approveText: { fontSize: 12.5, fontWeight: '700', color: Colors.white },
  rejectBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 10, backgroundColor: Colors.dangerSoft, borderWidth: 1, borderColor: '#f3c6c2' },
  rejectText: { fontSize: 12.5, fontWeight: '700', color: Colors.dangerStrong },
  actionsRow: { flexDirection: 'row', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.border },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, borderRadius: 10, backgroundColor: Colors.cream100, borderWidth: 1, borderColor: Colors.border },
  delBtn: { flex: 0, paddingHorizontal: 12, backgroundColor: Colors.dangerSoft, borderColor: '#f3c6c2' },
  actionText: { fontSize: 12, fontWeight: '700', color: Colors.navy900 },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalRejectSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.danger, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
})
