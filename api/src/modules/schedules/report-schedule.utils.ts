import {
  appTimeZone,
  dateInZone,
  parseDateOnly,
  rangeEnd,
  rangeStart,
  timeInZone,
} from '../../common/dates/day-range'
import type { Period } from '../../common/database/schema'

/**
 * Fields the occurrence calculation needs. Both the request DTO and a stored
 * schedule row satisfy it, so the same code validates and executes.
 */
export interface ScheduleTiming {
  frequency: string
  timeOfDay?: string | null
}

/** The longest gap between two occurrences is a weekend, so two weeks are enough. */
const LOOKAHEAD_DAYS = 14

export interface ScheduleWindow {
  /** API boundary value: `YYYY-MM-DDTHH:mm` in `APP_TIME_ZONE`. */
  startDate: string
  endDate: string
}

/** ISO weekday of a calendar day: 1 = Monday … 7 = Sunday. */
function isoWeekday(dateOnly: Date): number {
  return ((dateOnly.getUTCDay() + 6) % 7) + 1
}

/**
 * First occurrence strictly after `after`, in the wall clock of `APP_TIME_ZONE`.
 *
 * A `daily` schedule runs every day; `weekdays` skips Saturday and Sunday. The
 * calendar day is already the `APP_TIME_ZONE` one, so the ISO weekday is read
 * from its UTC parts and does not depend on the server zone. Returns `null` when
 * nothing fits the lookahead, which only happens for an invalid time of day.
 */
export function nextOccurrence(schedule: ScheduleTiming, after: Date): Date | null {
  const clock = schedule.timeOfDay?.slice(0, 5)
  const firstDay = parseDateOnly(dateInZone(after))
  if (!clock || Number.isNaN(firstDay.valueOf())) return null
  for (let offset = 0; offset < LOOKAHEAD_DAYS; offset += 1) {
    const day = new Date(
      Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), firstDay.getUTCDate() + offset),
    )
    if (schedule.frequency === 'weekdays' && isoWeekday(day) > 5) continue
    const instant = rangeStart(day, clock)
    if (instant > after) return instant
  }
  return null
}

/** API boundary value of an instant: `YYYY-MM-DDTHH:mm` in `APP_TIME_ZONE`. */
export function boundary(instant: Date): string {
  return `${dateInZone(instant)}T${timeInZone(instant)}`
}

/**
 * Report window that starts at the scheduled occurrence and runs `windowHours`
 * forward, clipped to the period end: a run at 01:15 with a 24 h window creates
 * the report for 01:15 today — 01:15 tomorrow, and the report fills with results
 * as they arrive. The next occurrence ends the current window. `null` when the
 * occurrence is already outside the period (e.g. the period was moved).
 */
export function windowFor(
  period: Pick<Period, 'startedAt' | 'startedAtTime' | 'endedAt' | 'endedAtTime'>,
  runAt: Date,
  windowHours: number,
): ScheduleWindow | null {
  const periodStart = rangeStart(period.startedAt, period.startedAtTime)
  const periodEnd = rangeEnd(period.endedAt, period.endedAtTime)
  const start = new Date(Math.max(runAt.getTime(), periodStart.getTime()))
  const end = new Date(Math.min(runAt.getTime() + windowHours * 3_600_000, periodEnd.getTime()))
  if (end < start) return null
  return { startDate: boundary(start), endDate: boundary(end) }
}

/**
 * Report name from the schedule template: `{date}` is `DD.MM.YYYY`, `{time}` is
 * `HH:mm` and `{period}` is the period name. `attempt` adds a ` (2)`, ` (3)`…
 * suffix, which keeps names unique inside a period.
 */
export function renderReportName(
  template: string,
  periodName: string,
  runAt: Date,
  attempt = 0,
): string {
  const date = new Intl.DateTimeFormat('ru-RU', {
    timeZone: appTimeZone(),
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(runAt)
  const time = timeInZone(runAt)
  const rendered = template
    .replaceAll('{date}', date)
    .replaceAll('{time}', time)
    .replaceAll('{period}', periodName)
    .trim()
  const base = rendered || `Отчёт ${date} ${time}`
  const suffix = attempt > 0 ? ` (${attempt + 1})` : ''
  return `${base.slice(0, 200 - suffix.length)}${suffix}`.trim()
}
