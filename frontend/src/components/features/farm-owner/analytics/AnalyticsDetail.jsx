import { useState } from 'react'

import EnvironmentComparison from './EnvironmentComparison'
import BirdTrendAnalytics from './BirdTrendAnalytics'
import CorrelationPanel from './CorrelationPanel'
import AlertTrendPanel from './AlertTrendPanel'

const DEFAULT_METRICS = [
  { id: 'temperature', label: 'Nhiệt độ', unit: '°C' },
  { id: 'humidity', label: 'Độ ẩm', unit: '%' },
  { id: 'co2', label: 'CO₂', unit: 'ppm' },
  { id: 'light', label: 'Ánh sáng', unit: 'lux' },
  { id: 'audio', label: 'Âm thanh (RMS)', unit: 'RMS' },
]

const DEFAULT_PERIODS = [
  { id: 'today', label: '24 giờ' },
  { id: 'week', label: '7 ngày' },
  { id: 'month', label: '30 ngày' },
]

function normalizeComparisonForMetric(comparison, metricId, zonesList) {
  const safeZones = Array.isArray(zonesList)
    ? zonesList.map((z) => ({ id: z.id, name: z.name }))
    : []

  // Case 1: Real backend array format [{ label: '11h', zones: { '<zoneId>': { temperature, ... } } }]
  if (Array.isArray(comparison)) {
    const discoveredZoneIds = new Set(safeZones.map((z) => z.id))
    comparison.forEach((bucket) => {
      if (bucket && bucket.zones && typeof bucket.zones === 'object') {
        Object.keys(bucket.zones).forEach((zid) => discoveredZoneIds.add(zid))
      }
    })

    const resolvedZones = Array.from(discoveredZoneIds).map((zid, idx) => {
      const found = safeZones.find((z) => z.id === zid)
      return {
        id: zid,
        name: found ? found.name : `Khu vực ${idx + 1}`,
        colorClass: idx % 2 === 0 ? 'zone-a' : 'zone-b',
      }
    })

    const points = comparison
      .map((bucket) => {
        if (!bucket || !bucket.label) return null
        const valuesByZone = {}
        let hasAnyValue = false
        resolvedZones.forEach((z) => {
          const zMetrics = bucket.zones ? bucket.zones[z.id] : null
          const val = zMetrics && typeof zMetrics[metricId] === 'number' ? zMetrics[metricId] : null
          valuesByZone[z.id] = val
          if (val !== null) hasAnyValue = true
        })
        return {
          label: bucket.label,
          valuesByZone,
          hasAnyValue,
        }
      })
      .filter((pt) => pt !== null && pt.hasAnyValue)

    return { resolvedZones, points }
  }

  // Case 2: Legacy mock object format { temperature: [{ label, zoneA, zoneB }] }
  if (comparison && typeof comparison === 'object') {
    const rawList = Array.isArray(comparison[metricId]) ? comparison[metricId] : []
    const resolvedZones = [
      { id: 'zoneA', name: 'Khu vực A', colorClass: 'zone-a' },
      { id: 'zoneB', name: 'Khu vực B', colorClass: 'zone-b' },
    ]
    const points = rawList.map((item) => ({
      label: item.label,
      valuesByZone: {
        zoneA: typeof item.zoneA === 'number' ? item.zoneA : null,
        zoneB: typeof item.zoneB === 'number' ? item.zoneB : null,
      },
      hasAnyValue: true,
    }))
    return { resolvedZones, points }
  }

  return { resolvedZones: safeZones, points: [] }
}

function AnalyticsDetail({
  metrics = DEFAULT_METRICS,
  periods = DEFAULT_PERIODS,
  activePeriod = 'today',
  onPeriodChange,
  zones = [],
  comparison = [],
  birdTrend = [],
  correlation = [],
  alerts = [],
}) {
  const safeMetrics = Array.isArray(metrics) && metrics.length > 0 ? metrics : DEFAULT_METRICS
  const safePeriods = Array.isArray(periods) && periods.length > 0 ? periods : DEFAULT_PERIODS

  const [metricId, setMetricId] = useState('temperature')
  const [localPeriod, setLocalPeriod] = useState(activePeriod || 'today')

  const effectivePeriod = onPeriodChange ? activePeriod : localPeriod
  const handlePeriodChange = (nextPeriod) => {
    setLocalPeriod(nextPeriod)
    if (onPeriodChange) {
      onPeriodChange(nextPeriod)
    }
  }

  const selectedMetric =
    safeMetrics.find((metric) => metric.id === metricId) ?? safeMetrics[0]

  const { resolvedZones, points } = normalizeComparisonForMetric(
    comparison,
    selectedMetric.id,
    zones,
  )

  const zoneNamesLabel =
    resolvedZones.length > 0
      ? resolvedZones.map((z) => z.name).join(' · ')
      : 'Chưa có khu vực'

  return (
    <div className="analytics-detail">
      <section className="analytics-detail-controls">
        <div>
          <span className="analytics-control-label">
            Chỉ số môi trường (IoT Telemetry)
          </span>

          <div className="analytics-metric-switcher">
            {safeMetrics.map((metric) => (
              <button
                key={metric.id}
                type="button"
                className={metricId === metric.id ? 'active' : ''}
                onClick={() => setMetricId(metric.id)}
              >
                {metric.label}
              </button>
            ))}
          </div>
        </div>

        <div className="analytics-detail-context">
          <span>Khu vực nhà yến</span>
          <strong>{zoneNamesLabel}</strong>
        </div>
      </section>

      <EnvironmentComparison
        metric={selectedMetric}
        periods={safePeriods}
        activePeriod={effectivePeriod}
        onPeriodChange={handlePeriodChange}
        zones={resolvedZones}
        points={points}
      />

      <div className="analytics-detail-primary-grid">
        <BirdTrendAnalytics data={birdTrend} period={effectivePeriod} />

        <CorrelationPanel data={correlation} />
      </div>

      <AlertTrendPanel data={alerts} period={effectivePeriod} />
    </div>
  )
}

export default AnalyticsDetail
