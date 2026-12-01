import { Tabs } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Colors } from '../../src/constants/Colors'
import { AppHeader } from '../../src/components/ui/AppHeader'
import { CustomTabBar } from '../../src/components/ui/CustomTabBar'

export default function OwnerLayout() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.surfaceSoft }} edges={['top', 'bottom']}>
      <AppHeader title="NestMate" subtitle="Chủ nhà yến" />
      <Tabs
        tabBar={(props) => <CustomTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: Colors.appBg },
        }}
      >
        <Tabs.Screen
          name="dashboard"
          options={{
            title: 'Tổng quan',
            tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="farms"
          options={{
            title: 'Nhà yến',
            tabBarIcon: ({ color, size }) => <Ionicons name="business-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="environment"
          options={{
            title: 'Môi trường',
            tabBarIcon: ({ color, size }) => <Ionicons name="thermometer-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="devices"
          options={{
            title: 'Thiết bị',
            tabBarIcon: ({ color, size }) => <Ionicons name="hardware-chip-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="swiftlets"
          options={{
            title: 'Chim yến',
            tabBarIcon: ({ color, size }) => <Ionicons name="videocam-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="alerts"
          options={{
            title: 'Cảnh báo',
            tabBarIcon: ({ color, size }) => <Ionicons name="warning-outline" size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="analytics"
          options={{
            title: 'Phân tích',
            tabBarIcon: ({ color, size }) => <Ionicons name="bar-chart-outline" size={size} color={color} />,
          }}
        />
      </Tabs>
    </SafeAreaView>
  )
}
