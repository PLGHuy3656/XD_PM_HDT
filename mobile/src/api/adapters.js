/**
 * Normalizes backend DTOs across Management, IoT, AI, Notification, Analytics, and Gateway /health
 * into consistent mobile presentation view models matching Web Frontend adapters.
 */

export const DEVICE_TYPE_LABELS = {
  ENVIRONMENT_MONITOR: 'Cảm biến môi trường',
  SENSOR: 'Cảm biến môi trường',
  CONTROLLER: 'Bộ điều khiển ESP32',
  CAMERA: 'AI Camera Node',
  ACTUATOR: 'Thiết bị chấp hành',
  AUDIO_MONITOR: 'Giám sát âm thanh',
  AUDIO: 'Giám sát âm thanh',
}

export function unwrapList(resp) {
  if (Array.isArray(resp)) return resp
  if (resp && Array.isArray(resp.items)) return resp.items
  if (resp && Array.isArray(resp.data)) return resp.data
  return []
}

export function isServiceUnavailableError(err) {
  if (!err) return false
  return (
    err.status === 503 ||
    err.status === 502 ||
    err.status === 504 ||
    err.code === 'SERVICE_UNAVAILABLE' ||
    /SERVICE_NOT_DEPLOYED|unavailable|unreachable/i.test(String(err.message || ''))
  )
}

export function normalizeUser(raw) {
  if (!raw) return null
  const roles = Array.isArray(raw.roles)
    ? raw.roles
    : raw.role
      ? [raw.role]
      : []

  const primaryRole = roles.includes('ADMIN')
    ? 'ADMIN'
    : roles.includes('TECHNICIAN')
      ? 'TECHNICIAN'
      : roles[0] || raw.role || 'FARM_OWNER'

  return {
    id: String(raw.id || raw.user_id || raw.userId || raw.technician_id || ''),
    name: raw.full_name || raw.fullName || raw.name || raw.email || 'Người dùng',
    email: raw.email || '',
    phone: raw.phone || raw.phone_number || '',
    status: String(raw.status || 'ACTIVE').toUpperCase(),
    role: primaryRole,
    roles: roles.length > 0 ? roles : [primaryRole],
    createdAt: raw.created_at || null,
  }
}

export function normalizeZone(raw) {
  if (!raw) return null
  return {
    id: String(raw.zone_id || raw.id || ''),
    code: raw.zone_code || raw.code || '--',
    name: raw.name || raw.zone_name || `Khu vực ${raw.zone_code || ''}`.trim(),
    farmId: String(raw.farm_id || raw.farmId || ''),
    status: String(raw.status || 'ACTIVE').toUpperCase(),
    floorNumber: raw.floor_number ?? raw.floorNumber ?? 1,
  }
}

export function normalizeFarm(raw, zones = []) {
  if (!raw) return null
  const id = String(raw.farm_id || raw.id || '')
  const normalizedZones = Array.isArray(zones) && zones.length > 0
    ? zones.map(normalizeZone).filter(Boolean)
    : Array.isArray(raw.zones)
      ? raw.zones.map(normalizeZone).filter(Boolean)
      : []

  return {
    id,
    farm_id: id,
    code: raw.farm_code || raw.code || '--',
    name: raw.farm_name || raw.name || 'Nhà yến chưa đặt tên',
    address: raw.address || raw.location || 'Chưa cập nhật địa chỉ',
    status: String(raw.status || 'ACTIVE').toUpperCase(),
    approvalStatus: String(raw.approval_status || raw.approvalStatus || 'APPROVED').toUpperCase(),
    rejectionReason: raw.rejection_reason || raw.rejectionReason || null,
    zoneCount: Number(raw.zone_count ?? normalizedZones.length ?? 0),
    deviceCount: Number(raw.device_count ?? raw.total_devices ?? 0),
    ownerId: raw.owner_id ? String(raw.owner_id) : null,
    ownerName: raw.owner_name || null,
    ownerPhone: raw.owner_phone || null,
    technicianId: raw.technician_id ? String(raw.technician_id) : null,
    technicianName: raw.technician_name || null,
    technicianEmail: raw.technician_email || null,
    createdAt: raw.created_at || null,
    zones: normalizedZones,
  }
}

