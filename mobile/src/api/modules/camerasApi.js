import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

const MOCK_CAMERAS = [
  {
    id: 'CAM-01',
    node_id: 'CAM-01',
    name: 'Camera AI Lối Vào',
    farm_id: 'farm-binh-an',
    zone_id: 'zone-1',
    status: 'ONLINE',
    fps: 24,
    counts: { entries: 248, exits: 221, net: 27 },
    detections: [
      { id: 'd1', class_name: 'swiftlet', confidence: 0.94 },
      { id: 'd2', class_name: 'swiftlet', confidence: 0.89 },
    ],
  },
  {
    id: 'CAM-02',
    node_id: 'CAM-02',
    name: 'Camera AI Chuồng Lượn',
    farm_id: 'farm-hung-phat',
    zone_id: 'zone-5',
    status: 'ONLINE',
    fps: 22,
    counts: { entries: 180, exits: 170, net: 10 },
    detections: [{ id: 'd3', class_name: 'swiftlet', confidence: 0.91 }],
  },
]

const MOCK_EVENTS = [
  {
    id: 'ev-1',
    event_type: 'PREDATOR_DETECTED',
    camera_id: 'CAM-01',
    confidence: 0.92,
    detail: 'Phát hiện thiên địch gần cửa ra vào',
    timestamp: new Date(Date.now() - 1800000).toISOString(),
  },
  {
    id: 'ev-2',
    event_type: 'FLOCK_ANOMALY',
    camera_id: 'CAM-02',
    confidence: 0.85,
    detail: 'Mật độ chim vào tăng đột biến khung giờ chiều',
    timestamp: new Date(Date.now() - 3600000).toISOString(),
  },
]

export const camerasApi = {
  list: async (params = {}) => (isMockMode() ? [...MOCK_CAMERAS] : apiClient.get(ENDPOINTS.AI.CAMERAS, { params })),

  getCameraStatus: async (id) => {
    if (isMockMode()) {
      const cam = MOCK_CAMERAS.find((c) => c.id === id || c.node_id === id)
      return cam || { id, status: 'OFFLINE' }
    }
    return apiClient.get(ENDPOINTS.AI.CAMERA_STATUS(id))
  },

  detail: async (id) =>
    isMockMode()
      ? MOCK_CAMERAS.find((c) => c.id === id || c.node_id === id)
      : apiClient.get(ENDPOINTS.AI.CAMERA_DETAIL(id)),

  getLatestCounts: async (id) =>
    isMockMode()
      ? MOCK_CAMERAS.find((c) => c.id === id || c.node_id === id)?.counts || {}
      : apiClient.get(ENDPOINTS.AI.CAMERA_COUNTS_LATEST(id)),

  getBirdCountHistory: async (id, params = {}) =>
    isMockMode() ? [] : apiClient.get(ENDPOINTS.AI.CAMERA_COUNTS_HISTORY(id), { params }),

  getLatestDetections: async (id) =>
    isMockMode()
      ? MOCK_CAMERAS.find((c) => c.id === id || c.node_id === id)?.detections || []
      : apiClient.get(ENDPOINTS.AI.CAMERA_DETECTIONS_LATEST(id)),

  getEvents: async (params = {}) =>
    isMockMode() ? [...MOCK_EVENTS] : apiClient.get(ENDPOINTS.AI.EVENTS, { params }),
}

export default camerasApi
