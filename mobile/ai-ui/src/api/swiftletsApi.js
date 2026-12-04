import apiClient, { ApiError, getAuthToken } from './apiClient.js'
import { ENDPOINTS } from './endpoints.js'

export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024

function extractList(raw) {
  if (Array.isArray(raw)) return raw
  if (Array.isArray(raw?.items)) return raw.items
  if (Array.isArray(raw?.data)) return raw.data
  return []
}

export function normalizeFarm(raw) {
  const id = String(raw?.farm_id || raw?.id || '')
  const code = String(raw?.farm_code || raw?.code || '')
  const name = String(raw?.farm_name || raw?.name || code || 'Nhà yến')
  return {
    id,
    code,
    name,
    address: raw?.address || '',
    status: raw?.status || 'ACTIVE',
    displayLabel: code ? `${code} · ${name}` : name,
  }
}

export function normalizeZone(raw) {
  const id = String(raw?.zone_id || raw?.id || '')
  const code = String(raw?.zone_code || raw?.code || '')
  const name = String(raw?.name || raw?.zone_name || code || 'Khu vực')
  return {
    id,
    farmId: String(raw?.farm_id || raw?.farmId || ''),
    code,
    name,
  }
}

export function normalizeCamera(raw) {
  const id = String(
    raw?.node_id || raw?.code || raw?.camera_id || raw?.cameraId || raw?.id || raw?.device_id || '',
  )
  const code = String(raw?.node_id || raw?.code || raw?.device_code || id)
  const name = String(raw?.name || raw?.device_name || raw?.camera_name || code)
  return {
    id,
    deviceId: raw?.device_id || raw?.id || null,
    code,
    name,
    farmId: String(raw?.farm_id || raw?.farmId || ''),
    zoneId: raw?.zone_id || raw?.zoneId || null,
    zoneName: raw?.zone_name || raw?.zoneName || '',
    displayLabel: `${code} · ${name}`,
  }
}

export const authApi = {
  async login(email, password) {
    return apiClient.post(
      ENDPOINTS.AUTH.LOGIN,
      { email: String(email || '').trim(), password },
      { skipAuth: true },
    )
  },

  async me(options = {}) {
    return apiClient.get(ENDPOINTS.AUTH.ME, options)
  },
}

export const farmsApi = {
  async getFarms(options = {}) {
    const data = await apiClient.get(ENDPOINTS.FARMS.LIST, options)
    return extractList(data).map(normalizeFarm)
  },

  async getFarmZones(farmId, options = {}) {
    const data = await apiClient.get(ENDPOINTS.FARMS.ZONES(farmId), options)
    return extractList(data).map(normalizeZone)
  },
}

export const camerasApi = {
  /**
   * Mirrors `frontend/src/features/cameras/hooks/useCameras.js`:
   * Queries farm-scoped devices filtered to `CAMERA` (permitted for FARM_OWNER),
   * with fallback to `/api/v1/ai/cameras` if needed.
   */
  async getCamerasByFarm(farmId, options = {}) {
    try {
      const data = await apiClient.get(ENDPOINTS.DEVICES.LIST, {
        ...options,
        params: { farm_id: farmId },
      })
      return extractList(data)
        .filter((d) => String(d.device_type || d.type || '').toUpperCase() === 'CAMERA')
        .map(normalizeCamera)
    } catch (err) {
      if (err instanceof ApiError && (err.isForbidden || err.isNotFound)) {
        const fallback = await apiClient.get(ENDPOINTS.AI.CAMERAS, options)
        return extractList(fallback)
          .map(normalizeCamera)
          .filter((c) => !c.farmId || c.farmId === farmId)
      }
      throw err
    }
  },

  async getCameraStatus(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_STATUS(cameraId), options)
  },

  async getLatestBirdCounts(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_COUNTS_LATEST(cameraId), options)
  },

  async getLatestDetections(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_DETECTIONS_LATEST(cameraId), options)
  },

  /**
   * Fetches latest JPEG frame strictly via Authorization: Bearer header (never query-string JWT).
   */
  async fetchFrameBlob(cameraId, { signal } = {}) {
    const token = getAuthToken()
    const resp = await fetch(ENDPOINTS.AI.CAMERA_FRAME_JPEG(cameraId), {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
      signal,
    })
    if (!resp.ok) return null
    const blob = await resp.blob()
    return blob && blob.size > 0 ? blob : null
  },

  async startSession(cameraId, mode, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_SESSION(cameraId), { mode }, options)
  },

  async stopSession(cameraId, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_SESSION_STOP(cameraId), {}, options)
  },

  async setCameraFilter(cameraId, strict, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_FILTER(cameraId), { strict: Boolean(strict) }, options)
  },

  async uploadVideo(cameraId, file) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_VIDEO(cameraId), file, {
      headers: { 'Content-Type': 'video/mp4' },
      timeout: 180000,
    })
  },

  async getFarmEvents(farmId, limit = 20, options = {}) {
    const data = await apiClient.get(ENDPOINTS.AI.FARM_EVENTS(farmId), {
      ...options,
      params: { limit },
    })
    return extractList(data)
  },
}