export function normalizeDevice(raw, farmsMap = {}) {
  if (!raw) return null
  const id = String(raw.device_id || raw.id || '')
  const nodeId = raw.node_id || raw.code || raw.device_code || id
  const rawType = String(raw.device_type || raw.type || 'ENVIRONMENT_MONITOR').toUpperCase()
  const rawStatus = String(
    raw.status || (raw.is_online === true ? 'ONLINE' : raw.is_online === false ? 'OFFLINE' : 'OFFLINE'),
  ).toUpperCase()

  const status = ['ONLINE', 'ACTIVE', 'HEALTHY'].includes(rawStatus)
    ? 'ONLINE'
    : ['WARNING', 'DEGRADED'].includes(rawStatus)
      ? 'WARNING'
      : 'OFFLINE'

  const farmId = String(raw.farm_id || raw.farmId || '')
  const farmInfo = farmsMap[farmId] || {}
  const zoneId = raw.zone_id || raw.zoneId ? String(raw.zone_id || raw.zoneId) : ''

  return {
    id,
    deviceId: id,
    nodeId,
    name: raw.name || raw.device_name || nodeId || 'Thiết bị không tên',
    rawType,
    type: rawType.includes('CAMERA')
      ? 'CAMERA'
      : rawType.includes('CONTROLLER') || rawType.includes('CTRL')
        ? 'CONTROLLER'
        : rawType.includes('ACTUATOR')
          ? 'ACTUATOR'
          : rawType.includes('AUDIO')
            ? 'AUDIO_MONITOR'
            : 'ENVIRONMENT_MONITOR',
    typeLabel: raw.type_label || raw.typeLabel || DEVICE_TYPE_LABELS[rawType] || rawType,
    farmId,
    farmName: raw.farm_name || farmInfo.name || farmInfo.farm_name || 'Nhà yến',
    farmCode: farmInfo.code || farmInfo.farm_code || '--',
    zoneId,
    zoneName: raw.zone_name || raw.zoneName || (zoneId ? 'Khu vực' : 'Chưa phân bổ Zone'),
    isZoneAssigned: Boolean(zoneId),
    status,
    isActive: raw.is_active !== false,
    firmwareVersion: raw.firmware_version || raw.firmware || '--',
    ipAddress: raw.ip_address || '--',
    signal: raw.signal ?? raw.rssi ?? null,
    lastSeen: raw.last_seen || raw.lastSeen || raw.last_ping || raw.updated_at || null,
  }
}

export function normalizeTelemetry(raw) {
  if (!raw) return null
  const metrics = raw.metrics || raw
  const temp = metrics.temperature ?? metrics.temp
  const hum = metrics.humidity ?? metrics.hum
  const co2 = metrics.co2 ?? metrics.co2_ppm
  const light = metrics.light ?? metrics.lux ?? metrics.illuminance
  const audio = metrics.audio ?? metrics.audio_rms ?? metrics.sound_db

  return {
    temperature: temp != null ? Number(temp) : null,
    humidity: hum != null ? Number(hum) : null,
    co2: co2 != null ? Number(co2) : null,
    light: light != null ? Number(light) : null,
    audio: audio != null ? Number(audio) : null,
    timestamp:
      raw.receivedAt ||
      raw.received_at ||
      raw.timestamp ||
      raw.recorded_at ||
      new Date().toISOString(),
    deviceId: raw.deviceId || raw.device_id || null,
  }
}

export function normalizeAlert(raw) {
  if (!raw) return null
  const rawSeverity = String(raw.severity || 'INFO').toUpperCase()
  const severity = ['CRITICAL', 'DANGER', 'HIGH'].includes(rawSeverity)
    ? 'CRITICAL'
    : ['WARNING', 'WARN', 'MEDIUM'].includes(rawSeverity)
      ? 'WARNING'
      : 'INFO'

  const rawStatus = String(raw.status || (raw.acknowledged ? 'ACKNOWLEDGED' : 'OPEN')).toUpperCase()
  const status =
    rawStatus === 'ACTIVE'
      ? 'OPEN'
      : rawStatus

  return {
    id: String(raw.id || raw.alert_id || ''),
    severity,
    status,
    title: raw.title || raw.message || raw.alert_type || 'Cảnh báo hệ thống',
    message: raw.message || raw.title || raw.description || 'Cảnh báo hệ thống',
    description: raw.description || raw.detail || '',
    source: raw.source || raw.alert_type || 'IoT/AI',
    farmId: String(raw.farmId || raw.farm_id || ''),
    farmName: raw.farmName || raw.farm_name || 'Nhà yến',
    zoneName: raw.zoneName || raw.zone_name || '',
    createdAt: raw.created_at || raw.timestamp || new Date().toISOString(),
  }
}

export function normalizeCamera(raw) {
  if (!raw) return null
  const id = String(raw.node_id || raw.camera_id || raw.id || '')
  const rawStatus = String(raw.status || 'OFFLINE').toUpperCase()
  const status = ['ONLINE', 'RUNNING', 'ACTIVE'].includes(rawStatus) ? 'ONLINE' : 'OFFLINE'
  return {
    id,
    deviceId: String(raw.device_id || raw.id || id),
    name: raw.name || id || 'Camera AI',
    farmId: String(raw.farm_id || raw.farmId || ''),
    zoneId: raw.zone_id ? String(raw.zone_id) : '',
    status,
    counts: raw.counts || null,
    fps: raw.fps ?? null,
    detections: Array.isArray(raw.detections) ? raw.detections : [],
  }
}

