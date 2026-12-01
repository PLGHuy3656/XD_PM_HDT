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
import { Colors, RoleLabels } from '../../src/constants/Colors'

const ROLE_FILTERS = [
  { value: 'ALL', label: 'Tất cả vai trò' },
  { value: 'FARM_OWNER', label: 'Chủ trại' },
  { value: 'TECHNICIAN', label: 'Kỹ thuật viên' },
  { value: 'ADMIN', label: 'Quản trị' },
]

const ROLE_OPTIONS = [
  { value: 'FARM_OWNER', label: 'Chủ trại' },
  { value: 'TECHNICIAN', label: 'Kỹ thuật viên' },
  { value: 'ADMIN', label: 'Quản trị' },
]

export default function AdminUsersPage() {
  const { users, refetch, createUser, updateUser, updateUserStatus, deleteUser } = useAdminWorkspace()

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL')
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')

  const [modalMode, setModalMode] = useState(null) // 'create' | 'edit' | null
  const [editingId, setEditingId] = useState(null)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('FARM_OWNER')
  const [submitting, setSubmitting] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users.filter((u) => {
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone && u.phone.toLowerCase().includes(q))
      return matchRole && matchSearch
    })
  }, [users, search, roleFilter])

  const openCreate = () => {
    setModalMode('create')
    setEditingId(null)
    setFullName('')
    setEmail('')
    setPhone('')
    setPassword('')
    setRole('FARM_OWNER')
    setActionError('')
  }

  const openEdit = (u) => {
    setModalMode('edit')
    setEditingId(u.id)
    setFullName(u.name)
    setEmail(u.email)
    setPhone(u.phone || '')
    setPassword('')
    setRole(u.role)
    setActionError('')
  }

  const handleSave = async () => {
    setActionError('')
    setNotice('')
    if (!fullName.trim() || (modalMode === 'create' && (!email.trim() || !password))) {
      setActionError('Vui lòng nhập đầy đủ họ tên, email và mật khẩu.')
      return
    }
    setSubmitting(true)
    const res =
      modalMode === 'create'
        ? await createUser({
            full_name: fullName.trim(),
            email: email.trim().toLowerCase(),
            phone: phone.trim() || null,
            password,
            role,
            status: 'ACTIVE',
          })
        : await updateUser(editingId, {
            full_name: fullName.trim(),
            phone: phone.trim() || null,
            role,
          })
    setSubmitting(false)

    if (!res.success) {
      setActionError(res.error)
      return
    }
    setNotice(modalMode === 'create' ? `Đã tạo tài khoản ${email.trim()}.` : `Đã cập nhật tài khoản ${fullName.trim()}.`)
    setModalMode(null)
  }

  const toggleStatus = (u) => {
    const nextStatus = u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE'
    Alert.alert(
      'Xác nhận',
      `${nextStatus === 'LOCKED' ? 'Khóa' : 'Mở khóa'} tài khoản "${u.name}"?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xác nhận',
          onPress: async () => {
            const res = await updateUserStatus(u.id, nextStatus)
            if (!res.success) setActionError(res.error)
          },
        },
      ],
    )
  }

  const confirmDelete = (u) => {
    Alert.alert('Xác nhận xóa', `Xóa tài khoản "${u.name}" (${u.email})?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteUser(u.id)
          if (!res.success) setActionError(res.error)
        },
      },
    ])
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>USER & ACCESS</Text>
          <Text style={styles.title}>Quản lý người dùng ({users.length})</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openCreate}>
          <Ionicons name="person-add-outline" size={16} color={Colors.white} />
          <Text style={styles.addBtnText}>Thêm</Text>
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
          placeholder="Tìm theo tên, email, SĐT..."
          placeholderTextColor={Colors.textSubtle}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
        {ROLE_FILTERS.map((f) => (
          <TouchableOpacity
            key={f.value}
            style={[styles.filterChip, roleFilter === f.value && styles.filterChipActive]}
            onPress={() => setRoleFilter(f.value)}
          >
            <Text style={[styles.filterText, roleFilter === f.value && styles.filterTextActive]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {filtered.length === 0 ? (
        <EmptyState icon="people-outline" title="Không có người dùng phù hợp" />
      ) : (
        filtered.map((u) => {
          const initial = (u.name || u.email || 'U').trim().charAt(0).toUpperCase()
          return (
            <Card key={u.id}>
              <View style={styles.userRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initial}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.userName}>{u.name}</Text>
                  <Text style={styles.userEmail}>{u.email}</Text>
                  <Text style={styles.userRole}>{RoleLabels[u.role] || u.role}{u.phone ? ` · ${u.phone}` : ''}</Text>
                </View>
                <StatusBadge status={u.status} />
              </View>

              <View style={styles.actionsRow}>
                <TouchableOpacity style={styles.actionBtn} onPress={() => openEdit(u)}>
                  <Ionicons name="create-outline" size={15} color={Colors.navy900} />
                  <Text style={styles.actionText}>Sửa</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => toggleStatus(u)}>
                  <Ionicons
                    name={u.status === 'ACTIVE' ? 'lock-closed-outline' : 'lock-open-outline'}
                    size={15}
                    color={u.status === 'ACTIVE' ? Colors.warningStrong : Colors.successStrong}
                  />
                  <Text style={styles.actionText}>{u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.actionBtn, styles.deleteBtn]} onPress={() => confirmDelete(u)}>
                  <Ionicons name="trash-outline" size={15} color={Colors.dangerStrong} />
                  <Text style={[styles.actionText, { color: Colors.dangerStrong }]}>Xóa</Text>
                </TouchableOpacity>
              </View>
            </Card>
          )
        })
      )}

      <ModalSheet
        visible={Boolean(modalMode)}
        title={modalMode === 'create' ? 'Tạo tài khoản mới' : 'Cập nhật tài khoản'}
        onClose={() => setModalMode(null)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setModalMode(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSave} disabled={submitting}>
              <Text style={styles.modalSaveText}>{submitting ? 'Đang lưu...' : 'Lưu'}</Text>
            </TouchableOpacity>
          </>
        }
      >
        {actionError ? <ServiceBanner variant="error" message={actionError} /> : null}
        <FormField label="Họ và tên" required value={fullName} onChangeText={setFullName} placeholder="Nguyễn Văn A" />
        {modalMode === 'create' ? (
          <>
            <FormField label="Email" required value={email} onChangeText={setEmail} placeholder="email@nestmate.dev" autoCapitalize="none" keyboardType="email-address" />
            <FormField label="Mật khẩu" required value={password} onChangeText={setPassword} placeholder="Tối thiểu 6 ký tự" secureTextEntry />
          </>
        ) : null}
        <FormField label="Số điện thoại" value={phone} onChangeText={setPhone} placeholder="090..." keyboardType="phone-pad" />
        <OptionChips label="Vai trò" options={ROLE_OPTIONS} value={role} onChange={setRole} />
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
  userRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: Colors.navy900, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontWeight: '800', color: Colors.gold400 },
  userName: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  userEmail: { fontSize: 12, color: Colors.textSecondary, marginTop: 1 },
  userRole: { fontSize: 11.5, color: Colors.gold700, fontWeight: '600', marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.border },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  deleteBtn: { backgroundColor: Colors.dangerSoft, borderColor: '#f3c6c2' },
  actionText: { fontSize: 12, fontWeight: '700', color: Colors.navy900 },
  modalCancel: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.cream100, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  modalSave: { flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: Colors.navy900, alignItems: 'center' },
  modalSaveText: { fontSize: 13, fontWeight: '700', color: Colors.white },
})
