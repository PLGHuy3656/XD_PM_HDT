import { useRef } from 'react'
import { Film, FlaskConical, Upload, X } from 'lucide-react'

function SourcePickerSheet({
  open,
  onClose,
  disabled,
  uploading,
  onStartSample15s,
  onStartDemo,
  onUploadFile,
}) {
  const fileInputRef = useRef(null)

  if (!open) return null

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        role="dialog"
        aria-label="Chọn nguồn video AI"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div>
            <h3>Chọn nguồn phân tích AI</h3>
            <p>Khởi chạy phiên suy luận YOLO26n V2 trên camera đã chọn</p>
          </div>
          <button
            type="button"
            className="icon-btn-ghost"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body source-options">
          <button
            type="button"
            className="source-option-btn"
            disabled={disabled}
            onClick={() => {
              onStartSample15s()
              onClose()
            }}
          >
            <span className="source-opt-icon">
              <Film size={19} />
            </span>
            <span className="source-opt-text">
              <strong>Video mẫu 15s (INT05)</strong>
              <small>Video hồng ngoại nhà yến thật (chim yến & thiên địch)</small>
            </span>
          </button>

          <button
            type="button"
            className="source-option-btn"
            disabled={disabled}
            onClick={() => {
              onStartDemo()
              onClose()
            }}
          >
            <span className="source-opt-icon">
              <FlaskConical size={19} />
            </span>
            <span className="source-opt-text">
              <strong>Video kiểm thử tổng hợp</strong>
              <small>Fixture hình học synthetic kiểm tra luồng AI</small>
            </span>
          </button>

          <button
            type="button"
            className="source-option-btn"
            disabled={disabled || uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <span className="source-opt-icon">
              <Upload size={19} />
            </span>
            <span className="source-opt-text">
              <strong>{uploading ? 'Đang tải video MP4…' : 'Tải video MP4 từ máy'}</strong>
              <small>Định dạng .mp4, dung lượng tối đa 64 MB</small>
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,.mp4"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) {
                onUploadFile(file)
                onClose()
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}

export default SourcePickerSheet
