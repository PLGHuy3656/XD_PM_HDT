const STATUS_LABELS = {
  optimal: 'Tối ưu',
  warning: 'Cảnh báo nhẹ',
  critical: 'Vượt ngưỡng',
  unknown: 'Chưa có dữ liệu cảm biến',
}

function formatZoneMetricsSummary(zone) {
  const parts = []
  if (typeof zone.avgTemperature === 'number') {
    parts.push(`${zone.avgTemperature}°C`)
  }
  if (typeof zone.avgHumidity === 'number') {
    parts.push(`${zone.avgHumidity}%`)
  }
  if (typeof zone.avgCo2 === 'number') {
    parts.push(`${zone.avgCo2} ppm CO₂`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

function MicroClimateScore({ zones = [] }) {
  return (
    <section className="analytics-card micro-climate-card">
      <header className="analytics-card-heading compact">
        <div>
          <span className="analytics-card-eyebrow">
            ENVIRONMENT
          </span>

          <h2>Cân bằng vi khí hậu theo khu vực</h2>

          <p>
            Điểm ổn định và trung bình nhiệt độ, độ ẩm, CO₂ từ dữ liệu ETL cảm biến.
          </p>
        </div>

        <span className="analytics-period-badge">
          Theo kỳ chọn
        </span>
      </header>

      {zones.length === 0 ? (
        <p className="analytics-data-note">
          Chưa có khu vực nào được đồng bộ trong cơ sở dữ liệu phân tích cho nhà yến này.
        </p>
      ) : (
        <div className="micro-climate-list">
          {zones.map((zone) => {
            const hasScore = typeof zone.score === 'number' && !Number.isNaN(zone.score)
            const statusText = STATUS_LABELS[zone.status] || zone.status || 'Chưa rõ'
            const metricsText = formatZoneMetricsSummary(zone)

            return (
              <article key={zone.id}>
                <div className="micro-climate-heading">
                  <div>
                    <strong>{zone.name}</strong>
                    <span>
                      {statusText}
                      {metricsText ? ` · ${metricsText}` : ''}
                    </span>
                  </div>

                  <strong>
                    {hasScore ? (
                      <>
                        {zone.score}
                        <small>/100</small>
                      </>
                    ) : (
                      <small>Chưa có số liệu</small>
                    )}
                  </strong>
                </div>

                <div className="micro-climate-track">
                  <span
                    style={{
                      width: `${hasScore ? Math.min(100, Math.max(0, zone.score)) : 0}%`,
                    }}
                  />
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default MicroClimateScore