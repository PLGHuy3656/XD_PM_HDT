import apiClient from '../client.js'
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
   * INT02 / INT05: start a DEMO_VIDEO, SAMPLE_15S or LOCAL_CAMERA AI session (Gateway resolves farm/zone itself)
   * @param {string} cameraId - camera node_id
   * @param {'DEMO_VIDEO'|'SAMPLE_15S'|'LOCAL_CAMERA'} mode
   */
  async startSession(cameraId, mode, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_SESSION(cameraId), { mode }, options)
  },

  /**
   * INT02: stop the camera's AI session
   * @param {string} cameraId
   */
  async stopSession(cameraId, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_SESSION_STOP(cameraId), {}, options)
  },

  /**
   * INT05-A: toggle live strict anti-noise filter mode for an active camera pipeline
   * @param {string} cameraId
   * @param {boolean} strict
   */
  async setCameraFilter(cameraId, strict, options = {}) {
    return apiClient.post(ENDPOINTS.AI.CAMERA_FILTER(cameraId), { strict: Boolean(strict) }, options)
  },
}

export default camerasApi
