import { useEffect, useRef, useState } from 'react'
import { LocalSpeakerController, SPEAKER_CHANNELS } from '../../../../features/cameras/speakerController.js'

/**
 * INT05-C: Hệ thống Âm thanh Nhà yến 2 Kênh (Local IoT Demo)
 * - Kênh 1 ('call'): Loa gọi đàn (Loa ngoài / Ngoài trời)
 * - Kênh 2 ('lullaby'): Loa ru trong nhà (Loa trong)
 * - Thực thi bởi LocalSpeakerController:
 *   + Bật -> phát âm thanh thực tế trên trình duyệt (status = 'PLAYING').
 *   + Tắt -> dừng phát thực tế (status = 'STOPPED').
 *   + Thanh trượt âm lượng 0-100% cập nhật trực tiếp HTMLAudioElement / Web Audio GainNode.
 *   + Hiển thị trung thực trạng thái LOCAL_DEMO, không giả lập ACK từ thiết bị phần cứng thật.
 */
function AudioAttractionPanel() {
  const controllerRef = useRef(null)
  const [state, setState] = useState(() => ({
    mode: 'LOCAL_DEMO',
    call: { status: 'STOPPED', volume: SPEAKER_CHANNELS.call.defaultVolume, sourceType: null, error: null },
    lullaby: { status: 'STOPPED', volume: SPEAKER_CHANNELS.lullaby.defaultVolume, sourceType: null, error: null },
  }))

  useEffect(() => {
    const ctrl = new LocalSpeakerController((nextSnapshot) => {
      setState(nextSnapshot)
    })
    controllerRef.current = ctrl
    return () => {
      ctrl.dispose()
      controllerRef.current = null
    }
  }, [])

  function handleToggle(channelId) {
    controllerRef.current?.toggle(channelId)
  }

  function handleVolumeChange(channelId, value) {
    controllerRef.current?.setVolume(channelId, value)
  }

  function renderChannelCard(channelId) {
    const meta = SPEAKER_CHANNELS[channelId]
    const ch = state[channelId] || { status: 'STOPPED', volume: meta.defaultVolume, sourceType: null, error: null }
    const isPlaying = ch.status === 'PLAYING'
    const isError = ch.status === 'ERROR'

    return (
      <div
        key={channelId}
        className={`swiftlet-speaker-card ${isPlaying ? 'active' : ''}`}
        data-testid={`speaker-card-${channelId}`}
        data-speaker-status={ch.status}
      >
        <div className="swiftlet-speaker-top">
          <div>
            <strong>{meta.name}</strong>
            <small>{meta.description}</small>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="swiftlet-audio-mode-badge" data-testid={`speaker-mode-${channelId}`}>
              LOCAL_DEMO
            </span>
            <span
              className={`swiftlet-speaker-toggle ${isPlaying ? 'on' : 'off'}`}
              data-testid={`speaker-state-${channelId}`}
            >
              {ch.status}
            </span>
          </div>
        </div>

        <div className="swiftlet-speaker-meta">
          <span>
            Nguồn phát:{' '}
            {isPlaying
              ? ch.sourceType === 'MP3_FILE'
                ? `File MP3 dụ yến cục bộ (${meta.audioUrl} · Loop)`
                : ch.sourceType === 'WAV_FILE'
                  ? `File WAV mẫu cục bộ (${meta.wavUrl} · Loop)`
                  : 'Bộ tổng hợp âm thanh mẫu Web Audio API (Local Synth Fallback)'
              : 'Đang dừng · Phát trực tiếp trên trình duyệt (chưa kích hoạt loa phần cứng ESP32)'}
          </span>
        </div>

        <div className="swiftlet-speaker-schedule">
          <label style={{ gridColumn: '1 / -1' }}>
            <span>Âm lượng kênh ({ch.volume}%)</span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={ch.volume}
              data-testid={`speaker-volume-${channelId}`}
              onChange={(e) => handleVolumeChange(channelId, e.target.value)}
            />
          </label>
        </div>

        {isError && ch.error && (
          <p className="ai-camera-error" data-testid={`speaker-error-${channelId}`}>
            {ch.error}
          </p>
        )}

        <div className="swiftlet-speaker-actions">
          <button
            type="button"
            className={`swiftlet-sound-btn ${isPlaying ? 'on' : ''}`}
            data-testid={`speaker-toggle-${channelId}`}
            onClick={() => handleToggle(channelId)}
          >
            {isPlaying ? '⏹ Tắt / Dừng phát' : `🔊 Bật phát Demo (${meta.name})`}
          </button>
        </div>
      </div>
    )
  }

  return (
    <section className="swiftlet-card swiftlet-audio-panel" data-testid="audio-attraction-panel">
      <div className="swiftlet-card-heading">
        <div>
          <h2>Hệ thống Âm thanh Nhà yến (2 Kênh Loa Nghiệp vụ)</h2>
          <p>
            Mô phỏng cục bộ 2 kênh loa nhà yến qua <code>LocalSpeakerController</code> (phát trực tiếp trên trình duyệt,
            không giả lập phản hồi ACK từ phần cứng IoT thật).
          </p>
        </div>
        <span className="swiftlet-audio-mode-badge" data-testid="audio-panel-mode">
          Chế độ: LOCAL_DEMO
        </span>
      </div>

      <div className="swiftlet-audio-grid swiftlet-audio-grid-two">
        {renderChannelCard('call')}
        {renderChannelCard('lullaby')}
      </div>
    </section>
  )
}

export default AudioAttractionPanel
