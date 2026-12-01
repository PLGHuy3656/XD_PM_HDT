import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'
import { farmsApi } from './farmsApi'
import { devicesApi } from './devicesApi'

const MOCK_TECHS = [
  { technician_id: 'u2', full_name: 'Trần Minh Khang', email: 'tech@nestmate.dev', phone: '0902 345 678', status: 'ACTIVE' },
  { technician_id: 'u7', full_name: 'Lê Hoàng Nam', email: 'nam.tech@nestmate.dev', phone: '0908 112 233', status: 'ACTIVE' },
]

export const techniciansApi = {
  getTechnicians: async () =>
    isMockMode() ? [...MOCK_TECHS] : apiClient.get(ENDPOINTS.TECHNICIANS.LIST),

  getTechnicianById: async (techId) =>
    isMockMode()
      ? MOCK_TECHS.find((t) => t.technician_id === techId)
      : apiClient.get(ENDPOINTS.TECHNICIANS.DETAIL(techId)),

  getDashboard: async (techId) => {
    if (isMockMode()) {
      const farms = await farmsApi.list()
      const devices = await devicesApi.list()
      return {
        assigned_farms: farms.length,
        total_devices: devices.length,
        online_devices: devices.filter((d) => String(d.status).toUpperCase() === 'ONLINE').length,
        offline_devices: devices.filter((d) => String(d.status).toUpperCase() !== 'ONLINE').length,
      }
    }
    return apiClient.get(ENDPOINTS.TECHNICIANS.DASHBOARD(techId))
  },

  getFarms: async (techId) => {
    if (isMockMode()) return farmsApi.list()
    return apiClient.get(ENDPOINTS.TECHNICIANS.FARMS(techId))
  },

  getFarmDevices: async (techId, farmId) => {
    if (isMockMode()) return devicesApi.list({ farm_id: farmId })
    return apiClient.get(ENDPOINTS.TECHNICIANS.FARM_DEVICES(techId, farmId))
  },

  assignFarm: async (techId, farmId) => {
    if (isMockMode()) return { status: 'assigned', technician_id: techId, farm_id: farmId }
    return apiClient.post(ENDPOINTS.TECHNICIANS.ASSIGN_FARM(techId, farmId), {})
  },

  unassignFarm: async (techId, farmId) => {
    if (isMockMode()) return null
    return apiClient.delete(ENDPOINTS.TECHNICIANS.ASSIGN_FARM(techId, farmId))
  },
}

export default techniciansApi
