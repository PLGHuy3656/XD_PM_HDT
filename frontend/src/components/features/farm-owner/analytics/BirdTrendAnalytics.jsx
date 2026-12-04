function BirdTrendAnalytics({ data = [] }) {
  const safeData = Array.isArray(data) ? data : []
  const maxValue = Math.max(
    1,
    ...safeData.flatMap((item) => [
      Number(item.entries ?? 0),
      Number(item.exits ?? 0),
    ]),
  )

  return (
    <section className="analytics-card analytics-bird-trend">
      <header className="analytics-card-heading">
        <div>
          <span className="analytics-card-eyebrow">
            BIRD PASSAGE HISTORY
          </span>

          <h2>Xu hướng chim vào/ra theo ngày</h2>

          <p>
            Tổng hợp lượt chim vào và ra qua vạch (Line-crossing) theo từng ngày.
          </p>
        </div>

        <span className="analytics-period-badge">
          Theo ngày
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
          Chưa có dữ liệu xu hướng chim vào/ra theo ngày trong khoảng thời gian đã chọn.
        </p>
      ) : (
        <div className="analytics-trend-chart">
          {safeData.map((item) => {
            const entries = Number(item.entries ?? 0)
            const exits = Number(item.exits ?? 0)
            return (
              <div
                key={item.label}
                className="analytics-trend-column"
              >
                <div className="analytics-trend-bars">
                  <span
                    className="entries"
                    style={{
                      height: `${Math.max(
                        (entries / maxValue) * 100,
                        5,
                      )}%`,
                    }}
                    title={`Lượt vào (${item.label}): ${entries}`}
                  />

                  <span
                    className="exits"
                    style={{
                      height: `${Math.max(
                        (exits / maxValue) * 100,
                        5,
                      )}%`,
                    }}
                    title={`Lượt ra (${item.label}): ${exits}`}
                  />
                </div>

                <small>{item.label}</small>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default BirdTrendAnalytics
