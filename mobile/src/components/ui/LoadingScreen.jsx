import React from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { Colors } from '../../constants/Colors'

export function LoadingScreen({ message = 'Đang tải dữ liệu...' }) {
  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.navy900} />
      <Text style={styles.text}>{message}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.appBg,
    padding: 24,
  },
  text: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
})

export default LoadingScreen
