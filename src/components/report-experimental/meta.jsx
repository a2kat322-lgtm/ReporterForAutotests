/* eslint-disable react-refresh/only-export-components -- status metadata, icons and duration formatting are shared by the whole report view */
import { CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled, ExclamationCircleFilled, MinusCircleFilled } from '@ant-design/icons'

export const statusOrder = ['passed', 'failed', 'broken', 'skipped', 'no_run']

export const statusRank = Object.fromEntries(statusOrder.map((status, index) => [status, index]))

const statusMeta = {
  // color — заливка/точка/полоса (исходные яркие оттенки), text — читаемый текст на
  // подложке, contrast — текст на сплошной заливке.
  passed: { label: 'Passed', color: 'var(--chart-passed)', text: 'var(--success)', soft: 'var(--success-tint-strong)', contrast: 'var(--ink-on-bright)', Icon: CheckCircleFilled },
  failed: { label: 'Failed', color: 'var(--chart-failed)', text: 'var(--failed)', soft: 'var(--failed-tint-strong)', contrast: 'var(--ink-on-bright)', Icon: CloseCircleFilled },
  broken: { label: 'Broken', color: 'var(--chart-broken)', text: 'var(--broken)', soft: 'var(--broken-tint-strong)', contrast: 'var(--ink-on-bright)', Icon: ExclamationCircleFilled },
  skipped: { label: 'Skipped', color: 'var(--chart-skipped)', text: 'var(--skipped)', soft: 'var(--skipped-tint)', contrast: 'var(--ink-on-bright)', Icon: MinusCircleFilled },
  no_run: { label: 'No run', color: 'var(--chart-no-run)', text: 'var(--text-dim)', soft: 'var(--skipped-tint)', contrast: 'var(--on-grey-fill)', Icon: ClockCircleOutlined },
}

export function getStatusMeta(status) {
  return statusMeta[status] || statusMeta.skipped
}

export function StatusIcon({ status, size = 14 }) {
  const { Icon, text } = getStatusMeta(status)
  return <Icon aria-hidden style={{ color: text, fontSize: size }} />
}

export function StatusBadge({ status }) {
  const { Icon, text, soft, label } = getStatusMeta(status)
  return (
    <span className="allure-status-badge" style={{ '--allure-status': text, background: soft }}>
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
