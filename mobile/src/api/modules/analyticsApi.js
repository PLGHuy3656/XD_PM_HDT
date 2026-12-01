import { apiClient } from '../client'
import { isMockMode } from '../config'
import { ENDPOINTS } from '../endpoints'

function mockSummary(farmId, period = 'today') {
  const mult = period === 'month' ? 28 : period === 'week' ? 7 : 1
  const entries = 428 * mult
  const exits = 391 * mult
  return {
    farmId,
    farmName: farmId === 'farm-hung-phat' ? 'Nhà Yến Hưng Phát' : 'Nhà Yến Bình An',
    period,
    birdPerformance: {
      entries,
      exits,
      difference: entries - exits,
      returnRate: 91.4,
      change: 6.2,
    },
    microClimateScores: [
      { id: 'zone-1', name: 'Tầng 1 - Phòng máy', score: 92, status: 'optimal' },
      { id: 'zone-2', name: 'Tầng 2 - Làm tổ', score: 78, status: 'warning' },
    ],
    alertDistribution: [
      { severity: 'CRITICAL', count: 1 },
      { severity: 'HIGH', count: 1 },
      { severity: 'MEDIUM', count: 2 },
      { severity: 'LOW', count: 1 },
    ],
    yieldSummary: {
      totalNests: 320,
      harvestedNests: 48 * mult,
      currentYield: +(3.6 * mult).toFixed(1),
      previousYield: +(3.2 * mult).toFixed(1),
      yieldChange: 12.5,
    },
    hasDataGaps: false,
  }
}

function mockTrends(period = 'today') {
  const labels =
    period === 'month'
      ? ['Tuần 1', 'Tuần 2', 'Tuần 3', 'Tuần 4']
      : period === 'week'
        ? ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
        : ['06:00', '09:00', '12:00', '15:00', '18:00', '21:00']

  return {
    hourlyBirdActivity: labels.map((label, idx) => ({
      label,
      entries: 60 + idx * 14,
      exits: 52 + idx * 11,
    })),
    birdTrendAnalytics: labels.map((label, idx) => ({
      label,
      entries: 350 + idx * 25,
      exits: 320 + idx * 21,
    })),
    environmentComparison: labels.map((label) => ({
      label,
      zones: {
        'zone-1': { temperature: 28.4, humidity: 78, co2: 610, light: 110 },
      },
    })),
    alertTrend: labels.map((label, idx) => ({
      label,
      critical: idx % 3 === 0 ? 1 : 0,
      high: idx % 2,
      medium: 1,
      low: 0,
    })),
    yieldTrend: [
      { label: 'T8', yieldKg: 3.1 },
      { label: 'T9', yieldKg: 3.4 },
      { label: 'T10', yieldKg: 3.6 },
    ],
  }
}

export const analyticsApi = {
  getFarmSummary: async (farmId, params = {}) =>
    isMockMode()
      ? mockSummary(farmId, params.period || 'today')
      : apiClient.get(ENDPOINTS.ANALYTICS.FARM_SUMMARY(farmId), { params }),

  getFarmTrends: async (farmId, params = {}) =>
    isMockMode()
      ? mockTrends(params.period || 'today')
      : apiClient.get(ENDPOINTS.ANALYTICS.FARM_TRENDS(farmId), { params }),

  getTrends: async (params = {}) =>
    isMockMode()
      ? mockTrends(params.period || 'today')
      : apiClient.get(ENDPOINTS.ANALYTICS.TRENDS, { params }),
}

export default analyticsApi
