function ZoneDensityPanel({ zones = [] }) {
  return (
    <section className="analytics-card zone-density-card">
      <header className="analytics-card-heading compact">
        <div>
          <span className="analytics-card-eyebrow">
            AI PASSAGE SHARE BY ZONE
          </span>

          <h2>Tỷ trọng hoạt động theo khu vực</h2>

          <p>
            Phân bổ tỷ lệ lượt chim vào/ra qua vạch (Line-crossing) giữa các khu vực.
          </p>
        </div>
      </header>

      {zones.length === 0 ? (
        <p className="analytics-data-note">
          Chưa ghi nhận lượt chim vào/ra qua vạch (Line-crossing) tại các khu vực trong kỳ đã chọn.
        </p>
      ) : (
        <>
          <div className="zone-density-list">
            {zones.map((zone) => (
              <article key={zone.id}>
                <div className="zone-density-heading">
                  <div>
                    <strong>{zone.name}</strong>
                    <span>{zone.description}</span>
                  </div>

                  <strong>{zone.value}%</strong>
                </div>

                <div className="zone-density-track">
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, zone.value || 0))}%`,
                    }}
                  />
                </div>
              </article>
            ))}
          </div>

          <p className="analytics-data-note">
            Tính từ tổng lượt chim qua vạch (Entry + Exit) của camera AI gắn tại từng khu vực.
          </p>
        </>
      )}
    </section>
  )
}

export default ZoneDensityPanel