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

/** `HH:mm` of a period/report window boundary; empty when the boundary is a whole day. */
export function timeOfDay(value) {
  return value ? String(value).slice(0, 5) : ''
}

/**
 * Window boundary (`Period.startedAt`, `Report.startDate`, ...): the calendar
 * day plus its optional time of day.
 */
export function formatBoundary(value, time) {
  const clock = timeOfDay(time)
  return clock ? `${formatDateOnly(value)}, ${clock}` : formatDateOnly(value)
}

/**
 * Range-picker value of a window boundary. The picker edits the wall clock of
 * `APP_TIME_ZONE` directly, so no zone conversion is applied; a whole-day end
 * is shown as 23:59 — the picker's default end of day.
 */
export function boundaryMoment(value, time, endOfDay = false) {
  const date = dateOnly(value)
  if (!date) return null
  return dayjs(`${date}T${timeOfDay(time) || (endOfDay ? '23:59' : '00:00')}`)
}

/**
 * API value of a picked boundary: `YYYY-MM-DD` while the time is the whole-day
 * default (00:00 for a start, 23:59 for an end), otherwise `YYYY-MM-DDTHH:mm`.
 */
export function boundaryValue(moment, defaultValue) {
  const time = moment.format('HH:mm')
  return time === defaultValue ? moment.format('YYYY-MM-DD') : moment.format('YYYY-MM-DDTHH:mm')
}

/**
 * API value of a stored window boundary: `YYYY-MM-DD` while the boundary is a
 * whole day, otherwise `YYYY-MM-DDTHH:mm`. Used to hand a period window to the
 * harvest endpoint without converting the wall clock.
 */
export function boundaryApiValue(value, time) {
  const date = dateOnly(value)
  if (!date) return ''
  const clock = timeOfDay(time)
  return clock ? `${date}T${clock}` : date
}

/** An absolute instant as the wall clock of the application time zone. */
export function formatZonedDateTime(value) {
  return value ? dayjs(value).tz(APP_TIME_ZONE).format('DD.MM.YYYY, HH:mm') : '—'
}

/** Today's calendar date in the application time zone. */
export function todayInZone(timeZone = APP_TIME_ZONE) {
  try {
    return dayjs().tz(timeZone).format('YYYY-MM-DD')
  } catch {
    return dayjs().format('YYYY-MM-DD')
  }
}

/**
 * Human-readable duration: seconds below a minute, minutes below an hour, and
 * hours + minutes from a full hour on (`1h 30m` instead of `90m`).
 */
export function formatDuration(milliseconds) {
  if (milliseconds == null || !Number.isFinite(milliseconds)) return '—'
  const seconds = Math.round(milliseconds / 10) / 100
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return `${hours}h ${minutes}m`
  }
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

/**
 * Share of `part` of `total` in percent, cut to hundredths. Truncation is
 * deliberate: rounding a run with 5 failures out of 1760 would print a
 * misleading `100%`, while `99.71%` keeps the failures visible. `null` when
 * the total is zero, so callers can tell «нет данных» from a real 0%.
 */
export function percentOf(part, total) {
  if (part == null || !Number(total)) return null
  const percent = (Number(part) / Number(total)) * 100
  if (!Number.isFinite(percent)) return null
  // The epsilon only absorbs binary noise of a clean value (99.72 stored as
  // 99.71999999999999): it never lifts a real fraction up a hundredth.
  return Math.floor(percent * 100 + 1e-9) / 100
}

/** `percentOf` as a label: `99.71%`, `100%`, `0%`; em dash without a total. */
export function formatPercent(part, total) {
  const value = percentOf(part, total)
  return value == null ? '—' : `${value}%`
}
