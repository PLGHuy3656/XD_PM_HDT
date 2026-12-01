export const ENDPOINTS = {
  AUTH: {
    LOGIN: '/api/auth/login',
    LOGOUT: '/api/auth/logout',
    ME: '/api/auth/me',
    REGISTER: '/api/auth/register',
  },
  USERS: {
    LIST: '/api/users',
    DETAIL: (id) => `/api/users/${id}`,
    STATUS: (id) => `/api/users/${id}/status`,
  },
  FARMS: {
    LIST: '/api/farms',
    DETAIL: (id) => `/api/farms/${id}`,
    APPROVE: (id) => `/api/farms/${id}/approve`,
    REJECT: (id) => `/api/farms/${id}/reject`,
    ZONES: (id) => `/api/farms/${id}/zones`,
    ZONE_DETAIL: (id) => `/api/zones/${id}`,
  },
  DEVICES: {
    LIST: '/api/devices',
    DETAIL: (id) => `/api/devices/${id}`,
    ZONE: (id) => `/api/devices/${id}/zone`,
    PRESENCE_ALL: '/api/iot/devices/presence',
    PRESENCE_DEVICE: (id) => `/api/iot/devices/${id}/presence`,
    COMMAND_RELAY: (id) => `/api/iot/devices/${id}/commands/relay`,
    COMMAND_CONFIG: (id) => `/api/iot/devices/${id}/commands/config`,
    COMMANDS: (id) => `/api/iot/devices/${id}/commands`,
  },
  TELEMETRY: {
    FARM_LATEST: (farmId) => `/api/iot/farms/${farmId}/telemetry/latest`,
    FARM_HISTORY: (farmId) => `/api/iot/farms/${farmId}/telemetry`,
    DEVICE_LATEST: (deviceId) => `/api/iot/devices/${deviceId}/telemetry/latest`,
    DEVICE_HISTORY: (deviceId) => `/api/iot/devices/${deviceId}/telemetry`,
  },
  AI: {
    CAMERAS: '/api/v1/ai/cameras',
    CAMERA_DETAIL: (id) => `/api/v1/ai/cameras/${id}`,
    CAMERA_STATUS: (id) => `/api/v1/ai/cameras/${id}/status`,
    CAMERA_COUNTS_LATEST: (id) => `/api/v1/ai/cameras/${id}/counts/latest`,
    CAMERA_COUNTS_HISTORY: (id) => `/api/v1/ai/cameras/${id}/counts`,
    CAMERA_DETECTIONS_LATEST: (id) => `/api/v1/ai/cameras/${id}/detections/latest`,
    EVENTS: '/api/v1/ai/events',
    EVENT_DETAIL: (id) => `/api/v1/ai/events/${id}`,
  },
  ALERTS: {
    LIST: '/api/v1/alerts',
    DETAIL: (id) => `/api/v1/alerts/${id}`,
    ACKNOWLEDGE: (id) => `/api/v1/alerts/${id}/acknowledge`,
    RESOLVE: (id) => `/api/v1/alerts/${id}/resolve`,
  },
  NOTIFICATIONS: {
    LIST: '/api/v1/notifications',
    MARK_READ: (id) => `/api/v1/notifications/${id}/read`,
    READ_ALL: '/api/v1/notifications/read-all',
  },
  ANALYTICS: {
    FARM_SUMMARY: (farmId) => `/api/v1/analytics/farms/${farmId}/summary`,
    FARM_TRENDS: (farmId) => `/api/v1/analytics/farms/${farmId}/trends`,
    TRENDS: '/api/v1/analytics/trends',
  },
  TECHNICIANS: {
    LIST: '/api/technicians',
    DETAIL: (id) => `/api/technicians/${id}`,
    DASHBOARD: (id) => `/api/technicians/${id}/dashboard`,
    FARMS: (id) => `/api/technicians/${id}/farms`,
    FARM_DETAIL: (id, farmId) => `/api/technicians/${id}/farms/${farmId}`,
    FARM_DEVICES: (techId, farmId) => `/api/technicians/${techId}/farms/${farmId}/devices`,
    FARM_DEVICE_DETAIL: (techId, farmId, deviceId) =>
      `/api/technicians/${techId}/farms/${farmId}/devices/${deviceId}`,
    ASSIGN_FARM: (techId, farmId) => `/api/technicians/${techId}/farms/${farmId}/assign`,
  },
  SYSTEM: {
    HEALTH: '/health',
  },
}

export default ENDPOINTS
