import { useCallback, useEffect, useState } from 'react'
import { analyticsApi } from '../../../api/modules/analyticsApi.js'
import { USE_MOCK } from '../../../api/config.js'
import { SERVICE_STATE, useRevalidateOnFocus } from '../../../api/serviceStatus.js'
import {
  getMockAnalytics,
  normalizeBirdPerformance,
} from '../adapters/analyticsAdapter.js'

const REAL_ENVIRONMENT_METRICS = [
  { id: 'temperature', label: 'Nhiệt độ', unit: '°C' },
  { id: 'humidity', label: 'Độ ẩm', unit: '%' },
  { id: 'co2', label: 'CO₂', unit: 'ppm' },
  { id: 'light', label: 'Ánh sáng', unit: 'lux' },
  { id: 'audio', label: 'Âm thanh (RMS)', unit: 'RMS' },
]

const REAL_ANALYTICS_PERIODS = [
  { id: 'today', label: '24 giờ' },
  { id: 'week', label: '7 ngày' },
  { id: 'month', label: '30 ngày' },
]

const EMPTY_ANALYTICS = {
  birdPerformance: { entries: 0, exits: 0, netChange: 0, difference: 0, returnRate: null, change: null },
  hourlyBirdActivity: [],
  zoneDensity: [],
  microClimateScores: [],
  alertDistribution: [],
  environmentMetrics: REAL_ENVIRONMENT_METRICS,
  analyticsPeriods: REAL_ANALYTICS_PERIODS,
  environmentComparison: [],
  birdTrendAnalytics: [],
  returnRateCorrelation: [],
  alertTrend: [],
  yieldTrend: [],
  yieldSummary: null,
  zoneYield: [],
  harvestHistory: [],
  hasDataGaps: false,
}

function buildRealZoneDensity(microClimateScores) {
  if (!Array.isArray(microClimateScores) || microClimateScores.length === 0) {
    return []
  }
  const totalMovements = microClimateScores.reduce(
    (acc, z) => acc + Number(z.birdEntries ?? 0) + Number(z.birdExits ?? 0),
    0,
  )
  if (totalMovements <= 0) {
    return []
  }
  return microClimateScores.map((z) => {
    const entries = Number(z.birdEntries ?? 0)
    const exits = Number(z.birdExits ?? 0)
    const share =
      typeof z.activitySharePct === 'number'
        ? z.activitySharePct
        : Math.round(((entries + exits) / totalMovements) * 1000) / 10
    return {
      id: z.id,
      name: z.name,
      description: `${entries} lượt vào · ${exits} lượt ra`,
      value: share,
      entries,
      exits,
    }
  })
}

function buildRealCorrelation(environmentComparison, hourlyBirdActivity) {
  if (!Array.isArray(environmentComparison) || !Array.isArray(hourlyBirdActivity)) {
    return []
  }
  const birdByLabel = new Map()
  hourlyBirdActivity.forEach((b) => {
    if (b && b.label) {
      birdByLabel.set(b.label, b)
    }
  })
  const rows = []
  environmentComparison.forEach((bucket) => {
    if (!bucket || !bucket.label || !bucket.zones) return
    const bird = birdByLabel.get(bucket.label)
    if (!bird) return
    const entries = Number(bird.entries ?? 0)
    const exits = Number(bird.exits ?? 0)
    if (entries <= 0 && exits <= 0) return

    const humValues = Object.values(bucket.zones)
      .map((z) => (z && typeof z.humidity === 'number' ? z.humidity : null))
      .filter((v) => v !== null)
    if (humValues.length === 0) return

    const avgHum = Math.round((humValues.reduce((a, b) => a + b, 0) / humValues.length) * 10) / 10
    const returnRate =
      exits > 0
        ? Math.min(100, Math.round((entries / exits) * 1000) / 10)
        : 100.0
    rows.push({
      label: bucket.label,
      humidity: avgHum,
      returnRate,
    })
  })
  return rows
}

