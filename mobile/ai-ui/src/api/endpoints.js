/**
 * Real Gateway endpoints for SwiftletCare Mobile AI UI (INT05).
 * Aligned 100% with `frontend/src/api/endpoints.js`.
 */
export const ENDPOINTS = {
  AUTH: {
    LOGIN: '/api/auth/login',
    ME: '/api/auth/me',
  },
  FARMS: {
    LIST: '/api/farms',
    ZONES: (farmId) => `/api/farms/${farmId}/zones`,
  },
  DEVICES: {
    LIST: '/api/devices',
  },
  AI: {
    CAMERAS: '/api/v1/ai/cameras',
    CAMERA_STATUS: (cameraId) => `/api/v1/ai/cameras/${cameraId}/status`,
    CAMERA_COUNTS_LATEST: (cameraId) => `/api/v1/ai/cameras/${cameraId}/counts/latest`,
    CAMERA_DETECTIONS_LATEST: (cameraId) => `/api/v1/ai/cameras/${cameraId}/detections/latest`,
    CAMERA_FRAME_JPEG: (cameraId) => `/api/v1/ai/cameras/${cameraId}/frame.jpg`,
    CAMERA_SESSION: (cameraId) => `/api/v1/ai/cameras/${cameraId}/session`,
    CAMERA_SESSION_STOP: (cameraId) => `/api/v1/ai/cameras/${cameraId}/session/stop`,
    CAMERA_FILTER: (cameraId) => `/api/v1/ai/cameras/${cameraId}/filter`,
    CAMERA_VIDEO: (cameraId) => `/api/v1/ai/cameras/${cameraId}/video`,
    FARM_EVENTS: (farmId) => `/api/v1/ai/farms/${farmId}/events`,
  },
  SYSTEM: {
    HEALTH: '/health',
  },
}

export default ENDPOINTS
