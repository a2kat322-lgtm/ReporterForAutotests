const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/
const TIME_OF_DAY = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/
const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i
const DEFAULT_TIME_ZONE = 'Europe/Moscow'

/** Parses an API date-only value (`YYYY-MM-DD`) as UTC midnight. */
export function parseDateOnly(value: string): Date {
  if (!DATE_ONLY.test(value)) return new Date(Number.NaN)
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
    ? date
    : new Date(Number.NaN)
}

/**
 * Parses a run timestamp. A value without an explicit offset is treated as UTC:
 * letting `new Date()` interpret it as server-local would store the same payload
 * differently on a UTC production host and a developer machine in, say,
 * Europe/Moscow.
 */
export function parseDateTime(value: string): Date | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  // RFC 2822 and other non-ISO strings already carry their own zone information.
  if (!ISO_DATE_PREFIX.test(trimmed)) {
    const date = new Date(trimmed)
    return Number.isNaN(date.valueOf()) ? null : date
  }
  const normalized = trimmed.replace(' ', 'T')
  const withOffset = HAS_OFFSET.test(normalized)
    ? normalized
    : DATE_ONLY.test(normalized)
      ? `${normalized}T00:00:00.000Z`
      : `${normalized}Z`
  const date = new Date(withOffset)
  return Number.isNaN(date.valueOf()) ? null : date
}

/** Whether `value` is an IANA zone known to the current runtime. */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0)
    return true
  } catch {
    return false
  }
}

/** Falls back to the product default for blank or unknown zones. */
export function resolveTimeZone(value?: string | null): string {
  const zone = value?.trim()
  return zone && isValidTimeZone(zone) ? zone : DEFAULT_TIME_ZONE
}

/**
 * Calendar dates in this application (`Period.startedAt/endedAt`,
 * `Report.startDate/endDate`, harvest ranges) are date-only values without a
 * time zone. A window boundary may additionally carry a time of day, kept in the
 * sibling `*Time` column and read as a wall clock in `APP_TIME_ZONE`; a missing
 * time means the whole day. Runs themselves stay absolute instants in
 * `TIMESTAMPTZ`.
 *
 * The default matches the JUnit/TestNG client (`reporter.timezone`) and the
 * product's primary audience. Set `APP_TIME_ZONE` (and `VITE_APP_TIME_ZONE`
 * for the label in the UI) when the whole team works in another zone.
 *
 * The value is read lazily: `day-range` is imported before `ConfigModule`
 * loads `api/.env`, so a constant captured at module load could miss it.
 */
let cachedRawTimeZone: string | undefined
let cachedTimeZone = DEFAULT_TIME_ZONE

export function appTimeZone(): string {
  const raw = process.env.APP_TIME_ZONE
  if (raw !== cachedRawTimeZone) {
    cachedRawTimeZone = raw
    cachedTimeZone = resolveTimeZone(raw)
  }
  return cachedTimeZone
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatterCache.set(timeZone, formatter)
  }
  return formatter
}

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function partsInZone(instant: Date, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(instant)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  }
}

/** `YYYY-MM-DD` of the calendar day containing `instant` in `timeZone`. */
export function dateInZone(instant: Date, timeZone = appTimeZone()): string {
  const { year, month, day } = partsInZone(instant, timeZone)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** `HH:mm` of the wall clock of `instant` in `timeZone`. */
export function timeInZone(instant: Date, timeZone = appTimeZone()): string {
  const { hour, minute } = partsInZone(instant, timeZone)
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/** Offset of `timeZone` at `instant`, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const { year, month, day, hour, minute, second } = partsInZone(instant, timeZone)
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second)
  // `Date` milliseconds are not in the formatted parts; compare whole seconds.
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/** Instant of a wall clock in `timeZone`; the offset is settled by a short fixed point. */
function wallClockInZone(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const target = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute)
  let instant = wallUtc

  // Two or three passes settle the offset even when it changes near midnight.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const next = wallUtc - zoneOffsetMs(new Date(instant), timeZone)
    if (next === instant) break
    instant = next
  }
  if (dateInZone(new Date(instant), timeZone) === target) return new Date(instant)

  // A DST gap can remove the requested wall-clock time (e.g. a 00:00 → 01:00
  // transition). Applying the previous day's offset maps it to the first
  // existing instant after the gap, so the day start stays the day start.
  return new Date(wallUtc - zoneOffsetMs(new Date(wallUtc - 86_400_000), timeZone))
}

