import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

function mockTelemetry() {
  return {
    temperature: +(27.6 + Math.random() * 2.2).toFixed(1),
    humidity: +(76 + Math.random() * 8).toFixed(1),
    co2: Math.floor(580 + Math.random() * 65),
    light: Math.floor(95 + Math.random() * 45),
    audio: +(42 + Math.random() * 6).toFixed(1),
    timestamp: new Date().toISOString(),
  }
}

export const telemetryApi = {
  getFarmLatest: async (farmId) =>
    isMockMode() ? mockTelemetry() : apiClient.get(ENDPOINTS.TELEMETRY.FARM_LATEST(farmId)),

  getFarmHistory: async (farmId, params = {}) =>
    isMockMode()
      ? Array.from({ length: 12 }, (_, i) => ({
          ...mockTelemetry(),
          timestamp: new Date(Date.now() - i * 3600000).toISOString(),
        }))
      : apiClient.get(ENDPOINTS.TELEMETRY.FARM_HISTORY(farmId), { params }),

  getDeviceLatest: async (deviceId) =>
    isMockMode() ? mockTelemetry() : apiClient.get(ENDPOINTS.TELEMETRY.DEVICE_LATEST(deviceId)),

  getDeviceHistory: async (deviceId, params = {}) =>
    isMockMode()
      ? Array.from({ length: 12 }, (_, i) => ({
          ...mockTelemetry(),
          timestamp: new Date(Date.now() - i * 3600000).toISOString(),
        }))
      : apiClient.get(ENDPOINTS.TELEMETRY.DEVICE_HISTORY(deviceId), { params }),
}

export default telemetryApi
