import React, { useEffect, useState } from 'react'
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '../src/context/AuthContext'
import { Colors, RoleLabels } from '../src/constants/Colors'
import { STORAGE_KEYS } from '../src/constants'
import { Card } from '../src/components/ui/Card'
import { StatusBadge } from '../src/components/ui/StatusBadge'
import { FormField } from '../src/components/ui/FormField'
import { SectionHeader } from '../src/components/ui/SectionHeader'
import { ServiceBanner } from '../src/components/ui/ServiceBanner'

export default function SettingsPage() {
  const router = useRouter()
  const { user, updateProfile, logout, isMockMode, apiBaseUrl, updateConnectionConfig } = useAuth()

  const [name, setName] = useState(user?.name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [notifSettings, setNotifSettings] = useState({
    push: true,
    environment: true,
    aiThreat: true,
    quietHours: false,
  })
  const [draftApiUrl, setDraftApiUrl] = useState(apiBaseUrl)
  const [draftMock, setDraftMock] = useState(isMockMode)
  const [savedNotice, setSavedNotice] = useState('')

  useEffect(() => {
    setName(user?.name || '')
    setPhone(user?.phone || '')
  }, [user])

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEYS.NOTIFICATION_SETTINGS)
      .then((raw) => {
        if (raw) setNotifSettings((prev) => ({ ...prev, ...JSON.parse(raw) }))
      })
      .catch(() => {})
  }, [])

  const initials = (user?.name || 'NM')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const handleSave = async () => {
    await updateProfile({ name, phone })
    await AsyncStorage.setItem(STORAGE_KEYS.NOTIFICATION_SETTINGS, JSON.stringify(notifSettings))
    await updateConnectionConfig({ apiBaseUrl: draftApiUrl, useMock: draftMock })
    setSavedNotice('Đã lưu thông tin tài khoản và cấu hình kết nối.')
  }

  const handleLogout = async () => {
    await logout()
    router.replace('/(auth)/login')
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={Colors.navy900} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>ACCOUNT SETTINGS</Text>
          <Text style={styles.pageTitle}>Cài đặt tài khoản</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {savedNotice ? (
          <ServiceBanner variant="success" title="Đã lưu thay đổi" message={savedNotice} />
        ) : null}

        {/* Profile Identity Card */}
        <Card style={styles.profileCard}>
          <View style={styles.identityRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.profileLabel}>TÀI KHOẢN NESTMATE</Text>
              <Text style={styles.profileName}>{user?.name || 'Người dùng'}</Text>
              <Text style={styles.profileEmail}>{user?.email || '--'}</Text>
            </View>
            <StatusBadge status="ACTIVE" label={RoleLabels[user?.role] || user?.role} />
          </View>
        </Card>

        {/* Personal Info */}
        <SectionHeader eyebrow="PROFILE" title="Thông tin cá nhân" />
        <Card>
          <FormField label="Họ và tên" value={name} onChangeText={setName} placeholder="Nhập họ tên" />
          <FormField label="Số điện thoại" value={phone} onChangeText={setPhone} placeholder="090..." keyboardType="phone-pad" />
        </Card>

        {/* Notification Preferences */}
        <SectionHeader eyebrow="NOTIFICATIONS" title="Cấu hình thông báo" />
        <Card>
          {[
            { key: 'push', label: 'Thông báo đẩy (Push)', sub: 'Nhận thông báo sự cố tức thì' },
            { key: 'environment', label: 'Cảnh báo môi trường', sub: 'Nhiệt độ, độ ẩm, CO₂ vượt ngưỡng' },
            { key: 'aiThreat', label: 'Cảnh báo AI & Thiên địch', sub: 'Phát hiện xâm nhập qua camera' },
            { key: 'quietHours', label: 'Chế độ im lặng ban đêm', sub: 'Giảm thông báo không khẩn cấp' },
          ].map((item, idx) => (
            <View key={item.key} style={[styles.toggleRow, idx > 0 && styles.toggleBorder]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.toggleLabel}>{item.label}</Text>
                <Text style={styles.toggleSub}>{item.sub}</Text>
              </View>
              <Switch
                value={Boolean(notifSettings[item.key])}
                onValueChange={(val) => setNotifSettings((prev) => ({ ...prev, [item.key]: val }))}
                trackColor={{ false: Colors.gray300, true: Colors.gold500 }}
                thumbColor={Colors.navy900}
              />
            </View>
          ))}
        </Card>

        {/* Backend Connection */}
        <SectionHeader eyebrow="BACKEND CONNECTION" title="Kết nối API Gateway" />
        <Card>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.toggleLabel}>Chế độ Mock Demo (Offline)</Text>
              <Text style={styles.toggleSub}>Tắt để dùng dữ liệu thật từ Backend</Text>
            </View>
            <Switch
              value={draftMock}
              onValueChange={setDraftMock}
              trackColor={{ false: Colors.gray300, true: Colors.gold500 }}
              thumbColor={Colors.navy900}
            />
          </View>
          <FormField
            label="Gateway URL"
            value={draftApiUrl}
            onChangeText={setDraftApiUrl}
            placeholder="http://localhost:8000"
            autoCapitalize="none"
            style={{ marginTop: 12, marginBottom: 4 }}
          />
        </Card>

        <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
          <Ionicons name="save-outline" size={18} color={Colors.white} />
          <Text style={styles.saveBtnText}>Lưu cài đặt</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={18} color={Colors.dangerStrong} />
          <Text style={styles.logoutText}>Đăng xuất khỏi tài khoản</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.appBg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.surfaceSoft,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  pageTitle: { fontSize: 18, fontWeight: '800', color: Colors.navy900 },
  content: { padding: 16, paddingBottom: 36 },
  profileCard: { backgroundColor: Colors.navy900, borderColor: Colors.navy800 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 16,
    backgroundColor: Colors.navy700,
    borderWidth: 1.5,
    borderColor: Colors.gold500,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: { color: Colors.gold400, fontSize: 17, fontWeight: '800' },
  profileLabel: { fontSize: 9.5, fontWeight: '800', letterSpacing: 1, color: Colors.gold400 },
  profileName: { fontSize: 16, fontWeight: '800', color: Colors.white, marginTop: 2 },
  profileEmail: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 1 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  toggleBorder: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  toggleLabel: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  toggleSub: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.navy900,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 6,
    marginBottom: 12,
  },
  saveBtnText: { color: Colors.white, fontSize: 14.5, fontWeight: '800' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#f3c6c2',
    borderRadius: 14,
    paddingVertical: 13,
  },
  logoutText: { color: Colors.dangerStrong, fontSize: 14, fontWeight: '700' },
})
