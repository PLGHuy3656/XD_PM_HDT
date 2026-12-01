import React, { useState } from 'react'
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField } from '../../src/components/ui/FormField'
import { LoadingScreen } from '../../src/components/ui/LoadingScreen'
import { Colors } from '../../src/constants/Colors'

export default function OwnerFarmsPage() {
  const {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    loading,
    error,
    refetch,
    createFarm,
    updateFarm,
    createZone,
    updateZone,
    deleteZone,
  } = useOwnerFarms()

  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  // Farm modal
  const [farmModalMode, setFarmModalMode] = useState(null) // 'create' | 'edit' | null
  const [farmName, setFarmName] = useState('')
  const [farmAddress, setFarmAddress] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Zone modal
  const [zoneModalOpen, setZoneModalOpen] = useState(false)
  const [editingZoneId, setEditingZoneId] = useState(null)
  const [zoneName, setZoneName] = useState('')

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const openCreateFarm = () => {
    setFarmName('')
    setFarmAddress('')
    setActionError('')
    setFarmModalMode('create')
  }

  const openEditFarm = (farm) => {
    setSelectedFarmId(farm.id)
    setFarmName(farm.name)
    setFarmAddress(farm.address === 'Chưa cập nhật địa chỉ' ? '' : farm.address)
    setActionError('')
    setFarmModalMode('edit')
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
      farmModalMode === 'create'
        ? await createFarm({
            farm_name: farmName.trim(),
            address: farmAddress.trim() || null,
          })
        : await updateFarm(selectedFarmId, {
            farm_name: farmName.trim(),
            address: farmAddress.trim() || null,
          })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    if (farmModalMode === 'create') {
      const code = res.data?.farm_code ? ` (${res.data.farm_code})` : ''
      const pending = res.data?.approval_status === 'PENDING' ? ' — Trạng thái: Chờ Admin phê duyệt' : ''
      setNotice(`Đã đăng ký nhà yến "${res.data?.farm_name || farmName.trim()}"${code}${pending}.`)
    } else {
      setNotice('Đã cập nhật thông tin nhà yến.')
    }
    setFarmModalMode(null)
  }

  const openCreateZone = () => {
    setEditingZoneId(null)
    setZoneName('')
    setActionError('')
    setZoneModalOpen(true)
  }

  const openEditZone = (zone) => {
    setEditingZoneId(zone.id)
    setZoneName(zone.name)
    setActionError('')
    setZoneModalOpen(true)
  }

  const handleSaveZone = async () => {
    if (!selectedFarm) return
    setActionError('')
    setNotice('')
    if (!zoneName.trim()) {
      setActionError('Vui lòng nhập tên khu vực.')
      return
    }
    setSubmitting(true)
    const res = editingZoneId
      ? await updateZone(editingZoneId, { name: zoneName.trim() })
      : await createZone(selectedFarm.id, { name: zoneName.trim() })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(editingZoneId ? 'Đã cập nhật khu vực.' : `Đã thêm khu vực "${zoneName.trim()}".`)
    setZoneModalOpen(false)
  }

  const confirmDeleteZone = (zone) => {
    Alert.alert('Xác nhận xóa', `Xóa khu vực "${zone.name}"?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteZone(zone.id)
          if (!res.success) setActionError(res.error)
        },
      },
    ])
  }

  if (loading && farms.length === 0) {
    return <LoadingScreen message="Đang tải danh sách nhà yến..." />
  }

  const isSelectedApproved = !selectedFarm || selectedFarm.approvalStatus === 'APPROVED'

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>FARM MANAGEMENT</Text>
          <Text style={styles.title}>Nhà yến & Khu vực</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openCreateFarm}>
          <Ionicons name="add" size={18} color={Colors.white} />
          <Text style={styles.addBtnText}>Đăng ký</Text>
        </TouchableOpacity>
      </View>

      {error ? <ServiceBanner variant="error" title="Lỗi tải dữ liệu" message={error} onRetry={onRefresh} /> : null}
      {notice ? <ServiceBanner variant="success" title="Thành công" message={notice} /> : null}
      {actionError ? <ServiceBanner variant="error" title="Thao tác thất bại" message={actionError} /> : null}

      {farms.length === 0 ? (
        <EmptyState
          icon="business-outline"
          title="Chưa có nhà yến nào"
          message="Nhấn Đăng ký để gửi yêu cầu tạo nhà yến mới."
          actionLabel="Đăng ký nhà yến"
          onAction={openCreateFarm}
        />
      ) : (
        farms.map((farm) => {
          const isSelected = farm.id === selectedFarmId
          return (
            <TouchableOpacity key={farm.id} onPress={() => setSelectedFarmId(farm.id)}>
              <Card style={isSelected ? styles.selectedCard : null}>
                <View style={styles.farmHeader}>
                  <View style={styles.farmIconBox}>
                    <Ionicons name="business" size={20} color={Colors.navy900} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.farmName}>{farm.name}</Text>
                    <Text style={styles.farmAddr}>{farm.code} · {farm.address}</Text>
                  </View>
                  <View style={styles.badgesCol}>
                    <StatusBadge status={farm.approvalStatus} />
                  </View>
                </View>

                {farm.approvalStatus === 'REJECTED' && farm.rejectionReason ? (
                  <Text style={styles.rejectText}>Lý do từ chối: {farm.rejectionReason}</Text>
                ) : null}

                <View style={styles.farmFooter}>
                  <Text style={styles.statText}>
                    {farm.zoneCount} khu vực · {farm.deviceCount} thiết bị
                    {farm.technicianName ? ` · KTV: ${farm.technicianName}` : ''}
                  </Text>
                  <TouchableOpacity style={styles.editChip} onPress={() => openEditFarm(farm)}>
                    <Ionicons name="create-outline" size={14} color={Colors.navy900} />
                    <Text style={styles.editChipText}>Sửa</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            </TouchableOpacity>
          )
        })
      )}

      {/* Selected Farm Zones */}
      {selectedFarm ? (
        <>
          <SectionHeader
            eyebrow={`ZONES · ${selectedFarm.code}`}
            title={`Khu vực của ${selectedFarm.name}`}
          >
            {isSelectedApproved ? (
              <TouchableOpacity style={styles.zoneAddBtn} onPress={openCreateZone}>
                <Ionicons name="add" size={15} color={Colors.white} />
                <Text style={styles.zoneAddText}>Thêm khu</Text>
              </TouchableOpacity>
            ) : null}
          </SectionHeader>

          {!isSelectedApproved ? (
            <ServiceBanner
              variant="warning"
              title="Nhà yến chưa được phê duyệt"
              message="Nhà yến cần đạt trạng thái Đã duyệt (APPROVED) từ Quản trị viên trước khi tạo Khu vực hoặc đăng ký Thiết bị."
            />
          ) : null}

          {zones.length === 0 ? (
            <EmptyState
              icon="layers-outline"
              title="Chưa có khu vực nào"
              message={isSelectedApproved ? 'Nhấn Thêm khu để phân chia tầng/phòng cho nhà yến.' : undefined}
            />
          ) : (
            zones.map((z) => (
              <Card key={z.id} style={styles.zoneCard}>
                <View style={styles.zoneRow}>
                  <View style={styles.zoneIcon}>
                    <Ionicons name="location-outline" size={16} color={Colors.gold700} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.zoneName}>{z.name}</Text>
                    <Text style={styles.zoneCode}>Mã: {z.code}</Text>
                  </View>
                  <TouchableOpacity style={styles.iconAction} onPress={() => openEditZone(z)}>
                    <Ionicons name="create-outline" size={18} color={Colors.navy900} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.iconAction} onPress={() => confirmDeleteZone(z)}>
                    <Ionicons name="trash-outline" size={18} color={Colors.danger} />
                  </TouchableOpacity>
                </View>
              </Card>
            ))
          )}
        </>
      ) : null}

      {/* Farm Create/Edit Modal */}
      <ModalSheet
        visible={Boolean(farmModalMode)}
        title={farmModalMode === 'create' ? 'Đăng ký nhà yến mới' : 'Cập nhật nhà yến'}
        subtitle="Mã nhà yến (FARM-XXXXXX) sẽ tự động sinh khi tạo mới"
        onClose={() => setFarmModalMode(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setFarmModalMode(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSaveFarm} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Lưu'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        {actionError ? <ServiceBanner variant="error" message={actionError} /> : null}
        <FormField label="Tên nhà yến" required value={farmName} onChangeText={setFarmName} placeholder="VD: Nhà yến Miền Tây 01" />
        <FormField label="Địa chỉ" value={farmAddress} onChangeText={setFarmAddress} placeholder="Số nhà, đường, tỉnh/thành" />
      </ModalSheet>

      {/* Zone Create/Edit Modal */}
      <ModalSheet
        visible={zoneModalOpen}
        title={editingZoneId ? 'Cập nhật khu vực' : 'Thêm khu vực mới'}
        subtitle={selectedFarm?.name}
        onClose={() => setZoneModalOpen(false)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setZoneModalOpen(false)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSaveZone} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Lưu khu vực'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        {actionError ? <ServiceBanner variant="error" message={actionError} /> : null}
        <FormField label="Tên khu vực" required value={zoneName} onChangeText={setZoneName} placeholder="VD: Tầng 1 - Phòng máy" />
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
  selectedCard: { borderWidth: 1.8, borderColor: Colors.navy900 },
  farmHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  farmIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  farmName: { fontSize: 14.5, fontWeight: '800', color: Colors.navy900 },
  farmAddr: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  badgesCol: { alignItems: 'flex-end' },
  rejectText: { fontSize: 12, color: Colors.dangerStrong, marginBottom: 8 },
  farmFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  statText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary, flex: 1 },
  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  editChipText: { fontSize: 11.5, fontWeight: '700', color: Colors.navy900 },
  zoneAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.navy900,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  zoneAddText: { fontSize: 12, fontWeight: '700', color: Colors.white },
  zoneCard: { padding: 12, marginBottom: 8 },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  zoneIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.gold50,
    borderWidth: 1,
    borderColor: Colors.borderGold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoneName: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  zoneCode: { fontSize: 11.5, color: Colors.textSecondary },
  iconAction: { padding: 6 },
  modalCancel: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.navy900,
    alignItems: 'center',
  },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
})
