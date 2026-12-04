import { useCallback, useEffect, useState } from 'react'
import { camerasApi } from '../api/swiftletsApi.js'

const POLL_MS = 5000

/**
 * Polls GET /api/v1/ai/farms/{farmId}/events?limit=20 every 5s.
 * States: IDLE | LOADING | OK | EMPTY | FORBIDDEN | UNAVAILABLE | ERROR
 */
export function useFarmAiEvents(farmId, limit = 20) {
  const [entry, setEntry] = useState({ farmId: null, state: 'IDLE', events: [] })

  const load = useCallback(
    async (id, signal) => {
      try {
        const events = await camerasApi.getFarmEvents(id, limit, { signal })
        if (signal?.aborted) return
        setEntry({
          farmId: id,
          state: events.length > 0 ? 'OK' : 'EMPTY',
          events,
        })
      } catch (err) {
        if (signal?.aborted || err?.code === 'ABORTED') return
        const s = Number(err?.status ?? 0)
        const state =
          s === 401 || s === 403
            ? 'FORBIDDEN'
            : s === 0 || s === 408 || s >= 502 || err?.code === 'TIMEOUT'
              ? 'UNAVAILABLE'
              : 'ERROR'
        setEntry({ farmId: id, state, events: [] })
      }
    },
    [limit],
  )

  useEffect(() => {
    if (!farmId) return undefined
    const controller = new AbortController()
    const first = setTimeout(() => load(farmId, controller.signal), 0)
    const timer = setInterval(() => load(farmId, controller.signal), POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      controller.abort()
    }
  }, [farmId, load])

  if (!farmId) return { state: 'IDLE', events: [] }
  return entry.farmId === farmId
    ? { state: entry.state, events: entry.events }
    : { state: 'LOADING', events: [] }
}

export default useFarmAiEvents
