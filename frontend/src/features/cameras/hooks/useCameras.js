import { useCallback, useEffect, useRef, useState } from 'react'
import { devicesApi } from '../../../api/modules/devicesApi.js'
import { camerasApi } from '../../../api/modules/camerasApi.js'
import { analyticsApi } from '../../../api/modules/analyticsApi.js'
import { USE_MOCK } from '../../../api/config.js'
import {
  getMockCameras,
  getMockBirdStats,
  getMockAiEvents,
  normalizeCamera,
} from '../adapters/cameraAdapter.js'

function mapDetectionToBox(det, frame, idx) {
  const frameW = Number(frame?.width) || 1
  const frameH = Number(frame?.height) || 1
  const bbox = det?.bbox || {}
  const x1 = Number(bbox.x1 ?? 0)
  const y1 = Number(bbox.y1 ?? 0)
  const x2 = Number(bbox.x2 ?? x1)
  const y2 = Number(bbox.y2 ?? y1)
  const cls = det?.class || 'swiftlet'
  const rawConf = Number(det?.confidence ?? 0)
  const confidence = rawConf <= 1 ? Math.round(rawConf * 100) : Math.round(rawConf)
  const trackId = det?.trackId ?? null
  const leftPct = Math.max(0, Math.min(100, (x1 / frameW) * 100))
  const topPct = Math.max(0, Math.min(100, (y1 / frameH) * 100))
  const widthPct = Math.max(0, Math.min(100, ((x2 - x1) / frameW) * 100))
  const heightPct = Math.max(0, Math.min(100, ((y2 - y1) / frameH) * 100))
  const baseLabel = cls === 'swiftlet' ? 'Swiftlet' : cls.toUpperCase()
  const displayTrackId =
    trackId != null
      ? trackId >= 10000
        ? trackId - 10000
        : trackId >= 5000
          ? trackId - 5000
          : trackId
      : null

  return {
    id: trackId != null ? `track-${trackId}-${idx}` : `det-${idx}`,
    trackId,
    label: displayTrackId != null ? `${baseLabel} #${displayTrackId}` : baseLabel,
    confidence,
    className: cls === 'swiftlet' ? 'swiftlet' : 'predator',
    labelInsideTop: topPct < 9,
    labelAlignRight: leftPct > 74,
    cx: leftPct + widthPct / 2,
    cy: topPct + heightPct / 2,
    style: {
      left: `${leftPct}%`,
      top: `${topPct}%`,
      width: `${widthPct}%`,
      height: `${heightPct}%`,
    },
  }
}

function normalizeAiEvent(evt) {
  if (!evt) return null
  const cls = String(evt.class || 'predator').toLowerCase()
  const rawConf = Number(evt.confidence ?? 0)
  const confidence = rawConf <= 1 ? Number((rawConf * 100).toFixed(1)) : Number(rawConf.toFixed(1))
  const isPredator = evt.eventType === 'PREDATOR_DETECTED' || cls === 'rat' || cls === 'snake'
  const predatorTitle =
    cls === 'rat'
      ? 'Phát hiện CHUỘT (RAT)'
      : cls === 'snake'
        ? 'Phát hiện RẮN (SNAKE)'
        : `Phát hiện thiên địch (${cls.toUpperCase()})`
  return {
    id: evt.eventId || evt.id || `EVT-${Date.now()}`,
    type: isPredator ? 'PREDATOR' : 'ENTRY',
    predatorClass: cls,
    title: isPredator ? predatorTitle : evt.eventType || 'Sự kiện AI',
    location: [evt.zoneId, evt.cameraId].filter(Boolean).join(' · ') || 'Camera AI',
    time: evt.detectedAt ? new Date(evt.detectedAt).toLocaleTimeString('vi-VN') : 'Vừa xong',
    confidence,
    status: isPredator ? 'critical' : 'normal',
  }
}

