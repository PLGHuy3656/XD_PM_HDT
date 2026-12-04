/**
 * INT05-C: OOP Speaker Controller for SwiftletCare 2-Channel Audio System.
 * Plays `/audio/call.wav` & `/audio/lullaby.wav` locally with Web Audio API fallback.
 * Explicitly exposes `mode: 'LOCAL_DEMO'` and never fabricates IoT hardware ACK.
 */

export const SPEAKER_CHANNELS = {
  call: {
    id: 'call',
    name: 'Loa gọi đàn (Loa ngoài)',
    description: 'Kênh dẫn dụ chim yến từ ngoài trời bay về cửa thu chim.',
    wavUrl: '/audio/call.wav',
    defaultVolume: 75,
  },
  lullaby: {
    id: 'lullaby',
    name: 'Loa ru trong nhà (Loa trong)',
    description: 'Kênh âm thanh trong phòng lượn & phòng làm tổ giữ đàn ổn định.',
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
        status: 'STOPPED',
        volume: SPEAKER_CHANNELS.call.defaultVolume,
        sourceType: null,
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

  _cleanup(channelId) {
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
    this._cleanup(channelId)
    ch.status = 'STOPPED'
    ch.sourceType = null
    ch.error = null
    this._emit()
  }

  stopAll() {
    this._cleanup('call')
    this._cleanup('lullaby')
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
    if (ch.audioEl) ch.audioEl.volume = norm
    if (ch.masterGain && ch.audioCtx && ch.audioCtx.state !== 'closed') {
      ch.masterGain.gain.setValueAtTime(norm, ch.audioCtx.currentTime)
    }
    this._emit()
  }

  _startWebAudioSynth(channelId) {
    const ch = this._channels[channelId]
    const AudioCtx =
      typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null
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
          const env = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(baseFreq, start)
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, start + 0.035)
          osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, start + 0.07)

          env.gain.setValueAtTime(0.0001, start)
          env.gain.linearRampToValueAtTime(peakGain, start + 0.015)
          env.gain.exponentialRampToValueAtTime(0.0001, start + 0.075)

          osc.connect(env)
          env.connect(ch.masterGain)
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

    const otherId = channelId === 'call' ? 'lullaby' : 'call'
    if (this._channels[otherId]?.status === 'PLAYING') {
      this.stop(otherId)
    }
    this._cleanup(channelId)

    if (typeof Audio !== 'undefined') {
      try {
        const audio = new Audio(meta.wavUrl)
        audio.loop = true
        audio.volume = ch.volume / 100
        ch.audioEl = audio
        await audio.play()
        ch.status = 'PLAYING'
        ch.sourceType = 'WAV_FILE'
        ch.error = null
        this._emit()
        return
      } catch {
        this._cleanup(channelId)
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
    this._cleanup('call')
    this._cleanup('lullaby')
  }
}

export class IoTSpeakerController {
  constructor() {
    this.mode = 'IOT_HARDWARE_STUB'
    this.connected = false
  }
}
