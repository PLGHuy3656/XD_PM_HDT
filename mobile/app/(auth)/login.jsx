import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '../../src/context/AuthContext'
import { Colors } from '../../src/constants/Colors'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { FormField } from '../../src/components/ui/FormField'

const ENV_CHIPS = [
  { label: 'Nhiệt độ', value: '28.5°C', icon: 'thermometer-outline' },
  { label: 'Độ ẩm', value: '78%', icon: 'water-outline' },
  { label: 'CO₂', value: '620 ppm', icon: 'cloud-outline' },
]

const URL_PRESETS = [
  { label: 'Localhost :8000', url: 'http://localhost:8000' },
  { label: 'Android Emu :8000', url: 'http://10.0.2.2:8000' },
  { label: 'Standalone :18000', url: 'http://localhost:18000' },
]

export default function LoginPage() {
  const router = useRouter()
  const { login, authError, isMockMode, apiBaseUrl, updateConnectionConfig } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [connModalOpen, setConnModalOpen] = useState(false)
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl)
  const [draftMock, setDraftMock] = useState(isMockMode)

  useEffect(() => {
    setDraftUrl(apiBaseUrl)
    setDraftMock(isMockMode)
  }, [apiBaseUrl, isMockMode])

  const handleLogin = async () => {
    setError('')
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.')
      return
    }
    setLoading(true)
    const result = await login(email.trim(), password)
    setLoading(false)

    if (!result.success) {
      setError(result.message)
      return
    }

    const role = result.user?.role
    if (role === 'FARM_OWNER') router.replace('/(owner)/dashboard')
    else if (role === 'TECHNICIAN') router.replace('/(technician)/dashboard')
    else if (role === 'ADMIN') router.replace('/(admin)/dashboard')
    else router.replace('/(owner)/dashboard')
  }

  const handleSaveConnection = async () => {
    await updateConnectionConfig({ apiBaseUrl: draftUrl, useMock: draftMock })
    setConnModalOpen(false)
    setError('')
  }

  const fillCredential = (demoEmail, demoPass) => {
    setEmail(demoEmail)
    setPassword(demoPass)
    setError('')
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {/* Web-aligned Navy Visual Hero */}
          <View style={styles.hero}>
            <Image
              source={require('../../assets/nestmate-logo.png')}
              style={styles.heroLogo}
              resizeMode="contain"
            />
            <Text style={styles.eyebrow}>NESTMATE SMART CARE</Text>
            <Text style={styles.heroTitle}>
              Môi trường ổn định.{'\n'}
              <Text style={styles.heroTitleGold}>Nhà yến an tâm.</Text>
            </Text>
            <Text style={styles.heroDesc}>
              Nền tảng quản trị nhà yến thông minh: theo dõi vi khí hậu, quản lý khu vực, thiết bị và AI cho Chủ trại, Kỹ thuật viên & Quản trị.
            </Text>

            <View style={styles.envStrip}>
              {ENV_CHIPS.map((c) => (
                <View key={c.label} style={styles.envCard}>
                  <Ionicons name={c.icon} size={15} color={Colors.gold400} />
                  <View>
                    <Text style={styles.envVal}>{c.value}</Text>
                    <Text style={styles.envLbl}>{c.label}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Login Form Card */}
          <View style={styles.panel}>
            <View style={styles.panelHead}>
              <Text style={styles.formTitle}>Đăng nhập</Text>
              <TouchableOpacity style={styles.connPill} onPress={() => setConnModalOpen(true)}>
                <View style={[styles.connDot, { backgroundColor: isMockMode ? Colors.warning : Colors.success }]} />
                <Text style={styles.connText}>{isMockMode ? 'Mock Demo' : 'Live API'}</Text>
                <Ionicons name="settings-outline" size={13} color={Colors.navy900} />
              </TouchableOpacity>
            </View>

            {authError || error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={Colors.dangerStrong} />
                <Text style={styles.errorText}>{error || authError}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={(t) => {
                setEmail(t)
                setError('')
              }}
              placeholder="name@example.com"
              placeholderTextColor={Colors.textSubtle}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
            />

            <Text style={styles.label}>Mật khẩu</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={(t) => {
                  setPassword(t)
                  setError('')
                }}
                placeholder="Nhập mật khẩu"
                placeholderTextColor={Colors.textSubtle}
                secureTextEntry={!showPassword}
                autoComplete="password"
              />
              <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPassword((v) => !v)}>
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.submitBtn} onPress={handleLogin} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <>
                  <Text style={styles.submitText}>Đăng nhập</Text>
                  <Ionicons name="arrow-forward" size={18} color={Colors.gold400} />
                </>
              )}
            </TouchableOpacity>

            <View style={styles.switchRow}>
              <Text style={styles.switchText}>Chưa có tài khoản?</Text>
              <TouchableOpacity onPress={() => router.push('/(auth)/register')}>
                <Text style={styles.switchLink}>Đăng ký ngay</Text>
              </TouchableOpacity>
            </View>

            {/* Quick demo / connection helper */}
            <View style={styles.helperBox}>
              <Text style={styles.helperTitle}>
                {isMockMode
                  ? 'Tài khoản Mock Demo (chạm để điền nhanh):'
                  : `Kết nối Backend (${apiBaseUrl}):`}
              </Text>
              {isMockMode ? (
                <View style={styles.demoChips}>
                  <TouchableOpacity
                    style={styles.demoChip}
                    onPress={() => fillCredential('owner@nestmate.dev', '123456')}
                  >
                    <Text style={styles.demoChipText}>Chủ trại</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.demoChip}
                    onPress={() => fillCredential('tech@nestmate.dev', '123456')}
                  >
                    <Text style={styles.demoChipText}>Kỹ thuật viên</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.demoChip}
                    onPress={() => fillCredential('admin@nestmate.dev', '123456')}
                  >
                    <Text style={styles.demoChipText}>Quản trị</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.demoChips}>
                  <TouchableOpacity
                    style={styles.demoChip}
                    onPress={() => fillCredential('owner.a.demo@nestmate.dev', 'owner_demo_password_2026')}
                  >
                    <Text style={styles.demoChipText}>Seed Owner Demo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.demoChip} onPress={() => setConnModalOpen(true)}>
                    <Text style={styles.demoChipText}>Đổi URL / Bật Mock</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Connection Config Modal */}
      <ModalSheet
        visible={connModalOpen}
        title="Cấu hình kết nối Backend"
        subtitle="Áp dụng ngay cho toàn bộ ứng dụng Mobile"
        onClose={() => setConnModalOpen(false)}
        footer={
          <>
            <TouchableOpacity style={styles.modalCancel} onPress={() => setConnModalOpen(false)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSave} onPress={handleSaveConnection}>
              <Text style={styles.modalSaveText}>Lưu cấu hình</Text>
            </TouchableOpacity>
          </>
        }
      >
        <View style={styles.switchCard}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.switchCardTitle}>Chế độ Mock Demo (Offline)</Text>
            <Text style={styles.switchCardSub}>
              Tắt để gọi API Gateway / Backend thật; bật để xem trước giao diện khi chưa chạy server.
            </Text>
          </View>
          <Switch
            value={draftMock}
            onValueChange={setDraftMock}
            trackColor={{ false: Colors.gray300, true: Colors.gold500 }}
            thumbColor={Colors.navy900}
          />
        </View>

        <FormField
          label="API Gateway Base URL"
          value={draftUrl}
          onChangeText={setDraftUrl}
          placeholder="http://192.168.1.X:8000"
          autoCapitalize="none"
          keyboardType="url"
        />

        <Text style={styles.presetTitle}>Địa chỉ nhanh:</Text>
        <View style={styles.demoChips}>
          {URL_PRESETS.map((p) => (
            <TouchableOpacity key={p.url} style={styles.demoChip} onPress={() => setDraftUrl(p.url)}>
              <Text style={styles.demoChipText}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ModalSheet>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.navyDarkLogin },
  flex: { flex: 1, backgroundColor: Colors.cream50 },
  scrollContent: { flexGrow: 1 },
  hero: {
    backgroundColor: Colors.navyDarkLogin,
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 24,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  heroLogo: {
    width: 145,
    height: 44,
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.8,
    color: Colors.gold500,
    marginBottom: 8,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.white,
    lineHeight: 32,
  },
  heroTitleGold: {
    color: Colors.gold400,
  },
  heroDesc: {
    marginTop: 10,
    fontSize: 12.5,
    lineHeight: 19,
    color: 'rgba(255,255,255,0.72)',
  },
  envStrip: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  envCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  envVal: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  envLbl: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 9.5,
  },
  panel: {
    padding: 20,
    paddingTop: 22,
  },
  panelHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  formTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: Colors.navy900,
  },
  connPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  connDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  connText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.navy900,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#f3c6c2',
    padding: 11,
    borderRadius: 12,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.dangerStrong,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.navy900,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    color: Colors.navy900,
    backgroundColor: Colors.white,
    marginBottom: 14,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    backgroundColor: Colors.white,
    marginBottom: 18,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    color: Colors.navy900,
  },
  eyeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.navy900,
    borderRadius: 14,
    paddingVertical: 15,
    shadowColor: Colors.navy900,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  submitText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 16,
  },
  switchText: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  switchLink: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.gold700,
  },
  helperBox: {
    marginTop: 18,
    padding: 13,
    borderRadius: 14,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  helperTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  demoChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  demoChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  demoChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.navy900,
  },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 14,
  },
  switchCardTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.navy900,
  },
  switchCardSub: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  presetTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  modalCancel: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.navy900,
  },
  modalSave: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.navy900,
    alignItems: 'center',
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.white,
  },
})
