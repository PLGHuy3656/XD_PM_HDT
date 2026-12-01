import React, { useCallback, useEffect, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useAuth } from '../../src/context/AuthContext'
import { useOwnerFarms } from '../../src/hooks/useOwnerFarms'
import {
  analyticsApi,
  camerasApi,
  devicesApi,
  isMockMode,
  isServiceUnavailableError,
  normalizeAnalyticsSummary,
  normalizeCamera,
  unwrapList,
} from '../../src/api'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { SectionHeader } from '../../src/components/ui/SectionHeader'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { ServiceBanner } from '../../src/components/ui/ServiceBanner'
import { Colors } from '../../src/constants/Colors'

export default function SwiftletsPage() {
  const { user } = useAuth()
  const { farms, selectedFarmId, setSelectedFarmId } = useOwnerFarms()

  const [cameras, setCameras] = useState([])
  const [birdStats, setBirdStats] = useState({ entries: 0, exits: 0, difference: 0 })
  const [events, setEvents] = useState([])
  const [aiNote, setAiNote] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const fetchSwiftlets = useCallback(async (farmId) => {
    if (!farmId) {
      setCameras([])
      setEvents([])
      return
    }

    setAiNote('')
    try {
      if (isMockMode()) {
        const [cams, evts, sum] = await Promise.all([
          camerasApi.list(),
          camerasApi.getEvents(),
          analyticsApi.getFarmSummary(farmId, { period: 'today' }),
        ])
        setCameras(unwrapList(cams).map(normalizeCamera).filter((c) => c && (!farmId || c.farmId === farmId)))
        setEvents(unwrapList(evts))
        const normSum = normalizeAnalyticsSummary(sum)
        if (normSum?.birdPerformance) setBirdStats(normSum.birdPerformance)
        return
      }

      // Web-aligned strategy: query Management CAMERA devices for farm + Analytics summary + per-camera AI status
      const [devRes, sumRes] = await Promise.allSettled([
        devicesApi.list({ farm_id: farmId }),
        analyticsApi.getFarmSummary(farmId, { period: 'today' }),
      ])

      let camList = []
      if (devRes.status === 'fulfilled') {
        camList = unwrapList(devRes.value)
          .filter((d) => String(d.device_type || d.type || '').toUpperCase() === 'CAMERA')
          .map(normalizeCamera)
          .filter(Boolean)
      }

      // Enrich individual cameras via /api/v1/ai/cameras/{id}/status & /counts/latest
      const enriched = await Promise.all(
        camList.map(async (cam) => {
          const [stRes, cntRes] = await Promise.allSettled([
            camerasApi.getCameraStatus(cam.id),
            camerasApi.getLatestBirdCounts(cam.id),
          ])
          const st = stRes.status === 'fulfilled' ? stRes.value : null
          const cnt = cntRes.status === 'fulfilled' ? cntRes.value : null
          return {
            ...cam,
            status: st?.status ? String(st.status).toUpperCase() : cam.status,
            fps: st?.fps ?? cam.fps,
            counts: cnt
              ? {
                  entries: cnt.entryCount ?? cnt.entries ?? 0,
                  exits: cnt.exitCount ?? cnt.exits ?? 0,
                  net: cnt.netChange ?? cnt.net ?? 0,
                }
              : cam.counts,
          }
        }),
      )
      setCameras(enriched)

      if (sumRes.status === 'fulfilled') {
        const normSum = normalizeAnalyticsSummary(sumRes.value)
        if (normSum?.birdPerformance) setBirdStats(normSum.birdPerformance)
      } else {
        setBirdStats({ entries: 0, exits: 0, difference: 0 })
        if (isServiceUnavailableError(sumRes.reason)) {
          setAiNote('AI / Analytics Service chưa chạy — hiển thị danh sách camera từ Management.')
        }
      }

      // AI events endpoint is ADMIN-only on Gateway currently
      if (user?.role === 'ADMIN') {
        try {
          const evResp = await camerasApi.getEvents({ farm_id: farmId })
          setEvents(unwrapList(evResp))
        } catch {
          setEvents([])
        }
      } else {
        setEvents([])
      }
    } catch (err) {
      setAiNote(err?.message || 'Không thể tải dữ liệu AI Vision.')
    }
  }, [user?.role])

  useEffect(() => {
    fetchSwiftlets(selectedFarmId)
  }, [selectedFarmId, fetchSwiftlets])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchSwiftlets(selectedFarmId)
    setRefreshing(false)
  }

  const netVal = Number(birdStats.difference || 0)
  const netDisplay = netVal > 0 ? `+${netVal}` : String(netVal)

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <Text style={styles.eyebrow}>AI VISION & AUDIO</Text>
      <Text style={styles.title}>Giám sát chim yến</Text>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      {aiNote ? <ServiceBanner variant="info" title="Trạng thái dịch vụ AI" message={aiNote} /> : null}

      {/* High-contrast Navy + Gold Hero Summary */}
      <Card style={styles.summaryCard}>
        <Text style={styles.summaryEyebrow}>THỐNG KÊ HÔM NAY</Text>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Ionicons name="enter-outline" size={22} color={Colors.gold400} />
            <Text style={styles.summaryNum}>{birdStats.entries ?? 0}</Text>
            <Text style={styles.summaryLabel}>Chim vào</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryItem}>
            <Ionicons name="exit-outline" size={22} color={Colors.gold300} />
            <Text style={styles.summaryNum}>{birdStats.exits ?? 0}</Text>
            <Text style={styles.summaryLabel}>Chim ra</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryItem}>
            <Ionicons name="analytics-outline" size={22} color={Colors.white} />
            <Text style={[styles.summaryNum, { color: netVal >= 0 ? Colors.gold400 : '#fca5a5' }]}>
              {netDisplay}
            </Text>
            <Text style={styles.summaryLabel}>Lưu trú (Net)</Text>
          </View>
        </View>
      </Card>

      <SectionHeader eyebrow="CAMERAS" title={`Danh sách Camera AI (${cameras.length})`} />
      {cameras.length === 0 ? (
        <EmptyState
          icon="videocam-outline"
          title="Chưa có camera AI"
          message="Đăng ký thiết bị loại CAMERA tại mục Thiết bị để theo dõi."
        />
      ) : (
        cameras.map((cam) => (
          <Card key={cam.id}>
            <View style={styles.camHeader}>
              <View style={styles.camIcon}>
                <Ionicons name="videocam-outline" size={20} color={Colors.navy900} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.camName}>{cam.name}</Text>
                <Text style={styles.camId}>{cam.id}{cam.fps ? ` · ${cam.fps} FPS` : ''}</Text>
              </View>
              <StatusBadge status={cam.status} />
            </View>
            {cam.counts ? (
              <View style={styles.countsRow}>
                <Text style={styles.countChip}>Vào: {cam.counts.entries}</Text>
                <Text style={styles.countChip}>Ra: {cam.counts.exits}</Text>
                <Text style={[styles.countChip, styles.countChipHighlight]}>Net: {cam.counts.net}</Text>
              </View>
            ) : null}
          </Card>
        ))
      )}

      {events.length > 0 ? (
        <>
          <SectionHeader eyebrow="AI EVENTS" title="Sự kiện AI gần đây" />
          {events.map((ev, idx) => {
            const isPredator = String(ev.event_type || ev.type || '').toUpperCase().includes('PREDATOR')
            return (
              <Card key={ev.id || idx} style={styles.eventCard}>
                <View style={styles.eventRow}>
                  <Ionicons
                    name={isPredator ? 'warning' : 'sparkles-outline'}
                    size={19}
                    color={isPredator ? Colors.danger : Colors.navy700}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.eventType}>
                      {isPredator ? 'Phát hiện thiên địch / đe dọa' : 'Sự kiện AI đàn chim'}
                    </Text>
                    {ev.detail ? <Text style={styles.eventMeta}>{ev.detail}</Text> : null}
                    {ev.confidence != null ? (
                      <Text style={styles.eventMeta}>Độ tin cậy: {Math.round(Number(ev.confidence) * 100)}%</Text>
                    ) : null}
                    <Text style={styles.eventMeta}>{new Date(ev.timestamp).toLocaleString('vi-VN')}</Text>
                  </View>
                  <StatusBadge status={isPredator ? 'CRITICAL' : 'INFO'} />
                </View>
              </Card>
            )
          })}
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
  summaryCard: { backgroundColor: Colors.navy900, borderColor: Colors.navy800 },
  summaryEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold400, marginBottom: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' },
  summaryItem: { alignItems: 'center', gap: 4 },
  summaryNum: { fontSize: 23, fontWeight: '800', color: Colors.white },
  summaryLabel: { fontSize: 11, color: 'rgba(255,255,255,0.75)' },
  divider: { width: 1, height: 42, backgroundColor: 'rgba(255,255,255,0.18)' },
  camHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  camIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  camName: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  camId: { fontSize: 11.5, color: Colors.textSecondary },
  countsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  countChip: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.navy900,
    backgroundColor: Colors.cream100,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  countChipHighlight: { backgroundColor: Colors.gold100, color: Colors.gold700 },
  eventCard: { marginBottom: 8, padding: 13 },
  eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  eventType: { fontSize: 13.5, fontWeight: '700', color: Colors.navy900 },
  eventMeta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
})
