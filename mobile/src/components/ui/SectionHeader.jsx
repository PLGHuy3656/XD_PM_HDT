import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Colors } from '../../constants/Colors'

export function SectionHeader({ eyebrow, title, onSeeAll, seeAllLabel = 'Xem tất cả', children }) {
  return (
    <View style={styles.container}>
      <View style={styles.left}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={styles.title}>{title}</Text>
      </View>
      <View style={styles.right}>
        {onSeeAll ? (
          <TouchableOpacity onPress={onSeeAll}>
            <Text style={styles.seeAll}>{seeAllLabel} →</Text>
          </TouchableOpacity>
        ) : null}
        {children}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 10,
    marginTop: 6,
  },
  left: {
    flex: 1,
    paddingRight: 8,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: Colors.gold600,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.navy900,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  seeAll: {
    fontSize: 12,
    color: Colors.gold700,
    fontWeight: '700',
  },
})

export default SectionHeader
