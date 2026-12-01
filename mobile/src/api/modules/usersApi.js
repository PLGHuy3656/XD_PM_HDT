import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

let MOCK_USERS = [
  { id: 'u1', email: 'owner@nestmate.dev', full_name: 'Nguyễn Văn An', role: 'FARM_OWNER', roles: ['FARM_OWNER'], status: 'ACTIVE', phone: '0901 234 567', created_at: '2026-01-15' },
  { id: 'u2', email: 'tech@nestmate.dev', full_name: 'Trần Minh Khang', role: 'TECHNICIAN', roles: ['TECHNICIAN'], status: 'ACTIVE', phone: '0902 345 678', created_at: '2026-02-01' },
  { id: 'u3', email: 'admin@nestmate.dev', full_name: 'Quản trị viên', role: 'ADMIN', roles: ['ADMIN'], status: 'ACTIVE', phone: '0903 456 789', created_at: '2026-01-01' },
  { id: 'u4', email: 'owner2@nestmate.dev', full_name: 'Phạm Văn Dũng', role: 'FARM_OWNER', roles: ['FARM_OWNER'], status: 'LOCKED', phone: '0934 567 890', created_at: '2026-03-10' },
]

export const usersApi = {
  list: async (params = {}) => (isMockMode() ? [...MOCK_USERS] : apiClient.get(ENDPOINTS.USERS.LIST, { params })),
  getUsers: async (params = {}) => usersApi.list(params),

  detail: async (id) =>
    isMockMode() ? MOCK_USERS.find((u) => u.id === id) : apiClient.get(ENDPOINTS.USERS.DETAIL(id)),

  createUser: async (payload) => {
    if (isMockMode()) {
      const created = {
        id: `u-${Date.now()}`,
        email: payload.email,
        full_name: payload.full_name,
        phone: payload.phone || '',
        role: payload.role || 'FARM_OWNER',
        roles: [payload.role || 'FARM_OWNER'],
        status: payload.status || 'ACTIVE',
        created_at: new Date().toISOString().split('T')[0],
      }
      MOCK_USERS = [created, ...MOCK_USERS]
      return created
    }
    return apiClient.post(ENDPOINTS.USERS.LIST, payload)
  },

  updateUser: async (id, payload) => {
    if (isMockMode()) {
      MOCK_USERS = MOCK_USERS.map((u) =>
        u.id === id
          ? {
              ...u,
              ...payload,
              roles: payload.role ? [payload.role] : u.roles,
            }
          : u,
      )
      return MOCK_USERS.find((u) => u.id === id)
    }
    return apiClient.put(ENDPOINTS.USERS.DETAIL(id), payload)
  },

  updateStatus: async (id, status) => {
    if (isMockMode()) {
      const upper = String(status).toUpperCase()
      MOCK_USERS = MOCK_USERS.map((u) => (u.id === id ? { ...u, status: upper } : u))
      return MOCK_USERS.find((u) => u.id === id)
    }
    return apiClient.patch(ENDPOINTS.USERS.STATUS(id), { status })
  },

  deleteUser: async (id) => {
    if (isMockMode()) {
      MOCK_USERS = MOCK_USERS.filter((u) => u.id !== id)
      return null
    }
    return apiClient.delete(ENDPOINTS.USERS.DETAIL(id))
  },
}

export default usersApi
