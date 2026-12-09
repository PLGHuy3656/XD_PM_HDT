/**
 * HW01: Pure Farm -> Zone -> Device telemetry isolation helpers.
 * Kept free of browser/React globals so Node unit tests can verify every rule directly.
 */
import {
  TELEMETRY_STALE_AFTER_MS,
  formatRelativeTime,
  metricSource,
  overallSource,
  sourceLabel,
} from './provenance.js'

// Supported telemetry-producing types from the real Management/IoT API contract
// (deviceAdapter normalizes ENVIRONMENT_MONITOR/SENSOR -> SENSOR, CONTROLLER -> CONTROLLER).
const TELEMETRY_DEVICE_TYPES = new Set(['SENSOR', 'CONTROLLER', 'ENVIRONMENT_MONITOR'])

export function isTelemetryCapableDevice(device) {
  if (!device) return false
  const rawType = String(device.rawType || device.device_type || device.type || '').toUpperCase()
  if (rawType.includes('CAMERA') || rawType.includes('AUDIO')) return false
  return TELEMETRY_DEVICE_TYPES.has(rawType) || rawType.includes('SENSOR') || rawType.includes('CONTROLLER') || rawType.includes('ENVIRONMENT')
}

export function resolveDeviceNodeId(device) {
  if (!device) return null
  const candidate = String(device.nodeId || device.node_id || device.code || '').trim()
  return candidate || null
}

/**
 * Group authoritative telemetry-capable devices by zoneId strictly within farmId.
 * Prevents any cross-farm device leakage.
 */
export function groupTelemetryDevicesByZone(farmId, zones = [], devices = []) {
  const byZoneId = new Map()
  for (const z of zones || []) {
    if (z?.id) byZoneId.set(String(z.id), [])
  }
  if (!farmId) return byZoneId

  const targetFarm = String(farmId)
  const seenNodeIds = new Set()

  for (const dev of devices || []) {
    if (!isTelemetryCapableDevice(dev)) continue
    const devFarm = String(dev.farmId || dev.farm_id || '')
    if (devFarm && devFarm !== targetFarm) continue
    const nodeId = resolveDeviceNodeId(dev)
    if (!nodeId || seenNodeIds.has(nodeId)) continue
    const zId = String(dev.zoneId || dev.zone_id || '')
    if (!zId) continue
    if (!byZoneId.has(zId)) byZoneId.set(zId, [])
    byZoneId.get(zId).push({
      id: dev.id || dev.device_id || nodeId,
      nodeId,
      name: dev.name || nodeId,
      type: dev.type || 'SENSOR',
      status: dev.status || 'OFFLINE',
      zoneId: zId,
      farmId: targetFarm,
    })
    seenNodeIds.add(nodeId)
  }

  return byZoneId
}

/**
 * Classify a telemetry snapshot as 'live', 'stale' (last-known), or 'empty'.
 */
export function classifyTelemetryFreshness(telemetry, now = Date.now()) {
  if (!telemetry) return 'empty'
  const hasAnyMetric = [
    telemetry.temperature,
    telemetry.humidity,
    telemetry.co2,
    telemetry.light,
  ].some((v) => v != null)
  if (!hasAnyMetric) return 'empty'
  if (!telemetry.timestamp) return 'stale'
  const ts = new Date(telemetry.timestamp).getTime()
  if (!Number.isFinite(ts)) return 'stale'
  return now - ts <= TELEMETRY_STALE_AFTER_MS ? 'live' : 'stale'
}

/**
 * Build isolated per-device telemetry entry from a snapshot map keyed by `${farmId}::${nodeId}`.
 */
export function buildDeviceTelemetryEntry(device, snapshot, now = Date.now()) {
  const telemetry = snapshot?.telemetry || null
  const fetchStatus = snapshot?.fetchStatus || 'empty' // ok | empty | unavailable | error
  const freshness = classifyTelemetryFreshness(telemetry, now)
  const status =
    fetchStatus === 'unavailable'
      ? 'unavailable'
      : fetchStatus === 'error'
        ? 'error'
        : freshness

  const source = telemetry ? overallSource(telemetry) : 'UNAVAILABLE'
  const metricSources = {
    temperature: metricSource(telemetry, 'temperature'),
    humidity: metricSource(telemetry, 'humidity'),
    co2: metricSource(telemetry, 'co2'),
    light: metricSource(telemetry, 'light'),
  }

  return {
    id: device.id,
    nodeId: device.nodeId,
    name: device.name,
    type: device.type,
    deviceStatus: device.status,
    telemetry,
    history: snapshot?.history || [],
    status, // live | stale | empty | unavailable | error
    hasData: status === 'live' || status === 'stale',
    isLive: status === 'live',
    isStale: status === 'stale',
    source,
    sourceLabel: sourceLabel(source),
    metricSources,
    lastUpdatedText: telemetry?.timestamp ? formatRelativeTime(telemetry.timestamp, now) : '--',
    error: snapshot?.error || null,
  }
}

