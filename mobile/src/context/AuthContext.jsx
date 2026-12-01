import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  authApi,
  getApiBaseUrl,
  initToken,
  isMockMode,
  loadRuntimeConfig,
  normalizeUser,
  setAuthToken,
  setRuntimeConfig,
  setUnauthorizedHandler,
} from '../api'
import { STORAGE_KEYS } from '../constants'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setTokenState] = useState(null)
  const [authError, setAuthError] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [mockMode, setMockMode] = useState(isMockMode())
  const [apiBaseUrl, setApiBaseUrlState] = useState(getApiBaseUrl())

  useEffect(() => {
    async function bootstrap() {
      try {
        const cfg = await loadRuntimeConfig()
        setMockMode(cfg.useMock)
        setApiBaseUrlState(cfg.apiBaseUrl)

        const [storedToken, storedUserRaw] = await Promise.all([
          initToken(),
          AsyncStorage.getItem(STORAGE_KEYS.USER),
        ])

        if (storedToken && storedUserRaw) {
          const parsedUser = normalizeUser(JSON.parse(storedUserRaw))
          setTokenState(storedToken)
          setUser(parsedUser)
          setAuthToken(storedToken)

          // Revalidate profile silently in real mode if token isn't a mock token
          if (!cfg.useMock && !String(storedToken).startsWith('mock-token-')) {
            try {
              const liveProfile = await authApi.getProfile()
              if (liveProfile) {
                const normalized = normalizeUser(liveProfile)
                setUser(normalized)
                await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(normalized))
              }
            } catch {
              // Unauthorized handler handles 401; ignore transient offline errors
            }
          }
        }
      } catch {
        // Ignore boot storage corruption
      } finally {
        setIsLoading(false)
      }
    }
    bootstrap()
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch {
      // Best-effort revocation
    }
    setUser(null)
    setTokenState(null)
    setAuthToken(null)
    await AsyncStorage.multiRemove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER])
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout()
      setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
    })
  }, [logout])

  const login = async (email, password) => {
    const cleanEmail = String(email || '').trim().toLowerCase()
    setAuthError(null)
    try {
      const response = await authApi.login({ email: cleanEmail, password })
      const accessToken = response?.access_token || response?.accessToken
      if (!accessToken) {
        return { success: false, message: 'Máy chủ phản hồi thiếu access_token.' }
      }

      setTokenState(accessToken)
      setAuthToken(accessToken)

      let rawUser = response?.user || null
      if (!rawUser && !isMockMode()) {
        try {
          rawUser = await authApi.getProfile()
        } catch {
          rawUser = null
        }
      }

      const normalized = normalizeUser(
        rawUser || {
          email: cleanEmail,
          role: 'FARM_OWNER',
          full_name: cleanEmail.split('@')[0],
        },
      )

      setUser(normalized)
      await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, accessToken)
      await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(normalized))

      return { success: true, user: normalized }
    } catch (err) {
      return { success: false, message: err?.message || 'Đăng nhập không thành công.' }
    }
  }

  const register = async (payload) => {
    try {
      const data = await authApi.register(payload)
      return { success: true, data }
    } catch (err) {
      return {
        success: false,
        message: err?.message || 'Đăng ký thất bại (hoặc tính năng đăng ký chưa bật trên máy chủ).',
      }
    }
  }

  const updateProfile = async (profileData) => {
    if (!user) return { success: false, message: 'Chưa đăng nhập.' }
    const updated = {
      ...user,
      name: profileData.name?.trim() || user.name,
      phone: profileData.phone?.trim() ?? user.phone,
    }
    setUser(updated)
    await AsyncStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(updated))
    return { success: true, user: updated }
  }

  const updateConnectionConfig = async ({ apiBaseUrl: nextUrl, useMock: nextMock }) => {
    const cfg = await setRuntimeConfig({ apiBaseUrl: nextUrl, useMock: nextMock })
    setMockMode(cfg.useMock)
    setApiBaseUrlState(cfg.apiBaseUrl)
    return cfg
  }

  const hasRole = useCallback(
    (required) => {
      if (!user) return false
      const roles = Array.isArray(user.roles) ? user.roles : [user.role].filter(Boolean)
      return Array.isArray(required) ? required.some((r) => roles.includes(r)) : roles.includes(required)
    },
    [user],
  )

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        authError,
        isLoading,
        isAuthenticated: Boolean(user),
        isMockMode: mockMode,
        apiBaseUrl,
        hasRole,
        login,
        register,
        logout,
        updateProfile,
        updateConnectionConfig,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export default AuthContext
