function AlertTrendPanel({ data = [] }) {
  const safeData = Array.isArray(data) ? data : []
  const maxValue = Math.max(
    1,
    ...safeData.map(
      (item) =>
        Number(item.critical ?? 0) +
        Number(item.high ?? 0) +
        Number(item.medium ?? 0) +
        Number(item.low ?? 0),
    ),
  )

  return (
    <section className="analytics-card alert-trend-panel">
      <header className="analytics-card-heading">
        <div>
          <span className="analytics-card-eyebrow">
            ALERT HISTORY
          </span>

          <h2>Xu hướng cảnh báo theo ngày</h2>

          <p>
            Tổng số cảnh báo vận hành phát sinh theo ngày từ hệ thống Notification.
          </p>
        </div>

        <span className="analytics-period-badge">
          Theo ngày
        </span>
      </header>

      {safeData.length === 0 ? (
        <p className="analytics-data-note">
          Không có cảnh báo vận hành nào phát sinh trong khoảng thời gian đã chọn.
        </p>
      ) : (
        <div className="alert-trend-chart">
          {safeData.map((item) => {
            const total =
              Number(item.critical ?? 0) +
              Number(item.high ?? 0) +
              Number(item.medium ?? 0) +
              Number(item.low ?? 0)

            return (
              <article key={item.label}>
                <strong>{total}</strong>

                <div className="alert-trend-track">
                  <span
                    style={{
                      height: `${Math.max(
                        (total / maxValue) * 100,
                        8,
                      )}%`,
                    }}
                    title={`Critical: ${item.critical ?? 0} | High: ${item.high ?? 0} | Medium: ${item.medium ?? 0} | Low: ${item.low ?? 0}`}
                  />
                </div>

                <small>{item.label}</small>
              </article>
            )
          })}
        </div>
      )}

      <div className="alert-trend-summary">
        <span>
          <i className="critical" />
          Critical
        </span>

        <span>
          <i className="high" />
          High
        </span>

        <span>
          <i className="medium" />
          Medium
        </span>

        <span>
          <i className="low" />
          Low
        </span>
      </div>
    </section>
  )
}

export default AlertTrendPanel
