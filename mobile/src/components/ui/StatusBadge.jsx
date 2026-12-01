import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Colors } from '../../constants/Colors'

const STATUS_CONFIG = {
  online:       { label: 'Online',      bg: Colors.successSoft, text: Colors.successStrong },
  offline:      { label: 'Offline',     bg: Colors.offlineSoft, text: Colors.textSecondary },
  active:       { label: 'Hoạt động',   bg: Colors.successSoft, text: Colors.successStrong },
  open:         { label: 'Đang mở',     bg: Colors.dangerSoft,  text: Colors.dangerStrong },
  inactive:     { label: 'Tạm dừng',    bg: Colors.offlineSoft, text: Colors.textSecondary },
  locked:       { label: 'Đã khóa',     bg: Colors.dangerSoft,  text: Colors.dangerStrong },
  maintenance:  { label: 'Bảo trì',     bg: Colors.warningSoft, text: Colors.warningStrong },
  pending:      { label: 'Chờ duyệt',   bg: Colors.warningSoft, text: Colors.warningStrong },
  approved:     { label: 'Đã duyệt',    bg: Colors.successSoft, text: Colors.successStrong },
  rejected:     { label: 'Từ chối',     bg: Colors.dangerSoft,  text: Colors.dangerStrong },
  critical:     { label: 'Nghiêm trọng',bg: Colors.dangerSoft,  text: Colors.dangerStrong },
  high:         { label: 'Cao',         bg: Colors.dangerSoft,  text: Colors.dangerStrong },
  warning:      { label: 'Cảnh báo',    bg: Colors.warningSoft, text: Colors.warningStrong },
  medium:       { label: 'Trung bình',  bg: Colors.warningSoft, text: Colors.warningStrong },
  info:         { label: 'Thông tin',   bg: Colors.infoSoft,    text: Colors.navy900 },
  low:          { label: 'Thấp',        bg: Colors.infoSoft,    text: Colors.navy900 },
  resolved:     { label: 'Đã xử lý',    bg: Colors.successSoft, text: Colors.successStrong },
  acknowledged: { label: 'Đã xác nhận', bg: Colors.gold100,     text: Colors.gold700 },
  investigating:{ label: 'Đang xử lý',  bg: Colors.gold100,     text: Colors.gold700 },
  running:      { label: 'Đang chạy',   bg: Colors.successSoft, text: Colors.successStrong },
  stopped:      { label: 'Dừng',        bg: Colors.offlineSoft, text: Colors.textSecondary },
  healthy:      { label: 'Hoạt động',   bg: Colors.successSoft, text: Colors.successStrong },
  down:         { label: 'Ngưng hoạt động', bg: Colors.dangerSoft, text: Colors.dangerStrong },
  planned:      { label: 'Chưa triển khai', bg: Colors.cream200, text: Colors.gold700 },
  optimal:      { label: 'Ổn định',     bg: Colors.successSoft, text: Colors.successStrong },
  registered:   { label: 'Đã đăng ký',  bg: Colors.infoSoft,    text: Colors.navy900 },
  good:         { label: 'Ổn định',     bg: Colors.successSoft, text: Colors.successStrong },
  attention:    { label: 'Cần theo dõi',bg: Colors.warningSoft, text: Colors.warningStrong },
}

export function StatusBadge({ status, label, style }) {
  const key = String(status || '').trim().toLowerCase()
  const cfg = STATUS_CONFIG[key] || {
    label: label || status || '--',
    bg: Colors.cream100,
    text: Colors.textSecondary,
  }
  return (
    <View style={[styles.badge, { backgroundColor: cfg.bg }, style]}>
      <Text style={[styles.text, { color: cfg.text }]} numberOfLines={1}>
        {label || cfg.label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
})

export default StatusBadge
