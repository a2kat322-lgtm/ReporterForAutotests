export const WIDTH = 720
export const PALETTE = ['var(--primary-500)', 'var(--chart-passed)', 'var(--chart-failed)', 'var(--chart-broken)', 'var(--chart-info)', 'var(--chart-skipped)', 'var(--primary-400)']

export function truncate(value, limit = 16) {
  const text = String(value ?? '')
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export function seriesFrom(rows, seriesKey, provided) {
  if (provided?.length) return provided
  const keys = [...new Set(rows.map((row) => row[seriesKey]))]
  return keys.map((key, index) => ({ key, label: key, color: PALETTE[index % PALETTE.length] }))
}

export function groupRows(rows, labelKey, seriesKey, valueKey) {
  const groups = new Map()
  for (const row of rows) {
    const label = row[labelKey]
    const group = groups.get(label) || { label, values: new Map(), total: 0 }
    const value = Number(row[valueKey]) || 0
    group.values.set(row[seriesKey], value)
    group.total += value
    groups.set(label, group)
  }
  return [...groups.values()]
}

export function axisTicks(max, count = 4) {
  const step = max > 0 ? max / count : 1
  return Array.from({ length: count + 1 }, (_, index) => step * index)
}

export function quantile(sorted, rank) {
  if (!sorted.length) return 0
  const position = (sorted.length - 1) * rank
  const base = Math.floor(position)
  const rest = position - base
  return sorted[base] + (sorted[base + 1] !== undefined ? (sorted[base + 1] - sorted[base]) * rest : 0)
}

/** Axis and tooltip labels for durations given in seconds; hours from a full hour on. */
export function formatSeconds(value) {
  if (!Number.isFinite(value)) return '—'
  const seconds = Math.round(value * 10) / 10
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(1)}s`
  return `${seconds.toFixed(2)}s`
}
