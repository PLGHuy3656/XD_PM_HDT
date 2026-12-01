import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useTechnicianFarms } from '../../src/hooks/useTechnicianFarms'
import { Card } from '../../src/components/ui/Card'
import { StatusBadge } from '../../src/components/ui/StatusBadge'
import { EmptyState } from '../../src/components/ui/EmptyState'
import { FarmSelector } from '../../src/components/ui/FarmSelector'
import { ModalSheet } from '../../src/components/ui/ModalSheet'
import { Colors } from '../../src/constants/Colors'

export default function TechDevicesPage() {
  const router = useRouter()
  const { farms, selectedFarmId, setSelectedFarmId, devices, refetch } = useTechnicianFarms()

  const [filter, setFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return devices.filter((d) => {
      const matchStatus =
        filter === 'ALL' || (filter === 'ONLINE' ? d.status === 'ONLINE' : d.status !== 'ONLINE')
      const matchSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.nodeId.toLowerCase().includes(q) ||
        d.zoneName.toLowerCase().includes(q)
      return matchStatus && matchSearch
    })
  }, [devices, filter, search])

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.navy900} />}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>TECHNICIAN DEVICES</Text>
          <Text style={styles.title}>Thiết bị phụ trách</Text>
        </View>
        <TouchableOpacity style={styles.installBtn} onPress={() => router.push('/(technician)/installation')}>
          <Ionicons name="construct-outline" size={16} color={Colors.white} />
          <Text style={styles.installText}>Lắp đặt</Text>
        </TouchableOpacity>
      </View>

      <FarmSelector farms={farms} selectedFarmId={selectedFarmId} onSelect={setSelectedFarmId} />

      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={17} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Tìm theo tên, Node ID, khu vực..."
          placeholderTextColor={Colors.textSubtle}
        />
      </View>

      <View style={styles.tabs}>
        {[
          ['ALL', `Tất cả (${devices.length})`],
          ['ONLINE', `Online (${devices.filter((d) => d.status === 'ONLINE').length})`],
          ['OFFLINE', `Offline (${devices.filter((d) => d.status !== 'ONLINE').length})`],
        ].map(([v, label]) => (
          <TouchableOpacity key={v} style={[styles.tab, filter === v && styles.tabActive]} onPress={() => setFilter(v)}>
            <Text style={[styles.tabText, filter === v && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {filtered.length === 0 ? (
        <EmptyState icon="hardware-chip-outline" title="Không có thiết bị phù hợp" />
      ) : (
        filtered.map((device) => (
          <TouchableOpacity key={device.id} onPress={() => setDetail(device)}>
            <Card style={styles.card}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Ionicons
                    name={device.type === 'CAMERA' ? 'videocam-outline' : 'hardware-chip-outline'}
                    size={20}
                    color={Colors.navy900}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{device.name}</Text>
                  <Text style={styles.meta}>{device.nodeId} · {device.typeLabel}</Text>
                  <Text style={styles.zone}>Khu vực: {device.zoneName}</Text>
                </View>
                <StatusBadge status={device.status} />
              </View>
            </Card>
          </TouchableOpacity>
        ))
      )}

      <ModalSheet
        visible={Boolean(detail)}
        title={detail?.name || 'Chi tiết thiết bị'}
        subtitle={detail?.nodeId}
        onClose={() => setDetail(null)}
      >
        {detail ? (
          <View style={styles.detailList}>
            <View style={styles.detailRow}><Text style={styles.dk}>Trạng thái</Text><StatusBadge status={detail.status} /></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Loại</Text><Text style={styles.dv}>{detail.typeLabel}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Khu vực</Text><Text style={styles.dv}>{detail.zoneName}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>Firmware</Text><Text style={styles.dv}>{detail.firmwareVersion}</Text></View>
            <View style={styles.detailRow}><Text style={styles.dk}>IP</Text><Text style={styles.dv}>{detail.ipAddress}</Text></View>
          </View>
        ) : null}
      </ModalSheet>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.appBg },
  content: { padding: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: Colors.gold600 },
  title: { fontSize: 20, fontWeight: '800', color: Colors.navy900 },
  installBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.navy900,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
  },
  installText: { fontSize: 12.5, fontWeight: '700', color: Colors.white },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 13.5, color: Colors.navy900 },
  tabs: { flexDirection: 'row', backgroundColor: Colors.cream200, borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: Colors.white },
  tabText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  tabTextActive: { color: Colors.navy900, fontWeight: '800' },
  card: { marginBottom: 10, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.cream100,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  name: { fontSize: 14, fontWeight: '800', color: Colors.navy900 },
  meta: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 },
  zone: { fontSize: 11.5, color: Colors.gold700, fontWeight: '600', marginTop: 2 },
  detailList: { gap: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: Colors.border },
  dk: { fontSize: 13, color: Colors.textSecondary },
  dv: { fontSize: 13, fontWeight: '700', color: Colors.navy900 },
})
