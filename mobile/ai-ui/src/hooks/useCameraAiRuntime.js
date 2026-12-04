import { useCallback, useEffect, useRef, useState } from 'react'
import { camerasApi, MAX_UPLOAD_BYTES } from '../api/swiftletsApi.js'

const POLL_MS = 1000
const FRAME_PREVIEW_MS = 180
const RUNNING_STATUSES = ['STARTING', 'ONLINE', 'DEGRADED']
const UPLOAD_IDLE = { state: 'IDLE', fileName: null, sizeMB: null, error: null }

export const AI_CLASS_LABEL = {
  swiftlet: 'Chim yến',
  rat: 'Chuột',
  snake: 'Rắn',
}

export const AI_RUNTIME_LABEL = {
  STARTING: 'Đang khởi động',
  ONLINE: 'Đang xử lý',
  DEGRADED: 'Suy giảm',
  OFFLINE: 'Đã dừng',
  ERROR: 'Lỗi',
}

export const AI_SOURCE_META = {
  SAMPLE_15S: {
    label: 'DEMO 15S (INT05)',
    short: 'Video mẫu 15s',
    className: 'demo',
    note: 'Video mẫu 15s (hồng ngoại nhà yến) — suy luận YOLO26n V2 + ByteTrack thời gian thực. Sự kiện demo chỉ hiển thị UI, không gửi FCM thật.',
  },
  DEMO_VIDEO: {
    label: 'SYNTHETIC TEST',
    short: 'Video kiểm thử',
    className: 'demo',
    note: 'Video kiểm thử tổng hợp (synthetic) — dùng để kiểm tra luồng AI, không phải chim yến thật.',
  },
  UPLOADED_VIDEO: {
    label: 'UPLOADED VIDEO',
    short: 'Video từ máy',
    className: 'lan',
    note: 'Video MP4 tải từ máy, xử lý một lượt bằng model best.pt; file tạm tự xóa khi phiên kết thúc.',
  },
  LAN_CAMERA: {
    label: 'LAN CAMERA',
    short: 'Camera LAN',
    className: 'lan',
    note: 'Camera qua mạng LAN.',
  },
  OFFLINE: {
    label: 'OFFLINE',
    short: 'Chưa có phiên',
    className: 'unavailable',
    note: 'Camera chưa có phiên AI. Bấm nút (+) để chọn Video mẫu 15s, Video kiểm thử hoặc tải video MP4.',
  },
  UNAVAILABLE: {
    label: 'UNAVAILABLE',
    short: 'Không khả dụng',
    className: 'unavailable',
    note: 'Không kết nối được AI Service. Không hiển thị dữ liệu giả thay thế.',
  },
}

const UPLOAD_ERROR_TEXT = {
  413: 'File vượt dung lượng cho phép (tối đa 64 MB).',
  415: 'Định dạng không hỗ trợ — chỉ nhận video MP4.',
  403: 'Không có quyền phân tích video trên camera này.',
  429: 'Đang có quá nhiều phiên phân tích video, vui lòng thử lại sau.',
  502: 'AI Service không khả dụng.',
  503: 'AI Service không khả dụng.',
  504: 'AI Service không phản hồi.',
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '--'
  const ts = new Date(isoString).getTime()
  if (Number.isNaN(ts)) return '--'
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (sec < 5) return 'Vừa xong'
  if (sec < 60) return `${sec} giây trước`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} phút trước`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} giờ trước`
  return `${Math.floor(hr / 24)} ngày trước`
}

function classifyError(err) {
  const s = Number(err?.status ?? 0)
  if (s === 404) return 'NONE'
  if (s === 401 || s === 403) return 'FORBIDDEN'
  if (s === 0 || s === 408 || s === 502 || s === 503 || s === 504 || err?.code === 'TIMEOUT') {
    return 'UNAVAILABLE'
  }
  return 'ERROR'
}

