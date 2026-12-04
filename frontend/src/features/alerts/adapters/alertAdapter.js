import { alerts as ownerAlertsMock } from '../../../components/features/farm-owner/alerts/alertsMockData.js'

// Same 4-level scale as the alert filters, Analytics and the Notification alert API (INT05-R3).
const SEVERITY_ALIASES = {
  CRITICAL: 'CRITICAL',
  DANGER: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  WARNING: 'MEDIUM',
  WARN: 'MEDIUM',
  LOW: 'LOW',
  INFO: 'LOW',
}

function formatTime(value) {
  if (!value) return ''
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
}

/**
 * Normalizes alert entity from API or mock into the fields AlertList / AlertDetailPanel render.
 * @param {any} raw
 * @returns {any}
 */
export function normalizeAlert(raw) {
  if (!raw) return null

  const severity = SEVERITY_ALIASES[String(raw.severity || 'LOW').toUpperCase()] || 'LOW'
  const timestamp = raw.timestamp || raw.createdAt || raw.created_at || ''
  const confidence = raw.confidence ?? null

  return {
    id: raw.id || raw.alert_id || 'ALT-0000',
    severity,
    status: raw.status || (raw.acknowledged ? 'ACKNOWLEDGED' : 'OPEN'),
    source: raw.source || raw.alert_type || 'System',
    type: raw.type || raw.eventType || 'ENVIRONMENT',
    title: raw.title || raw.message || 'Cảnh báo hệ thống',
    description: raw.description || raw.detail || '',
    farmId: raw.farmId || raw.farm_id || '',
    farmName: raw.farmName || raw.farm_name || '',
    zoneId: raw.zoneId || raw.zone_id || '',
    zoneName: raw.zoneName || raw.zone_name || 'Chưa phân bổ khu vực',
    device: raw.device || raw.deviceName || raw.deviceId || raw.cameraId || '',
    confidence: confidence === '' ? null : confidence,
    value: raw.value ?? null,
    threshold: raw.threshold ?? null,
    timestamp,
    time: raw.time || formatTime(timestamp),
    timeAgo: raw.timeAgo || raw.time || formatTime(timestamp),
    acknowledgedBy: raw.acknowledgedBy || null,
    resolvedBy: raw.resolvedBy || null,
    resolutionNote: raw.resolutionNote || null,
  }
}

export function getMockAlerts() {
  return ownerAlertsMock.map(normalizeAlert)
}
