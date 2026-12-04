/**
 * INT05-C: Speaker Controller Abstraction for SwiftletCare 2-Channel Audio System.
 *
 * - Channel 1 ('call'): Loa gọi đàn (Loa ngoài / Ngoài trời)
 * - Channel 2 ('lullaby'): Loa ru trong nhà (Loa trong)
 *
 * Architecture:
 * 1. `LocalSpeakerController` (Active in INT05):
 *    - Executes real local audio playback in the browser (HTMLAudioElement if /audio/<channel>.wav
 *      is provisioned, or Web Audio API synthesized demo loop with real-time GainNode volume control).
 *    - Turning ON starts actual playback ('PLAYING'); turning OFF or unmounting stops playback ('STOPPED').
 *    - Never fabricates fake hardware MQTT ACK responses.
 *    - Explicitly exposes `mode: 'LOCAL_DEMO'` and `audioSource: 'WAV_FILE' | 'WEB_AUDIO_SYNTH'`.
 *
 * 2. `IoTSpeakerController` (Passive Stub / Future Hardware Extension):
 *    - Documents the canonical interface for future physical relay/amplifier control without
 *      sending fake commands or pretending physical speakers are connected.
 */

export const SPEAKER_CHANNELS = {
  call: {
    id: 'call',
    name: 'Loa gọi đàn (Dụ yến ngoài nhà)',
    description: 'Kênh dẫn dụ chim yến từ ngoài trời bay về cửa thu chim (Audio A).',
    audioUrl: '/audio/external_attraction.mp3',
    wavUrl: '/audio/call.wav',
    defaultVolume: 75,
  },
  lullaby: {
    id: 'lullaby',
    name: 'Loa ru trong nhà (Dụ yến trong nhà)',
    description: 'Kênh âm thanh trong phòng lượn & phòng làm tổ giữ đàn ổn định (Audio B).',
    audioUrl: '/audio/internal_attraction.mp3',
    wavUrl: '/audio/lullaby.wav',
    defaultVolume: 60,
  },
}

export class LocalSpeakerController {
  constructor(onStateChange = () => {}) {
    this.mode = 'LOCAL_DEMO'
    this.onStateChange = onStateChange
    this._channels = {
      call: {
        status: 'STOPPED', // 'STOPPED' | 'PLAYING' | 'ERROR'
        volume: SPEAKER_CHANNELS.call.defaultVolume, // 0..100
        sourceType: null, // 'WAV_FILE' | 'WEB_AUDIO_SYNTH' | null
        error: null,
        audioEl: null,
        audioCtx: null,
        masterGain: null,
        timerId: null,
      },
      lullaby: {
        status: 'STOPPED',
        volume: SPEAKER_CHANNELS.lullaby.defaultVolume,
        sourceType: null,
        error: null,
        audioEl: null,
        audioCtx: null,
        masterGain: null,
        timerId: null,
      },
    }
  }

  getSnapshot() {
    return {
      mode: this.mode,
      call: {
        status: this._channels.call.status,
        volume: this._channels.call.volume,
        sourceType: this._channels.call.sourceType,
        error: this._channels.call.error,
      },
      lullaby: {
        status: this._channels.lullaby.status,
        volume: this._channels.lullaby.volume,
        sourceType: this._channels.lullaby.sourceType,
        error: this._channels.lullaby.error,
      },
    }
  }

  _emit() {
    this.onStateChange(this.getSnapshot())
  }

  _cleanupChannelResources(channelId) {
    const ch = this._channels[channelId]
    if (!ch) return
    if (ch.audioEl) {
      try {
        ch.audioEl.pause()
        ch.audioEl.currentTime = 0
      } catch {
        // ignore
      }
      ch.audioEl = null
    }
    if (ch.timerId) {
      clearInterval(ch.timerId)
      ch.timerId = null
    }
    if (ch.audioCtx) {
      try {
        ch.audioCtx.close().catch(() => {})
      } catch {
        // ignore
      }
      ch.audioCtx = null
      ch.masterGain = null
    }
  }

  stop(channelId) {
    const ch = this._channels[channelId]
    if (!ch) return
    this._cleanupChannelResources(channelId)
    ch.status = 'STOPPED'
    ch.sourceType = null
    ch.error = null
    this._emit()
  }

  stopAll() {
    this._cleanupChannelResources('call')
    this._cleanupChannelResources('lullaby')
    this._channels.call.status = 'STOPPED'
    this._channels.call.sourceType = null
    this._channels.lullaby.status = 'STOPPED'
    this._channels.lullaby.sourceType = null
    this._emit()
  }

  setVolume(channelId, rawVolume) {
    const ch = this._channels[channelId]
    if (!ch) return
    const clamped = Math.max(0, Math.min(100, Math.round(Number(rawVolume) || 0)))
    ch.volume = clamped
    const norm = clamped / 100
    if (ch.audioEl) {
      ch.audioEl.volume = norm
    }
    if (ch.masterGain && ch.audioCtx && ch.audioCtx.state !== 'closed') {
      ch.masterGain.gain.setValueAtTime(norm, ch.audioCtx.currentTime)
    }
    this._emit()
  }

