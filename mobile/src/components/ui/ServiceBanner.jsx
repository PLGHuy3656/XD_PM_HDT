import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../constants/Colors'

const VARIANTS = {
  error: {
    bg: Colors.dangerSoft,
    border: '#f3c6c2',
    icon: 'alert-circle',
    color: Colors.dangerStrong,
  },
  warning: {
    bg: Colors.warningSoft,
    border: '#f2d49b',
    icon: 'warning',
    color: Colors.warningStrong,
  },
  info: {
    bg: Colors.infoSoft,
    border: '#c7d6e2',
    icon: 'information-circle',
    color: Colors.navy900,
  },
  success: {
    bg: Colors.successSoft,
    border: '#b9dfc9',
    icon: 'checkmark-circle',
    color: Colors.successStrong,
  },
}

export function ServiceBanner({ variant = 'warning', title, message, onRetry, retryLabel = 'Thử lại', style }) {
  if (!title && !message) return null
  const cfg = VARIANTS[variant] || VARIANTS.warning

  return (
    <View style={[styles.box, { backgroundColor: cfg.bg, borderColor: cfg.border }, style]}>
      <Ionicons name={cfg.icon} size={18} color={cfg.color} style={styles.icon} />
      <View style={styles.body}>
        {title ? <Text style={[styles.title, { color: cfg.color }]}>{title}</Text> : null}
        {message ? <Text style={[styles.message, { color: cfg.color }]}>{message}</Text> : null}
      </View>
      {onRetry ? (
        <TouchableOpacity style={[styles.retryBtn, { borderColor: cfg.color }]} onPress={onRetry}>
          <Text style={[styles.retryText, { color: cfg.color }]}>{retryLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  icon: {
    marginTop: 1,
  },
  body: {
    flex: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  message: {
    fontSize: 12,
    lineHeight: 17,
    opacity: 0.92,
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'center',
  },
  retryText: {
    fontSize: 11,
    fontWeight: '700',
  },
})

export default ServiceBanner
