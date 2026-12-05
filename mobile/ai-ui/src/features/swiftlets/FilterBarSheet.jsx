import { useState } from 'react'
import { ChevronDown, MapPin, X } from 'lucide-react'

function FilterBarSheet({
  farms,
  selectedFarmId,
  onSelectFarm,
  zones,
  selectedZoneId,
  onSelectZone,
  cameras,
  selectedCamera,
  onSelectCamera,
  loadingFarms,
}) {
  const [open, setOpen] = useState(false)
  const selectedFarm = farms.find((f) => f.id === selectedFarmId)
  const farmLabel = selectedFarm
    ? selectedFarm.name
    : loadingFarms
      ? 'Đang tải nhà yến…'
      : 'Chưa có nhà yến'
  const camLabel = selectedCamera ? selectedCamera.code : 'Không có camera'

  return (
    <>
      <button
        type="button"
        className="filter-pill-btn"
        onClick={() => setOpen(true)}
        aria-label="Chọn nhà yến, khu vực và camera"
      >
        <span className="filter-pill-left">
          <MapPin size={15} />
          <span className="filter-pill-text">
            {farmLabel} · {camLabel}
          </span>
        </span>
        <ChevronDown size={16} />
      </button>

      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            className="sheet-panel"
            role="dialog"
            aria-label="Bộ lọc Nhà yến, Khu vực và Camera"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <h3>Chọn Nhà yến & Camera AI</h3>
                <p>Đổi nhà yến sẽ tự động đặt lại khu vực và camera</p>
              </div>
              <button
                type="button"
                className="icon-btn-ghost"
                onClick={() => setOpen(false)}
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              <label className="field-group">
                <span>Nhà yến</span>
                <select
                  value={selectedFarmId || ''}
                  onChange={(e) => onSelectFarm(e.target.value)}
                  disabled={farms.length === 0}
                >
                  {farms.length === 0 ? (
                    <option value="">
                      {loadingFarms ? 'Đang tải…' : 'Chưa có nhà yến'}
                    </option>
                  ) : (
                    farms.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.displayLabel}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="field-group">
                <span>Khu vực</span>
                <select
                  value={selectedZoneId}
                  onChange={(e) => onSelectZone(e.target.value)}
                >
                  <option value="ALL">Tất cả khu vực</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-group">
                <span>Camera AI</span>
                <select
                  value={selectedCamera?.id || ''}
                  onChange={(e) => onSelectCamera(e.target.value)}
                  disabled={cameras.length === 0}
                >
                  {cameras.length === 0 ? (
                    <option value="">Không có camera</option>
                  ) : (
                    cameras.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.displayLabel}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <button
                type="button"
                className="btn-primary full-width"
                onClick={() => setOpen(false)}
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default FilterBarSheet
