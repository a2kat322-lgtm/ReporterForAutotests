export const CELL_META = {
  p: { label: 'Passed', symbol: '✓', className: 'passed' },
  f: { label: 'Failed', symbol: '✕', className: 'failed' },
  b: { label: 'Broken', symbol: '!', className: 'broken' },
  s: { label: 'Skipped', symbol: '–', className: 'skipped' },
  n: { label: 'No run', symbol: '·', className: 'no-run' },
}

// Text usages (table cells, metric values) use the readable per-theme status
// colours; chart series use the original vivid hues (see STATUS_FILLS below).
export const STATUS_COLORS = {
  passed: 'var(--success)',
  failed: 'var(--failed)',
  broken: 'var(--broken)',
  skipped: 'var(--skipped)',
  no_run: 'var(--text-dim)',
}

export const STATUS_FILLS = {
  passed: 'var(--chart-passed)',
  failed: 'var(--chart-failed)',
  broken: 'var(--chart-broken)',
  skipped: 'var(--chart-skipped)',
  no_run: 'var(--chart-no-run)',
}

export const CHART_STATUSES = [
  { key: 'passed', label: 'Passed', color: STATUS_FILLS.passed },
  { key: 'failed', label: 'Failed', color: STATUS_FILLS.failed },
  { key: 'broken', label: 'Broken', color: STATUS_FILLS.broken },
  { key: 'skipped', label: 'Skipped', color: STATUS_FILLS.skipped },
  { key: 'no_run', label: 'No run', color: STATUS_FILLS.no_run },
]

export const LIFECYCLE_META = [
  { key: 'stableGreen', label: 'Стабильно зелёные', color: 'var(--chart-passed)' },
  { key: 'recovered', label: 'Исправлены', color: 'var(--chart-info)' },
  { key: 'regressed', label: 'Регрессы', color: 'var(--chart-failed)' },
  { key: 'stableRed', label: 'Стабильно красные', color: 'var(--chart-failed)' },
  { key: 'neverRun', label: 'Никогда не запускались', color: 'var(--chart-no-run)' },
  { key: 'other', label: 'Прочее', color: 'var(--chart-skipped)' },
]
