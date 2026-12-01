import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import {
  alertsApi,
  devicesApi,
  farmsApi,
  normalizeAlert,
  normalizeDevice,
  normalizeFarm,
  normalizeTelemetry,
  normalizeZone,
  techniciansApi,
  telemetryApi,
  unwrapList,
} from '../api'

export function useTechnicianFarms() {
  const { user } = useAuth()
  const techId = user?.id || null

  const [dashboard, setDashboard] = useState(null)
  const [farms, setFarms] = useState([])
  const [selectedFarmId, setSelectedFarmId] = useState(null)
  const [devices, setDevices] = useState([])
  const [zones, setZones] = useState([])
  const [alerts, setAlerts] = useState([])
  const [telemetry, setTelemetry] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchOverview = useCallback(async () => {
    if (!techId) {
      setLoading(false)
      return []
    }
    try {
      setError('')
      const [dashRes, farmsRes] = await Promise.allSettled([
        techniciansApi.getDashboard(techId),
        techniciansApi.getFarms(techId),
      ])

      if (dashRes.status === 'fulfilled') {
        setDashboard(dashRes.value)
      }

      let farmList = []
      if (farmsRes.status === 'fulfilled') {
        farmList = unwrapList(farmsRes.value).map((f) => normalizeFarm(f)).filter(Boolean)
      } else {
        // Fallback to /api/farms if technician assignment endpoint returns empty/404
        const fallback = await farmsApi.list().catch(() => [])
        farmList = unwrapList(fallback).map((f) => normalizeFarm(f)).filter(Boolean)
      }

      setFarms(farmList)
      setSelectedFarmId((prev) => {
        if (prev && farmList.some((f) => f.id === prev)) return prev
        return farmList[0]?.id || null
      })
      return farmList
    } catch (err) {
      setError(err?.message || 'Không thể tải danh sách nhà yến phụ trách.')
      return []
    } finally {
      setLoading(false)
    }
  }, [techId])

  const fetchFarmContext = useCallback(
    async (farmId) => {
      if (!farmId || !techId) {
        setDevices([])
        setZones([])
        setAlerts([])
        setTelemetry(null)
        return
      }
      const [devRes, zoneRes, alertRes, teleRes] = await Promise.allSettled([
        techniciansApi.getFarmDevices(techId, farmId),
        farmsApi.zones(farmId),
        alertsApi.list({ farmId }),
        telemetryApi.getFarmLatest(farmId),
      ])

      if (devRes.status === 'fulfilled') {
        setDevices(unwrapList(devRes.value).map((d) => normalizeDevice(d)).filter(Boolean))
      } else {
        // Fallback to farm-scoped /api/devices?farm_id=...
        const fbDev = await devicesApi.list({ farm_id: farmId }).catch(() => [])
        setDevices(unwrapList(fbDev).map((d) => normalizeDevice(d)).filter(Boolean))
      }

      if (zoneRes.status === 'fulfilled') {
        setZones(unwrapList(zoneRes.value).map(normalizeZone).filter(Boolean))
      } else {
        setZones([])
      }

      if (alertRes.status === 'fulfilled') {
        setAlerts(unwrapList(alertRes.value).map(normalizeAlert).filter(Boolean))
      } else {
        setAlerts([])
      }

      if (teleRes.status === 'fulfilled') {
        setTelemetry(normalizeTelemetry(teleRes.value))
      } else {
        setTelemetry(null)
      }
    },
    [techId],
  )

  useEffect(() => {
    fetchOverview()
  }, [fetchOverview])

  useEffect(() => {
    fetchFarmContext(selectedFarmId)
  }, [selectedFarmId, fetchFarmContext])

  const selectedFarm = farms.find((f) => f.id === selectedFarmId) || null

  const createDevice = async (payload) => {
    try {
      const created = await devicesApi.createDevice(payload)
      await fetchFarmContext(selectedFarmId)
      return { success: true, data: created }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể đăng ký thiết bị.' }
    }
  }

  const updateDeviceZone = async (deviceId, zoneId) => {
    try {
      const updated = await devicesApi.updateDeviceZone(deviceId, zoneId)
      await fetchFarmContext(selectedFarmId)
      return { success: true, data: updated }
    } catch (err) {
      return { success: false, error: err?.message || 'Không thể cập nhật khu vực thiết bị.' }
    }
  }

  return {
    techId,
    dashboard,
    farms,
    selectedFarm,
    selectedFarmId,
    setSelectedFarmId,
    devices,
    zones,
    alerts,
    telemetry,
    loading,
    error,
    refetch: async () => {
      await fetchOverview()
      if (selectedFarmId) await fetchFarmContext(selectedFarmId)
    },
    createDevice,
    updateDeviceZone,
  }
}

export default useTechnicianFarms
