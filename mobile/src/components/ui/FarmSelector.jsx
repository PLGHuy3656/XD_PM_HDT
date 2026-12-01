import React from 'react'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Colors } from '../../constants/Colors'

export function FarmSelector({ farms = [], selectedFarmId, onSelect, label = 'Nhà yến', style }) {
  if (!farms || farms.length === 0) return null

  return (
    <View style={[styles.wrapper, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {farms.map((farm) => {
          const id = farm.id || farm.farm_id
          const active = id === selectedFarmId
          const name = farm.name || farm.farm_name || 'Nhà yến'
          const code = farm.code || farm.farm_code
          const approval = farm.approvalStatus || farm.approval_status
          const isPending = approval === 'PENDING'
          const isRejected = approval === 'REJECTED'

          return (
            <TouchableOpacity
              key={id}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onSelect(id, farm)}
            >
              <Ionicons
                name="business"
                size={14}
                color={active ? Colors.gold400 : Colors.navy700}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                {code && code !== '--' ? `${name} (${code})` : name}
              </Text>
              {(isPending || isRejected) ? (
                <View style={[styles.dot, { backgroundColor: isPending ? Colors.warning : Colors.danger }]} />
              ) : null}
            </TouchableOpacity>
          )
        })}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 12,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  scrollContent: {
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: {
    backgroundColor: Colors.navy900,
    borderColor: Colors.navy900,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.navy900,
    maxWidth: 210,
  },
  chipTextActive: {
    color: Colors.white,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
})

export default FarmSelector
