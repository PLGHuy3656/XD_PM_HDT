import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Info,
  SlidersHorizontal,
  Square,
  VideoOff,
  X,
} from 'lucide-react'
import {
  AI_CLASS_LABEL,
  formatRelativeTime,
} from '../../hooks/useCameraAiRuntime.js'

function DetectionCanvas({ detection, width, height }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const w = detection?.frame?.width || width || 640
    const h = detection?.frame?.height || height || 480
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, w, h)

    const dets = detection?.detections || []
    if (dets.length === 0) return

    ctx.lineWidth = Math.max(2, Math.round(w / 260))
    const fontSize = Math.max(12, Math.round(w / 44))
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`

    for (const d of dets) {
      const b = d.bbox || {}
      const x1 = b.x1 ?? b.xMin ?? b.left ?? 0
      const y1 = b.y1 ?? b.yMin ?? b.top ?? 0
      const x2 =
        b.x2 ?? b.xMax ?? (b.left != null && b.width != null ? b.left + b.width : x1)
      const y2 =
        b.y2 ?? b.yMax ?? (b.top != null && b.height != null ? b.top + b.height : y1)

      const cls = String(d.class || d.cls || '').toLowerCase()
      const isSwiftlet = cls === 'swiftlet'
      const color = isSwiftlet ? '#2ecc71' : '#e74c3c'

      ctx.strokeStyle = color
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)

      const rawTrack = d.trackId
      const displayTrack =
        rawTrack != null ? (rawTrack >= 10000 ? rawTrack - 10000 : rawTrack) : null
      const label = `${AI_CLASS_LABEL[cls] || cls} ${Math.round(Number(d.confidence || 0) * 100)}%${displayTrack != null ? ` #${displayTrack}` : ''}`

      const metrics = ctx.measureText(label)
      const padX = 6
      const boxH = fontSize + 8
      const boxY = Math.max(0, y1 - boxH - 2)
      ctx.fillStyle = color
      ctx.fillRect(x1, boxY, metrics.width + padX * 2, boxH)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, x1 + padX, boxY + fontSize + 1)
    }
  }, [detection, width, height])

  return <canvas ref={canvasRef} className="camera-overlay" aria-label="Khung nhận diện AI" />
}

function LiveCameraCard({ camera, ai, aiView }) {
  const [showTechSheet, setShowTechSheet] = useState(false)

  if (!camera) {
    return (
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Camera AI</h2>
            <p>Chưa có camera AI được đăng ký cho nhà yến này.</p>
          </div>
        </div>
      </section>
    )
  }

  const { running, sourceMode, source, detections, status, counts } = aiView
  const unavailable = ai.sessionState === 'UNAVAILABLE'
  const uploading = ai.upload.state === 'UPLOADING'
  const detection = running ? ai.detection : null

  return (
    <section className="card camera-card">
      <div className="card-heading">
        <div className="camera-title-wrap">
          <div className="camera-title-row">
            <span className={`status-dot ${running ? 'online' : ''}`} />
            <h2>Camera AI · {camera.code}</h2>
          </div>
          <p>{camera.name}</p>
        </div>
        <div className="camera-head-right">
          <span className={`source-chip ${source.className}`}>{sourceMode}</span>
          <button
            type="button"
            className="icon-btn-subtle"
            onClick={() => setShowTechSheet(true)}
            aria-label="Xem thông số kỹ thuật AI"
            title="Thông số kỹ thuật"
          >
            <Info size={16} />
          </button>
        </div>
      </div>

      {/* Active Predator Banner (strictly when running) */}
      {ai.activePredatorAlert && running && (
        <div className="predator-banner" role="alert">
          <AlertTriangle size={18} className="predator-icon" />
          <div className="predator-text">
            <strong>{ai.activePredatorAlert.title}</strong>
            <span>
              Độ tin cậy {ai.activePredatorAlert.confidence}%
              {ai.activePredatorAlert.frameId != null
                ? ` · Frame #${ai.activePredatorAlert.frameId}`
                : ''}
              {sourceMode === 'SAMPLE_15S' || sourceMode === 'DEMO_VIDEO'
                ? ' · Chế độ Demo (chỉ cảnh báo UI)'
                : ''}
            </span>
          </div>
          <button
            type="button"
            className="btn-dismiss"
            onClick={ai.dismissPredatorAlert}
          >
            Đã hiểu
          </button>
        </div>
      )}

      {/* 16:9 Stage + Detection Canvas */}
      <div className="camera-stage">
        {(sourceMode === 'SAMPLE_15S' || sourceMode === 'DEMO_VIDEO') &&
        ai.framePreviewUrl ? (
          <>
            <img
              src={ai.framePreviewUrl}
              alt="Khung hình video AI trực tiếp"
              className="camera-frame-img"
            />
            <DetectionCanvas
              detection={detection}
              width={status?.width}
              height={status?.height}
            />
          </>
        ) : running &&
          (sourceMode === 'SAMPLE_15S' ||
            sourceMode === 'DEMO_VIDEO' ||
            sourceMode === 'UPLOADED_VIDEO') ? (
          <div className="camera-empty">
            <DetectionCanvas
              detection={detection}
              width={status?.width}
              height={status?.height}
            />
            <p className="camera-empty-caption">
              {sourceMode === 'SAMPLE_15S'
                ? 'Đang nạp khung hình từ video mẫu 15s (INT05)…'
                : sourceMode === 'UPLOADED_VIDEO'
                  ? 'AI đang phân tích video tải lên — hiển thị khung nhận diện.'
                  : 'Sơ đồ vị trí phát hiện trên video kiểm thử tổng hợp.'}
            </p>
          </div>
        ) : (
          <div className="camera-empty">
            <VideoOff size={26} />
            <strong>
              {unavailable ? 'Dịch vụ AI không khả dụng' : 'Chưa có phiên AI đang chạy'}
            </strong>
            <span>
              {unavailable
                ? 'Không kết nối được AI Service. Không hiển thị số liệu giả.'
                : 'Bấm nút (+) ở góc dưới để chọn Video mẫu 15s, Video kiểm thử hoặc tải MP4.'}
            </span>
          </div>
        )}
      </div>

      {/* Compact inline controls: strictFilter + Stop */}
      <div className="camera-quick-controls">
        <button
          type="button"
          className={`chip-btn ${ai.strictFilter ? 'active' : ''}`}
          disabled={unavailable}
          onClick={ai.toggleStrictFilter}
        >
          <SlidersHorizontal size={14} />
          <span>{ai.strictFilter ? 'Lọc nhiễu: Nghiêm ngặt' : 'Lọc nhiễu: Chuẩn V2'}</span>
        </button>

        <button
          type="button"
          className="chip-btn danger"
          disabled={!running && !uploading}
          onClick={ai.stopSession}
        >
          <Square size={13} />
          <span>Dừng</span>
        </button>
      </div>

      {/* Upload / Error feedback */}
      {ai.upload.state !== 'IDLE' && (
        <div className={`inline-note ${ai.upload.error ? 'error' : ''}`}>
          {ai.upload.fileName ? `${ai.upload.fileName} (${ai.upload.sizeMB} MB) · ` : ''}
          {ai.upload.state === 'UPLOADING'
            ? 'Đang tải video lên AI Service…'
            : ai.upload.error
              ? ai.upload.error
              : aiView.completed
                ? 'AI đã xử lý xong toàn bộ video — số liệu thuộc phiên này.'
                : running
                  ? 'AI đang xử lý video tải lên.'
                  : 'Phiên phân tích video đã kết thúc.'}
        </div>
      )}

      {(ai.actionError || aiView.error) && (
        <div className="inline-note error">{ai.actionError || aiView.error}</div>
      )}

      {/* Live detections pill strip */}
      {running && (
        <div className="detections-strip">
          <span className="detections-title">Phát hiện mới nhất:</span>
          {detections.length === 0 ? (
            <span className="muted-text">Chưa có đối tượng trong khung</span>
          ) : (
            <div className="detections-pills">
              {detections.slice(0, 6).map((d, i) => {
                const cls = String(d.class || d.cls || '').toLowerCase()
                const isSwiftlet = cls === 'swiftlet'
                const rawTrack = d.trackId
                const track =
                  rawTrack != null ? (rawTrack >= 10000 ? rawTrack - 10000 : rawTrack) : null
                return (
                  <span
                    key={`${d.trackId ?? 'd'}-${i}`}
                    className={`det-pill ${isSwiftlet ? 'swiftlet' : 'predator'}`}
                  >
                    {AI_CLASS_LABEL[cls] || cls} {Math.round(Number(d.confidence || 0) * 100)}%
                    {track != null ? ` #${track}` : ''}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Technical Specs BottomSheet */}
      {showTechSheet && (
        <div className="sheet-backdrop" onClick={() => setShowTechSheet(false)}>
          <div
            className="sheet-panel"
            role="dialog"
            aria-label="Thông số kỹ thuật Camera AI"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <h3>Thông số kỹ thuật AI</h3>
                <p>Camera {camera.code} · {camera.name}</p>
              </div>
              <button
                type="button"
                className="icon-btn-ghost"
                onClick={() => setShowTechSheet(false)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>
            <div className="sheet-body">
              <p className="tech-note">{source.note}</p>
              <dl className="tech-grid">
                <div>
                  <dt>Trạng thái AI</dt>
                  <dd>{aiView.runtimeLabel}</dd>
                </div>
                <div>
                  <dt>Nguồn hiện tại</dt>
                  <dd>{source.label}</dd>
                </div>
                <div>
                  <dt>Model / Tracker</dt>
                  <dd>{status ? `${status.modelVersion} · ${status.trackerType}` : '--'}</dd>
                </div>
                <div>
                  <dt>FPS xử lý</dt>
                  <dd>{running && status?.fps != null ? Number(status.fps).toFixed(1) : '--'}</dd>
                </div>
                <div>
                  <dt>Khung đã xử lý</dt>
                  <dd>{status ? status.processedFrames : '--'}</dd>
                </div>
                <div>
                  <dt>Cập nhật gần nhất</dt>
                  <dd>{formatRelativeTime(status?.lastFrameAt)}</dd>
                </div>
                <div>
                  <dt>Đếm ròng phiên</dt>
                  <dd>{counts ? `${counts.netChange} (Vào ${counts.entryCount} / Ra ${counts.exitCount})` : '--'}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export default LiveCameraCard
