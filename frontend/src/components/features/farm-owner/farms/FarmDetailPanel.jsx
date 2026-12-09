function FarmDetailPanel({ farm, zoneTelemetryById = {}, farmDevices = [] }) {
  if (!farm) {
    return (
      <section className="farm-detail farm-detail--empty">
        <div>
          <span className="farm-detail__empty-icon">⌂</span>
          <h3>Chọn một nhà yến</h3>
          <p>Chọn nhà yến bên trái để xem thông tin chi tiết.</p>
        </div>
      </section>
    )
  }

  const technician = farm.assignedTechnician
  const approvalStatus = farm.approvalStatus || 'APPROVED'
  const approvalText =
    approvalStatus === 'PENDING'
      ? 'Chờ Admin phê duyệt'
      : approvalStatus === 'REJECTED'
      ? 'Bị từ chối'
      : 'Đã phê duyệt'

  return (
    <section className="farm-detail">
      <div className="farm-detail__header">
        <div>
          <span className="farm-detail__eyebrow">CHI TIẾT NHÀ YẾN</span>
          <h2>{farm.name}</h2>
          <p>
            {farm.code} · {farm.address}
          </p>
        </div>

        <span
          className="farm-detail__active"
          style={
            approvalStatus === 'PENDING'
              ? { background: '#fef3c7', color: '#92400e' }
              : approvalStatus === 'REJECTED'
              ? { background: '#fef2f2', color: '#991b1b' }
              : undefined
          }
        >
          <i />
          {approvalText}
        </span>
      </div>

      {approvalStatus === 'PENDING' && (
        <div style={{ marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '8px', background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' }}>
          Nhà yến đang chờ Admin phê duyệt. Các thao tác tạo khu vực, đăng ký thiết bị và điều khiển thiết bị sẽ khả dụng sau khi được duyệt.
        </div>
      )}
      {approvalStatus === 'REJECTED' && (
        <div style={{ marginBottom: '1rem', padding: '0.75rem 1rem', borderRadius: '8px', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca' }}>
          Nhà yến đã bị từ chối{farm.rejectionReason ? `: ${farm.rejectionReason}` : '.'}
        </div>
      )}

      <div className="farm-detail__summary">
        <article>
          <span>Khu vực</span>
          <strong>{farm.zoneCount ?? farm.zones.length}</strong>
          <small>Đang được giám sát</small>
        </article>

        <article>
          <span>Thiết bị</span>
          <strong>
            {farm.onlineDevices ?? 0}/{farm.totalDevices ?? 0}
          </strong>
          <small>Thiết bị trực tuyến</small>
        </article>

        <article>
          <span>Nhiệt độ TB</span>
          <strong>{farm.temperature != null ? `${farm.temperature}°C` : '--'}</strong>
          <small>{farm.temperature != null ? 'Trong ngưỡng vận hành' : 'Chưa có dữ liệu'}</small>
        </article>

        <article>
          <span>Độ ẩm TB</span>
          <strong>{farm.humidity != null ? `${farm.humidity}%` : '--'}</strong>
          <small>{farm.humidity != null ? 'Mức hiện tại' : 'Chưa có dữ liệu'}</small>
        </article>
      </div>

      <div className="farm-technician">
        <div className="farm-technician__heading">
          <div>
            <span className="farm-technician__eyebrow">
              HỖ TRỢ KỸ THUẬT
            </span>
            <h3>Kỹ thuật viên phụ trách</h3>
            <p>
              Thông tin kỹ thuật viên đang được phân công hỗ trợ nhà yến này.
            </p>
          </div>

          {technician && (
            <span className="farm-technician__status">
              <i />
              {technician.status}
            </span>
          )}
        </div>

        {technician ? (
          <div className="farm-technician__profile">
            <div className="farm-technician__identity">
              <div className="farm-technician__avatar">
                {technician.name
                  .split(' ')
                  .slice(-2)
                  .map((word) => word[0])
                  .join('')}
              </div>

              <div>
                <strong>{technician.name}</strong>
                <span>{technician.role}</span>
              </div>
            </div>

            <div className="farm-technician__contact">
              <span>Số điện thoại</span>
              <strong>{technician.phone}</strong>
            </div>

            <div className="farm-technician__contact">
              <span>Email</span>
              <strong>{technician.email}</strong>
            </div>
          </div>
        ) : (
          <div className="farm-technician__empty">
            Nhà yến hiện chưa được phân công kỹ thuật viên phụ trách.
          </div>
        )}
      </div>

      <div className="farm-detail__section-heading">
        <div>
          <h3>Khu vực giám sát</h3>
          <p>Tình trạng môi trường và thiết bị theo từng khu vực.</p>
        </div>

        <span>{farm.zones.length} khu vực</span>
      </div>

      <div className="farm-zone-list">
        {farm.zones.map((zone) => {
          const zId = String(zone.id)
          const zEntry = zoneTelemetryById?.[zId] || null
          const zTel = zEntry?.telemetry || null
          const zoneDeviceCount =
            farmDevices.length > 0
              ? farmDevices.filter((d) => String(d.zoneId) === zId).length
              : zone.devices
          const tempDisplay =
            zTel?.temperature != null
              ? `${zTel.temperature.toFixed(1)}°C`
              : zone.temperature != null
                ? `${zone.temperature}°C`
                : '--°C'
          const humDisplay =
            zTel?.humidity != null
              ? `${Math.round(zTel.humidity)}%`
              : zone.humidity != null
                ? `${zone.humidity}%`
                : '--%'
          const subtitle = zEntry?.nodeId
            ? `${zEntry.nodeId} · ${zEntry.sourceLabel}`
            : zone.floor || 'Chưa gán cảm biến'
          const statusLabel = zEntry
            ? zEntry.isLive
              ? 'Trực tiếp'
              : zEntry.isStale
                ? 'Dữ liệu cũ'
                : 'Chưa có dữ liệu'
            : zone.status || 'Chưa có dữ liệu'
          const isGood = statusLabel === 'Trực tiếp' || statusLabel === 'Ổn định'

          return (
            <article
              className="farm-zone"
              key={zone.id}
            >
              <div className="farm-zone__identity">
                <span className="farm-zone__icon">Z</span>

                <div>
                  <h4>{zone.name}</h4>
                  <p>{subtitle}</p>
                </div>
              </div>

              <div className="farm-zone__metric">
                <span>Nhiệt độ</span>
                <strong>{tempDisplay}</strong>
              </div>

              <div className="farm-zone__metric">
                <span>Độ ẩm</span>
                <strong>{humDisplay}</strong>
              </div>

              <div className="farm-zone__metric">
                <span>Thiết bị</span>
                <strong>{zoneDeviceCount != null ? zoneDeviceCount : '--'}</strong>
              </div>

              <span
                className={`farm-zone__status ${
                  isGood
                    ? 'farm-zone__status--good'
                    : 'farm-zone__status--warning'
                }`}
              >
                {statusLabel}
              </span>
            </article>
          )
        })}
      </div>
    </section>
  )
}

export default FarmDetailPanel