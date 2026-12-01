import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

export const systemApi = {
  getHealth: async () => {
    if (isMockMode()) {
      return {
        status: 'ok',
        upstreams: {
          management: 'http://management-service:8001',
          iot: 'http://iot-service:8002',
          ai: 'http://ai-service:8003',
          notification: 'http://notification-service:8004',
          analytics: 'http://analytics-service:8005',
        },
      }
    }
    return apiClient.get(ENDPOINTS.SYSTEM.HEALTH, { skipAuth: true })
  },
}

export default systemApi
