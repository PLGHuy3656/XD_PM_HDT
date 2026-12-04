// INT05-R3: alert adapter maps the real Notification alert API onto the fields AlertList renders.
import assert from 'node:assert/strict'
import { normalizeAlert } from '../src/features/alerts/adapters/alertAdapter.js'

let pass = 0
const t = (name, fn) => { fn(); pass++; console.log(`[PASS] ${name}`) }

const api = {
  id: 'a1', severity: 'CRITICAL', status: 'OPEN', source: 'AI', eventType: 'ai.predator.detected',
  title: 'AI phát hiện thiên địch', description: 'owl', farmId: 'f1', zoneId: null, zoneName: null,
  deviceId: 'CAM-01', deviceName: 'CAM-01', confidence: 87.3, value: null, threshold: null,
  timestamp: '2026-12-04T06:48:38.115+00:00',
}

t('API alert keeps 4-level severity and renders device/confidence/time', () => {
  const a = normalizeAlert(api)
  assert.equal(a.severity, 'CRITICAL')
  assert.equal(a.device, 'CAM-01')
  assert.equal(a.confidence, 87.3)
  assert.notEqual(a.time, '')
  assert.equal(a.zoneName, 'Chưa phân bổ khu vực')
  assert.equal(a.type, 'ai.predator.detected')
})

t('HIGH / MEDIUM / LOW pass through so the UI severity filters match', () => {
  for (const s of ['HIGH', 'MEDIUM', 'LOW']) assert.equal(normalizeAlert({ ...api, severity: s }).severity, s)
})

t('legacy WARNING/INFO/DANGER are mapped onto the same scale', () => {
  assert.equal(normalizeAlert({ ...api, severity: 'WARNING' }).severity, 'MEDIUM')
  assert.equal(normalizeAlert({ ...api, severity: 'INFO' }).severity, 'LOW')
  assert.equal(normalizeAlert({ ...api, severity: 'danger' }).severity, 'CRITICAL')
})

t('missing confidence stays null (card hides the confidence row instead of showing "%")', () => {
  assert.equal(normalizeAlert({ ...api, confidence: undefined }).confidence, null)
})

console.log(`INT05-R3 alert adapter: ${pass} passed`)