/**
 * Build a Zone telemetry summary strictly from its own devices (NEVER mixes PHYSICAL and SIMULATED).
 */
export function buildZoneTelemetryEntry(zone, zoneDevices = [], snapshotsByKey = {}, farmId = '', selectedNodeId = null, now = Date.now()) {
  const deviceEntries = zoneDevices.map((dev) => {
    const key = `${farmId}::${dev.nodeId}`
    return buildDeviceTelemetryEntry(dev, snapshotsByKey[key] || null, now)
  })

  // Explicit selection when user picked a specific device in a multi-device zone;
  // otherwise deterministic choice (prefer first live device, then first with data, then first registered).
  // Never averages or merges readings across devices.
  let activeDevice = null
  if (selectedNodeId) {
    activeDevice = deviceEntries.find((d) => d.nodeId === selectedNodeId) || null
  }
  if (!activeDevice && deviceEntries.length > 0) {
    activeDevice =
      deviceEntries.find((d) => d.isLive) ||
      deviceEntries.find((d) => d.hasData) ||
      deviceEntries[0]
  }

  const distinctSources = new Set(
    deviceEntries.filter((d) => d.hasData).map((d) => d.source).filter((s) => s !== 'UNAVAILABLE'),
  )

  return {
    zoneId: String(zone.id),
    zoneName: zone.name || String(zone.id),
    devices: deviceEntries,
    hasDevices: deviceEntries.length > 0,
    hasMultipleDevices: deviceEntries.length > 1,
    hasMixedSources: distinctSources.size > 1,
    activeDevice,
    telemetry: activeDevice?.telemetry || null,
    history: activeDevice?.history || [],
    status: !deviceEntries.length ? 'no_sensor' : activeDevice?.status || 'empty',
    hasData: Boolean(activeDevice?.hasData),
    isLive: Boolean(activeDevice?.isLive),
    isStale: Boolean(activeDevice?.isStale),
    source: activeDevice?.source || 'UNAVAILABLE',
    sourceLabel: activeDevice?.sourceLabel || sourceLabel('UNAVAILABLE'),
    nodeId: activeDevice?.nodeId || null,
    lastUpdatedText: activeDevice?.lastUpdatedText || '--',
  }
}

/**
 * Extract numeric series for a metric from chronological device history.
 * Returns [] when no real values exist (never fabricates fallback points).
 */
export function extractMetricHistoryValues(history = [], metricKey = 'temperature') {
  if (!Array.isArray(history) || history.length === 0) return []
  const ordered = [...history].sort((a, b) => {
    const ta = a?.timestamp ? new Date(a.timestamp).getTime() : 0
    const tb = b?.timestamp ? new Date(b.timestamp).getTime() : 0
    return ta - tb
  })
  const vals = []
  for (const item of ordered) {
    const v = item?.[metricKey]
    if (v != null && Number.isFinite(Number(v))) {
      vals.push(Number(v))
    }
  }
  return vals
}

export const HEADER_ZONE_AUTO = 'AUTO'
const HEADER_ZONE_PREFS_KEY = 'swiftletcare_header_zone_prefs'

export function readHeaderZonePref(userId, farmId, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!userId || !farmId || !storage) return { zoneId: HEADER_ZONE_AUTO, deviceId: null }
  try {
    const raw = storage.getItem(HEADER_ZONE_PREFS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    const entry = parsed?.[`${userId}::${farmId}`]
    if (entry && typeof entry.zoneId === 'string' && entry.zoneId) {
      return {
        zoneId: entry.zoneId,
        deviceId: typeof entry.deviceId === 'string' && entry.deviceId ? entry.deviceId : null,
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { zoneId: HEADER_ZONE_AUTO, deviceId: null }
}

export function writeHeaderZonePref(userId, farmId, zoneId, deviceId = null, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!userId || !farmId || !storage) return
  try {
    const raw = storage.getItem(HEADER_ZONE_PREFS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    const next = parsed && typeof parsed === 'object' ? { ...parsed } : {}
    next[`${userId}::${farmId}`] = {
      zoneId: String(zoneId || HEADER_ZONE_AUTO),
      deviceId: deviceId ? String(deviceId) : null,
    }
    storage.setItem(HEADER_ZONE_PREFS_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveEffectiveHeaderZoneId(preferredZoneId, zones = []) {
  if (!preferredZoneId || preferredZoneId === HEADER_ZONE_AUTO) return HEADER_ZONE_AUTO
  const exists = (zones || []).some((z) => String(z.id) === String(preferredZoneId))
  return exists ? String(preferredZoneId) : HEADER_ZONE_AUTO
}