export function resolveAiCameraView(ai, cameraId) {
  if (!ai || !cameraId) {
    return {
      running: false,
      completed: false,
      phase: 'IDLE',
      sourceMode: 'OFFLINE',
      source: AI_SOURCE_META.OFFLINE,
      counts: null,
      detections: [],
      status: null,
      runtimeLabel: '--',
      error: null,
    }
  }
  const status = ai.status
  const unavailable = ai.sessionState === 'UNAVAILABLE' || ai.sessionState === 'FORBIDDEN'
  const running =
    ai.sessionState === 'ACTIVE' && Boolean(status) && RUNNING_STATUSES.includes(status.status)
  const completed =
    !running &&
    ai.sessionState === 'ACTIVE' &&
    status?.sourceMode === 'UPLOADED_VIDEO' &&
    status?.sessionEnded === 'COMPLETED'
  const sourceMode = unavailable
    ? 'UNAVAILABLE'
    : running || completed
      ? status.sourceMode || 'LAN_CAMERA'
      : 'OFFLINE'
  const runtimeError =
    status?.status === 'ERROR' ? status.errorMessage || status.errorCode || 'AI runtime lỗi' : null

  return {
    running,
    completed,
    phase: unavailable ? 'UNAVAILABLE' : running ? 'RUNNING' : completed ? 'COMPLETED' : 'IDLE',
    sourceMode,
    source: AI_SOURCE_META[sourceMode] || AI_SOURCE_META.UNAVAILABLE,
    counts: (running || completed) && ai.counts && ai.counts.cameraId === cameraId ? ai.counts : null,
    detections: running ? ai.detection?.detections || [] : [],
    status: running || completed ? status : null,
    runtimeLabel: unavailable
      ? 'Không khả dụng'
      : completed
        ? 'Đã xử lý xong video'
        : status
          ? AI_RUNTIME_LABEL[status.status] || status.status
          : 'Chưa chạy',
    error:
      ai.sessionState === 'FORBIDDEN'
        ? 'Không có quyền truy cập camera này.'
        : ai.sessionState === 'ERROR'
          ? ai.error || 'Lỗi khi đọc trạng thái AI.'
          : runtimeError,
  }
}

