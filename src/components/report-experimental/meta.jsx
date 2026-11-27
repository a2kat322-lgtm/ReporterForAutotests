/* eslint-disable react-refresh/only-export-components -- status metadata, icons and duration formatting are shared by the whole report view */
import { CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled, ExclamationCircleFilled, MinusCircleFilled } from '@ant-design/icons'

export const statusOrder = ['passed', 'failed', 'broken', 'skipped', 'no_run']

export const statusRank = Object.fromEntries(statusOrder.map((status, index) => [status, index]))

const statusMeta = {
  passed: { label: 'Passed', color: '#4ade80', soft: 'rgba(74, 222, 128, .16)', contrast: '#0f1015', Icon: CheckCircleFilled },
  failed: { label: 'Failed', color: '#fb7185', soft: 'rgba(251, 113, 133, .16)', contrast: '#0f1015', Icon: CloseCircleFilled },
  broken: { label: 'Broken', color: '#fbbf24', soft: 'rgba(251, 191, 36, .16)', contrast: '#0f1015', Icon: ExclamationCircleFilled },
  skipped: { label: 'Skipped', color: '#818596', soft: 'rgba(129, 133, 150, .2)', contrast: '#ffffff', Icon: MinusCircleFilled },
  no_run: { label: 'No run', color: '#8b5cf6', soft: 'rgba(139, 92, 246, .18)', contrast: '#ffffff', Icon: ClockCircleOutlined },
}

export function getStatusMeta(status) {
  return statusMeta[status] || statusMeta.skipped
}

export function StatusIcon({ status, size = 14 }) {
  const { Icon, color } = getStatusMeta(status)
  return <Icon aria-hidden style={{ color, fontSize: size }} />
}

export function StatusBadge({ status }) {
  const { Icon, color, soft, label } = getStatusMeta(status)
  return (
    <span className="allure-status-badge" style={{ '--allure-status': color, background: soft }}>
      <Icon aria-hidden />
      {label}
    </span>
  )
}

/**
 * Allure-style durations: milliseconds under a second, `2s 248ms` above it,
 * and hours + minutes from a full hour on (`1h 30m` instead of `5400s`).
 */
export function formatTestDuration(milliseconds) {
  if (milliseconds == null || !Number.isFinite(milliseconds)) return '—'
  if (milliseconds < 1000) return `${Math.round(milliseconds)}ms`
  const seconds = Math.floor(milliseconds / 1000)
  if (seconds >= 3600) {
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
  }
  const rest = Math.round(milliseconds % 1000)
  return rest ? `${seconds}s ${rest}ms` : `${seconds}s`
}
