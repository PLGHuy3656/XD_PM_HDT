import React, { useCallback, useEffect, useState } from 'react'
import { Dimensions, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { BarChart } from 'react-native-chart-kit'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import {
  analyticsApi,
  isServiceUnavailableError,
  normalizeAnalyticsSummary,
  normalizeAnalyticsTrends,
} from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { MetricCard } from '../../src/components/ui/MetricCard'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { Colors } from '../../src/constants/Colors'

// Period values aligned with analytics-service (/summary & /trends)
const PERIODS = [
  { label: 'Hôm nay', value: 'today' },
  { label: 'Tuần', value: 'week' },
  { label: 'Tháng', value: 'month' },
]

const SUB_TABS = [
  { label: 'Tổng quan', value: 'overview' },
  { label: 'Chi tiết', value: 'detail' },
  { label: 'Sản lượng', value: 'yield' },
]

export default function OwnerAnalyticsPage() {
  const { farms, selectedFarmId, setSelectedFarmId } = useOwnerFarms()
  const [period, setPeriod] = useState('today')
  const [subTab, setSubTab] = useState('overview')
  const [summary, setSummary] = useState(null)
  const [trends, setTrends] = useState(normalizeAnalyticsTrends(null))
  const [errorMsg, setErrorMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const fetchData = useCallback(async (farmId, p) => {
    if (!farmId) {
      setSummary(null)
      setTrends(normalizeAnalyticsTrends(null))
      return
    }
    setErrorMsg('')
    const [sumRes, trRes] = await Promise.allSettled([
      analyticsApi.getFarmSummary(farmId, { period: p }),
      analyticsApi.getFarmTrends(farmId, { period: p }),
    ])

    if (sumRes.status === 'fulfilled') {
      setSummary(normalizeAnalyticsSummary(sumRes.value))
    } else {
      setSummary(null)
      if (isServiceUnavailableError(sumRes.reason)) {
        setErrorMsg('Analytics Service chưa được triển khai hoặc tạm dừng (503).')
      } else {
        setErrorMsg(sumRes.reason?.message || 'Chưa có dữ liệu phân tích cho nhà yến này.')
      }
    }

    if (trRes.status === 'fulfilled') {
      setTrends(normalizeAnalyticsTrends(trRes.value))
    } else {
      setTrends(normalizeAnalyticsTrends(null))
    }
  }, [])

  useEffect(() => {
    fetchData(selectedFarmId, period)
  }, [selectedFarmId, period, fetchData])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchData(selectedFarmId, period)
    setRefreshing(false)
  }

  const bp = summary?.birdPerformance || { entries: 0, exits: 0, difference: 0, returnRate: null }
  const birdSeries =
    trends.hourlyBirdActivity.length > 0 ? trends.hourlyBirdActivity : trends.birdTrendAnalytics
  const chartRows = birdSeries.slice(-6)
  const chartWidth = Math.max(Dimensions.get('window').width - 60, 260)

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>INSIGHTS & PERFORMANCE</Text>
      <Text style={styles.title}>Phân tích vận hành</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {/* Period & View Switcher */}
      <View style={styles.periodRow}>
        {PERIODS.map((p) => (
          <TouchableOpacity
            key={p.value}
            style={[styles.periodBtn, period === p.value && styles.periodBtnActive]}
            onPress={() => setPeriod(p.value)}
          >
            <Text style={[styles.periodText, period === p.value && styles.periodTextActive]}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.subTabRow}>
        {SUB_TABS.map((t) => (
          <TouchableOpacity
            key={t.value}
            style={[styles.subTabBtn, subTab === t.value && styles.subTabBtnActive]}
            onPress={() => setSubTab(t.value)}
          >
            <Text style={[styles.subTabText, subTab === t.value && styles.subTabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {errorMsg ? <ServiceBanner variant="warning" title="Trạng thái Analytics" message={errorMsg} onRetry={onRefresh} /> : null}

      {subTab === 'overview' ? (
        <>
          <SectionHeader eyebrow="BIRD ACTIVITY" title="Hoạt động đàn chim" />
          <View style={styles.grid}>
            <MetricCard icon="enter-outline" label="Chim vào" value={bp.entries} color={Colors.success} />
            <MetricCard icon="exit-outline" label="Chim ra" value={bp.exits} color={Colors.warning} />
          </View>
          <View style={styles.grid}>
            <MetricCard
              icon="analytics-outline"
              label="Chênh lệch"
              value={bp.difference >= 0 ? `+${bp.difference}` : bp.difference}
              color={bp.difference >= 0 ? Colors.success : Colors.danger}
            />
            <MetricCard
              icon="repeat-outline"
              label="Tỷ lệ quay về"
              value={bp.returnRate != null ? bp.returnRate.toFixed(1) : '--'}
              unit="%"
              color={Colors.gold600}
            />
          </View>

          {chartRows.length > 0 ? (
            <>
              <SectionHeader eyebrow="TREND CHART" title="Xu hướng chim vào theo mốc" />
              <Card style={{ paddingHorizontal: 8 }}>
                <BarChart
                  data={{
                    labels: chartRows.map((r) => String(r.label || '').slice(0, 6)),
                    datasets: [{ data: chartRows.map((r) => Number(r.entries || 0)) }],
                  }}
                  width={chartWidth}
                  height={190}
                  yAxisLabel=""
                  yAxisSuffix=""
                  chartConfig={{
                    backgroundColor: Colors.white,
                    backgroundGradientFrom: Colors.white,
                    backgroundGradientTo: Colors.cream50,
                    decimalPlaces: 0,
                    color: (opacity = 1) => `rgba(16, 46, 74, ${opacity})`,
                    labelColor: () => Colors.textSecondary,
                    barPercentage: 0.6,
                  }}
                  style={{ borderRadius: 12 }}
                  fromZero
                />
              </Card>
            </>
          ) : null}
        </>
      ) : null}

      {subTab === 'detail' ? (
        <>
          <SectionHeader eyebrow="MICROCLIMATE SCORES" title="Điểm ổn định vi khí hậu theo khu" />
          {(summary?.microClimateScores || []).length === 0 ? (
            <Card><Text style={styles.emptyText}>Chưa có dữ liệu điểm khu vực.</Text></Card>
          ) : (
            summary.microClimateScores.map((z) => (
              <Card key={z.id} style={styles.scoreCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.scoreName}>{z.name}</Text>
                  <StatusBadge status={z.status} />
                </View>
                <Text style={styles.scoreNum}>{z.score != null ? `${z.score}/100` : '--'}</Text>
              </Card>
            ))
          )}

          <SectionHeader eyebrow="ALERTS" title="Phân bổ cảnh báo" />
          <Card>
            {(summary?.alertDistribution || []).length === 0 ? (
              <Text style={styles.emptyText}>Chưa có thống kê cảnh báo.</Text>
            ) : (
              summary.alertDistribution.map((item) => (
                <View key={item.severity} style={styles.distRow}>
                  <StatusBadge status={item.severity} />
                  <Text style={styles.distCount}>{item.count} cảnh báo</Text>
                </View>
              ))
            )}
          </Card>

          {birdSeries.length > 0 ? (
            <>
              <SectionHeader eyebrow="TIMELINE" title="Bảng chi tiết vào / ra" />
              <Card>
                <View style={styles.tableHeader}>
                  <Text style={[styles.tc, styles.th]}>Mốc</Text>
                  <Text style={[styles.tc, styles.th]}>Vào</Text>
                  <Text style={[styles.tc, styles.th]}>Ra</Text>
                </View>
                {birdSeries.map((r, i) => (
                  <View key={i} style={[styles.tableRow, i % 2 === 1 && styles.tableAlt]}>
                    <Text style={styles.tc}>{r.label}</Text>
                    <Text style={[styles.tc, { color: Colors.successStrong, fontWeight: '700' }]}>{r.entries ?? '--'}</Text>
                    <Text style={[styles.tc, { color: Colors.warningStrong, fontWeight: '700' }]}>{r.exits ?? '--'}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}

      {subTab === 'yield' ? (
        <>
          <SectionHeader eyebrow="HARVEST YIELD" title="Sản lượng tổ yến" />
          <View style={styles.grid}>
            <MetricCard
              icon="layers-outline"
              label="Tổng số tổ"
              value={summary?.yieldSummary?.totalNests ?? '--'}
              color={Colors.navy900}
            />
            <MetricCard
              icon="checkmark-done-outline"
              label="Tổ đã thu"
              value={summary?.yieldSummary?.harvestedNests ?? '--'}
              color={Colors.success}
            />
          </View>
          <View style={styles.grid}>
            <MetricCard
              icon="scale-outline"
              label="Sản lượng kỳ này"
              value={summary?.yieldSummary?.currentYield ?? '--'}
              unit="kg"
              color={Colors.gold600}
              trend={summary?.yieldSummary?.yieldChange}
            />
            <MetricCard
              icon="time-outline"
              label="Kỳ trước"
              value={summary?.yieldSummary?.previousYield ?? '--'}
              unit="kg"
              color={Colors.info}
            />
          </View>

          {trends.yieldTrend.length > 0 ? (
            <>
              <SectionHeader eyebrow="YIELD HISTORY" title="Xu hướng sản lượng" />
              <Card>
                {trends.yieldTrend.map((y, idx) => (
                  <View key={idx} style={[styles.distRow, idx > 0 && styles.borderTop]}>
                    <Text style={styles.scoreName}>{y.label}</Text>
                    <Text style={styles.yieldKg}>{y.yieldKg ?? y.yield_kg ?? '--'} kg</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginBottom: 12 },
  periodRow: {
    flexDirection: 'row',
    backgroundColor: Colors.cream200,
    borderRadius: 12,
    padding: 4,
    marginBottom: 10,
  },
  periodBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  periodBtnActive: { backgroundColor: Colors.white },
  periodText: { fontSize: 12.5, fontWeight: '600', color: Colors.textSecondary },
  periodTextActive: { color: Colors.navy900, fontWeight: '800' },
  subTabRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  subTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  subTabBtnActive: { backgroundColor: Colors.navy900, borderColor: Colors.navy900 },
  subTabText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  subTabTextActive: { color: Colors.white },
  grid: { flexDirection: 'row', marginHorizontal: -4 },
  emptyText: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', paddingVertical: 8 },
  scoreCard: { marginBottom: 8, padding: 13 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scoreName: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  scoreNum: { fontSize: 20, fontWeight: '800', color: Colors.navy900, marginTop: 6 },
  distRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  borderTop: { borderTopWidth: 1, borderTopColor: Colors.border },
  distCount: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
  yieldKg: { fontSize: 14, fontWeight: '800', color: Colors.gold700 },
  tableHeader: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: Colors.border, paddingBottom: 8, marginBottom: 4 },
  tableRow: { flexDirection: 'row', paddingVertical: 7 },
  tableAlt: { backgroundColor: Colors.cream50 },
  tc: { flex: 1, fontSize: 12, color: Colors.navy900, textAlign: 'center' },
  th: { fontWeight: '800', color: Colors.textSecondary, fontSize: 11 },
})
