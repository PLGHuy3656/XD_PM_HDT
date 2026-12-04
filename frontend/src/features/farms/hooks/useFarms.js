import { useCallback, useEffect, useState } from 'react'
import { farmsApi } from '../../../api/modules/farmsApi.js'
import { USE_MOCK } from '../../../api/config.js'
import { useAuth } from '../../../context/AuthContext.js'
import { getMockFarms, normalizeFarm, normalizeZone } from '../adapters/farmAdapter.js'
import { getActiveFarm, setActiveFarm } from '../activeFarmStore.js'

const EMPTY_ZONES = []

export function useFarms() {
  const { user } = useAuth()
  const userId = user?.id || null
  const [farms, setFarms] = useState([])
  // INT01-R1: start from the farm this user last worked on (validated against the scoped list below)
  const [selectedFarmId, setSelectedFarmId] = useState(() => getActiveFarm(userId)?.farmId || null)
  const [zoneResult, setZoneResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchFarms = useCallback(async (signal) => {
    try {
      setLoading(true)
      setError(null)

      if (USE_MOCK) {
        const mockList = getMockFarms()
        setFarms(mockList)
        setSelectedFarmId((prev) => prev || (mockList.length > 0 ? mockList[0].id : null))
        return
      }

      // Real Gateway API mode
      const response = await farmsApi.getFarms({ signal })
      const rawList = Array.isArray(response) ? response : response?.items || response?.data || []
      const normalized = rawList.map((f) => normalizeFarm(f, false))

      setFarms(normalized)
      setSelectedFarmId((prev) => {
        if (prev && normalized.some((f) => f.id === prev)) {
          return prev
        }
        return normalized.length > 0 ? normalized[0].id : null
      })
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Không thể tải danh sách nhà yến.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  // Fetch zones when selectedFarmId changes in real mode
  useEffect(() => {
    if (!selectedFarmId || USE_MOCK) return

    let isMounted = true
    const controller = new AbortController()

    async function loadZones() {
      try {
        const resp = await farmsApi.getFarmZones(selectedFarmId, { signal: controller.signal })
        const rawZones = Array.isArray(resp) ? resp : resp?.items || resp?.data || []
        if (isMounted) {
          setZoneResult({ farmId: selectedFarmId, zones: rawZones.map(normalizeZone) })
        }
      } catch (err) {
        if (err?.code !== 'ABORTED' && isMounted) {
          // If zones fail, fallback to empty array
          setZoneResult({ farmId: selectedFarmId, zones: EMPTY_ZONES })
        }
      }
    }

    loadZones()

    return () => {
      isMounted = false
      controller.abort()
    }
  }, [selectedFarmId, farms])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) void fetchFarms(controller.signal)
    })

    return () => {
      controller.abort()
    }
  }, [fetchFarms])

  const selectedFarm = farms.find((f) => f.id === selectedFarmId) || farms[0] || null
  const zones = USE_MOCK
    ? selectedFarm?.zones || EMPTY_ZONES
    : zoneResult?.farmId === selectedFarmId ? zoneResult.zones : EMPTY_ZONES

  // INT01-R1: share the page's (RBAC-scoped) farm selection with the Header telemetry strip
  useEffect(() => {
    if (userId && selectedFarm && farms.some((f) => f.id === selectedFarm.id)) {
      setActiveFarm(userId, selectedFarm)
    }
  }, [userId, selectedFarm, farms])

  const selectedFarmWithZones = selectedFarm
    ? {
        ...selectedFarm,
        zones: zones.length > 0 ? zones : selectedFarm.zones || [],
      }
    : null

  const runFarmMutation = useCallback(
    async (fn, fallbackError) => {
      try {
        const data = await fn()
        await fetchFarms()
        return { success: true, data }
      } catch (err) {
        return { success: false, error: err?.message || fallbackError }
      }
    },
    [fetchFarms]
  )

  const createFarm = useCallback(
    (payload) => runFarmMutation(() => farmsApi.createFarm(payload), 'Tạo nhà yến thất bại'),
    [runFarmMutation]
  )

  const updateFarm = useCallback(
    (farmId, payload) => runFarmMutation(() => farmsApi.updateFarm(farmId, payload), 'Cập nhật nhà yến thất bại'),
    [runFarmMutation]
  )

  const createZone = useCallback(
    (farmId, payload) => runFarmMutation(() => farmsApi.createZone(farmId, payload), 'Tạo khu vực thất bại'),
    [runFarmMutation]
  )

  const updateZone = useCallback(
    (zoneId, payload) => runFarmMutation(() => farmsApi.updateZone(zoneId, payload), 'Cập nhật khu vực thất bại'),
    [runFarmMutation]
  )

  const deleteZone = useCallback(
    (zoneId) => runFarmMutation(() => farmsApi.deleteZone(zoneId), 'Xóa khu vực thất bại'),
    [runFarmMutation]
  )

  return {
    farms,
    selectedFarm: selectedFarmWithZones,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    loading,
    error,
    createFarm,
    updateFarm,
    createZone,
    updateZone,
    deleteZone,
    refetch: () => fetchFarms(),
  }
}

export default useFarms
