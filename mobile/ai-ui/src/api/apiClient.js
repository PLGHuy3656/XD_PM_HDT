/**
 * Central HTTP API Client for SwiftletCare Mobile AI UI.
 * Always attaches JWT via Authorization: Bearer header (never query string).
 */

export const TOKEN_STORAGE_KEY = 'swc_mobile_ai_token'
const DEFAULT_TIMEOUT_MS = 12000

let currentToken =
  typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null
let onUnauthorizedCallback = null
let isHandlingUnauthorized = false

export class ApiError extends Error {
  constructor(message, status = 0, code = 'UNKNOWN', endpoint = '', details = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.endpoint = endpoint
    this.details = details
  }

  get isNotFound() {
    return this.status === 404
  }

  get isForbidden() {
    return this.status === 401 || this.status === 403
  }

  get isUnavailable() {
    return (
      this.status === 0 ||
      this.status === 408 ||
      this.status === 502 ||
      this.status === 503 ||
      this.status === 504 ||
      this.code === 'TIMEOUT' ||
      this.code === 'NETWORK_ERROR'
    )
  }
}

export function setAuthToken(token) {
  currentToken = token || null
  if (typeof window !== 'undefined') {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token)
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
  }
}

export function getAuthToken() {
  return (
    currentToken ||
    (typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null)
  )
}

export function setUnauthorizedHandler(callback) {
  onUnauthorizedCallback = callback
}

function shouldTriggerUnauthorized(endpoint, skipAuth) {
  if (skipAuth) return false
  const clean = String(endpoint || '').split('?')[0].replace(/\/+$/, '')
  return !clean.endsWith('/auth/login') && !clean.endsWith('/auth/logout')
}

export async function request(endpoint, options = {}) {
  const {
    method = 'GET',
    body,
    params,
    headers = {},
    signal,
    timeout = DEFAULT_TIMEOUT_MS,
    skipAuth = false,
  } = options

  let url = endpoint
  if (params && typeof params === 'object') {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) search.append(k, String(v))
    })
    const qs = search.toString()
    if (qs) url += (url.includes('?') ? '&' : '?') + qs
  }

  const reqHeaders = new Headers(headers)
  const isRawBinary = body instanceof Blob || body instanceof File || body instanceof ArrayBuffer
  if (body !== undefined && !isRawBinary && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json')
  }

  const token = getAuthToken()
  if (!skipAuth && token && !reqHeaders.has('Authorization')) {
    reqHeaders.set('Authorization', `Bearer ${token}`)
  }

  const controller = new AbortController()
  let timedOut = false
  const timerId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)

  const onExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timerId)
      throw new ApiError('Yêu cầu đã bị hủy.', 0, 'ABORTED', endpoint)
    }
    signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const serializedBody =
    body !== undefined && !isRawBinary && typeof body === 'object'
      ? JSON.stringify(body)
      : body

  try {
    const response = await fetch(url, {
      method,
      headers: reqHeaders,
      body: serializedBody,
      signal: controller.signal,
    })
    clearTimeout(timerId)

    if (response.status === 204) return null

    const contentType = response.headers.get('content-type') || ''
    const isJson = contentType.includes('application/json')
    const data = isJson ? await response.json().catch(() => null) : await response.text()

    if (!response.ok) {
      const detail =
        (typeof data?.detail === 'string' && data.detail) ||
        data?.detail?.message ||
        data?.message ||
        `HTTP ${response.status}: Yêu cầu thất bại`

      const code =
        response.status === 401
          ? 'UNAUTHORIZED'
          : response.status === 403
            ? 'FORBIDDEN'
            : response.status === 404
              ? 'NOT_FOUND'
              : response.status >= 500
                ? 'SERVER_ERROR'
                : 'CLIENT_ERROR'

      if (
        response.status === 401 &&
        typeof onUnauthorizedCallback === 'function' &&
        !isHandlingUnauthorized &&
        shouldTriggerUnauthorized(endpoint, skipAuth)
      ) {
        isHandlingUnauthorized = true
        try {
          onUnauthorizedCallback()
        } finally {
          isHandlingUnauthorized = false
        }
      }

      throw new ApiError(detail, response.status, code, endpoint, data)
    }

    return data
  } catch (err) {
    clearTimeout(timerId)
    if (err instanceof ApiError) throw err
    if (timedOut) {
      throw new ApiError('Hết thời gian chờ phản hồi từ máy chủ.', 408, 'TIMEOUT', endpoint)
    }
    if (signal?.aborted || err?.name === 'AbortError') {
      throw new ApiError('Yêu cầu đã bị hủy.', 0, 'ABORTED', endpoint)
    }
    throw new ApiError('Không kết nối được tới API Gateway.', 0, 'NETWORK_ERROR', endpoint)
  } finally {
    if (signal) signal.removeEventListener('abort', onExternalAbort)
  }
}

export const apiClient = {
  get: (endpoint, options = {}) => request(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options = {}) => request(endpoint, { ...options, method: 'POST', body }),
}

export default apiClient
