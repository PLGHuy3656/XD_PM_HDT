import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

let MOCK_FARMS = [
  {
    farm_id: 'farm-binh-an',
    farm_code: 'FARM-001',
    farm_name: 'Nhà Yến Bình An',
    address: '123 Đường Yến, Đồng Nai',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    zone_count: 3,
    device_count: 4,
    owner_name: 'Nguyễn Văn An',
    technician_id: 'u2',
    technician_name: 'Trần Minh Khang',
  },
  {
    farm_id: 'farm-hung-phat',
    farm_code: 'FARM-002',
    farm_name: 'Nhà Yến Hưng Phát',
    address: '456 Lộ Yến, Bình Dương',
    status: 'ACTIVE',
    approval_status: 'APPROVED',
    zone_count: 2,
    device_count: 2,
    owner_name: 'Nguyễn Văn An',
    technician_id: 'u2',
    technician_name: 'Trần Minh Khang',
  },
  {
    farm_id: 'farm-mien-tay',
    farm_code: 'FARM-003',
    farm_name: 'Nhà Yến Cà Mau 03',
    address: '78 Kênh Rạch Gốc, Cà Mau',
    status: 'ACTIVE',
    approval_status: 'PENDING',
    zone_count: 0,
    device_count: 0,
    owner_name: 'Nguyễn Văn An',
  },
]

let MOCK_ZONES = {
  'farm-binh-an': [
    { zone_id: 'zone-1', zone_code: 'Z01', name: 'Tầng 1 - Phòng máy', farm_id: 'farm-binh-an', status: 'ACTIVE' },
    { zone_id: 'zone-2', zone_code: 'Z02', name: 'Tầng 2 - Làm tổ', farm_id: 'farm-binh-an', status: 'ACTIVE' },
    { zone_id: 'zone-3', zone_code: 'Z03', name: 'Chuồng lượn mái', farm_id: 'farm-binh-an', status: 'MAINTENANCE' },
  ],
  'farm-hung-phat': [
    { zone_id: 'zone-4', zone_code: 'Z01', name: 'Khu A - Lối vào', farm_id: 'farm-hung-phat', status: 'ACTIVE' },
    { zone_id: 'zone-5', zone_code: 'Z02', name: 'Khu B - Sinh sản', farm_id: 'farm-hung-phat', status: 'ACTIVE' },
  ],
}

export const farmsApi = {
  list: async () => (isMockMode() ? [...MOCK_FARMS] : apiClient.get(ENDPOINTS.FARMS.LIST)),
  getFarms: async () => farmsApi.list(),

  detail: async (id) =>
    isMockMode() ? MOCK_FARMS.find((f) => f.farm_id === id) : apiClient.get(ENDPOINTS.FARMS.DETAIL(id)),
  getFarmById: async (id) => farmsApi.detail(id),

  zones: async (farmId) =>
    isMockMode() ? [...(MOCK_ZONES[farmId] || [])] : apiClient.get(ENDPOINTS.FARMS.ZONES(farmId)),
  getFarmZones: async (farmId) => farmsApi.zones(farmId),

  createFarm: async (payload) => {
    if (isMockMode()) {
      const created = {
        farm_id: `farm-${Date.now()}`,
        farm_code: payload.farm_code || `FARM-${String(MOCK_FARMS.length + 101)}`,
        farm_name: payload.farm_name,
        address: payload.address || '',
        status: payload.status || 'ACTIVE',
        approval_status: payload.owner_id ? 'APPROVED' : 'PENDING',
        zone_count: 0,
        device_count: 0,
      }
      MOCK_FARMS = [created, ...MOCK_FARMS]
      return created
    }
    return apiClient.post(ENDPOINTS.FARMS.LIST, payload)
  },

  updateFarm: async (farmId, payload) => {
    if (isMockMode()) {
      MOCK_FARMS = MOCK_FARMS.map((f) => (f.farm_id === farmId ? { ...f, ...payload } : f))
      return MOCK_FARMS.find((f) => f.farm_id === farmId)
    }
    return apiClient.put(ENDPOINTS.FARMS.DETAIL(farmId), payload)
  },

  deleteFarm: async (farmId) => {
    if (isMockMode()) {
      MOCK_FARMS = MOCK_FARMS.filter((f) => f.farm_id !== farmId)
      return null
    }
    return apiClient.delete(ENDPOINTS.FARMS.DETAIL(farmId))
  },

  approveFarm: async (farmId) => {
    if (isMockMode()) {
      MOCK_FARMS = MOCK_FARMS.map((f) =>
        f.farm_id === farmId ? { ...f, approval_status: 'APPROVED', rejection_reason: null } : f,
      )
      return MOCK_FARMS.find((f) => f.farm_id === farmId)
    }
    return apiClient.post(ENDPOINTS.FARMS.APPROVE(farmId), {})
  },

  rejectFarm: async (farmId, payload) => {
    if (isMockMode()) {
      MOCK_FARMS = MOCK_FARMS.map((f) =>
        f.farm_id === farmId
          ? { ...f, approval_status: 'REJECTED', rejection_reason: payload?.rejection_reason || '' }
          : f,
      )
      return MOCK_FARMS.find((f) => f.farm_id === farmId)
    }
    return apiClient.post(ENDPOINTS.FARMS.REJECT(farmId), payload)
  },

  createZone: async (farmId, payload) => {
    if (isMockMode()) {
      const list = MOCK_ZONES[farmId] || []
      const created = {
        zone_id: `zone-${Date.now()}`,
        zone_code: payload.zone_code || `Z0${list.length + 1}`,
        name: payload.name,
        farm_id: farmId,
        status: 'ACTIVE',
      }
      MOCK_ZONES = { ...MOCK_ZONES, [farmId]: [...list, created] }
      MOCK_FARMS = MOCK_FARMS.map((f) =>
        f.farm_id === farmId ? { ...f, zone_count: (f.zone_count || 0) + 1 } : f,
      )
      return created
    }
    return apiClient.post(ENDPOINTS.FARMS.ZONES(farmId), payload)
  },

  updateZone: async (zoneId, payload) => {
    if (isMockMode()) {
      Object.keys(MOCK_ZONES).forEach((fid) => {
        MOCK_ZONES[fid] = MOCK_ZONES[fid].map((z) => (z.zone_id === zoneId ? { ...z, ...payload } : z))
      })
      return { zone_id: zoneId, ...payload }
    }
    return apiClient.put(ENDPOINTS.FARMS.ZONE_DETAIL(zoneId), payload)
  },

  deleteZone: async (zoneId) => {
    if (isMockMode()) {
      Object.keys(MOCK_ZONES).forEach((fid) => {
        const before = MOCK_ZONES[fid].length
        MOCK_ZONES[fid] = MOCK_ZONES[fid].filter((z) => z.zone_id !== zoneId)
        if (MOCK_ZONES[fid].length < before) {
          MOCK_FARMS = MOCK_FARMS.map((f) =>
            f.farm_id === fid ? { ...f, zone_count: Math.max(0, (f.zone_count || 1) - 1) } : f,
          )
        }
      })
      return null
    }
    return apiClient.delete(ENDPOINTS.FARMS.ZONE_DETAIL(zoneId))
  },
}

export default farmsApi
