import React, { useCallback, useEffect, useState } from 'react'
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Colors, RoleLabels } from '../../constants/Colors'
import { useAuth } from '../../context/AuthContext'
import { alertsApi } from '../../api'
import { ModalSheet } from './ModalSheet'
import { StatusBadge } from './StatusBadge'

export function AppHeader({ title = 'SwiftletCare', subtitle }) {
  const router = useRouter()
  const { user, logout, isMockMode } = useAuth()
  const [notifVisible, setNotifVisible] = useState(false)
  const [profileVisible, setProfileVisible] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [notifError, setNotifError] = useState('')

  const displayName = user?.name || user?.full_name || 'NestMate User'
  const roleLabel = RoleLabels[user?.role] || user?.role || 'Người dùng'
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'NM'

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return
    try {
      setNotifError('')
      const list = await alertsApi.getNotifications({ userId: user.id })
      setNotifications(Array.isArray(list) ? list : [])
    } catch (err) {
      setNotifError(err?.message || 'Dịch vụ thông báo chưa khả dụng.')
    }
  }, [user?.id])

  useEffect(() => {
    loadNotifications()
  }, [loadNotifications])

  const unreadCount = notifications.filter((n) => !n.is_read && !n.read).length

  const handleOpenNotif = () => {
    setNotifVisible(true)
    loadNotifications()
  }

  const handleMarkAllRead = async () => {
    try {
      await alertsApi.markAllNotificationsRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read: true })))
    } catch (err) {
      setNotifError(err?.message || 'Chưa hỗ trợ đánh dấu đã đọc trên Gateway.')
    }
  }

  const handleLogout = async () => {
    setProfileVisible(false)
    await logout()
    router.replace('/(auth)/login')
  }

  return (
    <>
      <View style={styles.header}>
        <View style={styles.left}>
          <View style={styles.logoFrame}>
            <Image source={require('../../../assets/logo.png')} style={styles.logo} resizeMode="contain" />
          </View>
          <View style={styles.titleWrap}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <View style={styles.subRow}>
              <View style={[styles.modePill, isMockMode ? styles.modeMock : styles.modeLive]}>
                <View style={[styles.modeDot, { backgroundColor: isMockMode ? Colors.warning : Colors.success }]} />
                <Text style={styles.modeText}>{isMockMode ? 'MOCK' : 'LIVE API'}</Text>
              </View>
              {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
            </View>
          </View>
        </View>

        <View style={styles.right}>
          <TouchableOpacity style={styles.iconBtn} onPress={handleOpenNotif} accessibilityLabel="Thông báo">
            <Ionicons name="notifications-outline" size={20} color={Colors.navy900} />
            {unreadCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity style={styles.avatarBtn} onPress={() => setProfileVisible(true)} accessibilityLabel="Tài khoản">
            <Text style={styles.avatarText}>{initials}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Notification Modal */}
      <ModalSheet
        visible={notifVisible}
        title="Thông báo hệ thống"
        subtitle={isMockMode ? 'Dữ liệu mô phỏng' : 'Từ Notification Service'}
        onClose={() => setNotifVisible(false)}
        footer={
          notifications.length > 0 ? (
            <TouchableOpacity style={styles.secondaryFooterBtn} onPress={handleMarkAllRead}>
              <Text style={styles.secondaryFooterText}>Đánh dấu đã đọc tất cả</Text>
            </TouchableOpacity>
          ) : null
        }
      >
        {notifError ? <Text style={styles.notifError}>{notifError}</Text> : null}
        {notifications.length === 0 ? (
          <Text style={styles.emptyText}>Hiện chưa có thông báo nào.</Text>
        ) : (
          notifications.map((n, idx) => (
            <View key={n.id || idx} style={styles.notifItem}>
              <View style={styles.notifHead}>
                <Text style={styles.notifTitle}>{n.title || n.event_type || 'Thông báo'}</Text>
                <StatusBadge status={n.severity || (n.is_read ? 'RESOLVED' : 'INFO')} />
              </View>
              {n.message ? <Text style={styles.notifBody}>{n.message}</Text> : null}
              {n.created_at ? (
                <Text style={styles.notifTime}>{new Date(n.created_at).toLocaleString('vi-VN')}</Text>
              ) : null}
            </View>
          ))
        )}
      </ModalSheet>

      {/* Profile Popover Modal */}
      <ModalSheet
        visible={profileVisible}
        title={displayName}
        subtitle={`${roleLabel}${user?.email ? ` · ${user.email}` : ''}`}
        onClose={() => setProfileVisible(false)}
      >
        <View style={styles.profileInfo}>
          <View style={styles.profileAvatarLg}>
            <Text style={styles.profileAvatarLgText}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName}>{displayName}</Text>
            <Text style={styles.profileEmail}>{user?.email || '--'}</Text>
            <StatusBadge status="ACTIVE" label={roleLabel} style={{ marginTop: 6 }} />
          </View>
        </View>

        <TouchableOpacity
          style={styles.menuBtn}
          onPress={() => {
            setProfileVisible(false)
            router.push('/settings')
          }}
        >
          <Ionicons name="settings-outline" size={18} color={Colors.navy900} />
          <View style={{ flex: 1 }}>
            <Text style={styles.menuBtnTitle}>Cài đặt tài khoản & Kết nối</Text>
            <Text style={styles.menuBtnSub}>Thông tin cá nhân, thông báo, URL API</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={[styles.menuBtn, styles.logoutMenuBtn]} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={18} color={Colors.dangerStrong} />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </TouchableOpacity>
      </ModalSheet>
    </>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: Colors.surfaceSoft,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
    paddingRight: 8,
  },
  logoFrame: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: Colors.navy900,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
  },
  logo: {
    width: '100%',
    height: '100%',
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.navy900,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  modeLive: {
    backgroundColor: Colors.successSoft,
  },
  modeMock: {
    backgroundColor: Colors.warningSoft,
  },
  modeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  modeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: Colors.navy900,
  },
  subtitle: {
    fontSize: 11,
    color: Colors.textSecondary,
    flex: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: Colors.danger,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: Colors.white,
    fontSize: 10,
    fontWeight: '800',
  },
  avatarBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.navy900,
    borderWidth: 1.5,
    borderColor: Colors.gold500,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: Colors.gold300,
    fontSize: 13,
    fontWeight: '800',
  },
  notifError: {
    fontSize: 12,
    color: Colors.warningStrong,
    backgroundColor: Colors.warningSoft,
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
  },
  emptyText: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: 18,
  },
  notifItem: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: Colors.cream50,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
  },
  notifHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.navy900,
    flex: 1,
  },
  notifBody: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  notifTime: {
    fontSize: 10.5,
    color: Colors.textMuted,
    marginTop: 4,
  },
  secondaryFooterBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  secondaryFooterText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.navy900,
  },
  profileInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: Colors.cream50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 14,
  },
  profileAvatarLg: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: Colors.navy900,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileAvatarLgText: {
    color: Colors.gold400,
    fontSize: 17,
    fontWeight: '800',
  },
  profileName: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.navy900,
  },
  profileEmail: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  menuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSoft,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
  },
  menuBtnTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.navy900,
  },
  menuBtnSub: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  logoutMenuBtn: {
    backgroundColor: Colors.dangerSoft,
    borderColor: '#f3c6c2',
    marginBottom: 0,
  },
  logoutText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.dangerStrong,
  },
})

export default AppHeader