export function normalizeAnalyticsSummary(raw) {
  if (!raw) return null
  const bp = raw.birdPerformance || raw
  const entries = bp.entries ?? raw.total_entries ?? 0
  const exits = bp.exits ?? raw.total_exits ?? 0
  const difference = bp.difference ?? raw.net_count ?? (entries - exits)

  return {
    farmId: raw.farmId || raw.farm_id || '',
    farmName: raw.farmName || raw.farm_name || '',
    period: raw.period || 'today',
    birdPerformance: {
      entries: Number(entries || 0),
      exits: Number(exits || 0),
      difference: Number(difference || 0),
      returnRate: bp.returnRate ?? bp.return_rate ?? null,
      change: bp.change ?? null,
    },
    microClimateScores: Array.isArray(raw.microClimateScores) ? raw.microClimateScores : [],
    alertDistribution: Array.isArray(raw.alertDistribution) ? raw.alertDistribution : [],
    yieldSummary: raw.yieldSummary || null,
    avgTemperature: raw.avg_temperature ?? null,
    avgHumidity: raw.avg_humidity ?? null,
    alertCount:
      raw.alert_count ??
      (Array.isArray(raw.alertDistribution)
        ? raw.alertDistribution.reduce((s, item) => s + Number(item.count || 0), 0)
        : 0),
    predatorEvents: raw.predator_events ?? 0,
    hasDataGaps: Boolean(raw.hasDataGaps),
  }
}

export function normalizeAnalyticsTrends(raw) {
  if (!raw) {
    return {
      hourlyBirdActivity: [],
      birdTrendAnalytics: [],
      environmentComparison: [],
      alertTrend: [],
      yieldTrend: [],
    }
  }
  if (Array.isArray(raw)) {
    return {
      hourlyBirdActivity: [],
      birdTrendAnalytics: raw.map((r) => ({
        label: r.date || r.label || '--',
        entries: r.entries ?? null,
        exits: r.exits ?? null,
        avgTemp: r.avg_temp ?? null,
        avgHumidity: r.avg_humidity ?? null,
      })),
      environmentComparison: [],
      alertTrend: [],
      yieldTrend: [],
    }
  }
  return {
    hourlyBirdActivity: Array.isArray(raw.hourlyBirdActivity) ? raw.hourlyBirdActivity : [],
    birdTrendAnalytics: Array.isArray(raw.birdTrendAnalytics) ? raw.birdTrendAnalytics : [],
    environmentComparison: Array.isArray(raw.environmentComparison) ? raw.environmentComparison : [],
    alertTrend: Array.isArray(raw.alertTrend) ? raw.alertTrend : [],
    yieldTrend: Array.isArray(raw.yieldTrend) ? raw.yieldTrend : [],
  }
}

export function normalizeSystemServices(healthData, { managementOk = true, alertsOk = false } = {}) {
  const isGatewayUp = Boolean(healthData && healthData.status === 'ok')
  const upstreams = healthData?.upstreams || {}
  const isRemoteUpstream = (key) =>
    typeof upstreams[key] === 'string' &&
    upstreams[key].length > 0 &&
    !upstreams[key].includes('127.0.0.1') &&
    !upstreams[key].includes('localhost')

  const iotDeployed = isGatewayUp && isRemoteUpstream('iot')
  const aiDeployed = isGatewayUp && isRemoteUpstream('ai')
  const notifDeployed = isGatewayUp && (alertsOk || isRemoteUpstream('notification'))
  const analyticsDeployed = isGatewayUp && isRemoteUpstream('analytics')

  return [
    {
      id: 'api-gateway',
      name: 'API Gateway (:8000)',
      description: 'JWT Auth, RBAC & Reverse Proxy',
      status: isGatewayUp ? 'HEALTHY' : 'DOWN',
    },
    {
      id: 'management',
      name: 'Management Service (:8001)',
      description: 'Farm, Zone, Device, Users & Technicians',
      status: managementOk ? 'HEALTHY' : 'DOWN',
    },
    {
      id: 'iot',
      name: 'IoT Service (:8002)',
      description: 'MQTT, Device Presence, Telemetry & Relay',
      status: iotDeployed ? 'HEALTHY' : 'PLANNED',
    },
    {
      id: 'ai-vision',
      name: 'AI Vision Service (:8003)',
      description: 'Camera AI, Đếm chim & Phát hiện thiên địch',
      status: aiDeployed ? 'HEALTHY' : 'PLANNED',
    },
    {
      id: 'notification',
      name: 'Notification Service (:8004)',
      description: 'Cảnh báo thời gian thực & Thông báo',
      status: notifDeployed ? (alertsOk ? 'HEALTHY' : 'DOWN') : 'PLANNED',
    },
    {
      id: 'analytics',
      name: 'Analytics Service (:8005)',
      description: 'Tổng hợp số liệu & Phân tích xu hướng',
      status: analyticsDeployed ? 'HEALTHY' : 'PLANNED',
    },
  ]
}
