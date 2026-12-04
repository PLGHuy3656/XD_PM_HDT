import { createContext, useContext } from 'react'

export { hasRole, normalizeUser, MOCK_USERS } from './authUtils'

const AuthContext = createContext(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}

export default AuthContext
