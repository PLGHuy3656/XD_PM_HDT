import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../constants/Colors'

export function MetricCard({ icon, label, value, unit, color = Colors.navy900, bgColor, trend, badge }) {
  const iconBg = bgColor || (color + '18')
  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={[styles.iconBox, { backgroundColor: iconBg }]}>
          <Ionicons name={icon} size={20} color={color} />
        </View>
        {badge ? <Text style={[styles.badge, { color }]}>{badge}</Text> : null}
      </View>
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      <View style={styles.row}>
        <Text style={[styles.value, { color: Colors.navy900 }]} numberOfLines={1}>
          {value ?? '--'}
        </Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
      {trend !== undefined && trend !== null ? (
        <Text style={[styles.trend, { color: trend >= 0 ? Colors.success : Colors.danger }]}>
          {trend >= 0 ? '▲' : '▼'} {Math.abs(Number(trend)).toFixed(1)}%
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 14,
    flex: 1,
    margin: 4,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.navy900,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  value: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  unit: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    marginLeft: 4,
  },
  trend: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
})

export default MetricCard