  _startWebAudioSynth(channelId) {
    const ch = this._channels[channelId]
    const AudioCtx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null
    if (!AudioCtx) {
      ch.status = 'ERROR'
      ch.error = 'Trình duyệt không hỗ trợ Web Audio API.'
      this._emit()
      return
    }
    try {
      const ctx = new AudioCtx()
      const masterGain = ctx.createGain()
      masterGain.gain.setValueAtTime(ch.volume / 100, ctx.currentTime)
      masterGain.connect(ctx.destination)

      ch.audioCtx = ctx
      ch.masterGain = masterGain
      ch.status = 'PLAYING'
      ch.sourceType = 'WEB_AUDIO_SYNTH'
      ch.error = null
      this._emit()

      const playBurst = () => {
        if (!ch.audioCtx || ch.audioCtx.state === 'closed' || !ch.masterGain) return
        const now = ctx.currentTime
        const freqs = channelId === 'call' ? [3400, 4700, 5500, 4200] : [2900, 3500, 3200]
        const step = channelId === 'call' ? 0.085 : 0.14
        const peakGain = channelId === 'call' ? 0.14 : 0.09

        freqs.forEach((baseFreq, idx) => {
          const start = now + idx * step
          const osc = ctx.createOscillator()
          const envGain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(baseFreq, start)
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, start + 0.035)
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, start + 0.07)

          envGain.gain.setValueAtTime(0.0001, start)
          envGain.gain.linearRampToValueAtTime(peakGain, start + 0.015)
          envGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075)

          osc.connect(envGain)
          envGain.connect(ch.masterGain)
          osc.start(start)
          osc.stop(start + 0.08)
        })
      }

      playBurst()
      ch.timerId = setInterval(playBurst, channelId === 'call' ? 650 : 1050)
    } catch (err) {
      ch.status = 'ERROR'
      ch.error = err?.message || 'Không thể khởi tạo âm thanh trình duyệt.'
      this._emit()
    }
  }

  async play(channelId) {
    const ch = this._channels[channelId]
    const meta = SPEAKER_CHANNELS[channelId]
    if (!ch || !meta) return

    // Stop the other channel first so two channels do not overlap unintentionally
    const otherId = channelId === 'call' ? 'lullaby' : 'call'
    if (this._channels[otherId]?.status === 'PLAYING') {
      this.stop(otherId)
    }
    this._cleanupChannelResources(channelId)

    // Try local-mounted MP3 asset first, then WAV fallback, then Web Audio API synth fallback
    if (typeof Audio !== 'undefined') {
      const candidates = [
        { url: meta.audioUrl, sourceType: 'MP3_FILE' },
        { url: meta.wavUrl, sourceType: 'WAV_FILE' },
      ].filter((c) => Boolean(c.url))

      for (const candidate of candidates) {
        try {
          // Verify real audio MIME via HEAD when fetch is available so HTML 404 is never treated as audio
          if (typeof fetch === 'function') {
            const headRes = await fetch(candidate.url, { method: 'HEAD' })
            const ct = String(headRes.headers?.get('content-type') || '').toLowerCase()
            if (!headRes.ok || (!ct.startsWith('audio/') && ct !== 'application/octet-stream')) {
              continue
            }
          }
          const audio = new Audio(candidate.url)
          audio.preload = 'auto'
          audio.loop = true
          audio.volume = ch.volume / 100
          audio.onerror = () => {
            if (ch.audioEl === audio) {
              this._cleanupChannelResources(channelId)
              ch.status = 'ERROR'
              ch.sourceType = null
              ch.error = `Không thể tải hoặc phát tệp âm thanh (${candidate.url}).`
              this._emit()
            }
          }
          ch.audioEl = audio
          await audio.play()
          ch.status = 'PLAYING'
          ch.sourceType = candidate.sourceType
          ch.error = null
          this._emit()
          return
        } catch {
          this._cleanupChannelResources(channelId)
        }
      }
    }

    this._startWebAudioSynth(channelId)
  }

  toggle(channelId) {
    const ch = this._channels[channelId]
    if (!ch) return
    if (ch.status === 'PLAYING') {
      this.stop(channelId)
    } else {
      this.play(channelId)
    }
  }

  dispose() {
    this._cleanupChannelResources('call')
    this._cleanupChannelResources('lullaby')
  }
}

/**
 * Passive stub documenting future physical IoT relay/speaker hardware control.
 * Never fabricates MQTT ACK responses.
 */
export class IoTSpeakerController {
  constructor() {
    this.mode = 'IOT_HARDWARE_STUB'
    this.connected = false
  }

  getStatus() {
    return {
      mode: this.mode,
      connected: false,
      note: 'Chưa kết nối mạch điều khiển ampli/loa phần cứng (IoTSpeakerController: Stub).',
    }
  }
}
