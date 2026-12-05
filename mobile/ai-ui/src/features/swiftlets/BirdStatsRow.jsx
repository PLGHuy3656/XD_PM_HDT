import { ArrowDownRight, ArrowUpRight, RefreshCw } from 'lucide-react'

function BirdStatsRow({ aiView, hasCamera }) {
  const counts = aiView.counts
  const unavailableLabel = !hasCamera ? 'Chưa có camera' : 'Chưa có dữ liệu'

  const entries = counts ? counts.entryCount : '—'
  const exits = counts ? counts.exitCount : '—'
  const returnRate =
    counts && counts.exitCount > 0
      ? Math.round((counts.entryCount / counts.exitCount) * 100)
      : '—'

  return (
    <section className="kpi-row" aria-label="Thống kê chim yến phiên AI hiện tại">
      <article className="kpi-card">
        <div className="kpi-top">
          <span className="kpi-icon">
            <ArrowDownRight size={14} />
          </span>
          <span className="kpi-label">Vào tổ</span>
        </div>
        <strong className={`kpi-value ${counts ? '' : 'muted'}`}>{entries}</strong>
        <span className="kpi-unit">{counts ? 'lượt' : unavailableLabel}</span>
      </article>

      <article className="kpi-card">
        <div className="kpi-top">
          <span className="kpi-icon">
            <ArrowUpRight size={14} />
          </span>
          <span className="kpi-label">Xuất đàn</span>
        </div>
        <strong className={`kpi-value ${counts ? '' : 'muted'}`}>{exits}</strong>
        <span className="kpi-unit">{counts ? 'lượt' : unavailableLabel}</span>
      </article>

      <article className="kpi-card highlight">
        <div className="kpi-top">
          <span className="kpi-icon">
            <RefreshCw size={13} />
          </span>
          <span className="kpi-label">Về tổ</span>
        </div>
        <strong className={`kpi-value ${returnRate !== '—' ? '' : 'muted'}`}>
          {returnRate}
        </strong>
        <span className="kpi-unit">{returnRate !== '—' ? '%' : unavailableLabel}</span>
      </article>
    </section>
  )
}

export default BirdStatsRow
