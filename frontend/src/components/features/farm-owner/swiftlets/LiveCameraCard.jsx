import { useCallback, useEffect, useRef, useState } from 'react'
import EnvironmentSelect from '../../../ui/Select'
import { USE_MOCK } from '../../../../api/config.js'
import { camerasApi } from '../../../../api/modules/camerasApi.js'

const SOURCE_PRESETS = [
  { label: 'Webcam', value: 'browser-webcam' },
  { label: 'Ảnh / Video từ máy', value: 'local-file' },
  { label: 'Camera thực (RTSP)', value: 'rtsp://mediamtx:8554/cam01' },
  { label: 'Video mẫu Đếm chim (fcount1)', value: 'ai-pipeline/data/samples/fcount1.mp4' },
  { label: 'Video mẫu 15s', value: 'ai-pipeline/data/samples/15s.mp4' },
  { label: 'Video mẫu 10s', value: 'ai-pipeline/data/samples/10s.mp4' },
  { label: 'Video mẫu 38s', value: 'ai-pipeline/data/samples/38s.mp4' },
  { label: 'Ảnh mẫu thiên địch', value: 'ai-pipeline/data/samples/predators' },
]

const DEFAULT_LINES_BY_SOURCE = {
  'ai-pipeline/data/samples/fcount1.mp4': {
    line: [
      [0.52, 0.08],
      [0.52, 0.92],
    ],
    insideSide: 'negative',
  },
  'ai-pipeline/data/samples/15s.mp4': {
    line: [
      [0.45, 0.15],
      [0.45, 0.5],
    ],
    insideSide: 'positive',
  },
}

function getDefaultLineConfig(src) {
  return (
    DEFAULT_LINES_BY_SOURCE[src] || {
      line: [
        [0.1, 0.35],
        [0.9, 0.35],
      ],
      insideSide: 'positive',
    }
  )
}

