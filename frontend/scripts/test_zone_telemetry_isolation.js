import assert from 'node:assert/strict'
import {
  HEADER_ZONE_AUTO,
  buildZoneTelemetryEntry,
  classifyTelemetryFreshness,
  extractMetricHistoryValues,
  groupTelemetryDevicesByZone,
  isTelemetryCapableDevice,
  readHeaderZonePref,
  resolveEffectiveHeaderZoneId,
  writeHeaderZonePref,
} from '../src/features/telemetry/zoneTelemetryUtils.js'
import { normalizeTelemetry } from '../src/features/telemetry/adapters/telemetryAdapter.js'

const FARM_A = 'a18d8eee-cb1a-4b00-b375-d505eb8128d7'
const FARM_B = 'f8fc4fa7-0d27-4e0b-89c0-e676e0e73469'
const ZONE_1 = '7122bcb8-9ce9-46bc-a640-a1060788b809'
const ZONE_2 = '11d1ea50-ed24-45b8-9eb7-d538a214fe72'
const ZONE_3 = '33333333-3333-3333-3333-333333333333'

const NOW = new Date('2026-12-08T13:30:00.000Z').getTime()
const LIVE_TS = '2026-12-08T13:29:56.000Z' // 4s ago -> live
const STALE_TS = '2026-12-08T13:25:00.000Z' // 5m ago -> stale

// 1. Supported device types only (CAMERA/AUDIO excluded)
assert.equal(isTelemetryCapableDevice({ type: 'SENSOR', device_type: 'ENVIRONMENT_MONITOR' }), true)
assert.equal(isTelemetryCapableDevice({ type: 'CONTROLLER' }), true)
assert.equal(isTelemetryCapableDevice({ type: 'CAMERA' }), false)
assert.equal(isTelemetryCapableDevice({ type: 'AUDIO' }), false)

// 2. Cross-farm isolation + zone grouping
const zones = [
  { id: ZONE_1, name: 'Tầng 1' },
  { id: ZONE_2, name: 'Tầng 2' },
  { id: ZONE_3, name: 'Tầng 3' },
]
const devices = [
  { id: 'd1', code: 'SWC-DEMO-NODE-001', name: 'Simulator T1', type: 'SENSOR', farmId: FARM_A, zoneId: ZONE_1, status: 'ONLINE' },
  { id: 'd2', code: 'SWC-NODE-36C98D', name: 'ESP32 DHT22 T2', type: 'SENSOR', farmId: FARM_A, zoneId: ZONE_2, status: 'ONLINE' },
  { id: 'd3', code: 'CAM-01', name: 'Camera AI', type: 'CAMERA', farmId: FARM_A, zoneId: ZONE_1, status: 'OFFLINE' },
  { id: 'd4', code: 'SWC-DEMO-NODE-002', name: 'Other Farm Node', type: 'SENSOR', farmId: FARM_B, zoneId: ZONE_1, status: 'ONLINE' },
]

const grouped = groupTelemetryDevicesByZone(FARM_A, zones, devices)
assert.equal(grouped.get(ZONE_1).length, 1)
assert.equal(grouped.get(ZONE_1)[0].nodeId, 'SWC-DEMO-NODE-001')
assert.equal(grouped.get(ZONE_2).length, 1)
assert.equal(grouped.get(ZONE_2)[0].nodeId, 'SWC-NODE-36C98D')
assert.equal(grouped.get(ZONE_3).length, 0)

// 3. Per-zone isolation & provenance preservation (SIMULATED vs PHYSICAL vs UNAVAILABLE)
const simTelemetry = normalizeTelemetry({
  deviceId: 'SWC-DEMO-NODE-001',
  farmId: FARM_A,
  receivedAt: LIVE_TS,
  metrics: { temperature: 28.6, humidity: 81.2, co2: 465, lux: 0.5 },
  metricSources: { temperature: 'SIMULATED', humidity: 'SIMULATED', co2: 'SIMULATED', lux: 'SIMULATED' },
  provenance: { source: 'SIMULATED' },
}, false)

const physTelemetry = normalizeTelemetry({
  deviceId: 'SWC-NODE-36C98D',
  farmId: FARM_A,
  receivedAt: LIVE_TS,
  metrics: { temperature: 29.2, humidity: 48.6, co2: null, lux: null },
  metricSources: { temperature: 'PHYSICAL', humidity: 'PHYSICAL', co2: 'UNAVAILABLE', lux: 'UNAVAILABLE' },
  provenance: { source: 'PHYSICAL' },
}, false)

