import { useCallback, useEffect, useState } from 'react'
import {
  alertsApi,
  devicesApi,
  farmsApi,
  normalizeAlert,
  normalizeDevice,
  normalizeFarm,
  normalizeSystemServices,
  normalizeUser,
  systemApi,
  techniciansApi,
  unwrapList,
  usersApi,
} from '../api'

export function useAdminWorkspace() {
  const [farms, setFarms] = useState([])
  const [devices, setDevices] = useState([])
  const [users, setUsers] = useState([])
  const [technicians, setTechnicians] = useState([])
  const [alerts, setAlerts] = useState([])
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchAll = useCallback(async () => {
    try {
      setError('')
      const [farmsRes, devRes, usersRes, techsRes, healthRes, alertsRes] = await Promise.allSettled([
        farmsApi.list(),
        devicesApi.list(),
        usersApi.list(),
        techniciansApi.getTechnicians(),
        systemApi.getHealth(),
        alertsApi.list(),
      ])

      const managementOk = farmsRes.status === 'fulfilled'
      const alertsOk = alertsRes.status === 'fulfilled'

      if (!managementOk) {
        setError(farmsRes.reason?.message || 'Không thể kết nối Management Service.')
      }

      const rawFarms = farmsRes.status === 'fulfilled' ? unwrapList(farmsRes.value) : []
      const farmsMap = {}
      rawFarms.forEach((f) => {
        const fid = String(f.farm_id || f.id || '')
        farmsMap[fid] = f
      })

      const detailedFarms = await Promise.all(
        rawFarms.map(async (f) => {
          const fid = String(f.farm_id || f.id || '')
          const [detailRes, zonesRes] = await Promise.allSettled([
            farmsApi.detail(fid),
            farmsApi.zones(fid),
          ])
          const rawDetail = detailRes.status === 'fulfilled' && detailRes.value ? detailRes.value : f
          const rawZones = zonesRes.status === 'fulfilled' ? unwrapList(zonesRes.value) : []
          return normalizeFarm(rawDetail, rawZones)
        }),
      )
      setFarms(detailedFarms.filter(Boolean))

      const rawDevices = devRes.status === 'fulfilled' ? unwrapList(devRes.value) : []
      setDevices(rawDevices.map((d) => normalizeDevice(d, farmsMap)).filter(Boolean))

      const rawUsers = usersRes.status === 'fulfilled' ? unwrapList(usersRes.value) : []
      setUsers(rawUsers.map(normalizeUser).filter(Boolean))

      const rawTechs = techsRes.status === 'fulfilled' ? unwrapList(techsRes.value) : []
      setTechnicians(rawTechs.map(normalizeUser).filter(Boolean))

      setAlerts(alertsOk ? unwrapList(alertsRes.value).map(normalizeAlert).filter(Boolean) : [])

      const healthData = healthRes.status === 'fulfilled' ? healthRes.value : null
      setServices(normalizeSystemServices(healthData, { managementOk, alertsOk }))
    } catch (err) {
      setError(err?.message || 'Không thể tải dữ liệu quản trị.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  const runMutation = async (fn, fallbackMsg) => {
    try {
      const data = await fn()
      await fetchAll()
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err?.message || fallbackMsg }
    }
  }

  return {
    farms,
    devices,
    users,
    technicians,
    alerts,
    services,
    loading,
    error,
    refetch: fetchAll,
    createUser: (payload) => runMutation(() => usersApi.createUser(payload), 'Tạo người dùng thất bại.'),
    updateUser: (id, payload) => runMutation(() => usersApi.updateUser(id, payload), 'Cập nhật người dùng thất bại.'),
    updateUserStatus: (id, status) => runMutation(() => usersApi.updateStatus(id, status), 'Đổi trạng thái thất bại.'),
    deleteUser: (id) => runMutation(() => usersApi.deleteUser(id), 'Xóa người dùng thất bại.'),
    createFarm: (payload) => runMutation(() => farmsApi.createFarm(payload), 'Tạo nhà yến thất bại.'),
    updateFarm: (id, payload) => runMutation(() => farmsApi.updateFarm(id, payload), 'Cập nhật nhà yến thất bại.'),
    deleteFarm: (id) => runMutation(() => farmsApi.deleteFarm(id), 'Xóa nhà yến thất bại.'),
    approveFarm: (id) => runMutation(() => farmsApi.approveFarm(id), 'Phê duyệt thất bại.'),
    rejectFarm: (id, reason) => runMutation(() => farmsApi.rejectFarm(id, { rejection_reason: reason }), 'Từ chối thất bại.'),
    assignTechnician: (techId, farmId) => runMutation(() => techniciansApi.assignFarm(techId, farmId), 'Gán kỹ thuật viên thất bại.'),
    unassignTechnician: (techId, farmId) => runMutation(() => techniciansApi.unassignFarm(techId, farmId), 'Gỡ phân công thất bại.'),
    createDevice: (payload) => runMutation(() => devicesApi.createDevice(payload), 'Đăng ký thiết bị thất bại.'),
    updateDevice: (id, payload) => runMutation(() => devicesApi.updateDevice(id, payload), 'Cập nhật thiết bị thất bại.'),
    deleteDevice: (id) => runMutation(() => devicesApi.deleteDevice(id), 'Xóa thiết bị thất bại.'),
  }
}

export default useAdminWorkspace