function loadSavedLineConfig(src) {
  try {
    const raw = localStorage.getItem(`swiftlet_line_${src}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (
        Array.isArray(parsed?.line) &&
        parsed.line.length === 2 &&
        (parsed.insideSide === 'positive' || parsed.insideSide === 'negative')
      ) {
        return parsed
      }
    }
  } catch {
    // ignore storage errors
  }
  return getDefaultLineConfig(src)
}

function playPredatorSiren() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    ;[0, 0.22].forEach((offset, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(idx === 0 ? 880 : 660, ctx.currentTime + offset)
      gain.gain.setValueAtTime(0.12, ctx.currentTime + offset)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.18)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(ctx.currentTime + offset)
      osc.stop(ctx.currentTime + offset + 0.19)
    })
  } catch {
    // Ignore autoplay restrictions
  }
}

function DetectionBox({
  className = '',
  label,
  confidence,
  labelInsideTop = false,
  labelAlignRight = false,
  style,
}) {
  const boxClasses = [
    'swiftlet-detection-box',
    className,
    labelInsideTop ? 'label-inside-top' : '',
    labelAlignRight ? 'label-align-right' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={boxClasses} style={style}>
      <span>
        {label} · {confidence}%
      </span>
    </div>
  )
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 7.5 8.5 5h7L17 7.5" />
      <rect x="4" y="7.5" width="16" height="11" rx="2" />
      <circle cx="12" cy="13" r="3.2" />
    </svg>
  )
}

function ArrowIcon({ direction }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {direction === 'left' ? (
        <path d="m15 18-6-6 6-6" />
      ) : (
        <path d="m9 6 6 6-6 6" />
      )}
    </svg>
  )
}

function LiveCameraCard({
  cameras = [],
  camera = null,
  selectedCameraId,
  onCameraChange = () => {},
  onStartCamera,
  onStopCamera,
  onDirectDetection,
  activePredatorAlert = null,
  onDismissPredatorAlert,
  streamVersion = 1,
}) {
  const [showBoxes, setShowBoxes] = useState(true)
  const [showLine, setShowLine] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [strictFilter, setStrictFilter] = useState(false)
  const [streamError, setStreamError] = useState(false)
  const [sourceInput, setSourceInput] = useState('browser-webcam')
  const [lineConfig, setLineConfig] = useState(() => loadSavedLineConfig('browser-webcam'))
  const [draggingHandle, setDraggingHandle] = useState(null) // null | 0 | 1
  const [actionLoading, setActionLoading] = useState(false)
  const [webcamActive, setWebcamActive] = useState(false)
  const [localFile, setLocalFile] = useState(null)
  const [localMediaUrl, setLocalMediaUrl] = useState(null)
  const [localMediaType, setLocalMediaType] = useState(null) // 'image' | 'video'
  const [localActive, setLocalActive] = useState(false)
  const [webcamError, setWebcamError] = useState(null)

  const stageRef = useRef(null)
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const mediaStreamRef = useRef(null)
  const captureTimerRef = useRef(null)
  const inFlightRef = useRef(false)
  const strictFilterRef = useRef(false)

  useEffect(() => {
    strictFilterRef.current = strictFilter
  }, [strictFilter])

  useEffect(() => {
    setLineConfig(loadSavedLineConfig(sourceInput))
  }, [sourceInput])

  useEffect(() => {
    if (draggingHandle === null) return undefined
    const handleMove = (e) => {
      const stage = stageRef.current
      if (!stage) return
      const rect = stage.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width))
      const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height))
      setLineConfig((prev) => {
        const nextLine = prev.line.map((pt, idx) =>
          idx === draggingHandle ? [Number(nx.toFixed(3)), Number(ny.toFixed(3))] : pt,
        )
        const next = { ...prev, line: nextLine }
        try {
          localStorage.setItem(`swiftlet_line_${sourceInput}`, JSON.stringify(next))
        } catch {
          // ignore
        }
        return next
      })
    }
    const handleUp = () => setDraggingHandle(null)
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
    }
  }, [draggingHandle, sourceInput])

  const cameraList = cameras && cameras.length > 0 ? cameras : camera ? [camera] : []

  const selectedCamera =
    cameraList.find((item) => item.id === selectedCameraId) ??
    cameraList[0] ??
    null

  const isOnline = webcamActive || localActive || selectedCamera?.status === 'ONLINE'

  const stopBrowserWebcam = useCallback(() => {
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current)
      captureTimerRef.current = null
    }
    inFlightRef.current = false
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setWebcamActive(false)
    setLocalActive(false)
  }, [])

  useEffect(() => {
    return () => {
      if (localMediaUrl) URL.revokeObjectURL(localMediaUrl)
    }
  }, [localMediaUrl])

  function handleLocalFileChange(event) {
    const file = event.target.files?.[0]
    if (!file) return
    if (localMediaUrl) URL.revokeObjectURL(localMediaUrl)
    setLocalFile(file)
    setLocalMediaUrl(URL.createObjectURL(file))
    setLocalMediaType(file.type.startsWith('video/') ? 'video' : 'image')
    setWebcamError(null)
  }

  useEffect(() => {
    setStreamError(false)
    setWebcamError(null)
  }, [selectedCamera?.id, isOnline, streamVersion])

  useEffect(() => {
    return () => {
      stopBrowserWebcam()
    }
  }, [selectedCamera?.id, stopBrowserWebcam])

  useEffect(() => {
    if (webcamActive && videoRef.current && mediaStreamRef.current) {
      videoRef.current.srcObject = mediaStreamRef.current
      videoRef.current.play?.().catch(() => {})
    }
  }, [webcamActive])

  useEffect(() => {
    if (soundEnabled && activePredatorAlert) {
      playPredatorSiren()
    }
  }, [soundEnabled, activePredatorAlert])

  if (cameraList.length === 0 || !selectedCamera) {
    return (
      <section className="swiftlet-card swiftlet-camera-card">
        <div className="swiftlet-card-heading swiftlet-camera-heading">
          <div>
            <h2>Camera AI trực tiếp</h2>
            <p>Chưa có camera khả dụng cho nhà yến này.</p>
          </div>
        </div>
      </section>
    )
  }

  const currentIndex = cameraList.findIndex(
    (item) => item.id === selectedCamera.id,
  )

  function moveCamera(offset) {
    const nextIndex =
      (currentIndex + offset + cameraList.length) % cameraList.length

    onCameraChange(cameraList[nextIndex].id)
  }

  function startVideoCaptureLoop(camId) {
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas')
    }
    captureTimerRef.current = setInterval(() => {
      const video = videoRef.current
      if (!video || video.readyState < 2 || inFlightRef.current) return
      const rawW = video.videoWidth || 1280
      const rawH = video.videoHeight || 720
      const maxW = 960
      const scale = rawW > maxW ? maxW / rawW : 1
      const w = Math.round(rawW * scale)
      const h = Math.round(rawH * scale)
      const canvas = canvasRef.current
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(video, 0, 0, w, h)
      inFlightRef.current = true
      canvas.toBlob(
        async (blob) => {
          try {
            if (blob) {
              const detRes = await camerasApi.pushCameraFrame(camId, blob, {
                params: strictFilterRef.current ? { strict: 'true' } : undefined,
              })
              if (detRes && onDirectDetection) {
                onDirectDetection(camId, detRes)
              }
            }
          } catch {
            // Ignore transient frame drop
          } finally {
            inFlightRef.current = false
          }
        },
        'image/jpeg',
        0.9,
      )
    }, 80)
  }

  async function handleToggleAi() {
    if (actionLoading) return
    setActionLoading(true)
    setWebcamError(null)
    try {
      if (webcamActive || localActive) {
        stopBrowserWebcam()
        if (onStopCamera) {
          await onStopCamera(selectedCamera.id).catch(() => {})
        }
      } else if (isOnline && onStopCamera) {
        await onStopCamera(selectedCamera.id)
      } else if (!isOnline && sourceInput === 'browser-webcam') {
        if (!navigator.mediaDevices?.getUserMedia) {
          setWebcamError('Trình duyệt không hỗ trợ Webcam (yêu cầu localhost hoặc HTTPS).')
          return
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        mediaStreamRef.current = stream
        setWebcamActive(true)
        startVideoCaptureLoop(selectedCamera.id)
      } else if (!isOnline && sourceInput === 'local-file') {
        if (!localFile || !localMediaUrl) {
          setWebcamError('Vui lòng chọn 1 file Ảnh hoặc Video từ máy trước khi bấm Bắt đầu AI.')
          return
        }
        setLocalActive(true)
        if (localMediaType === 'video') {
          startVideoCaptureLoop(selectedCamera.id)
        } else {
          // Push 2 consecutive frames so PredatorMonitor (min_consecutive_frames=2) fires immediately
          const opts = {
            params: strictFilterRef.current ? { strict: 'true' } : undefined,
          }
          const detRes = await camerasApi.pushCameraFrame(selectedCamera.id, localFile, opts)
          if (detRes && onDirectDetection) {
            onDirectDetection(selectedCamera.id, detRes)
          }
          setTimeout(() => {
            camerasApi
              .pushCameraFrame(selectedCamera.id, localFile, opts)
              .then((res2) => {
                if (res2 && onDirectDetection) onDirectDetection(selectedCamera.id, res2)
              })
              .catch(() => {})
          }, 180)
        }
      } else if (!isOnline && onStartCamera) {
        setStreamError(false)
        await onStartCamera(selectedCamera.id, {
          source: sourceInput.trim() || 'ai-pipeline/data/samples/10s.mp4',
          strict: strictFilter,
          line: lineConfig.line,
          insideSide: lineConfig.insideSide,
        })
      }
    } catch (err) {
      stopBrowserWebcam()
      setWebcamError(err?.message || 'Không thể khởi động nguồn camera AI.')
    } finally {
      setActionLoading(false)
    }
  }

  const baseStreamUrl =
    !USE_MOCK && isOnline ? camerasApi.getCameraStreamUrl(selectedCamera.id) : null
  const streamUrl = baseStreamUrl
    ? `${baseStreamUrl}${baseStreamUrl.includes('?') ? '&' : '?'}v=${streamVersion}`
    : null

  return (
    <section className="swiftlet-card swiftlet-camera-card">
      <div className="swiftlet-card-heading swiftlet-camera-heading">
        <div>
          <div className="swiftlet-live-title">
            <i className={isOnline ? '' : 'offline'} />
            <h2>Camera AI trực tiếp</h2>
          </div>

          <p>
            {selectedCamera.zoneName} · {selectedCamera.name}
          </p>
        </div>

        <div className="swiftlet-camera-controls">
          <div className="swiftlet-camera-switcher">
            <button
              type="button"
              className="swiftlet-camera-arrow"
              onClick={() => moveCamera(-1)}
              aria-label="Camera trước"
            >
              <ArrowIcon direction="left" />
            </button>

            <EnvironmentSelect
              value={selectedCamera.id}
              onChange={onCameraChange}
              options={cameraList.map((item) => ({
                value: item.id,
                label: `${item.id} · ${item.name}${
                  item.status === 'OFFLINE' ? ' · Offline' : ''
                }`,
              }))}
            />

            <button
              type="button"
              className="swiftlet-camera-arrow"
              onClick={() => moveCamera(1)}
              aria-label="Camera tiếp theo"
            >
              <ArrowIcon direction="right" />
            </button>
          </div>

          <label className="swiftlet-box-toggle">
            <input
              type="checkbox"
              checked={showBoxes}
              disabled={!isOnline}
              onChange={(event) =>
                setShowBoxes(event.target.checked)
              }
            />

            <span>ByteTrack & Khung</span>
          </label>

          <label className="swiftlet-box-toggle" title="Bật/tắt và kéo thả 2 đầu mút A-B của đường đếm Vào/Ra">
            <input
              type="checkbox"
              checked={showLine}
              onChange={(event) => setShowLine(event.target.checked)}
            />

            <span>Đường đếm</span>
          </label>

          {showLine && (
            <button
              type="button"
              className="swiftlet-sound-btn"
              onClick={() => {
                setLineConfig((prev) => {
                  const next = {
                    ...prev,
                    insideSide: prev.insideSide === 'positive' ? 'negative' : 'positive',
                  }
                  try {
                    localStorage.setItem(`swiftlet_line_${sourceInput}`, JSON.stringify(next))
                  } catch {
                    // ignore
                  }
                  return next
                })
              }}
              title="Đảo chiều phía nào là VÀO (áp dụng khi bấm Bắt đầu AI)"
            >
              Đảo chiều Vào/Ra
            </button>
          )}

          <button
            type="button"
            className={`swiftlet-sound-btn ${soundEnabled ? 'on' : 'off'}`}
            onClick={() => setSoundEnabled((prev) => !prev)}
            title="Bật/tắt âm thanh cảnh báo thiên địch"
          >
            {soundEnabled ? 'Âm báo: Bật' : 'Âm báo: Tắt'}
          </button>

          <button
            type="button"
            className={`swiftlet-sound-btn ${strictFilter ? 'on' : 'off'}`}
            onClick={() => {
              const next = !strictFilter
              setStrictFilter(next)
              strictFilterRef.current = next
              if (!USE_MOCK && selectedCamera?.id) {
                camerasApi.setCameraFilter(selectedCamera.id, next).catch(() => {})
              }
            }}
            title="Bật chế độ chống nhiễu chặt khi quay trong phòng nhiều vật lạ"
          >
            {strictFilter ? 'Lọc nhiễu: Chặt' : 'Lọc nhiễu: Chuẩn'}
          </button>

          {(onStartCamera || onStopCamera) && (
            <div className="swiftlet-ai-control-group">
              {!isOnline && (
                <>
                  <select
                    className="swiftlet-source-preset"
                    disabled={actionLoading}
                    value={
                      SOURCE_PRESETS.some((p) => p.value === sourceInput)
                        ? sourceInput
                        : 'custom'
                    }
                    onChange={(e) => {
                      if (e.target.value !== 'custom') {
                        setSourceInput(e.target.value)
                      }
                    }}
                    aria-label="Chọn nguồn video mẫu hoặc RTSP"
                  >
                    {SOURCE_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">Tùy chỉnh URL...</option>
                  </select>
                  {sourceInput === 'local-file' && (
                    <input
                      type="file"
                      accept="image/*,video/*"
                      className="swiftlet-file-input"
                      disabled={actionLoading}
                      onChange={handleLocalFileChange}
                      aria-label="Chọn ảnh hoặc video từ máy"
                    />
                  )}
                  {sourceInput !== 'browser-webcam' && sourceInput !== 'local-file' && (
                    <input
                      type="text"
                      className="swiftlet-source-input"
                      disabled={actionLoading}
                      value={sourceInput}
                      onChange={(e) => setSourceInput(e.target.value)}
                      placeholder="rtsp://... hoặc đường dẫn video"
                      aria-label="Nguồn video AI"
                    />
                  )}
                </>
              )}
              <button
                type="button"
                className={`swiftlet-ai-action-btn ${isOnline ? 'stop' : 'start'}`}
                onClick={handleToggleAi}
                disabled={actionLoading}
              >
                {actionLoading
                  ? 'Đang xử lý...'
                  : isOnline
                    ? 'Dừng AI'
                    : 'Bắt đầu AI'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        className={`swiftlet-camera-view ${
          !isOnline ? 'offline' : ''
        }`}
      >
        <div className="swiftlet-camera-topbar">
          <span
            className={`swiftlet-live-badge ${
              !isOnline ? 'offline' : ''
            }`}
          >
            <i />
            {isOnline ? 'LIVE' : 'OFFLINE'}
          </span>

          <span>
            {selectedCamera.id} · {selectedCamera.name}
          </span>
        </div>

        {activePredatorAlert && (
          <div className="swiftlet-predator-banner" role="alert">
            <div>
              <strong>CẢNH BÁO THIÊN ĐỊCH:</strong>{' '}
              <span>
                {activePredatorAlert.title} ({activePredatorAlert.confidence}%) ·{' '}
                {activePredatorAlert.time}
              </span>
            </div>
            {onDismissPredatorAlert && (
              <button type="button" onClick={onDismissPredatorAlert}>
                Đóng
              </button>
            )}
          </div>
        )}

        {webcamError && (
          <div className="swiftlet-predator-banner" role="alert">
            <span>{webcamError}</span>
            <button type="button" onClick={() => setWebcamError(null)}>
              Đóng
            </button>
          </div>
        )}

        {isOnline ? (
          <div className="swiftlet-camera-stage" ref={stageRef}>
            {webcamActive ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="swiftlet-camera-stream"
              />
            ) : localActive && localMediaUrl ? (
              localMediaType === 'video' ? (
                <video
                  ref={videoRef}
                  src={localMediaUrl}
                  autoPlay
                  loop
                  playsInline
                  muted
                  className="swiftlet-camera-stream"
                />
              ) : (
                <img
                  src={localMediaUrl}
                  alt="Ảnh test AI"
                  className="swiftlet-camera-stream"
                />
              )
            ) : streamUrl && !streamError ? (
              <img
                key={`${selectedCamera.id}-${streamVersion}`}
                className="swiftlet-camera-stream"
                src={streamUrl}
                alt={`Live stream ${selectedCamera.name}`}
                onError={() => setStreamError(true)}
              />
            ) : (
              <div className="swiftlet-camera-placeholder">
                <span className="swiftlet-camera-icon">
                  <CameraIcon />
                </span>

                <strong>Camera trực tiếp</strong>

                <small>
                  {streamError
                    ? 'Đang chờ khung hình từ AI Service...'
                    : 'Luồng camera sẽ được kết nối từ Camera Node'}
                </small>
              </div>
            )}

            {showLine && (() => {
              const [[ax, ay], [bx, by]] = lineConfig.line
              const x1 = ax * 100
              const y1 = ay * 100
              const x2 = bx * 100
              const y2 = by * 100
              const mx = (x1 + x2) / 2
              const my = (y1 + y2) / 2
              const dx = x2 - x1
              const dy = y2 - y1
              const len = Math.hypot(dx, dy) || 1
              // In image coords (y down), cross(a, b, p) > 0 is (-dy, +dx) normal side
              const sign = lineConfig.insideSide === 'positive' ? 1 : -1
              const nx = (-dy / len) * sign * 5.5
              const ny = (dx / len) * sign * 5.5
              return (
                <>
                  <svg
                    className="swiftlet-count-line-overlay"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#22d3ee"
                      strokeWidth="0.7"
                      strokeDasharray="2.2 1.4"
                    />
                    <line
                      x1={mx}
                      y1={my}
                      x2={mx + nx}
                      y2={my + ny}
                      stroke="#4ade80"
                      strokeWidth="0.75"
                    />
                  </svg>
                  <span
                    className="swiftlet-count-dir-badge"
                    style={{
                      left: `${Math.max(4, Math.min(92, mx + nx))}%`,
                      top: `${Math.max(6, Math.min(92, my + ny))}%`,
                    }}
                  >
                    VÀO
                  </span>
                  {[0, 1].map((idx) => (
                    <button
                      key={`line-handle-${idx}`}
                      type="button"
                      className={`swiftlet-line-handle ${draggingHandle === idx ? 'dragging' : ''}`}
                      style={{
                        left: `${lineConfig.line[idx][0] * 100}%`,
                        top: `${lineConfig.line[idx][1] * 100}%`,
                      }}
                      onPointerDown={(e) => {
                        e.preventDefault()
                        setDraggingHandle(idx)
                      }}
                      title={`Kéo điểm ${idx === 0 ? 'A' : 'B'} của đường đếm (áp dụng khi Bắt đầu AI)`}
                    >
                      {idx === 0 ? 'A' : 'B'}
                    </button>
                  ))}
                </>
              )
            })()}

            {showBoxes && (selectedCamera.trackTrails || []).length > 0 && (
              <svg
                className="swiftlet-track-overlay"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {(selectedCamera.trackTrails || []).map((trail) => (
                  <polyline
                    key={`trail-${trail.id}`}
                    fill="none"
                    stroke={trail.className === 'predator' ? '#ef4444' : '#f59e0b'}
                    strokeWidth="0.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={trail.points}
                  />
                ))}
              </svg>
            )}

            {showBoxes &&
              (selectedCamera.detections || []).map((detection) => (
                <DetectionBox
                  key={detection.id}
                  className={detection.className}
                  label={detection.label}
                  confidence={detection.confidence}
                  labelInsideTop={detection.labelInsideTop}
                  labelAlignRight={detection.labelAlignRight}
                  style={detection.style}
                />
              ))}

            <div className="swiftlet-camera-bottom">
              <span>
                YOLO · ByteTrack ({(selectedCamera.detections || []).length} tracks)
              </span>

              <span>
                {selectedCamera.resolution} ·{' '}
                {selectedCamera.fps ? `${selectedCamera.fps} FPS · ` : ''}
                {selectedCamera.node}
              </span>
            </div>
          </div>
        ) : (
          <div className="swiftlet-camera-offline">
            <span className="swiftlet-camera-icon">
              <CameraIcon />
            </span>

            <strong>Không có tín hiệu camera</strong>

            <p>
              Không thể kết nối tới {selectedCamera.node}.
              Kiểm tra nguồn điện hoặc kết nối mạng của thiết bị.
            </p>

            <small>
              {selectedCamera.id} · {selectedCamera.zoneName}
            </small>
          </div>
        )}
      </div>
    </section>
  )
}

export default LiveCameraCard