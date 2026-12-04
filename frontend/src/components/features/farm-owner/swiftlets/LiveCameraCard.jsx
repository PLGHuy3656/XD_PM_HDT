import { useEffect, useRef, useState } from 'react'
import { formatRelativeTime } from '../../../../features/telemetry/provenance.js'
import { AI_CLASS_LABEL, resolveAiCameraView } from '../../../../features/cameras/aiCameraState.js'

/**
 * INT02 / INT05: AI camera panel driven by the real AI Service (through the Gateway).
 *
 * Source modes are always explicit:
 * - SAMPLE_15S   (built-in 15-second real infrared swiftlet & predator demo video — INT05)
 * - DEMO_VIDEO   (synthetic fixture replayed on the AI Service)
 * - UPLOADED_VIDEO (user-uploaded MP4 processed once)
 * - LOCAL_CAMERA (this computer's webcam, frames sent while the session is on)
 * - UNAVAILABLE / OFFLINE.
 */
const CLASS_LABEL = AI_CLASS_LABEL

function normalizeDisplayTrackId(rawTrack) {
  if (rawTrack == null) return null
  if (rawTrack >= 10000) return rawTrack - 10000
  if (rawTrack >= 5000) return rawTrack - 5000
  return rawTrack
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

function mapDetectionToHtmlBox(det, frameW, frameH, idx) {
  const b = det?.bbox || {}
  const x1 = Number(b.x1 ?? b.xMin ?? b.left ?? 0)
  const y1 = Number(b.y1 ?? b.yMin ?? b.top ?? 0)
  const x2 = Number(b.x2 ?? b.xMax ?? (b.left != null && b.width != null ? b.left + b.width : x1))
  const y2 = Number(b.y2 ?? b.yMax ?? (b.top != null && b.height != null ? b.top + b.height : y1))
  const w = Number(frameW) || 1
  const h = Number(frameH) || 1
  const cls = String(det?.class || 'swiftlet').toLowerCase()
  const rawConf = Number(det?.confidence ?? 0)
  const confidence = rawConf <= 1 ? Math.round(rawConf * 100) : Math.round(rawConf)
  const trackId = det?.trackId ?? null
  const displayTrack = normalizeDisplayTrackId(trackId)
  const leftPct = Math.max(0, Math.min(100, (x1 / w) * 100))
  const topPct = Math.max(0, Math.min(100, (y1 / h) * 100))
  const widthPct = Math.max(0, Math.min(100 - leftPct, ((x2 - x1) / w) * 100))
  const heightPct = Math.max(0, Math.min(100 - topPct, ((y2 - y1) / h) * 100))
  const baseLabel = CLASS_LABEL[cls] || (cls === 'swiftlet' ? 'Chim yến' : cls.toUpperCase())

  return {
    id: trackId != null ? `track-${trackId}-${idx}` : `det-${idx}`,
    trackId,
    label: displayTrack != null ? `${baseLabel} #${displayTrack}` : baseLabel,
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

function DetectionOverlay({ detection, width, height, className }) {
  if (!detection) return <div className={className} aria-label="Khung nhận diện AI" />
  return <DetectionTrails detection={detection} width={width} height={height} className={className} />
}

function DetectionTrails({ detection, width, height, className }) {
  const trailsMapRef = useRef(new Map())
  const lastNonEmptyRef = useRef({ boxes: [], ts: 0 })
  const lastFrameIdRef = useRef(0)
  const [overlayState, setOverlayState] = useState({ boxes: [], trails: [] })

  useEffect(() => {
    const fid = Number(detection.frameId ?? 0)
    if (fid > 2 && fid < lastFrameIdRef.current && lastFrameIdRef.current - fid <= 5) {
      return
    }
    if (fid > 0 && fid < lastFrameIdRef.current) {
      trailsMapRef.current.clear()
    }
    lastFrameIdRef.current = fid

    const w = detection?.frame?.width || width || 640
    const h = detection?.frame?.height || height || 480
    const rawBoxes = (detection?.detections || []).map((d, i) =>
      mapDetectionToHtmlBox(d, w, h, i),
    )

    const now = Date.now()
    let boxes = rawBoxes
    if (rawBoxes.length > 0) {
      lastNonEmptyRef.current = { boxes: rawBoxes, ts: now }
    } else if (
      lastNonEmptyRef.current.boxes.length > 0 &&
      now - lastNonEmptyRef.current.ts < 250
    ) {
      // Short 250ms visual persistence so fast-moving/blurred swiftlets never blink out on a 1-frame miss
      boxes = lastNonEmptyRef.current.boxes
    }

    const trailsMap = trailsMapRef.current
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

    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) setOverlayState({ boxes, trails: nextTrails })
    })
    return () => { cancelled = true }
  }, [detection, width, height])

  return (
    <div className={className} aria-label="Khung nhận diện AI">
      {overlayState.trails.length > 0 && (
        <svg
          className="swiftlet-track-overlay"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {overlayState.trails.map((trail) => (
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
      {overlayState.boxes.map((box) => {
        const boxClasses = [
          'swiftlet-detection-box',
          box.className,
          box.labelInsideTop ? 'label-inside-top' : '',
          box.labelAlignRight ? 'label-align-right' : '',
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <div key={box.id} className={boxClasses} style={box.style}>
            <span>
              {box.label} · {box.confidence}%
            </span>
          </div>
        )
      })}
    </div>
  )
}

function LiveCameraCard({ camera, ai }) {
  const videoRef = useRef(null)
  const fileRef = useRef(null)
  const lastSirenKeyRef = useRef(null)
  const cameraId = camera?.id && camera.id !== 'CAM-NONE' ? camera.id : null

  const activeAlert = ai?.activePredatorAlert || null
  const isRunningForSiren = Boolean(cameraId && ai && resolveAiCameraView(ai, cameraId).running)

  useEffect(() => {
    if (!isRunningForSiren || !activeAlert) {
      if (!activeAlert) lastSirenKeyRef.current = null
      return
    }
    const alertKey = `${activeAlert.predatorClass || ''}-${activeAlert.frameId ?? ''}-${activeAlert.capturedAt || ''}`
    if (lastSirenKeyRef.current !== alertKey) {
      lastSirenKeyRef.current = alertKey
      playPredatorSiren()
    }
  }, [isRunningForSiren, activeAlert])

  if (!cameraId || !ai) {
    return (
      <section className="swiftlet-card swiftlet-camera-card" data-testid="ai-camera-card">
        <div className="swiftlet-card-heading swiftlet-camera-heading">
          <div>
            <h2>Camera AI</h2>
            <p>Chưa có camera AI được đăng ký cho nhà yến này.</p>
          </div>
        </div>
      </section>
    )
  }

  const status = ai.status
  const view = resolveAiCameraView(ai, cameraId)
  const { running, sourceMode, source, counts, detections } = view
  const webcamOn = ai.webcam.state === 'STREAMING' || ai.webcam.state === 'REQUESTING'
  const detection = running ? ai.detection : null

  return (
    <section
      className="swiftlet-card swiftlet-camera-card ai-camera-card"
      data-testid="ai-camera-card"
      data-source-mode={sourceMode}
      data-session-state={ai.sessionState}
    >
      <div className="swiftlet-card-heading swiftlet-camera-heading">
        <div>
          <div className="swiftlet-live-title">
            <i className={running ? '' : 'offline'} />
            <h2>Camera AI · {camera.code || cameraId}</h2>
          </div>
          <p>{camera.name}</p>
        </div>
        <span className={`ai-source-chip ai-source-chip--${source.className}`} data-testid="ai-source-mode">
          {source.label}
        </span>
      </div>

      {ai.activePredatorAlert && running && (
        <div className="swiftlet-predator-alert-banner" role="alert" data-testid="ai-predator-alert-banner">
          <div>
            <strong>⚠ {ai.activePredatorAlert.title}</strong>
            <span>
              Độ tin cậy: {ai.activePredatorAlert.confidence}% · Frame #{ai.activePredatorAlert.frameId}
              {sourceMode === 'SAMPLE_15S' || sourceMode === 'DEMO_VIDEO'
                ? ' · (Chế độ Demo — chỉ cảnh báo trên giao diện, không gửi FCM thật)'
                : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={ai.dismissPredatorAlert}
            aria-label="Đóng cảnh báo thiên địch"
            data-testid="ai-predator-alert-dismiss"
          >
            Đã hiểu
          </button>
        </div>
      )}

      <div className="ai-camera-actions">
        <button
          type="button"
          onClick={ai.startSample15s}
          disabled={ai.sessionState === 'UNAVAILABLE' || webcamOn}
          data-testid="ai-start-sample-15s"
        >
          Video mẫu 15s (INT05)
        </button>
        <button
          type="button"
          onClick={ai.startDemo}
          disabled={ai.sessionState === 'UNAVAILABLE' || webcamOn}
          data-testid="ai-start-demo"
        >
          Video kiểm thử tổng hợp
        </button>
        <button
          type="button"
          onClick={() => ai.startWebcam(videoRef.current)}
          disabled={ai.sessionState === 'UNAVAILABLE' || webcamOn}
          data-testid="ai-start-webcam"
        >
          Bật webcam máy này
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={ai.sessionState === 'UNAVAILABLE' || webcamOn || ai.upload.state === 'UPLOADING'}
          data-testid="ai-upload-video"
        >
          Video từ máy
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,.mp4"
          hidden
          data-testid="ai-upload-input"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) ai.startUpload(f)
          }}
        />
        <button
          type="button"
          onClick={ai.toggleStrictFilter}
          disabled={ai.sessionState === 'UNAVAILABLE'}
          data-testid="ai-toggle-strict"
        >
          {ai.strictFilter ? 'Lọc nhiễu: Nghiêm ngặt' : 'Lọc nhiễu: Chuẩn V2'}
        </button>
        <button
          type="button"
          onClick={ai.stopSession}
          disabled={!running && !webcamOn && ai.upload.state !== 'UPLOADING'}
          data-testid="ai-stop"
        >
          Dừng
        </button>
      </div>

      <div className="ai-camera-stage">
        <video
          ref={videoRef}
          className={`ai-camera-video ${ai.webcam.state === 'STREAMING' || ai.webcam.state === 'REQUESTING' ? '' : 'is-hidden'}`}
          muted
          playsInline
          data-testid="ai-webcam-preview"
        />
        {sourceMode === 'LOCAL_CAMERA' && webcamOn && (
          <DetectionOverlay detection={detection} width={status?.width} height={status?.height} className="ai-camera-overlay" />
        )}
        {sourceMode === 'UPLOADED_VIDEO' && ai.upload.objectUrl && (
          <>
            <video
              className="ai-camera-video"
              src={ai.upload.objectUrl}
              muted
              autoPlay
              playsInline
              controls
              data-testid="ai-upload-preview"
            />
            {running && <DetectionOverlay detection={detection} width={status?.width} height={status?.height} className="ai-camera-overlay" />}
          </>
        )}
        {sourceMode === 'UPLOADED_VIDEO' && !ai.upload.objectUrl && (
          <div className="ai-camera-schematic">
            <DetectionOverlay detection={detection} width={status?.width} height={status?.height} className="ai-camera-schematic-canvas" />
            <small>Video được tải lên từ phiên khác — chỉ hiển thị sơ đồ vị trí phát hiện.</small>
          </div>
        )}
        {(sourceMode === 'SAMPLE_15S' || sourceMode === 'DEMO_VIDEO') && (
          ai.framePreviewUrl ? (
            <>
              <img
                src={ai.framePreviewUrl}
                alt="Khung hình video AI trực tiếp"
                className="ai-camera-video"
                data-testid="ai-server-frame-preview"
              />
              <DetectionOverlay detection={detection} width={status?.width} height={status?.height} className="ai-camera-overlay" />
            </>
          ) : (
            <div className="ai-camera-schematic">
              <DetectionOverlay detection={detection} width={status?.width} height={status?.height} className="ai-camera-schematic-canvas" />
              <small>
                {sourceMode === 'SAMPLE_15S'
                  ? 'Đang nạp khung hình từ video mẫu 15s (INT05)…'
                  : 'Sơ đồ vị trí phát hiện của AI trên video kiểm thử tổng hợp.'}
              </small>
            </div>
          )
        )}
        {(sourceMode === 'UNAVAILABLE' || sourceMode === 'OFFLINE') && !webcamOn && (
          <div className="ai-camera-empty" data-testid="ai-camera-unavailable">
            <strong>{ai.sessionState === 'UNAVAILABLE' ? 'Dịch vụ AI không khả dụng' : 'Chưa có nguồn hình ảnh'}</strong>{' '}
            <span>
              {ai.sessionState === 'UNAVAILABLE'
                ? 'Không kết nối được AI Service. Không có số liệu nào được hiển thị thay thế.'
                : 'Camera chưa có phiên AI. Chọn "Video mẫu 15s (INT05)", "Video từ máy", "Bật webcam máy này" hoặc "Video kiểm thử tổng hợp".'}
            </span>
          </div>
        )}
      </div>

      <p className="ai-camera-note">{source.note}</p>
      {ai.upload.state !== 'IDLE' && (
        <p className={ai.upload.error ? 'ai-camera-error' : 'ai-camera-note'} data-testid="ai-upload-status">
          {ai.upload.fileName ? `${ai.upload.fileName} (${ai.upload.sizeMB} MB) · ` : ''}
          {ai.upload.state === 'UPLOADING'
            ? 'Đang tải video lên AI Service…'
            : ai.upload.error
              ? ai.upload.error
              : view.phase === 'COMPLETED'
                ? 'AI đã xử lý xong toàn bộ video — kết quả bên dưới thuộc phiên này.'
                : running
                  ? 'AI đang xử lý video (tốc độ thực, tối đa 10 khung/giây). Preview là bản phát cục bộ trên máy bạn.'
                  : 'Phiên phân tích video đã kết thúc.'}
        </p>
      )}
      {(ai.webcam.error || ai.actionError || ai.error || status?.errorMessage) && (
        <p className="ai-camera-error" data-testid="ai-camera-error">
          {ai.webcam.error || ai.actionError || ai.error || `${status.errorCode}: ${status.errorMessage}`}
        </p>
      )}

      <dl className="ai-camera-runtime" data-testid="ai-runtime">
        <div><dt>Trạng thái AI</dt><dd>{view.runtimeLabel}</dd></div>
        <div><dt>Model / Tracker</dt><dd>{status ? `${status.modelVersion} · ${status.trackerType}` : '--'}</dd></div>
        <div><dt>FPS xử lý</dt><dd>{running ? status.fps.toFixed(1) : '--'}</dd></div>
        <div><dt>Khung đã xử lý</dt><dd>{view.status ? view.status.processedFrames : '--'}</dd></div>
        <div><dt>Khung hình gần nhất</dt><dd>{status?.lastFrameAt ? formatRelativeTime(status.lastFrameAt) : '--'}</dd></div>
        <div><dt>Webcam gửi / lỗi</dt><dd>{sourceMode === 'LOCAL_CAMERA' || webcamOn ? `${ai.webcam.sent} / ${ai.webcam.rejected}` : '--'}</dd></div>
      </dl>

      <div className="ai-camera-results">
        <div data-testid="ai-detections">
          <strong>Phát hiện mới nhất</strong>
          {detections.length === 0 ? (
            <span className="ai-muted">{running ? 'Không có đối tượng trong khung gần nhất' : '--'}</span>
          ) : (
            <ul>
              {detections.slice(0, 6).map((d, i) => {
                const displayTrack = normalizeDisplayTrackId(d.trackId)
                return (
                  <li key={`${d.trackId ?? 'x'}-${i}`}>
                    {CLASS_LABEL[d.class] || d.class} · {(d.confidence * 100).toFixed(0)}%{displayTrack != null ? ` · track #${displayTrack}` : ''}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div data-testid="ai-counts">
          <strong>Đếm qua vạch (phiên hiện tại)</strong>
          {counts ? (
            <span>
              Vào <b data-testid="ai-count-entry">{counts.entryCount}</b> · Ra <b data-testid="ai-count-exit">{counts.exitCount}</b> · Ròng {counts.netChange}
              <small> · cập nhật {formatRelativeTime(counts.recordedAt)}</small>
            </span>
          ) : (
            <span className="ai-muted">Chưa có số liệu đếm</span>
          )}
        </div>
      </div>
    </section>
  )
}

export default LiveCameraCard
