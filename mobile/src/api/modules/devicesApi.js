import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

let MOCK_DEVICES = [
  {
    id: 'dev-1',
    node_id: 'SWC-DEMO-NODE-001',
    name: 'ESP32 Môi trường Tầng 1',
    device_type: 'ENVIRONMENT_MONITOR',
    farm_id: 'farm-binh-an',
    zone_id: 'zone-1',
    zone_name: 'Tầng 1 - Phòng máy',
    status: 'ONLINE',
    firmware_version: '2.1.4',
    ip_address: '192.168.1.45',
    last_seen: new Date().toISOString(),
  },
  {
    id: 'dev-2',
    node_id: 'CAM-01',
    name: 'Camera AI Lối Vào',
    device_type: 'CAMERA',
    farm_id: 'farm-binh-an',
    zone_id: 'zone-1',
    zone_name: 'Tầng 1 - Phòng máy',
    status: 'ONLINE',
    firmware_version: '1.8.0',
    ip_address: '192.168.1.46',
    last_seen: new Date().toISOString(),
  },
  {
    id: 'dev-3',
    node_id: 'SWC-CTRL-002',
    name: 'ESP32 Controller Tầng 2',
    device_type: 'CONTROLLER',
    farm_id: 'farm-binh-an',
    zone_id: 'zone-2',
    zone_name: 'Tầng 2 - Làm tổ',
    status: 'OFFLINE',
    firmware_version: '2.1.2',
    ip_address: '192.168.1.48',
    last_seen: new Date(Date.now() - 3600000).toISOString(),
  },
  {
    id: 'dev-4',
    node_id: 'SWC-AUDIO-001',
    name: 'Audio Node Chuồng Lượn',
    device_type: 'AUDIO_MONITOR',
    farm_id: 'farm-binh-an',
    zone_id: '',
    status: 'ONLINE',
    firmware_version: '1.3.1',
    ip_address: '192.168.1.50',
    last_seen: new Date().toISOString(),
  },
  {
    id: 'dev-5',
    node_id: 'SWC-DEMO-NODE-002',
    name: 'ESP32 Môi trường Khu A',
    device_type: 'ENVIRONMENT_MONITOR',
    farm_id: 'farm-hung-phat',
    zone_id: 'zone-4',
    zone_name: 'Khu A - Lối vào',
    status: 'ONLINE',
    firmware_version: '2.1.4',
    ip_address: '192.168.2.20',
    last_seen: new Date().toISOString(),
  },
  {
    id: 'dev-6',
    node_id: 'CAM-02',
    name: 'Camera AI Khu B',
    device_type: 'CAMERA',
    farm_id: 'farm-hung-phat',
    zone_id: 'zone-5',
    zone_name: 'Khu B - Sinh sản',
    status: 'ONLINE',
    firmware_version: '1.8.0',
    ip_address: '192.168.2.21',
    last_seen: new Date().toISOString(),
  },
]

export const devicesApi = {
  list: async (params = {}) => {
    if (isMockMode()) {
      let result = [...MOCK_DEVICES]
      if (params?.farm_id) result = result.filter((d) => d.farm_id === params.farm_id)
      return result
    }
    return apiClient.get(ENDPOINTS.DEVICES.LIST, { params })
  },
  getDevices: async (params = {}) => devicesApi.list(params),

  detail: async (id) =>
    isMockMode() ? MOCK_DEVICES.find((d) => d.id === id) : apiClient.get(ENDPOINTS.DEVICES.DETAIL(id)),

  createDevice: async (payload) => {
    if (isMockMode()) {
      const created = {
        id: `dev-${Date.now()}`,
        node_id: payload.node_id,
        name: payload.name,
        device_type: payload.device_type || 'ENVIRONMENT_MONITOR',
        farm_id: payload.farm_id,
        zone_id: payload.zone_id || '',
        status: 'ONLINE',
        firmware_version: '2.1.4',
        last_seen: new Date().toISOString(),
      }
      MOCK_DEVICES = [created, ...MOCK_DEVICES]
      return created
    }
    return apiClient.post(ENDPOINTS.DEVICES.LIST, payload)
  },

  updateDevice: async (deviceId, payload) => {
    if (isMockMode()) {
      MOCK_DEVICES = MOCK_DEVICES.map((d) => (d.id === deviceId ? { ...d, ...payload } : d))
      return MOCK_DEVICES.find((d) => d.id === deviceId)
    }
    return apiClient.put(ENDPOINTS.DEVICES.DETAIL(deviceId), payload)
  },

  updateDeviceZone: async (deviceId, zoneId) => {
    if (isMockMode()) {
      MOCK_DEVICES = MOCK_DEVICES.map((d) =>
        d.id === deviceId ? { ...d, zone_id: zoneId || '' } : d,
      )
      return MOCK_DEVICES.find((d) => d.id === deviceId)
    }
    return apiClient.patch(ENDPOINTS.DEVICES.ZONE(deviceId), { zone_id: zoneId || null })
  },

  deleteDevice: async (deviceId) => {
    if (isMockMode()) {
      MOCK_DEVICES = MOCK_DEVICES.filter((d) => d.id !== deviceId)
      return null
    }
    return apiClient.delete(ENDPOINTS.DEVICES.DETAIL(deviceId))
  },

  getPresence: async (deviceId) => {
    if (isMockMode()) {
      if (deviceId) {
        const d = MOCK_DEVICES.find((item) => item.id === deviceId || item.node_id === deviceId)
        return { device_id: deviceId, status: d?.status || 'OFFLINE', last_seen: d?.last_seen }
      }
      return MOCK_DEVICES.reduce((acc, d) => ({ ...acc, [d.id]: d.status === 'ONLINE' }), {})
    }
    return apiClient.get(deviceId ? ENDPOINTS.DEVICES.PRESENCE_DEVICE(deviceId) : ENDPOINTS.DEVICES.PRESENCE_ALL)
  },

  sendRelayCommand: async (deviceId, body) => {
    if (isMockMode()) {
      return {
        status: 'SENT',
        command_id: `cmd-${Date.now()}`,
        device_id: deviceId,
        ...body,
      }
    }
    return apiClient.post(ENDPOINTS.DEVICES.COMMAND_RELAY(deviceId), body)
  },

  sendConfigCommand: async (deviceId, body) => {
    if (isMockMode()) {
      return {
        status: 'SENT',
        command_id: `cfg-${Date.now()}`,
        device_id: deviceId,
        ...body,
      }
    }
    return apiClient.post(ENDPOINTS.DEVICES.COMMAND_CONFIG(deviceId), body)
  },

  getCommands: async (deviceId, limit = 10) => {
    if (isMockMode()) {
      return [
        {
          command_id: 'cmd-mock-1',
          command_type: 'RELAY',
          status: 'ACKED',
          created_at: new Date(Date.now() - 120000).toISOString(),
        },
      ]
    }
    return apiClient.get(ENDPOINTS.DEVICES.COMMANDS(deviceId), { params: { limit } })
  },
}

export default devicesApi
