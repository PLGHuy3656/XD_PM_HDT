import { useEffect, useRef, useState } from 'react'
import { Play, Square, Volume2, VolumeX } from 'lucide-react'
import {
  LocalSpeakerController,
  SPEAKER_CHANNELS,
} from '../../services/speakerController.js'

function AudioPanel() {
  const controllerRef = useRef(null)
  const [state, setState] = useState(() => ({
    mode: 'LOCAL_DEMO',
    call: {
      status: 'STOPPED',
      volume: SPEAKER_CHANNELS.call.defaultVolume,
      sourceType: null,
      error: null,
    },
    lullaby: {
      status: 'STOPPED',
      volume: SPEAKER_CHANNELS.lullaby.defaultVolume,
      sourceType: null,
      error: null,
    },
  }))

  useEffect(() => {
    const ctrl = new LocalSpeakerController((snap) => setState(snap))
    controllerRef.current = ctrl
    return () => {
      ctrl.dispose()
      controllerRef.current = null
    }
  }, [])

  function renderChannel(channelId) {
    const meta = SPEAKER_CHANNELS[channelId]
    const ch = state[channelId]
    const isPlaying = ch.status === 'PLAYING'

    return (
      <div
        key={channelId}
        className={`speaker-card ${isPlaying ? 'playing' : ''}`}
      >
        <div className="speaker-top">
          <div className="speaker-icon">
            {isPlaying ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </div>
          <div className="speaker-info">
            <strong>{meta.name}</strong>
            <small>{meta.description}</small>
          </div>
          <span className={`speaker-status ${isPlaying ? 'on' : 'off'}`}>
            {ch.status}
          </span>
        </div>

        <label className="speaker-slider-row">
          <span>Âm lượng: {ch.volume}%</span>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={ch.volume}
            onChange={(e) => controllerRef.current?.setVolume(channelId, e.target.value)}
          />
        </label>

        {ch.error && <div className="inline-note error">{ch.error}</div>}

        <button
          type="button"
          className={`btn-speaker ${isPlaying ? 'stop' : ''}`}
          onClick={() => controllerRef.current?.toggle(channelId)}
        >
          {isPlaying ? (
            <>
              <Square size={14} />
              <span>Tắt / Dừng phát</span>
            </>
          ) : (
            <>
              <Play size={14} />
              <span>Bật phát Demo</span>
            </>
          )}
        </button>
      </div>
    )
  }

  return (
    <section className="card audio-panel">
      <div className="card-heading">
        <div>
          <h2>Hệ thống Âm thanh Nhà yến</h2>
          <p>Phát cục bộ 2 kênh loa qua LocalSpeakerController (không giả lập ACK IoT).</p>
        </div>
        <span className="demo-badge">LOCAL_DEMO</span>
      </div>

      <div className="speaker-list">
        {renderChannel('call')}
        {renderChannel('lullaby')}
      </div>
    </section>
  )
}

export default AudioPanel
