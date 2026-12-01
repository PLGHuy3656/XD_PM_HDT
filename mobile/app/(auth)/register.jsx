import React, { useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '../../src/context/AuthContext'
import { Colors } from '../../src/constants/Colors'
import { FormField } from '../../src/components/ui/FormField'

export default function RegisterPage() {
  const router = useRouter()
  const { register } = useAuth()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async () => {
    setError('')
    setSuccessMsg('')
    if (!fullName.trim() || !email.trim() || !password) {
      setError('Vui lòng nhập họ tên, email và mật khẩu.')
      return
    }
    if (password.length < 6) {
      setError('Mật khẩu cần ít nhất 6 ký tự.')
      return
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.')
      return
    }

    setLoading(true)
    const res = await register({
      full_name: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim() || null,
      password,
    })
    setLoading(false)

    if (!res.success) {
      setError(res.message)
      return
    }

    setSuccessMsg('Đăng ký thành công! Đang chuyển về trang đăng nhập...')
    setTimeout(() => {
      router.replace('/(auth)/login')
    }, 900)
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={18} color={Colors.navy900} />
            <Text style={styles.backText}>Quay lại</Text>
          </TouchableOpacity>

          <View style={styles.card}>
            <Image
              source={require('../../assets/nestmate-logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={styles.eyebrow}>NESTMATE ACCOUNT</Text>
            <Text style={styles.title}>Tạo tài khoản</Text>
            <Text style={styles.subtitle}>Đăng ký tài khoản Chủ trại để quản lý nhà yến.</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color={Colors.dangerStrong} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {successMsg ? (
              <View style={styles.successBox}>
                <Ionicons name="checkmark-circle" size={16} color={Colors.successStrong} />
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            ) : null}

            <FormField
              label="Họ và tên"
              required
              value={fullName}
              onChangeText={setFullName}
              placeholder="Nguyễn Văn A"
            />

            <FormField
              label="Email"
              required
              value={email}
              onChangeText={setEmail}
              placeholder="email@example.com"
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <FormField
              label="Số điện thoại"
              value={phone}
              onChangeText={setPhone}
              placeholder="0901 234 567"
              keyboardType="phone-pad"
            />

            <FormField
              label="Mật khẩu"
              required
              value={password}
              onChangeText={setPassword}
              placeholder="Tối thiểu 6 ký tự"
              secureTextEntry
            />

            <FormField
              label="Xác nhận mật khẩu"
              required
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Nhập lại mật khẩu"
              secureTextEntry
            />

            <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} disabled={loading}>
              {loading ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <>
                  <Text style={styles.submitText}>Đăng ký</Text>
                  <Ionicons name="arrow-forward" size={18} color={Colors.gold400} />
                </>
              )}
            </TouchableOpacity>

            <View style={styles.switchRow}>
              <Text style={styles.switchText}>Đã có tài khoản?</Text>
              <TouchableOpacity onPress={() => router.replace('/(auth)/login')}>
                <Text style={styles.switchLink}>Đăng nhập ngay</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.cream50 },
  flex: { flex: 1 },
  container: { flexGrow: 1, padding: 20 },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    marginBottom: 10,
  },
  backText: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.navy900,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 3,
  },
  logo: {
    width: 140,
    height: 40,
    marginBottom: 10,
    backgroundColor: Colors.navy900,
    borderRadius: 10,
    padding: 4,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: Colors.gold600,
    marginBottom: 4,
  },
  title: { fontSize: 22, fontWeight: '800', color: Colors.navy900 },
  subtitle: { fontSize: 12.5, color: Colors.textSecondary, marginTop: 4, marginBottom: 16 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    padding: 11,
    borderRadius: 12,
    marginBottom: 12,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: Colors.dangerStrong },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.successSoft,
    padding: 11,
    borderRadius: 12,
    marginBottom: 12,
  },
  successText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: Colors.successStrong },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.navy900,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  submitText: { color: Colors.white, fontSize: 15, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 16,
  },
  switchText: { fontSize: 13, color: Colors.textSecondary },
  switchLink: { fontSize: 13, fontWeight: '800', color: Colors.gold700 },
})
