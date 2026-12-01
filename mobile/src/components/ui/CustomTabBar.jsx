import React from 'react'
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native'
import { Colors } from '../../constants/Colors'

export function CustomTabBar({ state, descriptors, navigation }) {
  const { width } = useWindowDimensions()
  const visibleRoutes = state.routes.filter((route) => {
    const { options } = descriptors[route.key]
    return options.href !== null
  })

  // Keep tabs readable on phones (horizontal scroll if > 5 items on narrow viewport)
  const needsScroll = visibleRoutes.length > 5 && width < 480

  const renderTab = (route) => {
    const { options } = descriptors[route.key]
    const routeIndex = state.routes.findIndex((r) => r.key === route.key)
    const isFocused = state.index === routeIndex
    const label = options.title !== undefined ? options.title : route.name
    const color = isFocused ? Colors.navy900 : Colors.textSubtle

    const onPress = () => {
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      })
      if (!isFocused && !event.defaultPrevented) {
        navigation.navigate(route.name)
      }
    }

    return (
      <TouchableOpacity
        key={route.key}
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        onPress={onPress}
        style={[
          styles.tabItem,
          needsScroll ? styles.tabItemScroll : styles.tabItemFlex,
          isFocused && styles.tabItemActive,
        ]}
      >
        <View style={[styles.iconWrap, isFocused && styles.iconWrapActive]}>
          {options.tabBarIcon ? options.tabBarIcon({ color: isFocused ? Colors.gold500 : color, size: 19, focused: isFocused }) : null}
        </View>
        <Text style={[styles.label, { color }, isFocused && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
      </TouchableOpacity>
    )
  }

  return (
    <View style={styles.container}>
      {needsScroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollRow}>
          {visibleRoutes.map(renderTab)}
        </ScrollView>
      ) : (
        <View style={styles.row}>{visibleRoutes.map(renderTab)}</View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 6,
    paddingBottom: 8,
    shadowColor: Colors.navy900,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  scrollRow: {
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  tabItemFlex: {
    flex: 1,
  },
  tabItemScroll: {
    minWidth: 74,
  },
  tabItemActive: {},
  iconWrap: {
    width: 34,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  iconWrapActive: {
    backgroundColor: Colors.navy900,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  labelActive: {
    fontWeight: '800',
  },
})

export default CustomTabBar
