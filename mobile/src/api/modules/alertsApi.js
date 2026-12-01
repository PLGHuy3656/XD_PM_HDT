import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

let mockAlerts = [
  {
    id: 'a1',
    severity: 'CRITICAL',
    status: 'OPEN',
    title: 'Nhiệt độ vượt ngưỡng',
    message: 'Nhiệt độ Tầng 2 đạt 33.4°C (vượt ngưỡng 31°C)',
    farm_id: 'farm-binh-an',
    farm_name: 'Nhà Yến Bình An',
    created_at: new Date(Date.now() - 300000).toISOString(),
  },
  {
    id: 'a2',
    severity: 'WARNING',
    status: 'OPEN',
    title: 'Độ ẩm thấp bất thường',
    message: 'Độ ẩm Tầng 1 giảm xuống 66%',
    farm_id: 'farm-binh-an',
    farm_name: 'Nhà Yến Bình An',
    created_at: new Date(Date.now() - 900000).toISOString(),
  },
  {
    id: 'a3',
    severity: 'WARNING',
    status: 'ACKNOWLEDGED',
    title: 'Phát hiện động vật xâm nhập',
    message: 'Camera AI phát hiện đối tượng lạ tại lối vào Khu A',
    farm_id: 'farm-hung-phat',
    farm_name: 'Nhà Yến Hưng Phát',
    created_at: new Date(Date.now() - 3600000).toISOString(),
  },
  {
    id: 'a4',
    severity: 'INFO',
    status: 'RESOLVED',
    title: 'Thiết bị kết nối lại',
    message: 'SWC-DEMO-NODE-001 đã đồng bộ dữ liệu trở lại',
    farm_id: 'farm-binh-an',
    farm_name: 'Nhà Yến Bình An',
    created_at: new Date(Date.now() - 7200000).toISOString(),
  },
]

const MOCK_NOTIFICATIONS = [
  {
    id: 'n1',
    title: 'Cảnh báo nhiệt độ Tầng 2',
    message: 'Nhiệt độ vượt 31°C tại Nhà Yến Bình An',
    severity: 'CRITICAL',
    is_read: false,
    created_at: new Date(Date.now() - 250000).toISOString(),
  },
  {
    id: 'n2',
    title: 'Báo cáo đàn chim hôm nay',
    message: 'Chênh lệch lưu trú +37 cá thể tại Nhà Yến Bình An',
    severity: 'INFO',
    is_read: true,
    created_at: new Date(Date.now() - 5400000).toISOString(),
  },
]

export const alertsApi = {
  list: async (params = {}) => {
    if (isMockMode()) {
      let result = [...mockAlerts]
      if (params?.farmId || params?.farm_id) {
        const fid = params.farmId || params.farm_id
        result = result.filter((a) => a.farm_id === fid)
      }
      if (params?.status) {
        const st = String(params.status).toUpperCase()
        result = result.filter((a) => String(a.status).toUpperCase() === st)
      }
      if (params?.severity) {
        const sv = String(params.severity).toUpperCase()
        result = result.filter((a) => String(a.severity).toUpperCase() === sv)
      }
      return result
    }
    return apiClient.get(ENDPOINTS.ALERTS.LIST, { params })
  },
  getAlerts: async (params = {}) => alertsApi.list(params),

  detail: async (id) =>
    isMockMode() ? mockAlerts.find((a) => a.id === id) : apiClient.get(ENDPOINTS.ALERTS.DETAIL(id)),

  acknowledge: async (id, data = {}) => {
    if (isMockMode()) {
      mockAlerts = mockAlerts.map((a) => (a.id === id ? { ...a, status: 'ACKNOWLEDGED' } : a))
      return mockAlerts.find((a) => a.id === id)
    }
    return apiClient.post(ENDPOINTS.ALERTS.ACKNOWLEDGE(id), data)
  },

  resolve: async (id, data = {}) => {
    if (isMockMode()) {
      mockAlerts = mockAlerts.map((a) => (a.id === id ? { ...a, status: 'RESOLVED' } : a))
      return mockAlerts.find((a) => a.id === id)
    }
    return apiClient.post(ENDPOINTS.ALERTS.RESOLVE(id), data)
  },

  getNotifications: async (params = {}) => {
    if (isMockMode()) return [...MOCK_NOTIFICATIONS]
    return apiClient.get(ENDPOINTS.NOTIFICATIONS.LIST, { params })
  },

  markNotificationRead: async (id) => {
    if (isMockMode()) return { status: 'ok' }
    return apiClient.post(ENDPOINTS.NOTIFICATIONS.MARK_READ(id), {})
  },

  markAllNotificationsRead: async () => {
    if (isMockMode()) return { status: 'ok' }
    return apiClient.post(ENDPOINTS.NOTIFICATIONS.READ_ALL, {})
  },
}

export default alertsApi
