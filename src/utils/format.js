import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import { APP_TIME_ZONE } from '../constants'

dayjs.extend(utc)
dayjs.extend(timezone)

/** Local time for absolute instants (run timestamps, `createdAt`, ...). */
export function formatDate(value, withTime = false) {
  return value ? dayjs(value).format(withTime ? 'DD MMM YYYY, HH:mm:ss' : 'DD MMM YYYY') : '—'
}

/**
 * Calendar dates (`Period.startedAt`, `Report.startDate`, ...) are stored as
 * date-only values and read as UTC midnight. Format their UTC date part instead
 * of converting the instant, otherwise a browser west of UTC shows the day
 * before.
 */
export function formatDateOnly(value) {
  return value ? dayjs.utc(value).format('DD MMM YYYY') : '—'
}

/** `YYYY-MM-DD` of a date-only value, safe to compare lexicographically. */
export function dateOnly(value) {
  return value ? dayjs.utc(value).format('YYYY-MM-DD') : ''
}

/** Today's calendar date in the application time zone. */
export function todayInZone(timeZone = APP_TIME_ZONE) {
  try {
    return dayjs().tz(timeZone).format('YYYY-MM-DD')
  } catch {
    return dayjs().format('YYYY-MM-DD')
  }
}

export function formatDuration(milliseconds) {
  if (milliseconds == null || !Number.isFinite(milliseconds)) return '—'
  const seconds = milliseconds / 1000
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = (seconds % 60).toFixed(2)
    return `${minutes}m ${remainingSeconds}s`
  }
  return `${seconds.toFixed(2)}s`
}

const BYTE_UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ']

/** Human-readable byte size; `null` and non-finite values render as an em dash. */
export function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} Б`
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${BYTE_UNITS[unit]}`
}

/** Grouped integer for counters (`12 345`). */
export function formatCount(value) {
  return Number(value ?? 0).toLocaleString('ru-RU')
}
