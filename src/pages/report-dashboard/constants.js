export const statuses = [
  { key: 'passed', label: 'Passed', color: 'var(--chart-passed)' },
  { key: 'failed', label: 'Failed', color: 'var(--chart-failed)' },
  { key: 'broken', label: 'Broken', color: 'var(--chart-broken)' },
  { key: 'skipped', label: 'Skipped', color: 'var(--chart-skipped)' },
  { key: 'no_run', label: 'No run', color: 'var(--result-no-run)' },
]

export const STATUS_META = {
  passed: { label: 'Passed', tag: 'green', symbol: '✓' },
  failed: { label: 'Failed', tag: 'red', symbol: '✕' },
  broken: { label: 'Broken', tag: 'orange', symbol: '!' },
  skipped: { label: 'Skipped', tag: 'default', symbol: '–' },
  no_run: { label: 'No run', tag: 'default', symbol: '·' },
}

export const FAILURE_STATUSES = new Set(['failed', 'broken'])

export const DURATION_BUCKETS = [
  { label: '<1с', max: 1000 },
  { label: '1–5с', max: 5000 },
  { label: '5–15с', max: 15000 },
  { label: '15–60с', max: 60000 },
  { label: '>60с', max: Number.POSITIVE_INFINITY },
]

// Table cells and metric values (text) take the readable per-theme colours.
export const STATUS_COLORS = {
  Passed: 'var(--success)',
  Failed: 'var(--failed)',
  Broken: 'var(--broken)',
  Skipped: 'var(--skipped)',
  'No run': 'var(--text-dim)',
}

// Chart series keep the original vivid hues.
export const STATUS_SERIES = statuses.map(({ key, label, color }) => ({ key: label, label, color }))
