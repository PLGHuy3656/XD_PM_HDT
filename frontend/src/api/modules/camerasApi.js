import apiClient, { getAuthToken } from '../client.js'
import { API_BASE_URL, WS_BASE_URL } from '../config.js'
import { ENDPOINTS } from '../endpoints.js'

/**
 * AI Cameras & Swiftlet Monitoring API Service
 */
export const camerasApi = {
  /**
   * List AI camera feeds
   * @param {Object} [options]
   */
  async getCameras(options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERAS, options)
  },

  /**
   * Get camera details
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async getCameraById(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_DETAIL(cameraId), options)
  },

  /**
   * Get technical status of camera
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async getCameraStatus(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_STATUS(cameraId), options)
  },

  /**
   * Get latest bird count from camera feed
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async getLatestBirdCounts(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_COUNTS_LATEST(cameraId), options)
  },

  /**
   * Get historical bird counts
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async getBirdCountHistory(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_COUNTS_HISTORY(cameraId), options)
  },

  /**
   * Get latest detection results
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async getLatestDetections(cameraId, options = {}) {
    return apiClient.get(ENDPOINTS.AI.CAMERA_DETECTIONS_LATEST(cameraId), options)
  },

  /**
   * List AI events
   * @param {Object} [options]
   */
  async getEvents(options = {}) {
    return apiClient.get(ENDPOINTS.AI.EVENTS, options)
  },

  /**
   * Build authenticated MJPEG stream URL for <img> tag
   * @param {string} cameraId
   * @returns {string}
   */
  getCameraStreamUrl(cameraId) {
    const base = API_BASE_URL.replace(/\/$/, '')
    const token = getAuthToken() || ''
    const qs = token ? `?token=${encodeURIComponent(token)}` : ''
    return `${base}${ENDPOINTS.AI.CAMERA_STREAM(cameraId)}${qs}`
  },

  /**
   * Build authenticated WebSocket URL for /ws/ai
   * @param {string} cameraId
   * @returns {string}
   */
  getCameraWsUrl(cameraId) {
    const base = WS_BASE_URL.replace(/\/$/, '')
    const token = getAuthToken() || ''
    const params = new URLSearchParams()
    if (cameraId) params.set('cameraId', cameraId)
    if (token) params.set('token', token)
    return `${base}${ENDPOINTS.AI.WS_AI}?${params.toString()}`
  },

  /**
   * Start AI inference pipeline for a camera
   * @param {string} cameraId
   * @param {Object} [body]
   * @param {Object} [options]
   */
  async startCamera(cameraId, body = {}, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_START(cameraId), body, options)
  },

  /**
   * Stop AI inference pipeline for a camera
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async stopCamera(cameraId, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_STOP(cameraId), {}, options)
  },

  /**
   * Push a single JPEG frame from browser webcam to AI inference pipeline
   * @param {string} cameraId
   * @param {Blob} blob
   * @param {Object} [options]
   */
  async pushCameraFrame(cameraId, blob, options = {}) {
    const formData = new FormData()
    formData.append('file', blob, 'frame.jpg')
    return apiClient.post(ENDPOINTS.AI.CAMERA_FRAME(cameraId), formData, options)
  },

  /**
   * Toggle live strict anti-noise filter mode for an AI camera
   * @param {string} cameraId
   * @param {boolean} strict
   * @param {Object} [options]
   */
  async setCameraFilter(cameraId, strict, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_FILTER(cameraId), { strict: Boolean(strict) }, options)
  },

  /**
   * Analyze WAV audio clip via AI Audio Monitor
   * @param {File|Blob} file
   * @param {string} cameraId
   * @param {Object} [options]
   */
  async analyzeAudio(file, cameraId, options = {}) {
    const formData = new FormData()
    formData.append('file', file)
    if (cameraId) formData.append('cameraId', cameraId)
    return apiClient.post(ENDPOINTS.AI.AUDIO_ANALYZE, formData, options)
  },
}

export default camerasApi