export function useCameraAiRuntime(cameraId) {
  const [entry, setEntry] = useState({ cameraId: null, data: null })
  const [actionError, setActionError] = useState(null)
  const [upload, setUpload] = useState(UPLOAD_IDLE)
  const [strictFilter, setStrictFilter] = useState(false)
  const [framePreviewUrl, setFramePreviewUrl] = useState(null)
  const [activePredatorAlert, setActivePredatorAlert] = useState(null)
  const [liveNotifications, setLiveNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)

  const framePreviewUrlRef = useRef(null)
  const frameInFlightRef = useRef(false)
  const lastPredatorNotifiedRef = useRef(new Map())

  const releaseFramePreview = useCallback(() => {
    if (framePreviewUrlRef.current) {
      URL.revokeObjectURL(framePreviewUrlRef.current)
      framePreviewUrlRef.current = null
    }
    setFramePreviewUrl(null)
  }, [])

  const resetLiveAlerts = useCallback(() => {
    setActivePredatorAlert(null)
    setLiveNotifications([])
    setUnreadCount(0)
    lastPredatorNotifiedRef.current.clear()
  }, [])

  const load = useCallback(async (id, signal) => {
    const [status, counts, detection] = await Promise.allSettled([
      camerasApi.getCameraStatus(id, { signal }),
      camerasApi.getLatestBirdCounts(id, { signal }),
      camerasApi.getLatestDetections(id, { signal }),
    ])
    if (signal?.aborted) return

    const sessionState = status.status === 'fulfilled' ? 'ACTIVE' : classifyError(status.reason)
    const statusVal = status.status === 'fulfilled' ? status.value : null
    const detVal = detection.status === 'fulfilled' ? detection.value : null
    const isRunning =
      sessionState === 'ACTIVE' && Boolean(statusVal) && RUNNING_STATUSES.includes(statusVal.status)

    // Strictly gate real-time predator alerts on ACTIVE RUNNING session (never stale OFFLINE frames)
    if (isRunning && detVal && Array.isArray(detVal.detections)) {
      const predators = detVal.detections.filter((d) => {
        const cls = String(d.class || d.cls || '').toLowerCase()
        return cls === 'rat' || cls === 'snake'
      })
      if (predators.length > 0) {
        const now = Date.now()
        const newAlerts = []
        for (const p of predators) {
          const cls = String(p.class || p.cls || '').toLowerCase()
          const rawTrack = p.trackId
          const displayTrack =
            rawTrack != null ? (rawTrack >= 10000 ? rawTrack - 10000 : rawTrack) : 0
          const dedupKey = `${cls}_${displayTrack}`
          const lastAt = lastPredatorNotifiedRef.current.get(dedupKey) || 0
          if (now - lastAt >= 4000) {
            lastPredatorNotifiedRef.current.set(dedupKey, now)
            newAlerts.push({
              id: `${dedupKey}_${now}`,
              predatorClass: cls,
              title:
                cls === 'rat'
                  ? 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN CHUỘT (RAT)'
                  : 'CẢNH BÁO THIÊN ĐỊCH: PHÁT HIỆN RẮN (SNAKE)',
              confidence: Math.round(Number(p.confidence || 0) * 100),
              frameId: detVal.frameId,
              capturedAt: detVal.capturedAt || new Date().toISOString(),
            })
          }
        }
        if (newAlerts.length > 0) {
          setActivePredatorAlert(newAlerts[0])
          setLiveNotifications((prev) => [...newAlerts, ...prev].slice(0, 30))
          setUnreadCount((c) => c + newAlerts.length)
        }
      }
    } else if (!isRunning) {
      setActivePredatorAlert(null)
      setLiveNotifications([])
      setUnreadCount(0)
      lastPredatorNotifiedRef.current.clear()
    }

    setEntry({
      cameraId: id,
      data: {
        sessionState,
        status: statusVal,
        counts: counts.status === 'fulfilled' ? counts.value : null,
        detection: detVal,
        error:
          status.status === 'rejected' && sessionState !== 'NONE'
            ? status.reason?.message || 'Lỗi kết nối AI'
            : null,
      },
    })
  }, [])

  // Status / counts / detections poll (1s)
  useEffect(() => {
    resetLiveAlerts()
    setActionError(null)
    setUpload(UPLOAD_IDLE)
    if (!cameraId) return undefined

    const controller = new AbortController()
    const first = setTimeout(() => load(cameraId, controller.signal), 0)
    const timer = setInterval(() => load(cameraId, controller.signal), POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      controller.abort()
    }
  }, [cameraId, load, resetLiveAlerts])

  const currentStatus = entry.cameraId === cameraId ? entry.data?.status : null
  const isServerVideoRunning =
    Boolean(cameraId) &&
    entry.cameraId === cameraId &&
    entry.data?.sessionState === 'ACTIVE' &&
    RUNNING_STATUSES.includes(currentStatus?.status) &&
    ['SAMPLE_15S', 'DEMO_VIDEO'].includes(currentStatus?.sourceMode)

  // Header-authenticated JPEG frame loop (180ms) with ObjectURL revocation
  useEffect(() => {
    if (!isServerVideoRunning || !cameraId) {
      releaseFramePreview()
      return undefined
    }
    let cancelled = false
    const abortCtrl = new AbortController()

    const fetchFrame = async () => {
      if (cancelled || frameInFlightRef.current) return
      frameInFlightRef.current = true
      try {
        const blob = await camerasApi.fetchFrameBlob(cameraId, { signal: abortCtrl.signal })
        if (!cancelled && blob) {
          const nextUrl = URL.createObjectURL(blob)
          if (framePreviewUrlRef.current) {
            URL.revokeObjectURL(framePreviewUrlRef.current)
          }
          framePreviewUrlRef.current = nextUrl
          setFramePreviewUrl(nextUrl)
        }
      } catch {
        // Ignore transient cancellation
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

  const startSample15s = useCallback(async () => {
    if (!cameraId) return
    setActionError(null)
    resetLiveAlerts()
    setUpload(UPLOAD_IDLE)
    try {
      await camerasApi.startSession(cameraId, 'SAMPLE_15S')
      load(cameraId)
    } catch (err) {
      setActionError(err?.message || 'Không khởi chạy được video mẫu 15s.')
    }
  }, [cameraId, load, resetLiveAlerts])

  const startDemo = useCallback(async () => {
    if (!cameraId) return
    setActionError(null)
    resetLiveAlerts()
    setUpload(UPLOAD_IDLE)
    try {
      await camerasApi.startSession(cameraId, 'DEMO_VIDEO')
      load(cameraId)
    } catch (err) {
      setActionError(err?.message || 'Không khởi chạy được video kiểm thử.')
    }
  }, [cameraId, load, resetLiveAlerts])

  const startUpload = useCallback(
    async (file) => {
      if (!cameraId || !file) return
      setActionError(null)
      resetLiveAlerts()

      const isMp4 = file.type === 'video/mp4' || /\.mp4$/i.test(file.name || '')
      const sizeMB = Math.round((file.size / (1024 * 1024)) * 10) / 10
      if (!isMp4) {
        setUpload({
          state: 'ERROR',
          fileName: file.name,
          sizeMB,
          error: UPLOAD_ERROR_TEXT[415],
        })
        return
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setUpload({
          state: 'ERROR',
          fileName: file.name,
          sizeMB,
          error: UPLOAD_ERROR_TEXT[413],
        })
        return
      }

      releaseFramePreview()
      setUpload({ state: 'UPLOADING', fileName: file.name, sizeMB, error: null })
      try {
        await camerasApi.uploadVideo(cameraId, file)
        setUpload({ state: 'PROCESSING', fileName: file.name, sizeMB, error: null })
        load(cameraId)
      } catch (err) {
        setUpload({
          state: 'ERROR',
          fileName: file.name,
          sizeMB,
          error:
            UPLOAD_ERROR_TEXT[err?.status] ||
            err?.message ||
            'Tải video lên thất bại.',
        })
        load(cameraId)
      }
    },
    [cameraId, load, releaseFramePreview, resetLiveAlerts],
  )

  const toggleStrictFilter = useCallback(async () => {
    const next = !strictFilter
    setStrictFilter(next)
    if (!cameraId) return
    try {
      await camerasApi.setCameraFilter(cameraId, next)
    } catch {
      // keep toggle state if session not active yet
    }
  }, [cameraId, strictFilter])

  const stopSession = useCallback(async () => {
    if (!cameraId) return
    setActionError(null)
    resetLiveAlerts()
    releaseFramePreview()
    setUpload((u) =>
      u.state === 'PROCESSING' || u.state === 'UPLOADING'
        ? { ...u, state: 'CANCELLED', error: 'Phiên phân tích video đã bị hủy.' }
        : u,
    )
    try {
      await camerasApi.stopSession(cameraId)
    } catch (err) {
      if (classifyError(err) !== 'NONE') {
        setActionError(err?.message || 'Không dừng được phiên AI.')
      }
    }
    load(cameraId)
  }, [cameraId, load, releaseFramePreview, resetLiveAlerts])

  const dismissPredatorAlert = useCallback(() => setActivePredatorAlert(null), [])
  const markNotificationsRead = useCallback(() => setUnreadCount(0), [])

  const data = entry.cameraId === cameraId ? entry.data : null
  return {
    loading: Boolean(cameraId) && !data,
    sessionState: data?.sessionState || (cameraId ? 'LOADING' : 'NONE'),
    status: data?.status || null,
    counts: data?.counts || null,
    detection: data?.detection || null,
    error: data?.error || null,
    upload,
    strictFilter,
    framePreviewUrl,
    activePredatorAlert,
    liveNotifications,
    unreadCount,
    actionError,
    startSample15s,
    startDemo,
    startUpload,
    stopSession,
    toggleStrictFilter,
    dismissPredatorAlert,
    markNotificationsRead,
    clearLiveNotifications: resetLiveAlerts,
  }
}

export default useCameraAiRuntime
