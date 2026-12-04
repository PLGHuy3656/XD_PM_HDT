import { AlertCircle, Clock, ShieldAlert } from 'lucide-react'
import {
  AI_CLASS_LABEL,
  formatRelativeTime,
} from '../../hooks/useCameraAiRuntime.js'

const STATE_TEXT = {
  IDLE: 'Chọn nhà yến để xem sự kiện AI.',
  LOADING: 'Đang tải sự kiện AI…',
  EMPTY: 'Chưa ghi nhận sự kiện AI nào cho nhà yến này.',
  FORBIDDEN: 'Không có quyền xem sự kiện AI của nhà yến này.',
  UNAVAILABLE: 'AI Service không khả dụng — chưa đọc được sự kiện AI.',
  ERROR: 'Không tải được sự kiện AI.',
}

function AiEventsList({ events = [], state = 'IDLE', cameraNames = {}, zoneNames = {} }) {
  const isErrorState = ['FORBIDDEN', 'UNAVAILABLE', 'ERROR'].includes(state)

  return (
    <section className="card events-card">
      <div className="card-heading">
        <div>
          <h2>Sự kiện AI gần đây</h2>
          <p>Sự kiện thiên địch do AI camera ghi nhận theo nhà yến.</p>
        </div>
      </div>

      {events.length === 0 ? (
        <div className={`state-box ${isErrorState ? 'error' : ''}`}>
          <AlertCircle size={16} />
          <span>{STATE_TEXT[state] || STATE_TEXT.EMPTY}</span>
        </div>
      ) : (
        <div className="events-list">
          {events.map((ev) => {
            const cls = String(ev.class || ev.cls || '').toLowerCase()
            const title = `Phát hiện ${AI_CLASS_LABEL[cls] || cls || 'thiên địch'}`
            const cam = cameraNames[ev.cameraId] || ev.cameraId
            const zone = ev.zoneId ? zoneNames[ev.zoneId] || ev.zoneId : null
            const location = zone ? `${cam} · ${zone}` : cam
            const conf =
              typeof ev.confidence === 'number' ? `${Math.round(ev.confidence * 100)}%` : '--'

            return (
              <article key={ev.eventId} className="event-card">
                <div className="event-icon-box">
                  <ShieldAlert size={17} />
                </div>
                <div className="event-body">
                  <div className="event-top">
                    <strong>{title}</strong>
                    <span className="event-conf">{conf}</span>
                  </div>
                  <p className="event-loc">{location}</p>
                  <div className="event-meta">
                    <span className="event-time">
                      <Clock size={12} />
                      {formatRelativeTime(ev.detectedAt)}
                    </span>
                    <span className="event-tag">{ev.sourceMode || 'PREDATOR'}</span>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default AiEventsList
