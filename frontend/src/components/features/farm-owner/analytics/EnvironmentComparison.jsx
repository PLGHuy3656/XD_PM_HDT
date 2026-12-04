function buildZonePoints(points, zoneId, min, max, width, height) {
  const range = max - min || 1
  const coords = []

  points.forEach((pt, index) => {
    const val = pt.valuesByZone ? pt.valuesByZone[zoneId] : null
    if (typeof val !== 'number' || Number.isNaN(val)) return

    const x =
      points.length === 1
        ? width / 2
        : (index / (points.length - 1)) * width
    const y =
      height -
      ((val - min) / range) * (height - 40) -
      20
    coords.push({ x, y, val, label: pt.label })
  })

  return coords
}

function EnvironmentComparison({
  metric = { id: 'temperature', label: 'Nhiệt độ', unit: '°C' },
  periods = [],
  activePeriod = 'today',
  onPeriodChange,
  zones = [],
  points = [],
}) {
  const width = 700
  const height = 220

  const allNumericValues = points.flatMap((pt) =>
    Object.values(pt.valuesByZone || {}).filter(
      (v) => typeof v === 'number' && !Number.isNaN(v),
    ),
  )

  const hasData = allNumericValues.length > 0
  const minVal = hasData ? Math.min(...allNumericValues) : 0
  const maxVal = hasData ? Math.max(...allNumericValues) : 1

  const zoneSeries = zones.map((zone, idx) => {
    const coords = hasData
      ? buildZonePoints(points, zone.id, minVal, maxVal, width, height)
      : []
    const latest = coords.length > 0 ? coords[coords.length - 1].val : null
    const avg =
      coords.length > 0
        ? Math.round((coords.reduce((s, c) => s + c.val, 0) / coords.length) * 10) / 10
        : null

    return {
      ...zone,
      colorClass: idx % 2 === 0 ? 'zone-a' : 'zone-b',
      coords,
      polyline: coords.map((c) => `${c.x},${c.y}`).join(' '),
      latest,
      avg,
    }
  })

  return (
    <section className="analytics-card environment-comparison">
      <header className="analytics-card-heading">
        <div>
          <span className="analytics-card-eyebrow">
            IOT TELEMETRY &amp; ZONE COMPARISON
          </span>

          <h2>
            Diễn biến &amp; so sánh {metric.label.toLowerCase()} theo khu vực
          </h2>

          <p>
            Dữ liệu tổng hợp theo giờ từ bảng <code>fact_telemetry_hourly</code> qua pipeline Apache NiFi.
          </p>
        </div>

        {Array.isArray(periods) && periods.length > 0 && (
          <div className="analytics-period-switcher">
            {periods.map((period) => (
              <button
                key={period.id}
                type="button"
                className={activePeriod === period.id ? 'active' : ''}
                onClick={() => onPeriodChange && onPeriodChange(period.id)}
              >
                {period.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="analytics-line-legend">
        {zoneSeries.map((z) => (
          <span key={z.id}>
            <i className={z.colorClass} />
            {z.name}
            {z.avg !== null ? ` (TB: ${z.avg}${metric.unit})` : ' (Chưa có dữ liệu)'}
          </span>
        ))}

        <strong>Đơn vị: {metric.unit}</strong>
      </div>

      {!hasData ? (
        <p className="analytics-data-note">
          Chưa có dữ liệu cảm biến cho chỉ số <strong>{metric.label}</strong> trong khoảng thời gian đã chọn.
        </p>
      ) : (
        <div className="analytics-line-chart">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Biểu đồ ${metric.label}`}
          >
            <line x1="0" y1="55" x2={width} y2="55" className="analytics-grid-line" />
            <line x1="0" y1="110" x2={width} y2="110" className="analytics-grid-line" />
            <line x1="0" y1="165" x2={width} y2="165" className="analytics-grid-line" />

            {zoneSeries.map((z) =>
              z.coords.length > 1 ? (
                <polyline
                  key={z.id}
                  points={z.polyline}
                  className={`analytics-line ${z.colorClass}`}
                />
              ) : null,
            )}

            {zoneSeries.map((z) =>
              z.coords.map((c) => (
                <circle
                  key={`${z.id}-${c.label}`}
                  cx={c.x}
                  cy={c.y}
                  r="5"
                  fill={z.colorClass === 'zone-a' ? '#b88728' : '#172b46'}
                >
                  <title>{`${z.name} (${c.label}): ${c.val} ${metric.unit}`}</title>
                </circle>
              )),
            )}
          </svg>

          <div className="analytics-line-labels">
            {points.map((item) => (
              <span key={item.label}>
                {item.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export default EnvironmentComparison
