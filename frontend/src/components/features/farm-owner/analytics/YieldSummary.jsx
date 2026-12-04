function YieldSummary({ data }) {
  if (!data) {
    return (
      <section className="analytics-performance yield-summary">
        <header>
          <div>
            <span className="analytics-card-eyebrow">
              YIELD PERFORMANCE
            </span>

            <h2>Tổng quan năng suất thu hoạch</h2>
          </div>

          <span className="analytics-performance-change">
            Chưa có dữ liệu thu hoạch
          </span>
        </header>

        <p className="analytics-data-note">
          Chưa có bản ghi thu hoạch tổ yến (<code>fact_harvest_yield</code>) cho nhà yến này trong kỳ đã chọn. Hệ thống giữ trạng thái trống trung thực, không hiển thị dữ liệu giả lập.
        </p>
      </section>
    )
  }

  const totalNests = Number(data.totalNests ?? 0)
  const harvestedNests = Number(data.harvestedNests ?? 0)
  const currentYield = Number(data.currentYield ?? 0)
  const hasChange = typeof data.yieldChange === 'number' && !Number.isNaN(data.yieldChange)
  const changeText = hasChange
    ? `${data.yieldChange >= 0 ? '+' : ''}${data.yieldChange}%`
    : '—'

  const cards = [
    {
      label: 'Tổng số tổ',
      value: totalNests.toLocaleString('vi-VN'),
      suffix: 'tổ',
      description: 'Ghi nhận tại nhà yến',
    },
    {
      label: 'Tổ đã thu hoạch',
      value: harvestedNests.toLocaleString('vi-VN'),
      suffix: 'tổ',
      description: 'Trong kỳ hiện tại',
    },
    {
      label: 'Sản lượng kỳ này',
      value: currentYield,
      suffix: 'kg',
      description: 'Tổng sản lượng ghi nhận',
      highlight: true,
    },
    {
      label: 'So với kỳ trước',
      value: changeText,
      suffix: '',
      description:
        data.previousYield != null
          ? `${data.previousYield} kg ở kỳ trước`
          : 'Chưa có dữ liệu kỳ trước',
    },
  ]

  return (
    <section className="analytics-performance yield-summary">
      <header>
        <div>
          <span className="analytics-card-eyebrow">
            YIELD PERFORMANCE
          </span>

          <h2>Tổng quan năng suất</h2>
        </div>

        <span className="analytics-performance-change">
          {hasChange ? `${changeText} so với kỳ trước` : 'Chưa có kỳ trước'}
        </span>
      </header>

      <div className="analytics-performance-grid">
        {cards.map((card) => (
          <article
            key={card.label}
            className={`analytics-performance-item ${
              card.highlight ? 'highlight' : ''
            }`}
          >
            <span>{card.label}</span>

            <strong>
              {card.value}
              {card.suffix ? <small> {card.suffix}</small> : null}
            </strong>

            <p>{card.description}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

export default YieldSummary
