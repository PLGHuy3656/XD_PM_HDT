/**
 * INT02 / INT05: live AI runtime for ONE camera through the Gateway (camera ownership enforced there).
 *
 * - Polls status / latest counts / latest detections every 2s while mounted.
 * - Never invents data: 404 (no AI session yet) -> sessionState 'NONE'; 502/503/504/network ->
 *   'UNAVAILABLE'; 403 -> 'FORBIDDEN'.
 * - INT05-B (SAMPLE_15S): plays built-in 15s infrared swiftlet/predator demo video on the AI Service
 *   and fetches the latest JPEG frame via standard Authorization: Bearer header (never query-string JWT)
 *   with automatic ObjectURL cleanup on frame swap / stop / unmount.
 * - Webcam (LOCAL_CAMERA): browser MediaDevices -> JPEG frames at <= 4 FPS (640x480) -> Gateway
 *   -> AI pipeline. Frames are only sent while the user keeps the camera session on; tracks are
 *   stopped and the AI session is stopped when the user stops or leaves the page. Nothing is
 *   stored by the browser.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { camerasApi } from '../../../api/modules/camerasApi.js'
import { ENDPOINTS } from '../../../api/endpoints.js'
import { API_BASE_URL } from '../../../api/config.js'
import { getAuthToken } from '../../../api/client.js'

const POLL_MS = 1000
const FRAME_PREVIEW_MS = 160 // ~6 FPS header-authenticated frame fetch for SAMPLE_15S / DEMO_VIDEO
const FRAME_INTERVAL_MS = 250 // 4 FPS upper bound (AI rate limit 0.15s)
const FRAME_W = 640
const FRAME_H = 480
const JPEG_QUALITY = 0.7
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024
const UPLOAD_IDLE = { state: 'IDLE', fileName: null, sizeMB: null, objectUrl: null, error: null }

const UPLOAD_ERROR_TEXT = {
  413: 'File vượt dung lượng cho phép (tối đa 64 MB).',
  415: 'Định dạng không hỗ trợ — chỉ nhận video MP4.',
  403: 'Không có quyền phân tích video trên camera này.',
  429: 'Đang có quá nhiều phiên phân tích video, vui lòng thử lại sau.',
  502: 'AI Service không khả dụng.',
  503: 'AI Service không khả dụng.',
  504: 'AI Service không phản hồi.',
}

function classify(err) {
  const s = Number(err?.status ?? err?.statusCode ?? 0)
  if (s === 404) return 'NONE'
  if (s === 401 || s === 403) return 'FORBIDDEN'
  // A timeout (408 / TIMEOUT) means the AI path is not responding — same as unreachable
  if (s === 0 || s === 408 || s === 502 || s === 503 || s === 504 || err?.code === 'TIMEOUT') return 'UNAVAILABLE'
  return 'ERROR'
}

export function useCameraAiRuntime(cameraId) {
  const [entry, setEntry] = useState({ cameraId: null, data: null })
  const [webcam, setWebcam] = useState({ state: 'OFF', error: null, sent: 0, rejected: 0 })
  const [actionError, setActionError] = useState(null)
  const [upload, setUpload] = useState(UPLOAD_IDLE)
  const [strictFilter, setStrictFilter] = useState(false)
  const [framePreviewUrl, setFramePreviewUrl] = useState(null)
  const [activePredatorAlert, setActivePredatorAlert] = useState(null)

  const objectUrlRef = useRef(null)
  const framePreviewUrlRef = useRef(null)
  const frameInFlightRef = useRef(false)
  const streamRef = useRef(null)
  const timerRef = useRef(null)
  const inFlightRef = useRef(false)
  const canvasRef = useRef(null)
  const videoElRef = useRef(null)
  const cameraRef = useRef(cameraId)
  useEffect(() => {
    cameraRef.current = cameraId
  }, [cameraId])

  const releaseFramePreview = useCallback(() => {
    if (framePreviewUrlRef.current) {
      URL.revokeObjectURL(framePreviewUrlRef.current)
      framePreviewUrlRef.current = null
    }
    setFramePreviewUrl(null)
  }, [])

  const load = useCallback(async (id, signal) => {
    const [status, counts, detection] = await Promise.allSettled([
      camerasApi.getCameraStatus(id, { signal, retries: 0 }),
      camerasApi.getLatestBirdCounts(id, { signal, retries: 0 }),
      camerasApi.getLatestDetections(id, { signal, retries: 0 }),
    ])
    if (signal?.aborted) return
    const sessionState = status.status === 'fulfilled' ? 'ACTIVE' : classify(status.reason)
    const detVal = detection.status === 'fulfilled' ? detection.value : null

    // INT05-A/B: detect active predator in latest detection frame to surface visual alert banner
    if (sessionState === 'ACTIVE' && detVal && Array.isArray(detVal.detections)) {
      const predatorDet = detVal.detections.find((d) => {
        const cls = String(d.class || d.cls || '').toLowerCase()
        return cls === 'rat' || cls === 'snake'
      })
      if (predatorDet) {
        const cls = String(predatorDet.class || predatorDet.cls || '').toLowerCase()
        setActivePredatorAlert({
          predatorClass: cls,
          title: cls === 'rat' ? 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN CHUỘT (RAT)' : 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN RẮN (SNAKE)',
          confidence: Math.round(Number(predatorDet.confidence || 0) * 100),
          frameId: detVal.frameId,
          capturedAt: detVal.capturedAt,
        })
      }
    }

    setEntry({
      cameraId: id,
      data: {
        sessionState,
        status: status.status === 'fulfilled' ? status.value : null,
        counts: counts.status === 'fulfilled' ? counts.value : null,
        detection: detVal,
        error: status.status === 'rejected' && sessionState !== 'NONE' ? status.reason?.message || 'AI error' : null,
        fetchedAt: new Date().toISOString(),
      },
    })
  }, [])

  useEffect(() => {
    if (!cameraId) return undefined
    const controller = new AbortController()
    const first = setTimeout(() => load(cameraId, controller.signal), 0)
    const t = setInterval(() => load(cameraId, controller.signal), POLL_MS)
    return () => {
      clearTimeout(first)
      controller.abort()
      clearInterval(t)
    }
  }, [cameraId, load])

  // INT05-B: Header-authenticated frame preview loop for server-side video modes (SAMPLE_15S / DEMO_VIDEO).
  // Never passes JWT in URL query string; revokes old ObjectURLs immediately to prevent memory leaks.
  const currentStatus = entry.cameraId === cameraId ? entry.data?.status : null
  const isServerVideoRunning =
    Boolean(cameraId) &&
    entry.cameraId === cameraId &&
    entry.data?.sessionState === 'ACTIVE' &&
    ['STARTING', 'ONLINE', 'DEGRADED'].includes(currentStatus?.status) &&
    ['SAMPLE_15S', 'DEMO_VIDEO'].includes(currentStatus?.sourceMode)

  useEffect(() => {
    if (!isServerVideoRunning || !cameraId) return undefined
    let cancelled = false
    const abortCtrl = new AbortController()

    const fetchFrame = async () => {
      if (cancelled || frameInFlightRef.current) return
      frameInFlightRef.current = true
      try {
        const resp = await fetch(`${API_BASE_URL || ''}${ENDPOINTS.AI.CAMERA_FRAME_JPEG(cameraId)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${getAuthToken()}` },
          cache: 'no-store',
          signal: abortCtrl.signal,
        })
        if (!cancelled && resp.ok) {
          const blob = await resp.blob()
          if (!cancelled && blob && blob.size > 0) {
            const nextUrl = URL.createObjectURL(blob)
            if (framePreviewUrlRef.current) {
              URL.revokeObjectURL(framePreviewUrlRef.current)
            }
            framePreviewUrlRef.current = nextUrl
            setFramePreviewUrl(nextUrl)
          }
        }
      } catch {
        // Ignore transient frame fetch cancellation
      } finally {
        frameInFlightRef.current = false
      }
    }

    fetchFrame()
    const intervalId = setInterval(fetchFrame, FRAME_PREVIEW_MS)
    return () => {
      cancelled = true
      abortCtrl.abort()
      clearInterval(intervalId)
      frameInFlightRef.current = false
      releaseFramePreview()
    }
  }, [cameraId, isServerVideoRunning, releaseFramePreview])

  const stopWebcamCapture = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoElRef.current) videoElRef.current.srcObject = null
  }, [])

  const sendFrame = useCallback(async () => {
    const video = videoElRef.current
    const id = cameraRef.current
    if (!video || !id || inFlightRef.current || video.readyState < 2) return
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas')
      canvasRef.current.width = FRAME_W
      canvasRef.current.height = FRAME_H
    }
    const canvas = canvasRef.current
    canvas.getContext('2d').drawImage(video, 0, 0, FRAME_W, FRAME_H)
    inFlightRef.current = true
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
      if (!blob) return
      const resp = await fetch(`${API_BASE_URL || ''}${ENDPOINTS.AI.CAMERA_FRAMES(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${getAuthToken()}` },
        body: blob,
      })
      if (resp.status === 202) {
        setWebcam((w) => ({ ...w, sent: w.sent + 1 }))
      } else if (resp.status === 409) {
        // AI session ended (stopped elsewhere or idle timeout): stop capturing, do not keep sending
        stopWebcamCapture()
        setWebcam((w) => ({ ...w, state: 'OFF', error: 'Phiên AI của webcam đã kết thúc.' }))
      } else if (resp.status !== 429) {
        setWebcam((w) => ({ ...w, rejected: w.rejected + 1, error: `Gửi khung hình thất bại (HTTP ${resp.status})` }))
      }
    } catch {
      setWebcam((w) => ({ ...w, rejected: w.rejected + 1, error: 'Không gửi được khung hình tới AI (mạng).' }))
    } finally {
      inFlightRef.current = false
    }
  }, [stopWebcamCapture])

  const releaseUploadPreview = useCallback(() => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = null
  }, [])

  // INT02-F02: user-selected local MP4 -> authenticated upload -> real AI pipeline (one pass)
  const startUpload = useCallback(async (file) => {
    setActionError(null)
    setActivePredatorAlert(null)
    if (!file) return
    const isMp4 = file.type === 'video/mp4' || /\.mp4$/i.test(file.name || '')
    const sizeMB = Math.round((file.size / (1024 * 1024)) * 10) / 10
    if (!isMp4) {
      setUpload({ ...UPLOAD_IDLE, state: 'ERROR', fileName: file.name, sizeMB, error: UPLOAD_ERROR_TEXT[415] })
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUpload({ ...UPLOAD_IDLE, state: 'ERROR', fileName: file.name, sizeMB, error: UPLOAD_ERROR_TEXT[413] })
      return
    }
    stopWebcamCapture()
    releaseFramePreview()
    setWebcam({ state: 'OFF', error: null, sent: 0, rejected: 0 })
    releaseUploadPreview()
    setUpload({ ...UPLOAD_IDLE, state: 'UPLOADING', fileName: file.name, sizeMB })
    let resp
    try {
      resp = await fetch(`${API_BASE_URL || ''}${ENDPOINTS.AI.CAMERA_VIDEO(cameraId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4', Authorization: `Bearer ${getAuthToken()}` },
        body: file,
      })
    } catch {
      setUpload({ ...UPLOAD_IDLE, state: 'ERROR', fileName: file.name, sizeMB, error: 'Tải video lên thất bại (lỗi mạng).' })
      return
    }
    if (!resp.ok) {
      let detail
      try {
        const body = await resp.json()
        detail = body?.detail?.message || (typeof body?.detail === 'string' ? body.detail : null)
      } catch {
        detail = null
      }
      setUpload({
        ...UPLOAD_IDLE,
        state: 'ERROR',
        fileName: file.name,
        sizeMB,
        error: resp.status === 400 ? detail || 'Video hỏng hoặc không đọc được.' : UPLOAD_ERROR_TEXT[resp.status] || detail || `Tải video lên thất bại (HTTP ${resp.status}).`,
      })
      load(cameraId)
      return
    }
    objectUrlRef.current = URL.createObjectURL(file)
    setUpload({ state: 'PROCESSING', fileName: file.name, sizeMB, objectUrl: objectUrlRef.current, error: null })
    load(cameraId)
  }, [cameraId, load, releaseFramePreview, releaseUploadPreview, stopWebcamCapture])

  // INT05-B: start built-in 15-second real infrared swiftlet & predator demo video
  const startSample15s = useCallback(async () => {
    setActionError(null)
    setActivePredatorAlert(null)
    releaseUploadPreview()
    setUpload(UPLOAD_IDLE)
    stopWebcamCapture()
    setWebcam({ state: 'OFF', error: null, sent: 0, rejected: 0 })
    try {
      await camerasApi.startSession(cameraId, 'SAMPLE_15S')
      load(cameraId)
    } catch (err) {
      setActionError(err?.message || 'Không khởi chạy được video mẫu 15s.')
    }
  }, [cameraId, load, releaseUploadPreview, stopWebcamCapture])

  const startDemo = useCallback(async () => {
    setActionError(null)
    setActivePredatorAlert(null)
    releaseUploadPreview()
    setUpload(UPLOAD_IDLE)
    stopWebcamCapture()
    setWebcam({ state: 'OFF', error: null, sent: 0, rejected: 0 })
    try {
      await camerasApi.startSession(cameraId, 'DEMO_VIDEO')
      load(cameraId)
    } catch (err) {
      setActionError(err?.message || 'Không khởi chạy được video kiểm thử.')
    }
  }, [cameraId, load, releaseUploadPreview, stopWebcamCapture])

  const toggleStrictFilter = useCallback(async () => {
    const next = !strictFilter
    setStrictFilter(next)
    if (!cameraId) return
    try {
      await camerasApi.setCameraFilter(cameraId, next)
    } catch {
      // If session is not started yet, strictFilter will apply once started or toggled again
    }
  }, [cameraId, strictFilter])

  const dismissPredatorAlert = useCallback(() => {
    setActivePredatorAlert(null)
  }, [])

  const startWebcam = useCallback(async (videoElement) => {
    setActionError(null)
    setActivePredatorAlert(null)
    releaseUploadPreview()
    releaseFramePreview()
    setUpload(UPLOAD_IDLE)
    videoElRef.current = videoElement
    if (!navigator.mediaDevices?.getUserMedia) {
      setWebcam({ state: 'BLOCKED', error: 'Trình duyệt không hỗ trợ truy cập camera (cần HTTPS hoặc localhost).', sent: 0, rejected: 0 })
      return
    }
    setWebcam({ state: 'REQUESTING', error: null, sent: 0, rejected: 0 })
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: FRAME_W }, height: { ideal: FRAME_H }, frameRate: { ideal: 15, max: 30 } },
        audio: false,
      })
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
      const missing = err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError'
      setWebcam({
        state: 'BLOCKED',
        error: denied
          ? 'Chưa được cấp quyền camera cho trang này.'
          : missing
            ? 'Không tìm thấy webcam trên máy.'
            : `Không mở được webcam (${err?.name || 'lỗi'}). Camera có thể đang được ứng dụng khác sử dụng.`,
        sent: 0,
        rejected: 0,
      })
      return
    }
    streamRef.current = stream
    videoElement.srcObject = stream
    try {
      await videoElement.play()
    } catch {
      // autoplay of muted inline video is allowed; ignore
    }
    try {
      await camerasApi.startSession(cameraId, 'LOCAL_CAMERA')
    } catch (err) {
      stopWebcamCapture()
      setWebcam({ state: 'OFF', error: null, sent: 0, rejected: 0 })
      setActionError(err?.message || 'Không khởi chạy được phiên AI cho webcam.')
      return
    }
    setWebcam({ state: 'STREAMING', error: null, sent: 0, rejected: 0 })
    timerRef.current = setInterval(sendFrame, FRAME_INTERVAL_MS)
    load(cameraId)
  }, [cameraId, load, releaseFramePreview, releaseUploadPreview, sendFrame, stopWebcamCapture])

  const stopSession = useCallback(async () => {
    setActionError(null)
    setActivePredatorAlert(null)
    stopWebcamCapture()
    releaseFramePreview()
    setUpload((u) => (u.state === 'PROCESSING' || u.state === 'UPLOADING' ? { ...u, state: 'CANCELLED', error: 'Phiên phân tích video đã bị hủy.' } : u))
    setWebcam((w) => ({ ...w, state: 'OFF' }))
    try {
      await camerasApi.stopSession(cameraId)
    } catch (err) {
      if (classify(err) !== 'NONE') setActionError(err?.message || 'Không dừng được phiên AI.')
    }
    load(cameraId)
  }, [cameraId, load, releaseFramePreview, stopWebcamCapture])

  // Leaving the page / switching camera: release the webcam and end its AI session
  useEffect(() => {
    return () => {
      const hadStream = Boolean(streamRef.current)
      stopWebcamCapture()
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
      if (framePreviewUrlRef.current) URL.revokeObjectURL(framePreviewUrlRef.current)
      framePreviewUrlRef.current = null
      if (hadStream && cameraId) camerasApi.stopSession(cameraId).catch(() => {})
    }
  }, [cameraId, stopWebcamCapture])

  const data = entry.cameraId === cameraId ? entry.data : null
  return {
    loading: Boolean(cameraId) && !data,
    sessionState: data?.sessionState || (cameraId ? 'LOADING' : 'NONE'),
    status: data?.status || null,
    counts: data?.counts || null,
    detection: data?.detection || null,
    error: data?.error || null,
    fetchedAt: data?.fetchedAt || null,
    webcam,
    upload,
    strictFilter,
    framePreviewUrl: isServerVideoRunning ? framePreviewUrl : null,
    activePredatorAlert,
    actionError,
    startSample15s,
    startDemo,
    startUpload,
    startWebcam,
    stopSession,
    toggleStrictFilter,
    dismissPredatorAlert,
  }
}

export default useCameraAiRuntime
