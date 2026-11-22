import { useEffect, useRef, useState } from 'react'

/**
 * Hệ thống âm thanh dẫn dụ nhà yến tinh gọn:
 * - 2 kênh loa nghiệp vụ: Loa gọi đàn (loa ngoài) & Loa ru trong nhà (loa trong).
 * - Hỗ trợ nghe thử trực tiếp qua trình duyệt (tự ưu tiên file /audio/call.wav & /audio/lullaby.wav
 *   nếu có, fallback mượt sang bộ tổng hợp tiếng chim yến Web Audio API khi chưa có file).
 * - Sẵn sàng ghép nối lệnh Relay IoT (POST /api/iot/devices/{deviceId}/commands/relay) khi có phần cứng.
 */
function AudioAttractionPanel() {
  const [outsideSpeaker, setOutsideSpeaker] = useState({
    enabled: true,
    startTime: '05:30',
    endTime: '19:00',
  })
  const [insideSpeaker, setInsideSpeaker] = useState({
    enabled: true,
  })
  const [playingChannel, setPlayingChannel] = useState(null) // null | 'call' | 'lullaby'

  const audioElRef = useRef(null)
  const synthCtxRef = useRef(null)
  const synthTimerRef = useRef(null)

  const stopPlayback = () => {
    if (audioElRef.current) {
      audioElRef.current.pause()
      audioElRef.current.currentTime = 0
      audioElRef.current = null
    }
    if (synthTimerRef.current) {
      clearInterval(synthTimerRef.current)
      synthTimerRef.current = null
    }
    if (synthCtxRef.current) {
      synthCtxRef.current.close().catch(() => {})
      synthCtxRef.current = null
    }
    setPlayingChannel(null)
  }

  useEffect(() => {
    return () => {
      stopPlayback()
    }
  }, [])

  function startSynth(channel) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    synthCtxRef.current = ctx
    setPlayingChannel(channel)

    const playBurst = () => {
      if (!synthCtxRef.current || synthCtxRef.current.state === 'closed') return
      const now = ctx.currentTime
      // Tiếng gọi đàn: nhịp nhanh, tần số 3.4 - 5.6 kHz; Tiếng ru: êm hơn, nhịp thưa 2.8 - 4.2 kHz
      const freqs = channel === 'call' ? [3400, 4700, 5500, 4200] : [2900, 3500, 3200]
      const step = channel === 'call' ? 0.085 : 0.14
      const peakGain = channel === 'call' ? 0.075 : 0.045

      freqs.forEach((baseFreq, idx) => {
        const start = now + idx * step
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(baseFreq, start)
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, start + 0.035)
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, start + 0.07)

        gain.gain.setValueAtTime(0.0001, start)
        gain.gain.linearRampToValueAtTime(peakGain, start + 0.015)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075)

        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(start)
        osc.stop(start + 0.08)
      })
    }

    playBurst()
    synthTimerRef.current = setInterval(playBurst, channel === 'call' ? 650 : 1050)
  }

  function handleTogglePreview(channel) {
    if (playingChannel === channel) {
      stopPlayback()
      return
    }
    stopPlayback()

    const fileUrl = channel === 'call' ? '/audio/call.wav' : '/audio/lullaby.wav'
    const audio = new Audio(fileUrl)
    audio.loop = true
    audioElRef.current = audio

    audio
      .play()
      .then(() => {
        setPlayingChannel(channel)
      })
      .catch(() => {
        // Chưa có file .wav thật trong public/audio/ -> tự động phát mô phỏng Web Audio API
        audioElRef.current = null
        startSynth(channel)
      })
  }

  return (
    <section className="swiftlet-card swiftlet-audio-panel">
      <div className="swiftlet-card-heading">
        <div>
          <h2>Hệ thống Âm thanh Nhà yến</h2>
          <p>
            Điều khiển 2 kênh loa dẫn dụ chuẩn nhà yến và nghe thử trực tiếp trên giao diện.
          </p>
        </div>
        <span className="swiftlet-audio-mode-badge">
          Phát qua UI · Sẵn sàng nối IoT Relay
        </span>
      </div>

      <div className="swiftlet-audio-grid swiftlet-audio-grid-two">
        {/* Kênh 1: Loa gọi đàn (Loa ngoài / Loa cửa) */}
        <div className={`swiftlet-speaker-card ${outsideSpeaker.enabled ? 'active' : ''}`}>
          <div className="swiftlet-speaker-top">
            <div>
              <strong>Loa gọi đàn (Loa ngoài)</strong>
              <small>Dẫn dụ chim yến từ ngoài trời bay vào nhà</small>
            </div>
            <button
              type="button"
              className={`swiftlet-speaker-toggle ${outsideSpeaker.enabled ? 'on' : 'off'}`}
              onClick={() =>
                setOutsideSpeaker((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
            >
              {outsideSpeaker.enabled ? 'Đang BẬT' : 'Đang TẮT'}
            </button>
          </div>

          <div className="swiftlet-speaker-schedule">
            <label>
              <span>Bắt đầu</span>
              <input
                type="time"
                value={outsideSpeaker.startTime}
                onChange={(e) =>
                  setOutsideSpeaker((prev) => ({ ...prev, startTime: e.target.value }))
                }
              />
            </label>
            <label>
              <span>Kết thúc</span>
              <input
                type="time"
                value={outsideSpeaker.endTime}
                onChange={(e) =>
                  setOutsideSpeaker((prev) => ({ ...prev, endTime: e.target.value }))
                }
              />
            </label>
          </div>

          <div className="swiftlet-speaker-actions">
            <button
              type="button"
              className={`swiftlet-sound-btn ${playingChannel === 'call' ? 'on' : ''}`}
              onClick={() => handleTogglePreview('call')}
            >
              {playingChannel === 'call' ? '⏹ Dừng nghe thử' : '🔊 Nghe thử tiếng gọi đàn'}
            </button>
          </div>
        </div>

        {/* Kênh 2: Loa ru trong nhà (Loa trong) */}
        <div className={`swiftlet-speaker-card ${insideSpeaker.enabled ? 'active' : ''}`}>
          <div className="swiftlet-speaker-top">
            <div>
              <strong>Loa ru trong nhà (Loa trong)</strong>
              <small>Giữ đàn ổn định và kích thích chim ở lại làm tổ</small>
            </div>
            <button
              type="button"
              className={`swiftlet-speaker-toggle ${insideSpeaker.enabled ? 'on' : 'off'}`}
              onClick={() =>
                setInsideSpeaker((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
            >
              {insideSpeaker.enabled ? 'Đang BẬT' : 'Đang TẮT'}
            </button>
          </div>

          <div className="swiftlet-speaker-meta">
            <span>Lịch phát: Hoạt động liên tục 24/24</span>
          </div>

          <div className="swiftlet-speaker-actions">
            <button
              type="button"
              className={`swiftlet-sound-btn ${playingChannel === 'lullaby' ? 'on' : ''}`}
              onClick={() => handleTogglePreview('lullaby')}
            >
              {playingChannel === 'lullaby' ? '⏹ Dừng nghe thử' : '🔊 Nghe thử tiếng ru'}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

export default AudioAttractionPanel