const snapshots = {
  [`${FARM_A}::SWC-DEMO-NODE-001`]: { fetchStatus: 'ok', telemetry: simTelemetry, history: [simTelemetry] },
  [`${FARM_A}::SWC-NODE-36C98D`]: { fetchStatus: 'ok', telemetry: physTelemetry, history: [physTelemetry] },
}

const z1 = buildZoneTelemetryEntry(zones[0], grouped.get(ZONE_1), snapshots, FARM_A, null, NOW)
const z2 = buildZoneTelemetryEntry(zones[1], grouped.get(ZONE_2), snapshots, FARM_A, null, NOW)
const z3 = buildZoneTelemetryEntry(zones[2], grouped.get(ZONE_3), snapshots, FARM_A, null, NOW)

assert.equal(z1.nodeId, 'SWC-DEMO-NODE-001')
assert.equal(z1.source, 'SIMULATED')
assert.equal(z1.isLive, true)
assert.equal(z1.telemetry.temperature, 28.6)
assert.equal(z1.telemetry.humidity, 81.2)

assert.equal(z2.nodeId, 'SWC-NODE-36C98D')
assert.equal(z2.source, 'PHYSICAL')
assert.equal(z2.isLive, true)
assert.equal(z2.telemetry.temperature, 29.2)
assert.equal(z2.telemetry.humidity, 48.6)
assert.equal(z2.telemetry.co2, null)
assert.equal(z2.telemetry.light, null)
assert.equal(z2.activeDevice.metricSources.co2, 'UNAVAILABLE')
assert.equal(z2.activeDevice.metricSources.light, 'UNAVAILABLE')

assert.equal(z3.status, 'no_sensor')
assert.equal(z3.hasData, false)
assert.equal(z3.telemetry, null)

// 4. Multi-device zone: no silent mixing/averaging, explicit device selection works
const multiZoneDevices = [grouped.get(ZONE_1)[0], grouped.get(ZONE_2)[0]]
const multiDefault = buildZoneTelemetryEntry(zones[0], multiZoneDevices, snapshots, FARM_A, null, NOW)
assert.equal(multiDefault.hasMultipleDevices, true)
assert.equal(multiDefault.hasMixedSources, true)
assert.equal(multiDefault.devices.length, 2)
assert.equal(multiDefault.telemetry.temperature, 28.6) // NOT averaged (28.9)!

const multiSelectedPhys = buildZoneTelemetryEntry(zones[0], multiZoneDevices, snapshots, FARM_A, 'SWC-NODE-36C98D', NOW)
assert.equal(multiSelectedPhys.nodeId, 'SWC-NODE-36C98D')
assert.equal(multiSelectedPhys.source, 'PHYSICAL')
assert.equal(multiSelectedPhys.telemetry.temperature, 29.2)

// 5. Freshness distinction (live vs stale/last-known vs empty)
assert.equal(classifyTelemetryFreshness({ temperature: 29.0, timestamp: LIVE_TS }, NOW), 'live')
assert.equal(classifyTelemetryFreshness({ temperature: 29.0, timestamp: STALE_TS }, NOW), 'stale')
assert.equal(classifyTelemetryFreshness(null, NOW), 'empty')

// 6. History extraction (real chronological series; empty for unavailable metrics)
const hist = [
  { temperature: 29.5, co2: null, timestamp: '2026-12-08T13:29:00.000Z' },
  { temperature: 29.1, co2: null, timestamp: '2026-12-08T13:28:00.000Z' },
]
assert.deepEqual(extractMetricHistoryValues(hist, 'temperature'), [29.1, 29.5])
assert.deepEqual(extractMetricHistoryValues(hist, 'co2'), [])

// 7. Header per-farm zone preference persistence & cross-farm isolation
const mem = new Map()
const fakeStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
}
assert.deepEqual(readHeaderZonePref('u1', FARM_A, fakeStorage), { zoneId: HEADER_ZONE_AUTO, deviceId: null })
writeHeaderZonePref('u1', FARM_A, ZONE_2, 'SWC-NODE-36C98D', fakeStorage)
assert.deepEqual(readHeaderZonePref('u1', FARM_A, fakeStorage), { zoneId: ZONE_2, deviceId: 'SWC-NODE-36C98D' })
assert.deepEqual(readHeaderZonePref('u1', FARM_B, fakeStorage), { zoneId: HEADER_ZONE_AUTO, deviceId: null })
assert.equal(resolveEffectiveHeaderZoneId(ZONE_2, zones), ZONE_2)
assert.equal(resolveEffectiveHeaderZoneId('non-existent-zone', zones), HEADER_ZONE_AUTO)

console.log('PASS: HW01 zone telemetry & header preference regression checks (7/7)')
