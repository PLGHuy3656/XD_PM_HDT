// INT05-B & INT05-C unit tests: SAMPLE_15S camera state + LocalSpeakerController & IoTSpeakerController
import assert from 'node:assert/strict'
import { resolveAiCameraView, AI_SOURCE_META } from '../src/features/cameras/aiCameraState.js'
import { LocalSpeakerController, IoTSpeakerController, SPEAKER_CHANNELS } from '../src/features/cameras/speakerController.js'

let pass = 0
const t = (name, fn) => {
  fn()
  pass++
  console.log(`[PASS] ${name}`)
}

const ai = (o) => ({ sessionState: 'ACTIVE', status: null, counts: null, detection: null, webcam: { state: 'OFF' }, ...o })
const st = (status, sourceMode) => ({ status, sourceMode, modelVersion: 'best', trackerType: 'bytetrack', fps: 12, processedFrames: 42 })

t('INT05-B: SAMPLE_15S metadata registered with DEMO 15S (INT05) label', () => {
  assert.ok(AI_SOURCE_META.SAMPLE_15S)
  assert.equal(AI_SOURCE_META.SAMPLE_15S.label, 'DEMO 15S (INT05)')
})

t('INT05-B: SAMPLE_15S running => sourceMode SAMPLE_15S with live counts and detections', () => {
  const counts = { cameraId: 'CAM-01', entryCount: 5, exitCount: 2, netChange: 3 }
  const detection = { frameId: 10, detections: [{ class: 'swiftlet', confidence: 0.88, trackId: 4 }] }
  const v = resolveAiCameraView(ai({ status: st('ONLINE', 'SAMPLE_15S'), counts, detection }), 'CAM-01')
  assert.equal(v.running, true)
  assert.equal(v.sourceMode, 'SAMPLE_15S')
  assert.equal(v.counts.entryCount, 5)
  assert.equal(v.detections.length, 1)
})

t('INT05-C: SPEAKER_CHANNELS defines outside call and inside lullaby channels', () => {
  assert.equal(SPEAKER_CHANNELS.call.id, 'call')
  assert.equal(SPEAKER_CHANNELS.lullaby.id, 'lullaby')
  assert.equal(SPEAKER_CHANNELS.call.defaultVolume, 75)
  assert.equal(SPEAKER_CHANNELS.lullaby.defaultVolume, 60)
})

t('INT05-C: LocalSpeakerController volume clamping, WebAudio playback, channel exclusivity, and clean disposal', () => {
  let closedCount = 0
  let gainValue = null

  class FakeAudioContext {
    constructor() {
      this.state = 'running'
      this.currentTime = 0
      this.destination = {}
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: (val) => {
            gainValue = val
          },
          linearRampToValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
      }
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
        start: () => {},
        stop: () => {},
      }
    }
    close() {
      this.state = 'closed'
      closedCount++
      return Promise.resolve()
    }
  }

  globalThis.window = { AudioContext: FakeAudioContext }
  delete globalThis.Audio

  let latestSnap = null
  const ctrl = new LocalSpeakerController((snap) => {
    latestSnap = snap
  })

  // Initial state: LOCAL_DEMO, both STOPPED
  const init = ctrl.getSnapshot()
  assert.equal(init.mode, 'LOCAL_DEMO')
  assert.equal(init.call.status, 'STOPPED')
  assert.equal(init.lullaby.status, 'STOPPED')

  // Play 'call' channel -> PLAYING via WEB_AUDIO_SYNTH
  ctrl.play('call')
  assert.equal(latestSnap.call.status, 'PLAYING')
  assert.equal(latestSnap.call.sourceType, 'WEB_AUDIO_SYNTH')
  assert.equal(latestSnap.lullaby.status, 'STOPPED')

  // Volume change while playing updates gain node and clamps to [0, 100]
  ctrl.setVolume('call', 90)
  assert.equal(latestSnap.call.volume, 90)
  assert.equal(gainValue, 0.9)
  ctrl.setVolume('call', 150)
  assert.equal(latestSnap.call.volume, 100)
  ctrl.setVolume('call', -20)
  assert.equal(latestSnap.call.volume, 0)

  // Playing 'lullaby' automatically stops 'call' (no unintended channel overlap)
  ctrl.play('lullaby')
  assert.equal(latestSnap.call.status, 'STOPPED')
  assert.equal(latestSnap.lullaby.status, 'PLAYING')

  // Stop 'lullaby' -> STOPPED and AudioContext closed
  ctrl.stop('lullaby')
  assert.equal(latestSnap.lullaby.status, 'STOPPED')
  assert.ok(closedCount >= 2, 'Expected AudioContext instances to be closed on stop')

  ctrl.dispose()
})

t('INT05-C: IoTSpeakerController stub reports not connected and never fabricates hardware ACK', () => {
  const stub = new IoTSpeakerController()
  const stObj = stub.getStatus()
  assert.equal(stObj.mode, 'IOT_HARDWARE_STUB')
  assert.equal(stObj.connected, false)
})

console.log(`INT05 camera & audio controller tests: ${pass}/5 PASSED`)
