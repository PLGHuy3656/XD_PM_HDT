import React from 'react'

/**
 * Lightweight SVG trend chart for mobile screens (zero heavy charting deps)
 */
export default function TrendChart({ data = [], metricKey, unit, idealMin, idealMax }) {
  const validPoints = data
    .map((item, idx) => ({
      idx,
      value: item?.[metricKey],
      timestamp: item?.timestamp,
    }))
    .filter((p) => typeof p.value === 'number' && !Number.isNaN(p.value))

  if (validPoints.length < 2) {
    return (
      <div
        style={{
          height: 170,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          background: 'var(--color-cream-50)',
          borderRadius: 14,
          border: '1px dashed var(--border-warm)',
          color: 'var(--color-text-muted)',
          fontSize: 12.5,
          textAlign: 'center',
          padding: 16,
        }}
      >
        <strong style={{ color: 'var(--color-navy-900)' }}>Chưa có dữ liệu biểu đồ</strong>
        <span>Cảm biến không khả dụng hoặc chưa đủ điểm lịch sử.</span>
      </div>
    )
  }

  const width = 340
  const height = 160
  const padX = 34
  const padY = 18

  const values = validPoints.map((p) => p.value)
  const rawMin = Math.min(...values, idealMin ?? Infinity)
  const rawMax = Math.max(...values, idealMax ?? -Infinity)
  const span = Math.max(rawMax - rawMin, 1)
  const yMin = rawMin - span * 0.15
  const yMax = rawMax + span * 0.15

  const toX = (i) => padX + (i / (validPoints.length - 1)) * (width - padX - 10)
  const toY = (v) => padY + ((yMax - v) / (yMax - yMin)) * (height - padY * 2)

  const linePath = validPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.value).toFixed(1)}`)
    .join(' ')

  const areaPath = `${linePath} L ${toX(validPoints.length - 1).toFixed(1)} ${(height - padY).toFixed(1)} L ${toX(0).toFixed(1)} ${(height - padY).toFixed(1)} Z`

  const latest = validPoints[validPoints.length - 1]
  const firstLabel = formatTime(validPoints[0].timestamp)
  const lastLabel = formatTime(latest.timestamp)

  const bandTop = idealMax !== undefined ? toY(idealMax) : null
  const bandBottom = idealMin !== undefined ? toY(idealMin) : null

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id="nestmateArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d5a43a" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#d5a43a" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Ideal range band */}
        {bandTop !== null && bandBottom !== null && (
          <rect
            x={padX}
            y={Math.min(bandTop, bandBottom)}
            width={width - padX - 10}
            height={Math.abs(bandBottom - bandTop)}
            fill="rgba(53, 148, 103, 0.08)"
            rx="4"
          />
        )}

        {/* Horizontal grid lines */}
        {[0, 0.5, 1].map((t) => {
          const val = yMax - t * (yMax - yMin)
          const y = padY + t * (height - padY * 2)
          return (
            <g key={t}>
              <line x1={padX} y1={y} x2={width - 10} y2={y} stroke="#e8e1d5" strokeDasharray="3 3" />
              <text x={padX - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill="#758696">
                {val.toFixed(0)}
              </text>
            </g>
          )
        })}

        {/* Area & line */}
        <path d={areaPath} fill="url(#nestmateArea)" />
        <path d={linePath} fill="none" stroke="#102e4a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />

        {/* Latest point marker */}
        <circle
          cx={toX(validPoints.length - 1)}
          cy={toY(latest.value)}
          r="4.5"
          fill="#d5a43a"
          stroke="#102e4a"
          strokeWidth="2"
        />
      </svg>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--color-text-muted)',
          marginTop: 4,
          paddingLeft: 32,
          paddingRight: 8,
        }}
      >
        <span>{firstLabel}</span>
        <span style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>
          Mới nhất: {latest.value.toFixed(1)}
          {unit}
        </span>
        <span>{lastLabel}</span>
      </div>
    </div>
  )
}

function formatTime(ts) {
  if (!ts) return '--:--'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '--:--'
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}
