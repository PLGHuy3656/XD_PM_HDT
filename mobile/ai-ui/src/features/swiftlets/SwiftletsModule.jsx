import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Plus, RefreshCw } from 'lucide-react'
import { camerasApi, farmsApi } from '../../api/swiftletsApi.js'
import {
  resolveAiCameraView,
  useCameraAiRuntime,
} from '../../hooks/useCameraAiRuntime.js'
import { useFarmAiEvents } from '../../hooks/useFarmAiEvents.js'
import FilterBarSheet from './FilterBarSheet.jsx'
import BirdStatsRow from './BirdStatsRow.jsx'
import LiveCameraCard from './LiveCameraCard.jsx'
import AudioPanel from './AudioPanel.jsx'
import AiEventsList from './AiEventsList.jsx'
import SourcePickerSheet from './SourcePickerSheet.jsx'

/**
 * Standalone embeddable `/owner/swiftlets` module (no AppShell / no BottomNavigationBar).
 * Designed so the team leader can mount it directly into the unified mobile app later.
 */
function SwiftletsModule({ onAiRuntimeChange }) {
  const [farms, setFarms] = useState([])
  const [zones, setZones] = useState([])
  const [cameras, setCameras] = useState([])
  const [selectedFarmId, setSelectedFarmId] = useState(null)
  const [selectedZoneId, setSelectedZoneId] = useState('ALL')
  const [selectedCameraId, setSelectedCameraId] = useState(null)

  const [loadingFarms, setLoadingFarms] = useState(true)
  const [loadingCameras, setLoadingCameras] = useState(false)
  const [farmsError, setFarmsError] = useState(null)
  const [camerasError, setCamerasError] = useState(null)

  const [activeTab, setActiveTab] = useState('camera') // 'camera' | 'audio' | 'events'
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false)

  const loadFarms = useCallback(async (signal) => {
    setLoadingFarms(true)
    setFarmsError(null)
    try {
      const list = await farmsApi.getFarms({ signal })
      if (signal?.aborted) return
      setFarms(list)
      setSelectedFarmId((prev) =>
        prev && list.some((f) => f.id === prev) ? prev : list[0]?.id || null,
      )
    } catch (err) {
      if (!signal?.aborted && err?.code !== 'ABORTED') {
        setFarmsError(err?.message || 'Không tải được danh sách nhà yến.')
      }
    } finally {
      if (!signal?.aborted) setLoadingFarms(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadFarms(controller.signal)
    return () => controller.abort()
  }, [loadFarms])

  const loadFarmResources = useCallback(async (farmId, signal) => {
    if (!farmId) {
      setZones([])
      setCameras([])
      return
    }
    setLoadingCameras(true)
    setCamerasError(null)
    try {
      const [zoneList, camList] = await Promise.all([
        farmsApi.getFarmZones(farmId, { signal }),
        camerasApi.getCamerasByFarm(farmId, { signal }),
      ])
      if (signal?.aborted) return
      setZones(zoneList)
      setCameras(camList)
      setSelectedCameraId((prev) =>
        prev && camList.some((c) => c.id === prev) ? prev : camList[0]?.id || null,
      )
    } catch (err) {
      if (!signal?.aborted && err?.code !== 'ABORTED') {
        setCamerasError(
          err?.isUnavailable
            ? 'Chưa kết nối dịch vụ Camera AI. Dữ liệu sẽ hiển thị khi dịch vụ hoạt động trở lại.'
            : err?.message || 'Không tải được danh sách camera.',
        )
      }
    } finally {
      if (!signal?.aborted) setLoadingCameras(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadFarmResources(selectedFarmId, controller.signal)
    return () => controller.abort()
  }, [selectedFarmId, loadFarmResources])

  const availableCameras = useMemo(() => {
    if (!selectedZoneId || selectedZoneId === 'ALL') return cameras
    return cameras.filter((c) => c.zoneId === selectedZoneId)
  }, [cameras, selectedZoneId])

  const selectedCamera = useMemo(() => {
    return (
      cameras.find((c) => c.id === selectedCameraId) ||
      availableCameras[0] ||
      cameras[0] ||
      null
    )
  }, [cameras, selectedCameraId, availableCameras])

  const ai = useCameraAiRuntime(selectedCamera?.id || null)
  const aiView = useMemo(
    () => resolveAiCameraView(ai, selectedCamera?.id || null),
    [ai, selectedCamera],
  )
  const aiEvents = useFarmAiEvents(selectedFarmId, 20)

  const cameraNames = useMemo(
    () => Object.fromEntries(cameras.map((c) => [c.id, c.displayLabel])),
    [cameras],
  )
  const zoneNames = useMemo(
    () => Object.fromEntries(zones.map((z) => [z.id, z.name])),
    [zones],
  )

  // Notify standalone AppShell (optional) about live status / real-time predator alerts
  useEffect(() => {
    if (typeof onAiRuntimeChange !== 'function') return
    onAiRuntimeChange({
      running: aiView.running,
      unreadCount: aiView.running ? ai.unreadCount : 0,
      liveNotifications: aiView.running ? ai.liveNotifications : [],
      sourceMode: aiView.sourceMode,
      sourceShort: aiView.source.short,
      markRead: ai.markNotificationsRead,
      clearLive: ai.clearLiveNotifications,
      events: aiEvents.events,
      eventsState: aiEvents.state,
      cameraNames,
      zoneNames,
    })
  }, [
    onAiRuntimeChange,
    aiView.running,
    aiView.sourceMode,
    aiView.source.short,
    ai.unreadCount,
    ai.liveNotifications,
    ai.markNotificationsRead,
    ai.clearLiveNotifications,
    aiEvents.events,
    aiEvents.state,
    cameraNames,
    zoneNames,
  ])

  function handleSelectFarm(nextFarmId) {
    setSelectedFarmId(nextFarmId)
    setSelectedZoneId('ALL')
    setSelectedCameraId(null)
  }

  function handleSelectZone(nextZoneId) {
    setSelectedZoneId(nextZoneId)
    const match = cameras.find(
      (c) => nextZoneId === 'ALL' || c.zoneId === nextZoneId,
    )
    if (match) setSelectedCameraId(match.id)
  }

  const statusText =
    cameras.length === 0
      ? 'Chưa có camera AI'
      : ai.sessionState === 'UNAVAILABLE'
        ? 'AI Service không khả dụng'
        : aiView.running
          ? `AI đang xử lý · ${aiView.source.short}`
          : aiView.completed
            ? 'AI đã xử lý xong video tải lên'
            : 'Camera chưa có phiên AI'

  return (
    <div className="swiftlets-module">
      {/* Status pill + Refresh */}
      <div className="status-bar-row">
        <span className={`ai-status-pill ${aiView.running ? 'online' : ''}`}>
          <i />
          <span>{statusText}</span>
        </span>
        <button
          type="button"
          className="icon-btn-subtle"
          onClick={() =>
            selectedFarmId ? loadFarmResources(selectedFarmId) : loadFarms()
          }
          aria-label="Làm mới dữ liệu"
          title="Làm mới"
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {farmsError && (
        <div className="alert-box error">
          <AlertCircle size={16} />
          <span>{farmsError}</span>
        </div>
      )}
      {camerasError && (
        <div className="alert-box warning">
          <AlertCircle size={16} />
          <span>{camerasError}</span>
        </div>
      )}

      {/* 1-line Filter Pill + BottomSheet */}
      <FilterBarSheet
        farms={farms}
        selectedFarmId={selectedFarmId}
        onSelectFarm={handleSelectFarm}
        zones={zones}
        selectedZoneId={selectedZoneId}
        onSelectZone={handleSelectZone}
        cameras={cameras}
        selectedCamera={selectedCamera}
        onSelectCamera={setSelectedCameraId}
        loadingFarms={loadingFarms}
      />

      {/* Page-scoped Segmented Tab (NOT an App-level BottomNavigationBar) */}
      <div className="segmented-tabs" role="tablist" aria-label="Chế độ xem Giám sát chim yến">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'camera'}
          className={`seg-btn ${activeTab === 'camera' ? 'active' : ''}`}
          onClick={() => setActiveTab('camera')}
        >
          Camera AI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audio'}
          className={`seg-btn ${activeTab === 'audio' ? 'active' : ''}`}
          onClick={() => setActiveTab('audio')}
        >
          Âm thanh
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'events'}
          className={`seg-btn ${activeTab === 'events' ? 'active' : ''}`}
          onClick={() => setActiveTab('events')}
        >
          Sự kiện ({aiEvents.events.length})
        </button>
      </div>

      {loadingCameras && cameras.length === 0 ? (
        <div className="loading-box">Đang kết nối camera AI…</div>
      ) : (
        <>
          {activeTab === 'camera' && (
            <>
              <BirdStatsRow aiView={aiView} hasCamera={cameras.length > 0} />
              <LiveCameraCard camera={selectedCamera} ai={ai} aiView={aiView} />
            </>
          )}

          {activeTab === 'audio' && <AudioPanel />}

          {activeTab === 'events' && (
            <AiEventsList
              events={aiEvents.events}
              state={aiEvents.state}
              cameraNames={cameraNames}
              zoneNames={zoneNames}
            />
          )}
        </>
      )}

      {/* Floating Action Button to pick AI video source */}
      {selectedCamera && (
        <button
          type="button"
          className="fab-source"
          onClick={() => setSourceSheetOpen(true)}
          aria-label="Chọn nguồn video AI"
          title="Chọn nguồn video AI"
        >
          <Plus size={22} />
        </button>
      )}

      <SourcePickerSheet
        open={sourceSheetOpen}
        onClose={() => setSourceSheetOpen(false)}
        disabled={ai.sessionState === 'UNAVAILABLE'}
        uploading={ai.upload.state === 'UPLOADING'}
        onStartSample15s={() => {
          setActiveTab('camera')
          ai.startSample15s()
        }}
        onStartDemo={() => {
          setActiveTab('camera')
          ai.startDemo()
        }}
        onUploadFile={(file) => {
          setActiveTab('camera')
          ai.startUpload(file)
        }}
      />
    </div>
  )
}

export default SwiftletsModule
