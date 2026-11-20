import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import AppLayout from '../../../components/layout/AppLayout'
import EnvironmentSelect from '../../../components/ui/Select'

import BirdStatsCards from '../../../components/features/farm-owner/swiftlets/BirdStatsCards'
import BirdTrendChart from '../../../components/features/farm-owner/swiftlets/BirdTrendChart'
import LiveCameraCard from '../../../components/features/farm-owner/swiftlets/LiveCameraCard'
import AIEventsTable from '../../../components/features/farm-owner/swiftlets/AIEventsTable'
import { LoadingSpinner, ErrorMessage } from '../../../components/common/feedback/index.js'

import {
  birdStats as defaultMockStats,
  trendData as defaultMockTrend,
} from '../../../components/features/farm-owner/swiftlets/swiftletsMockData'

import { useFarms } from '../../../features/farms/hooks/useFarms'
import { formatFarmOptionLabel } from '../../../features/farms/adapters/farmAdapter.js'
import { useCameras } from '../../../features/cameras/hooks/useCameras'
import { camerasApi } from '../../../api/modules/camerasApi.js'
import { USE_MOCK } from '../../../api/config.js'

import './SwiftletsPage.css'

const FALLBACK_CAMERA = {
  id: 'CAM-NONE',
  name: 'Chưa có camera AI',
  node: 'Camera Node',
  status: 'OFFLINE',
  detections: [],
}

function SwiftletsPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  const {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    error: farmsError,
  } = useFarms()

  const [zoneId, setZoneId] = useState('ALL')
  const [selectedCameraId, setSelectedCameraId] = useState(() => searchParams.get('camera') || null)

  const {
    cameras,
    birdStats,
    events,
    activePredatorAlert,
    dismissPredatorAlert,
    streamVersion,
    loading: camerasLoading,
    error: camerasError,
    refetch: refetchCameras,
    startCamera,
    stopCamera,
  } = useCameras(selectedFarmId, selectedCameraId, { requireFarmId: true })

  const [audioFile, setAudioFile] = useState(null)
  const [audioPreviewUrl, setAudioPreviewUrl] = useState(null)
  const [audioResult, setAudioResult] = useState(null)
  const [audioLoading, setAudioLoading] = useState(false)
  const [audioError, setAudioError] = useState(null)

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl)
    }
  }, [audioPreviewUrl])

  function handleAudioFileChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl)
    setAudioFile(file)
    setAudioPreviewUrl(URL.createObjectURL(file))
    setAudioResult(null)
    setAudioError(null)
  }

  async function handleAnalyzeAudio() {
    if (!audioFile || audioLoading) return
    setAudioLoading(true)
    setAudioError(null)
    try {
      const res = await camerasApi.analyzeAudio(audioFile, selectedCamera.id)
      setAudioResult(res)
    } catch (err) {
      setAudioError(err?.message || 'Không thể phân tích file âm thanh (.wav).')
    } finally {
      setAudioLoading(false)
    }
  }

  const effectiveZones = zones.length > 0 ? zones : selectedFarm?.zones || []

  const availableCameras =
    zoneId && zoneId !== 'ALL'
      ? cameras.filter((camera) => camera.zoneId === zoneId)
      : cameras

  const selectedCamera =
    cameras.find((c) => c.id === selectedCameraId) ||
    availableCameras[0] ||
    cameras[0] ||
    FALLBACK_CAMERA

  const effectiveBirdStats =
    birdStats ||
    (USE_MOCK
      ? defaultMockStats
      : {
          totalCount: '—',
          entries: '—',
          exits: '—',
          returnRate: '—',
          activeNests: '—',
          unavailable: true,
          noCamera: cameras.length === 0,
        })

  function updateCamera(nextCameraId) {
    setSelectedCameraId(nextCameraId)
    setSearchParams({ camera: nextCameraId })
  }

  function handleFarmChange(nextFarmId) {
    setSelectedFarmId(nextFarmId)
    setZoneId('ALL')
    setSelectedCameraId(null)
  }

  function handleZoneChange(nextZoneId) {
    setZoneId(nextZoneId)
    const matchingCamera = cameras.find(
      (camera) => nextZoneId === 'ALL' || camera.zoneId === nextZoneId,
    )
    if (matchingCamera) {
      updateCamera(matchingCamera.id)
    }
  }

  return (
    <AppLayout>
      <div className="swiftlets-page">
        <header className="swiftlets-page-heading">
          <div>
            <span className="swiftlets-eyebrow">AI VISION & AUDIO</span>

            <h1>Giám sát chim yến</h1>

            <p>
              Theo dõi hoạt động ra vào, camera AI và các sự kiện bất thường được
              phát hiện tại nhà yến.
            </p>
          </div>

          <div className={`swiftlets-ai-status ${cameras.length === 0 || selectedCamera.status !== 'ONLINE' ? 'offline' : ''}`}>
            <span>
              <i />
              {cameras.length === 0
                ? 'Chưa có camera AI'
                : selectedCamera.status === 'ONLINE'
                  ? 'Edge AI đang hoạt động'
                  : 'Camera ngoại tuyến'}
            </span>
          </div>
        </header>

        {farmsError && (
          <ErrorMessage title="Lỗi danh sách nhà yến" message={farmsError} />
        )}
        {camerasError && (
          <ErrorMessage
            variant="warning"
            title="Chưa kết nối dịch vụ Camera AI"
            message={
              /upstream|503|unreachable|network/i.test(String(camerasError))
                ? 'Chưa kết nối dịch vụ AI Vision / Camera. Dữ liệu đếm chim sẽ hiển thị khi dịch vụ hoạt động trở lại.'
                : camerasError
            }
            onRetry={refetchCameras}
          />
        )}

        <div className="swiftlets-selectors">
          <label>
            <span>Nhà yến</span>
            <EnvironmentSelect
              value={selectedFarmId || ''}
              onChange={handleFarmChange}
              options={farms.map((farm) => ({
                value: farm.id,
                label: formatFarmOptionLabel(farm),
              }))}
            />
          </label>

          <label>
            <span>Khu vực</span>
            <EnvironmentSelect
              value={zoneId}
              onChange={handleZoneChange}
              options={[
                { value: 'ALL', label: 'Tất cả khu vực' },
                ...effectiveZones.map((zone) => ({
                  value: zone.id,
                  label: zone.name,
                })),
              ]}
            />
          </label>

          <label>
            <span>Camera</span>
            <EnvironmentSelect
              value={selectedCamera.id}
              onChange={updateCamera}
              options={
                cameras.length > 0
                  ? cameras.map((camera) => ({
                      value: camera.id,
                      label: `${camera.code || camera.id} · ${camera.name}`,
                    }))
                  : [{ value: 'CAM-NONE', label: 'Không có camera' }]
              }
            />
          </label>
        </div>

        {camerasLoading && cameras.length === 0 ? (
          <div style={{ padding: '3rem', display: 'flex', justifyContent: 'center' }}>
            <LoadingSpinner size="lg" text="Đang kết nối camera AI..." />
          </div>
        ) : (
          <>
            <BirdStatsCards stats={effectiveBirdStats} />

            <div className="swiftlets-media-grid">
              <LiveCameraCard
                cameras={availableCameras.length > 0 ? availableCameras : cameras}
                camera={selectedCamera}
                selectedCameraId={selectedCamera.id}
                onCameraChange={updateCamera}
                onStartCamera={startCamera}
                onStopCamera={stopCamera}
                activePredatorAlert={activePredatorAlert}
                onDismissPredatorAlert={dismissPredatorAlert}
                streamVersion={streamVersion}
              />
              <BirdTrendChart data={USE_MOCK ? defaultMockTrend : []} />
            </div>

            {!USE_MOCK && (
              <section className="swiftlet-card swiftlet-audio-panel">
                <div className="swiftlet-card-heading">
                  <div>
                    <h2>Giám sát âm thanh nhà yến (Audio AI)</h2>
                    <p>Nghe trực tiếp mẫu âm thanh (.wav) và phân tích bất thường tiếng chim / loa dẫn dụ.</p>
                  </div>
                </div>
                <div className="swiftlet-audio-controls">
                  <input
                    type="file"
                    accept=".wav,audio/wav"
                    onChange={handleAudioFileChange}
                    aria-label="Chọn file âm thanh WAV"
                  />
                  {audioPreviewUrl && (
                    <audio controls src={audioPreviewUrl} className="swiftlet-audio-player" />
                  )}
                  <button
                    type="button"
                    className="swiftlet-ai-action-btn start"
                    onClick={handleAnalyzeAudio}
                    disabled={!audioFile || audioLoading}
                  >
                    {audioLoading ? 'Đang phân tích...' : 'Phân tích âm thanh'}
                  </button>
                </div>
                {audioError && <p className="swiftlet-audio-error">{audioError}</p>}
                {audioResult && (
                  <div className="swiftlet-audio-result">
                    <span>Mức âm: <strong>{Number(audioResult.rms_db).toFixed(1)} dB</strong></span>
                    <span>Tần số chính: <strong>{Math.round(audioResult.dominant_freq_hz)} Hz</strong></span>
                    <span>Tỷ lệ dải yến: <strong>{(Number(audioResult.target_band_energy_ratio) * 100).toFixed(1)}%</strong></span>
                    <span>
                      Trạng thái:{' '}
                      <strong>
                        {audioResult.anomalies?.length > 0
                          ? audioResult.anomalies.map((a) => a.event_type).join(', ')
                          : 'Bình thường'}
                      </strong>
                    </span>
                  </div>
                )}
              </section>
            )}

            <AIEventsTable events={events} />
          </>
        )}
      </div>
    </AppLayout>
  )
}

export default SwiftletsPage
