function CorrelationPanel({ data = [] }) {
  const safeData = Array.isArray(data) ? data : []

  return (
    <section className="analytics-card correlation-panel">
      <header className="analytics-card-heading compact">
        <div>
          <span className="analytics-card-eyebrow">
            OBSERVED CORRELATION
          </span>

          <h2>Độ ẩm &amp; tỷ lệ chim quay về</h2>

          <p>
            Đối chiếu độ ẩm trung bình (IoT) với tỷ lệ chim vào/ra (AI) trong cùng khung giờ.
          </p>
        </div>
      </header>

      {safeData.length === 0 ? (
        <p className="analytics-data-note">
          Chưa có khung giờ nào có đồng thời dữ liệu độ ẩm cảm biến và lượt chim vào/ra qua vạch trong kỳ đã chọn.
        </p>
      ) : (
        <>
          <div className="correlation-list">
            {safeData.map((item) => (
              <article key={item.label}>
                <strong>{item.label}</strong>

                <div className="correlation-values">
                  <div>
                    <span>Độ ẩm TB</span>
                    <strong>{item.humidity}%</strong>
                  </div>

                  <div>
                    <span>Tỷ lệ vào/ra</span>
                    <strong>{item.returnRate}%</strong>
                  </div>
                </div>

                <div className="correlation-track">
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, item.returnRate || 0))}%`,
                    }}
                  />
                </div>
              </article>
            ))}
          </div>

          <p className="analytics-data-note">
            Tổng hợp trực tiếp từ các khung giờ có cả dữ liệu IoT Telemetry và AI Line-crossing.
          </p>
        </>
      )}
    </section>
  )
}

export default CorrelationPanel
