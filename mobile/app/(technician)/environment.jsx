import React, { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { MetricCard } from '../../src/components/ui/MetricCard'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { Colors } from '../../src/constants/Colors'

export default function TechEnvironmentPage() {
  const { farms, selectedFarm, selectedFarmId, setSelectedFarmId, zones, telemetry, refetch } = useTechnicianFarms()
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>TECHNICIAN MONITORING</Text>
      <Text style={styles.title}>Môi trường phụ trách</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {!selectedFarm ? (
        <EmptyState icon="thermometer-outline" title="Chưa có nhà yến được phân công" />
      ) : (
        <>
          <SectionHeader eyebrow="LIVE METRICS" title={selectedFarm.name} />
          <View style={styles.grid}>
            <MetricCard
              icon="thermometer-outline"
              label="Nhiệt độ"
              value={telemetry?.temperature != null ? telemetry.temperature.toFixed(1) : '--'}
              unit="°C"
              color={Colors.danger}
            />
            <MetricCard
              icon="water-outline"
              label="Độ ẩm"
              value={telemetry?.humidity != null ? Math.round(telemetry.humidity) : '--'}
              unit="%"
              color={Colors.info}
            />
          </View>
          <View style={styles.grid}>
            <MetricCard
              icon="cloud-outline"
              label="CO₂"
              value={telemetry?.co2 != null ? Math.round(telemetry.co2) : '--'}
              unit="ppm"
              color={Colors.warning}
            />
            <MetricCard
              icon="sunny-outline"
              label="Ánh sáng"
              value={telemetry?.light != null ? Math.round(telemetry.light) : '--'}
              unit="lux"
              color={Colors.gold600}
            />
          </View>

          {zones.length > 0 ? (
            <>
              <SectionHeader eyebrow="ZONES" title={`Danh sách khu vực (${zones.length})`} />
              <Card>
                {zones.map((z, idx) => (
                  <View key={z.id} style={[styles.zoneRow, idx > 0 && styles.borderTop]}>
                    <View>
                      <Text style={styles.zoneName}>{z.name}</Text>
                      <Text style={styles.zoneCode}>Mã: {z.code}</Text>
                    </View>
                    <StatusBadge status={z.status} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  grid: { flexDirection: 'row', marginHorizontal: -4 },
  zoneRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  borderTop: { borderTopWidth: 1, borderTopColor: Colors.border },
  zoneName: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  zoneCode: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 1 },
})
