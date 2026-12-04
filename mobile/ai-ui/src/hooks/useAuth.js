import { useCallback, useEffect, useState } from 'react'
import { getAuthToken, setAuthToken, setUnauthorizedHandler } from '../api/apiClient.js'
import { authApi } from '../api/swiftletsApi.js'

export function useAuth() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(() => Boolean(getAuthToken()))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const logout = useCallback(() => {
    setAuthToken(null)
    setUser(null)
    setError(null)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null)
      setUser(null)
      setError('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.')
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  useEffect(() => {
    const existing = getAuthToken()
    if (!existing) {
      setChecking(false)
      return undefined
    }
    const controller = new AbortController()
    authApi
      .me({ signal: controller.signal })
      .then((me) => {
        if (!controller.signal.aborted) setUser(me)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAuthToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    return () => controller.abort()
  }, [])

  const login = useCallback(async (email, password) => {
    setLoading(true)
    setError(null)
    try {
      const res = await authApi.login(email, password)
      const token = res?.access_token || res?.accessToken
      if (!token) {
        throw new Error('Máy chủ không trả về JWT token.')
      }
      setAuthToken(token)
      const me = await authApi.me()
      setUser(me)
      return true
    } catch (err) {
      setAuthToken(null)
      setUser(null)
      setError(err?.message || 'Đăng nhập thất bại.')
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    user,
    isAuthenticated: Boolean(user && getAuthToken()),
    checking,
    loading,
    error,
    login,
    logout,
  }
}

export default useAuth
