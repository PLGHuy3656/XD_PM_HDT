import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

const MOCK_USERS = [
  { id: 'u1', email: 'owner@nestmate.dev', password: '123456', role: 'FARM_OWNER', roles: ['FARM_OWNER'], full_name: 'Nguyễn Văn An', phone: '0901 234 567', status: 'ACTIVE' },
  { id: 'u2', email: 'tech@nestmate.dev', password: '123456', role: 'TECHNICIAN', roles: ['TECHNICIAN'], full_name: 'Trần Minh Khang', phone: '0902 345 678', status: 'ACTIVE' },
  { id: 'u3', email: 'admin@nestmate.dev', password: '123456', role: 'ADMIN', roles: ['ADMIN'], full_name: 'Quản trị viên', phone: '0903 456 789', status: 'ACTIVE' },
  { id: 'u4', email: 'owner@swiftletcare.vn', password: 'owner123', role: 'FARM_OWNER', roles: ['FARM_OWNER'], full_name: 'Chủ trại Demo', phone: '0901 234 567', status: 'ACTIVE' },
  { id: 'u5', email: 'tech@swiftletcare.vn', password: 'tech123', role: 'TECHNICIAN', roles: ['TECHNICIAN'], full_name: 'Kỹ thuật viên Demo', phone: '0912 345 678', status: 'ACTIVE' },
  { id: 'u6', email: 'admin@swiftletcare.vn', password: 'admin123', role: 'ADMIN', roles: ['ADMIN'], full_name: 'Admin Demo', phone: '0923 456 789', status: 'ACTIVE' },
]

export const authApi = {
  login: async ({ email, password }) => {
    if (isMockMode()) {
      const clean = String(email || '').trim().toLowerCase()
      const user = MOCK_USERS.find((u) => u.email.toLowerCase() === clean && u.password === password)
      if (!user) throw { message: 'Email hoặc mật khẩu không đúng (Mock Mode)', status: 401 }
      const { password: _pw, ...safeUser } = user
      return { access_token: `mock-token-${user.role.toLowerCase()}-${user.id}`, token_type: 'bearer', user: safeUser }
    }
    return apiClient.post(ENDPOINTS.AUTH.LOGIN, { email, password }, { skipAuth: true })
  },

  register: async (payload) => {
    if (isMockMode()) {
      return {
        id: `u-${Date.now()}`,
        email: payload.email,
        full_name: payload.full_name || payload.name,
        phone: payload.phone || '',
        role: 'FARM_OWNER',
        status: 'ACTIVE',
      }
    }
    return apiClient.post(ENDPOINTS.AUTH.REGISTER, payload, { skipAuth: true })
  },

  logout: async () => {
    if (isMockMode()) return { status: 'ok' }
    return apiClient.post(ENDPOINTS.AUTH.LOGOUT, {})
  },

  getProfile: async () => {
    if (isMockMode()) return null
    return apiClient.get(ENDPOINTS.AUTH.ME)
  },

  me: async () => {
    return authApi.getProfile()
  },
}

export default authApi
