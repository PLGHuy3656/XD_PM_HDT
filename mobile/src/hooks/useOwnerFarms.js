import { useCallback, useEffect, useState } from 'react'
import { farmsApi, normalizeFarm, normalizeZone, unwrapList } from '../api'

export function useOwnerFarms() {
  const [farms, setFarms] = useState([])
  const [selectedFarmId, setSelectedFarmId] = useState(null)
  const [zones, setZones] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchFarms = useCallback(async () => {
    try {
      setError('')
      const resp = await farmsApi.list()
      const list = unwrapList(resp).map((f) => normalizeFarm(f)).filter(Boolean)
      setFarms(list)
      setSelectedFarmId((prev) => {
        if (prev && list.some((f) => f.id === prev)) return prev
        return list[0]?.id || null
      })
      return list
    } catch (err) {
      setError(err?.message || 'Không thể tải danh sách nhà yến.')
      return []
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchZones = useCallback(async (farmId) => {
    if (!farmId) {
      setZones([])
      return []
    }
    try {
      const resp = await farmsApi.zones(farmId)
      const list = unwrapList(resp).map(normalizeZone).filter(Boolean)
      setZones(list)
      return list
    } catch {
      setZones([])
      return []
    }
  }, [])

  useEffect(() => {
    fetchFarms()
  }, [fetchFarms])

  useEffect(() => {
    fetchZones(selectedFarmId)
  }, [selectedFarmId, fetchZones])

  const selectedFarm = farms.find((f) => f.id === selectedFarmId) || null

  const createFarm = async (payload) => {
    try {
      const created = await farmsApi.createFarm(payload)
      const list = await fetchFarms()
      const newId = created?.farm_id || created?.id
      if (newId && list.some((f) => f.id === newId)) setSelectedFarmId(newId)
      return { success: true, data: created }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể tạo nhà yến.' }
    }
  }

  const updateFarm = async (farmId, payload) => {
    try {
      const updated = await farmsApi.updateFarm(farmId, payload)
      await fetchFarms()
      return { success: true, data: updated }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể cập nhật nhà yến.' }
    }
  }

  const createZone = async (farmId, payload) => {
    try {
      const created = await farmsApi.createZone(farmId, payload)
      await Promise.all([fetchZones(farmId), fetchFarms()])
      return { success: true, data: created }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể tạo khu vực.' }
    }
  }

  const updateZone = async (zoneId, payload) => {
    try {
      const updated = await farmsApi.updateZone(zoneId, payload)
      await fetchZones(selectedFarmId)
      return { success: true, data: updated }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể cập nhật khu vực.' }
    }
  }

  const deleteZone = async (zoneId) => {
    try {
      await farmsApi.deleteZone(zoneId)
      await Promise.all([fetchZones(selectedFarmId), fetchFarms()])
      return { success: true }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể xóa khu vực.' }
    }
  }

  return {
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    zones,
    loading,
    error,
    refetch: async () => {
      const list = await fetchFarms()
      const targetId = selectedFarmId || list[0]?.id
      if (targetId) await fetchZones(targetId)
    },
    createFarm,
    updateFarm,
    createZone,
    updateZone,
    deleteZone,
  }
}

export default useOwnerFarms