export function useAnalytics(farmId = null, period = 'today') {
  const [data, setData] = useState(() => (USE_MOCK ? getMockAnalytics() : EMPTY_ANALYTICS))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [unavailable, setUnavailable] = useState(false)

  const fetchAnalytics = useCallback(async (signal) => {
    try {
      setLoading(true)
      setError(null)
      setUnavailable(false)

      if (USE_MOCK) {
        setData(getMockAnalytics())
        return
      }

      if (!farmId) {
        setData(EMPTY_ANALYTICS)
        return
      }

      // Clear previous farm's analytics immediately on farm switch
      setData(EMPTY_ANALYTICS)

      // Fetch summary and trends in parallel with selected period
      const [summaryResult, trendsResult] = await Promise.allSettled([
        analyticsApi.getFarmSummary(farmId, { signal, params: { period } }),
        analyticsApi.getFarmTrends(farmId, { signal, params: { period } }),
      ])

      const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null
      const trends = trendsResult.status === 'fulfilled' ? trendsResult.value : null

      if (!summary && !trends) {
        setUnavailable(true)
        setData(EMPTY_ANALYTICS)
        return
      }

      setData(() => {
        const next = { ...EMPTY_ANALYTICS }

        if (summary) {
          next.birdPerformance = normalizeBirdPerformance(summary.birdPerformance, false)
          if (Array.isArray(summary.microClimateScores) && summary.microClimateScores.length > 0) {
            next.microClimateScores = summary.microClimateScores
            next.zoneDensity = buildRealZoneDensity(summary.microClimateScores)
          }
          if (Array.isArray(summary.alertDistribution) && summary.alertDistribution.length > 0) {
            next.alertDistribution = summary.alertDistribution
          }
          if (summary.yieldSummary) {
            next.yieldSummary = summary.yieldSummary
          }
          next.hasDataGaps = summary.hasDataGaps
        }

        if (trends) {
          if (Array.isArray(trends.hourlyBirdActivity) && trends.hourlyBirdActivity.length > 0) {
            next.hourlyBirdActivity = trends.hourlyBirdActivity
          }
          if (Array.isArray(trends.environmentComparison) && trends.environmentComparison.length > 0) {
            next.environmentComparison = trends.environmentComparison
          }
          if (Array.isArray(trends.birdTrendAnalytics) && trends.birdTrendAnalytics.length > 0) {
            next.birdTrendAnalytics = trends.birdTrendAnalytics
          }
          if (Array.isArray(trends.alertTrend) && trends.alertTrend.length > 0) {
            next.alertTrend = trends.alertTrend
          }
          if (Array.isArray(trends.yieldTrend) && trends.yieldTrend.length > 0) {
            next.yieldTrend = trends.yieldTrend
          }
          next.returnRateCorrelation = buildRealCorrelation(
            next.environmentComparison,
            next.hourlyBirdActivity,
          )
        }

        return next
      })
    } catch (err) {
      if (err?.code !== 'ABORTED') {
        setError(err?.message || 'Không thể tải số liệu phân tích.')
      }
    } finally {
      setLoading(false)
    }
  }, [farmId, period])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        fetchAnalytics(controller.signal)
      }
    })

    return () => {
      controller.abort()
    }
  }, [fetchAnalytics])

  useRevalidateOnFocus(
    useCallback(() => {
      fetchAnalytics()
    }, [fetchAnalytics]),
    { enabled: !USE_MOCK && Boolean(farmId) },
  )

  const serviceState = loading
    ? SERVICE_STATE.LOADING
    : unavailable
      ? SERVICE_STATE.UNAVAILABLE
      : error
        ? SERVICE_STATE.ERROR
        : farmId
          ? SERVICE_STATE.AVAILABLE
          : SERVICE_STATE.UNKNOWN

  return {
    analyticsData: data,
    loading,
    error,
    unavailable,
    serviceState,
    refetch: () => fetchAnalytics(),
  }
}

export default useAnalytics
