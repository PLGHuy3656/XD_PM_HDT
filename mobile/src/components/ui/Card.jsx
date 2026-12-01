import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Colors } from '../../constants/Colors'

export function Card({ children, style, soft = false }) {
  return <View style={[styles.card, soft && styles.softCard, style]}>{children}</View>
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.navy900,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
    marginBottom: 12,
  },
  softCard: {
    backgroundColor: Colors.surfaceSoft,
  },
})

export default Card
