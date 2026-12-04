function YieldTrendChart({ data = [] }) {
  const safeData = Array.isArray(data) ? data : []
  const maxValue = Math.max(
    1,
    ...safeData.map((item) => Number(item.value ?? 0)),
  )

  return (
    <section className="analytics-card yield-trend-card">
      <header className="analytics-card-heading">
        <div>
          <span className="analytics-card-eyebrow">
            YIELD HISTORY
          </span>

          <h2>Xu hướng sản lượng</h2>

          <p>
            Sản lượng tổ yến ghi nhận theo từng tháng trong cơ sở dữ liệu phân tích.
          </p>
        </div>

        <span className="analytics-period-badge">
          Theo tháng
        </span>
      </header>

      {safeData.length === 0 ? (
        <p className="analytics-data-note">
          Chưa có dữ liệu xu hướng sản lượng thu hoạch theo tháng cho nhà yến này.
        </p>
      ) : (
        <div className="yield-chart">
          {safeData.map((item) => {
            const val = Number(item.value ?? 0)
            return (
              <article key={item.label}>
                <strong>{val} kg</strong>

                <div className="yield-chart-track">
                  <span
                    style={{
                      height: `${Math.max(
                        (val / maxValue) * 100,
                        8,
                      )}%`,
                    }}
                  />
                </div>

                <small>{item.label}</small>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default YieldTrendChart