/**
 * The repository stores `DATE` columns; `pg` parses them as UTC midnight (see
 * `DatabaseService`). Their UTC year/month/day are the calendar date,
 * independent of the zone the calendar day is interpreted in.
 */
function dateOnlyParts(dateOnly: Date): { year: number; month: number; day: number } {
  return { year: dateOnly.getUTCFullYear(), month: dateOnly.getUTCMonth() + 1, day: dateOnly.getUTCDate() }
}

/** First instant of the calendar day `dateOnly` in `APP_TIME_ZONE`. */
export function dayStart(dateOnly: Date): Date {
  const { year, month, day } = dateOnlyParts(dateOnly)
  return wallClockInZone(year, month, day, 0, 0, appTimeZone())
}

/** Last millisecond of the calendar day `dateOnly` in `APP_TIME_ZONE`. */
export function dayEnd(dateOnly: Date): Date {
  const { year, month, day } = dateOnlyParts(dateOnly)
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1))
  const nextStart = wallClockInZone(
    nextDay.getUTCFullYear(),
    nextDay.getUTCMonth() + 1,
    nextDay.getUTCDate(),
    0,
    0,
    appTimeZone(),
  )
  return new Date(nextStart.valueOf() - 1)
}

/**
 * One end of a period/report window as the API accepts and the table stores it:
 * a calendar day plus an optional time of day (`HH:mm`, `APP_TIME_ZONE`).
 */
export interface RangeBoundary {
  /** Calendar day, UTC midnight — the same shape `DATE` columns are read in. */
  date: Date
  /** Wall-clock time in `APP_TIME_ZONE`; `null` = the whole day. */
  time: string | null
}

/** `HH:mm` of a stored `TIME` value; `null` for a whole-day boundary. */
export function timeOfDay(value?: string | null): string | null {
  const match = value ? TIME_OF_DAY.exec(value.trim()) : null
  if (!match) return null
  return Number(match[1]) > 23 || Number(match[2]) > 59 ? null : `${match[1]}:${match[2]}`
}

/**
 * Parses an API window boundary: `YYYY-MM-DD` (whole day) or
 * `YYYY-MM-DDTHH:mm` (wall clock in `APP_TIME_ZONE`). Returns `null` when the
 * value is not one of those forms, so services can answer `400`.
 */
export function parseRangeBoundary(value: string): RangeBoundary | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const dateOnly = parseDateOnly(trimmed)
  if (!Number.isNaN(dateOnly.valueOf())) return { date: dateOnly, time: null }
  const match = DATE_TIME.exec(trimmed)
  if (!match) return null
  const date = parseDateOnly(match[1])
  const time = timeOfDay(`${match[2]}:${match[3]}`)
  if (Number.isNaN(date.valueOf()) || !time) return null
  return { date, time }
}

/** First instant of the window: day start for a whole-day boundary, exact time otherwise. */
export function rangeStart(dateOnly: Date, time?: string | null): Date {
  const clock = timeOfDay(time)
  if (!clock) return dayStart(dateOnly)
  const [hour, minute] = clock.split(':').map(Number)
  const { year, month, day } = dateOnlyParts(dateOnly)
  return wallClockInZone(year, month, day, hour, minute, appTimeZone())
}

/** Inclusive last instant of the window: end of day for a whole-day boundary, exact time otherwise. */
export function rangeEnd(dateOnly: Date, time?: string | null): Date {
  return timeOfDay(time) ? rangeStart(dateOnly, time) : dayEnd(dateOnly)
}
