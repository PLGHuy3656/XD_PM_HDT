function BirdActivityChart({ data = [], periodLabel = 'Theo kỳ chọn' }) {
  const safeData = Array.isArray(data) ? data : []
  const maxValue = Math.max(
    1,
    ...safeData.flatMap((item) => [
      Number(item.entries ?? 0),
      Number(item.exits ?? 0),
    ]),
  )

  return (
    <section className="analytics-card bird-activity-card">
      <header className="analytics-card-heading">
        <div>
          <span className="analytics-card-eyebrow">
            AI VISION (LINE-CROSSING)
          </span>

          <h2>Hoạt động chim vào/ra theo giờ</h2>

          <p>
            So sánh lượt chim vào và ra qua vạch theo từng khung giờ ghi nhận.
          </p>
        </div>

        <span className="analytics-period-badge">
          {periodLabel}
        </span>
      </header>

      <div className="bird-chart-legend">
        <span>
          <i className="entries" />
          Lượt chim vào
        </span>

        <span>
          <i className="exits" />
          Lượt chim ra
        </span>
      </div>

      {safeData.length === 0 ? (
        <p className="analytics-data-note">
          Chưa có dữ liệu lượt chim vào/ra theo giờ từ AI Service trong khoảng thời gian đã chọn.
        </p>
      ) : (
        <div className="bird-bar-chart">
          {safeData.map((item) => {
            const entries = Number(item.entries ?? 0)
            const exits = Number(item.exits ?? 0)
            return (
              <div
                key={item.label}
                className="bird-bar-column"
              >
                <div className="bird-bar-track">
                  <div
                    className="bird-bar entries"
                    style={{
                      height: `${Math.max(
                        (entries / maxValue) * 100,
                        4,
                      )}%`,
                    }}
                    title={`Lượt chim vào (${item.label}): ${entries}`}
                  />

                  <div
                    className="bird-bar exits"
                    style={{
                      height: `${Math.max(
                        (exits / maxValue) * 100,
                        4,
                      )}%`,
                    }}
                    title={`Lượt chim ra (${item.label}): ${exits}`}
                  />
                </div>

                <span>{item.label}</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default BirdActivityChart
