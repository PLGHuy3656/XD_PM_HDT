import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { telemetryApi } from '../../../api/modules/telemetryApi.js'
import { getAuthToken } from '../../../api/client.js'
import { USE_MOCK } from '../../../api/config.js'
import { normalizeTelemetry } from '../adapters/telemetryAdapter.js'
import {
  buildZoneTelemetryEntry,
  groupTelemetryDevicesByZone,
} from '../zoneTelemetryUtils.js'

export const ZONE_POLL_INTERVAL_MS = 3000

function classifyApiError(err) {
  const status = Number(err?.status ?? err?.statusCode ?? 0)
  if (status === 404) return 'empty'
  if (status === 0 || status === 502 || status === 503 || status === 504) return 'unavailable'
  const code = String(err?.code || '').toUpperCase()
  if (code === 'NETWORK_ERROR' || code === 'TIMEOUT') return 'unavailable'
  return 'error'
}

/**
 * HW01: Authoritative Farm -> Zone -> Device telemetry hook.
 *
 * - Polls telemetryApi.getDeviceLatest(nodeId) per registered telemetry device in the selected farm.
 * - Isolates snapshots by `${farmId}::${nodeId}` (zero cross-farm or cross-zone mixing).
 * - Guards against overlapping polls and stale responses from previous farm/zone selections.
 * - Never fabricates missing metrics or averages PHYSICAL with SIMULATED readings.
 */
export function useZoneTelemetry(
  farmId,
  zones = [],
  devices = [],
  { includeHistory = false, historyLimit = 24, selectedDeviceByZone = {} } = {},
) {
  const [snapshots, setSnapshots] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [nowTick, setNowTick] = useState(() => Date.now())

  const inFlightRef = useRef(false)
  const seqRef = useRef(0)
  const abortRef = useRef(null)

  const devicesByZone = useMemo(
    () => groupTelemetryDevicesByZone(farmId, zones, devices),
    [farmId, zones, devices],
  )

  const targetDevices = useMemo(() => {
    const list = []
    for (const devs of devicesByZone.values()) {
      for (const d of devs) list.push(d)
    }
    return list
  }, [devicesByZone])

  const targetNodeKey = useMemo(
    () => `${farmId || ''}::${targetDevices.map((d) => d.nodeId).sort().join(',')}`,
    [farmId, targetDevices],
  )

  const pollDevices = useCallback(
    async ({ silent = false } = {}) => {
      if (USE_MOCK || !farmId || !getAuthToken()) {
        setLoading(false)
        return
      }
      if (targetDevices.length === 0) {
        setLoading(false)
        return
      }
      if (inFlightRef.current) return
      inFlightRef.current = true

      const mySeq = ++seqRef.current
      if (abortRef.current) abortRef.current.abort()
      const controller = new AbortController()
      abortRef.current = controller

      if (!silent) setLoading(true)

      try {
        const results = await Promise.allSettled(
          targetDevices.map(async (dev) => {
            const latestResp = await telemetryApi.getDeviceLatest(dev.nodeId, {
              signal: controller.signal,
            })
            const telemetry = normalizeTelemetry(latestResp, false)
            let history = []
            if (includeHistory) {
              try {
                const histResp = await telemetryApi.getDeviceHistory(dev.nodeId, {
                  params: { limit: historyLimit },
                  signal: controller.signal,
                })
                const rawList = Array.isArray(histResp)
                  ? histResp
                  : Array.isArray(histResp?.items)
                    ? histResp.items
                    : []
                history = rawList
                  .map((r) => normalizeTelemetry(r, false))
                  .filter(Boolean)
              } catch {
                // Non-blocking history fallback: keep latest reading intact
                history = []
              }
            }
            return { nodeId: dev.nodeId, telemetry, history }
          }),
        )

        // Discard stale responses if farm/devices changed while request was in flight
        if (controller.signal.aborted || mySeq !== seqRef.current) return

        const nextPatch = {}
        let anyUnavailable = false
        let firstErr = null

        results.forEach((res, idx) => {
          const dev = targetDevices[idx]
          const cacheKey = `${farmId}::${dev.nodeId}`
          if (res.status === 'fulfilled') {
            nextPatch[cacheKey] = {
              fetchStatus: 'ok',
              telemetry: res.value.telemetry,
              history: res.value.history,
              error: null,
              fetchedAt: Date.now(),
            }
          } else {
            const reason = res.reason
            if (reason?.code === 'ABORTED') return
            const fetchStatus = classifyApiError(reason)
            if (fetchStatus === 'unavailable') {
              anyUnavailable = true
              if (!firstErr) firstErr = reason?.message || 'Không thể kết nối dịch vụ IoT.'
            }
            nextPatch[cacheKey] = {
              fetchStatus,
              telemetry: null,
              history: [],
              error: fetchStatus === 'empty' ? null : reason?.message || null,
              fetchedAt: Date.now(),
            }
          }
        })

        setSnapshots((prev) => ({ ...prev, ...nextPatch }))
        setNowTick(Date.now())
        setError(anyUnavailable && results.every((r) => r.status === 'rejected') ? firstErr : null)
      } finally {
        if (mySeq === seqRef.current) {
          inFlightRef.current = false
          setLoading(false)
        }
      }
    },
    [farmId, targetDevices, includeHistory, historyLimit],
  )

  useEffect(() => {
    // Invalidate any previous in-flight poll when farm or target devices change
    seqRef.current += 1
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    inFlightRef.current = false

    if (USE_MOCK || !farmId || targetDevices.length === 0) {
      setLoading(false)
      return undefined
    }

    pollDevices({ silent: false })
    const timer = setInterval(() => {
      pollDevices({ silent: true })
    }, ZONE_POLL_INTERVAL_MS)

    return () => {
      clearInterval(timer)
      if (abortRef.current) {
        abortRef.current.abort()
        abortRef.current = null
      }
      inFlightRef.current = false
    }
  }, [targetNodeKey, pollDevices, farmId, targetDevices.length])

  const { byZoneId, zoneList, hasAnyData, allUnavailable } = useMemo(() => {
    const map = {}
    const list = []
    let anyData = false
    let devCount = 0
    let unavailableCount = 0

    for (const z of zones || []) {
      const zId = String(z.id)
      const zDevices = devicesByZone.get(zId) || []
      const selectedNodeId = selectedDeviceByZone?.[zId] || null
      const entry = buildZoneTelemetryEntry(
        z,
        zDevices,
        snapshots,
        String(farmId || ''),
        selectedNodeId,
        nowTick,
      )
      map[zId] = entry
      list.push(entry)
      if (entry.hasData) anyData = true
      devCount += zDevices.length
      for (const d of entry.devices) {
        if (d.status === 'unavailable') unavailableCount += 1
      }
    }

    return {
      byZoneId: map,
      zoneList: list,
      hasAnyData: anyData,
      allUnavailable: devCount > 0 && unavailableCount === devCount,
    }
  }, [zones, devicesByZone, snapshots, farmId, selectedDeviceByZone, nowTick])

  return {
    byZoneId,
    zoneList,
    loading,
    error,
    hasAnyData,
    allUnavailable,
    refetch: () => pollDevices({ silent: false }),
  }
}

export default useZoneTelemetry
