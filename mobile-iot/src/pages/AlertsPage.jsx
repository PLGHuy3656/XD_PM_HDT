import React, { useState } from 'react'
import { Check, CheckCircle2 } from 'lucide-react'

export default function AlertsPage({ alerts, onAcknowledge, onResolve }) {
  const [filter, setFilter] = useState('ALL')

  const filtered = alerts.filter((a) => {
    const st = String(a.status || 'OPEN').toUpperCase()
    if (filter === 'OPEN') return st !== 'RESOLVED'
    if (filter === 'RESOLVED') return st === 'RESOLVED'
    return true
  })

  return (
    <>
      <div className="segmented">
        {[
          { key: 'ALL', label: `Tất cả (${alerts.length})` },
          {
            key: 'OPEN',
            label: `Đang mở (${alerts.filter((a) => String(a.status || 'OPEN').toUpperCase() !== 'RESOLVED').length})`,
          },
          {
            key: 'RESOLVED',
            label: `Đã xử lý (${alerts.filter((a) => String(a.status || '').toUpperCase() === 'RESOLVED').length})`,
          },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={filter === tab.key ? 'active' : ''}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--color-text-muted)' }}>
          <CheckCircle2 size={32} color="#359467" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, color: 'var(--color-navy-950)' }}>Không có cảnh báo nào</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>Các chỉ số môi trường đang nằm trong vùng an toàn.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((a) => {
            const sev = String(a.severity || 'WARNING').toUpperCase()
            const st = String(a.status || 'OPEN').toUpperCase()
            const cls = st === 'RESOLVED' ? 'resolved' : sev === 'CRITICAL' ? 'critical' : sev === 'INFO' ? 'info' : ''

            return (
              <div key={a.id} className={`alert-item ${cls}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className={`pill ${sev === 'CRITICAL' ? 'danger' : sev === 'INFO' ? 'info' : 'warning'}`}>
                    {sev === 'CRITICAL' ? 'Nghiêm trọng' : sev === 'INFO' ? 'Thông tin' : 'Cảnh báo'}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                    {a.created_at ? new Date(a.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>

                <div className="alert-title">{a.title || a.rule_name || 'Cảnh báo môi trường'}</div>
                <div className="alert-desc">{a.message || a.description}</div>

                <div className="alert-footer">
                  <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                    Node: {a.device_id || 'SWC-DEMO-NODE-001'}
                  </span>

                  {st !== 'RESOLVED' ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {st === 'OPEN' && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => onAcknowledge(a.id)}>
                          Đã xem
                        </button>
                      )}
                      <button type="button" className="btn btn-gold btn-sm" onClick={() => onResolve(a.id)}>
                        <Check size={13} /> Xử lý xong
                      </button>
                    </div>
                  ) : (
                    <span className="pill success">Đã xử lý</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
