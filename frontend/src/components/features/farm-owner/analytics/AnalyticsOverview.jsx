import BirdActivityChart from './BirdActivityChart'
import ZoneDensityPanel from './ZoneDensityPanel'
import MicroClimateScore from './MicroClimateScore'
import AlertDistribution from './AlertDistribution'

const PERIOD_LABELS = {
  today: '24 giờ qua',
  week: '7 ngày qua',
  month: '30 ngày qua',
}

function PerformanceCard({
  label,
  value,
  suffix,
  description,
  highlight = false,
}) {
  return (
    <article
      className={`analytics-performance-item ${
        highlight ? 'highlight' : ''
      }`}
    >
      <span>{label}</span>

      <strong>
        {value}
        {suffix && <small>{suffix}</small>}
      </strong>

      <p>{description}</p>
    </article>
  )
}

function AnalyticsOverview({
  performance = {},
  birdActivity = [],
  density = [],
  climate = [],
  alerts = [],
  period = 'today',
}) {
  const diffValue = performance.difference ?? performance.netChange ?? 0
  const formattedDiff = `${diffValue >= 0 ? '+' : ''}${diffValue}`
  const hasChange = typeof performance.change === 'number' && !Number.isNaN(performance.change)
  const changeLabel = hasChange
    ? `${performance.change >= 0 ? '+' : ''}${performance.change}% so với kỳ trước`
    : 'Chưa có dữ liệu kỳ trước'
  const hasReturnRate = typeof performance.returnRate === 'number' && !Number.isNaN(performance.returnRate)
  const periodLabel = PERIOD_LABELS[period] || 'Theo kỳ chọn'

  return (
    <div className="analytics-overview">
      <section className="analytics-performance">
        <header>
          <div>
            <span className="analytics-card-eyebrow">
              BIRD PASSAGE ACTIVITY (LINE-CROSSING)
            </span>

            <h2>Hoạt động chim vào/ra ({periodLabel})</h2>
          </div>

          <span className="analytics-performance-change">
            {changeLabel}
          </span>
        </header>

        <div className="analytics-performance-grid">
          <PerformanceCard
            label="Lượt chim vào"
            value={performance.entries ?? 0}
            description="Đếm qua vạch (Line-crossing)"
          />

          <PerformanceCard
            label="Lượt chim ra"
            value={performance.exits ?? 0}
            description="Đếm qua vạch (Line-crossing)"
          />

          <PerformanceCard
            label="Tỷ lệ quay về"
            value={hasReturnRate ? performance.returnRate : '—'}
            suffix={hasReturnRate ? '%' : ''}
            description="Theo tỷ lệ Entry / Exit"
            highlight
          />

          <PerformanceCard
            label="Chênh lệch vào/ra"
            value={formattedDiff}
            description="Hiệu lượt vào/ra (không phải tổng đàn)"
          />
        </div>
      </section>

      <div className="analytics-overview-primary-grid">
        <BirdActivityChart data={birdActivity} periodLabel={periodLabel} />

        <ZoneDensityPanel zones={density} />
      </div>

      <div className="analytics-overview-secondary-grid">
        <MicroClimateScore zones={climate} />

        <AlertDistribution data={alerts} />
      </div>
    </div>
  )
}

export default AnalyticsOverview