export function useCameras(farmId = null, cameraId = null, { requireFarmId = false } = {}) {
  const [cameras, setCameras] = useState(() => (USE_MOCK ? getMockCameras() : []))
  const [birdStats, setBirdStats] = useState(() => (USE_MOCK ? getMockBirdStats() : null))
  const [events, setEvents] = useState(() => (USE_MOCK ? getMockAiEvents() : []))
  const [activePredatorAlert, setActivePredatorAlert] = useState(null)
  const [streamVersion, setStreamVersion] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const wsRef = useRef(null)
  const reconnectTimerRef = useRef(null)
  const trackTrailsRef = useRef(new Map())
  const lastFrameIdRef = useRef(0)
  const lastNonEmptyBoxesRef = useRef({ boxes: [], ts: 0 })
  const alertSeqRef = useRef(0)

  const activeCameraId = cameraId || cameras[0]?.id || null

  const applyDirectDetection = useCallback((targetCamId, data, msgCameraId = null) => {
    if (!data || !targetCamId) return
    const fid = Number(data.frameId ?? 0)
    // Only ignore slight out-of-order jitter (1..5 frames); allow full stream/webcam restarts
    if (fid > 2 && fid < lastFrameIdRef.current && lastFrameIdRef.current - fid <= 5) {
      return
    }
    lastFrameIdRef.current = fid

    const rawBoxes = Array.isArray(data.detections)
      ? data.detections.map((d, i) => mapDetectionToBox(d, data.frame, i))
      : []

    const now = Date.now()
    let boxes = rawBoxes
    if (rawBoxes.length > 0) {
      lastNonEmptyBoxesRef.current = { boxes: rawBoxes, ts: now }
    } else if (
      lastNonEmptyBoxesRef.current.boxes.length > 0 &&
      now - lastNonEmptyBoxesRef.current.ts < 250
    ) {
      // Short 250ms visual persistence so fast-moving/blurred swiftlets never blink out on a 1-frame miss
      boxes = lastNonEmptyBoxesRef.current.boxes
    }

    const trailsMap = trackTrailsRef.current
    const seenIds = new Set()
    const alpha = 0.65
    for (const box of rawBoxes) {
      if (box.trackId == null) continue
      seenIds.add(box.trackId)
      const prevEntry = trailsMap.get(box.trackId)
      const smoothX = prevEntry ? alpha * box.cx + (1 - alpha) * prevEntry.smoothX : box.cx
      const smoothY = prevEntry ? alpha * box.cy + (1 - alpha) * prevEntry.smoothY : box.cy
      const updatedPts = [
        ...(prevEntry ? prevEntry.points : []),
        { x: smoothX, y: smoothY },
      ].slice(-14)
      trailsMap.set(box.trackId, {
        className: box.className,
        points: updatedPts,
        smoothX,
        smoothY,
        missed: 0,
      })
    }
    const nextTrails = []
    for (const [key, entry] of trailsMap.entries()) {
      if (!seenIds.has(key)) {
        entry.missed += 1
        if (entry.missed > 4) {
          trailsMap.delete(key)
          continue
        }
      }
      if (entry.points.length >= 2) {
        nextTrails.push({
          id: key,
          className: entry.className,
          points: entry.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '),
        })
      }
    }
    setCameras((prev) =>
      prev.map((c) =>
        c.id === targetCamId || (msgCameraId && c.code === msgCameraId)
          ? { ...c, detections: boxes, trackTrails: nextTrails }
          : c,
      ),
    )
  }, [])

  const fetchCameras = useCallback(async (signal) => {
    try {
      setLoading(true)
      setError(null)

      if (USE_MOCK) {
        const mockList = getMockCameras()
        const filtered = farmId ? mockList.filter((c) => !c.farmId || c.farmId === farmId) : mockList
        setCameras(filtered)
        setBirdStats(getMockBirdStats())
        setEvents(getMockAiEvents())
        return
      }

      if (requireFarmId && !farmId) {
        setCameras([])
        setBirdStats(null)
        setEvents([])
        return
      }
      setCameras([])
      setBirdStats(null)
      setEvents([])

      // Real Mode: Query devices of type CAMERA for the farm
      const devParams = farmId ? { farm_id: farmId } : {}
      const devResponse = await devicesApi.getDevices({ params: devParams, signal })
      const rawDevices = Array.isArray(devResponse)
        ? devResponse
        : devResponse?.items || devResponse?.data || []

      const cameraDevices = rawDevices
        .filter((d) => String(d.device_type || d.type || '').toUpperCase() === 'CAMERA')
        .map((c) => normalizeCamera(c, false))

      setCameras(cameraDevices)

      // In real mode, load live bird performance from Analytics if farmId is provided
      if (farmId) {
        try {
          const summary = await analyticsApi.getFarmSummary(farmId, { signal })
          if (summary?.birdPerformance) {
            const entries = summary.birdPerformance.entries ?? 0
            const exits = summary.birdPerformance.exits ?? 0
            setBirdStats({
              totalCount: entries,
              entries,
              exits,
              netChange: entries - exits,
              returnRate: exits > 0 ? Number(((entries / exits) * 100).toFixed(1)) : 100,
              activeNests: summary.yieldSummary?.activeNests ?? 0,
              change: summary.birdPerformance.change ?? 0,
            })
          }
        } catch {
          // Analytics may be empty or gap
        }
      }

      const targetCamId = cameraId || cameraDevices[0]?.id
      if (targetCamId) {
        try {
          const statusResp = await camerasApi.getCameraStatus(targetCamId, { signal })
          if (statusResp) {
            setCameras((prev) =>
              prev.map((c) =>
                c.id === targetCamId
                  ? {
                      ...c,
                      status: statusResp.status || c.status,
                      fps: statusResp.fps ?? c.fps,
                      resolution:
                        statusResp.width && statusResp.height
                          ? `${statusResp.width}x${statusResp.height}`
                          : c.resolution,
                    }
                  : c,
              ),
            )
          }
        } catch {
          // Offline camera returns 404
        }

        try {
          const countResp = await camerasApi.getLatestBirdCounts(targetCamId, { signal })
          if (countResp) {
            const entries = countResp.entryCount ?? 0
            const exits = countResp.exitCount ?? 0
            setBirdStats((prev) => ({
              ...(prev || {}),
              entries,
              exits,
              netChange: countResp.netChange ?? entries - exits,
              returnRate: exits > 0 ? Number(((entries / exits) * 100).toFixed(1)) : 100,
            }))
          }
        } catch {
          // Count may not be available yet
        }

        try {
          const eventsResp = await camerasApi.getEvents({
            params: { cameraId: targetCamId, limit: 20 },
            signal,
          })
          const rawEvents = Array.isArray(eventsResp)
            ? eventsResp
            : eventsResp?.items || eventsResp?.data || []
          setEvents(rawEvents.map(normalizeAiEvent).filter(Boolean))
        } catch {
          // Events endpoint may be empty or restricted
        }
      }
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Không thể tải thông tin camera AI.')
      }
    } finally {
      setLoading(false)
    }
  }, [farmId, cameraId, requireFarmId])

  useEffect(() => {
    const controller = new AbortController()
    fetchCameras(controller.signal)

    return () => {
      controller.abort()
    }
  }, [fetchCameras])

  // Real-time WebSocket subscription for active camera when !USE_MOCK
  useEffect(() => {
    trackTrailsRef.current.clear()
    lastFrameIdRef.current = 0
    lastNonEmptyBoxesRef.current = { boxes: [], ts: 0 }
    setActivePredatorAlert(null)
    if (USE_MOCK || !activeCameraId) return undefined

    let cancelled = false

    function connectWs() {
      if (cancelled) return
      const wsUrl = camerasApi.getCameraWsUrl(activeCameraId)
      let ws
      try {
        ws = new WebSocket(wsUrl)
      } catch {
        return
      }
      wsRef.current = ws

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          const msgType = msg?.type
          const data = msg?.data
          if (!msgType || !data) return

          if (msgType === 'detection.updated') {
            applyDirectDetection(activeCameraId, data, msg.cameraId)
          } else if (msgType === 'count.updated') {
            const entries = data.entryCount ?? 0
            const exits = data.exitCount ?? 0
            setBirdStats((prev) => ({
              ...(prev || {}),
              entries,
              exits,
              netChange: data.netChange ?? entries - exits,
              returnRate: exits > 0 ? Number(((entries / exits) * 100).toFixed(1)) : 100,
            }))
          } else if (msgType === 'ai.event') {
            const normalized = normalizeAiEvent(data)
            if (normalized) {
              setEvents((prev) => [normalized, ...prev].slice(0, 50))
              if (normalized.type === 'PREDATOR') {
                alertSeqRef.current += 1
                setActivePredatorAlert({ ...normalized, alertSeq: alertSeqRef.current })
              }
            }
          } else if (msgType === 'camera.status') {
            setCameras((prev) =>
              prev.map((c) =>
                c.id === activeCameraId || c.code === msg.cameraId
                  ? {
                      ...c,
                      status: data.status || c.status,
                      fps: data.fps ?? c.fps,
                      resolution:
                        data.width && data.height
                          ? `${data.width}x${data.height}`
                          : c.resolution,
                    }
                  : c,
              ),
            )
          }
        } catch {
          // Ignore malformed frames
        }
      }

      ws.onclose = () => {
        if (!cancelled) {
          reconnectTimerRef.current = setTimeout(connectWs, 3000)
        }
      }
    }

    connectWs()

    return () => {
      cancelled = true
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, [activeCameraId, applyDirectDetection])

  const startCamera = useCallback(async (targetId, body = {}) => {
    trackTrailsRef.current.clear()
    lastFrameIdRef.current = 0
    lastNonEmptyBoxesRef.current = { boxes: [], ts: 0 }
    setActivePredatorAlert(null)
    setCameras((prev) =>
      prev.map((c) =>
        c.id === targetId ? { ...c, detections: [], trackTrails: [] } : c,
      ),
    )
    const res = await camerasApi.startCamera(targetId, body)
    setStreamVersion((v) => v + 1)
    setCameras((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, status: 'ONLINE' } : c)),
    )
    return res
  }, [])

  const stopCamera = useCallback(async (targetId) => {
    const res = await camerasApi.stopCamera(targetId)
    trackTrailsRef.current.clear()
    lastFrameIdRef.current = 0
    lastNonEmptyBoxesRef.current = { boxes: [], ts: 0 }
    setActivePredatorAlert(null)
    setCameras((prev) =>
      prev.map((c) =>
        c.id === targetId ? { ...c, status: 'OFFLINE', detections: [], trackTrails: [] } : c,
      ),
    )
    return res
  }, [])

  const dismissPredatorAlert = useCallback(() => {
    setActivePredatorAlert(null)
  }, [])

  return {
    cameras,
    birdStats,
    events,
    activePredatorAlert,
    dismissPredatorAlert,
    streamVersion,
    loading,
    error,
    refetch: () => fetchCameras(),
    startCamera,
    stopCamera,
    applyDirectDetection,
  }
}

export default useCameras
