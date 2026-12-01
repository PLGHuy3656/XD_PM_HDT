import AsyncStorage from '@react-native-async-storage/async-storage'
import { STORAGE_KEYS } from '../constants'
import { DEFAULT_TIMEOUT_MS, getApiBaseUrl } from './config'

let currentToken = null
let onUnauthorizedCallback = null
let isHandlingUnauthorized = false

function shouldSkipUnauthorized(endpoint, skipAuth) {
  if (skipAuth) return true
  const raw = String(endpoint || '').split('?')[0].replace(/\/+$/, '')
  return raw.endsWith('/auth/login') || raw.endsWith('/auth/logout')
}

export async function initToken() {
  try {
    currentToken = await AsyncStorage.getItem(STORAGE_KEYS.TOKEN)
  } catch {
    currentToken = null
  }
  return currentToken
}

export function setAuthToken(token) {
  currentToken = token || null
}

export function getAuthToken() {
  return currentToken
}

export function setUnauthorizedHandler(callback) {
  onUnauthorizedCallback = callback
}

export async function request(endpoint, options = {}) {
  const {
    method = 'GET',
    body,
    params,
    headers = {},
    timeout = DEFAULT_TIMEOUT_MS,
    skipAuth = false,
    baseUrl,
  } = options

  const effectiveBase = (baseUrl || getApiBaseUrl()).replace(/\/+$/, '')
  let url = endpoint.startsWith('http')
    ? endpoint
    : `${effectiveBase}/${endpoint.replace(/^\//, '')}`

  if (params && typeof params === 'object') {
    const searchParams = new URLSearchParams()
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== '') {
        searchParams.append(key, String(val))
      }
    })
    const qs = searchParams.toString()
    if (qs) url += (url.includes('?') ? '&' : '?') + qs
  }

  const requestHeaders = { ...headers }
  if (body !== undefined && !(body instanceof FormData) && !requestHeaders['Content-Type']) {
    requestHeaders['Content-Type'] = 'application/json'
  }
  if (!skipAuth && currentToken && !requestHeaders.Authorization) {
    requestHeaders.Authorization = `Bearer ${currentToken}`
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    const response = await fetch(url, {
      method,
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : body instanceof FormData || typeof body === 'string'
            ? body
            : JSON.stringify(body),
      signal: controller.signal,
    })
    clearTimeout(timeoutId)

    if (response.status === 204) return null

    const contentType = response.headers.get('content-type') || ''
    const data = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text()

    if (!response.ok) {
      const detail =
        (typeof data === 'object' && data !== null && (data?.error?.message || data?.detail || data?.message)) ||
        (typeof data === 'string' && data.trim() ? data : '') ||
        `HTTP ${response.status}`

      const err = {
        message: Array.isArray(detail) ? detail.map((d) => d?.msg || String(d)).join(', ') : String(detail),
        status: response.status,
        code:
          response.status === 503
            ? 'SERVICE_UNAVAILABLE'
            : response.status === 401
              ? 'UNAUTHORIZED'
              : response.status === 403
                ? 'FORBIDDEN'
                : response.status === 404
                  ? 'NOT_FOUND'
                  : 'HTTP_ERROR',
        data,
        endpoint,
      }

      if (
        response.status === 401 &&
        typeof onUnauthorizedCallback === 'function' &&
        !isHandlingUnauthorized &&
        !shouldSkipUnauthorized(endpoint, skipAuth)
      ) {
        isHandlingUnauthorized = true
        try {
          onUnauthorizedCallback()
        } finally {
          isHandlingUnauthorized = false
        }
      }
      throw err
    }

    return data
  } catch (err) {
    clearTimeout(timeoutId)
    if (err?.name === 'AbortError') {
      throw {
        message: 'Hết thời gian chờ kết nối tới máy chủ.',
        status: 0,
        code: 'TIMEOUT',
        endpoint,
      }
    }
    if (err?.status !== undefined) {
      throw err
    }
    throw {
      message: 'Không thể kết nối tới API Gateway. Kiểm tra địa chỉ máy chủ hoặc mạng LAN.',
      status: 0,
      code: 'NETWORK_ERROR',
      endpoint,
    }
  }
}

export const apiClient = {
  get: (endpoint, options = {}) => request(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'POST', body }),
  put: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'PUT', body }),
  patch: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'PATCH', body }),
  delete: (endpoint, options = {}) => request(endpoint, { ...options, method: 'DELETE' }),
}

export default apiClient
