const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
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
 * time zone. `APP_TIME_ZONE` is the zone those calendar days are interpreted
 * in; runs themselves stay absolute instants in `TIMESTAMPTZ`.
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

/** Offset of `timeZone` at `instant`, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const { year, month, day, hour, minute, second } = partsInZone(instant, timeZone)
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second)
  // `Date` milliseconds are not in the formatted parts; compare whole seconds.
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

function startOfDayInZone(year: number, month: number, day: number, timeZone: string): Date {
  const target = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const midnightUtc = Date.UTC(year, month - 1, day)
  let instant = midnightUtc

  // Two or three passes settle the offset even when it changes near midnight.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const next = midnightUtc - zoneOffsetMs(new Date(instant), timeZone)
    if (next === instant) break
    instant = next
  }
  if (dateInZone(new Date(instant), timeZone) === target) return new Date(instant)

  // A DST gap can remove local midnight (e.g. a 00:00 → 01:00 transition).
  // The first instant that already belongs to the target date is the day start.
  let low = midnightUtc - 26 * 3_600_000
  let high = midnightUtc + 26 * 3_600_000
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (dateInZone(new Date(middle), timeZone) >= target) high = middle
    else low = middle + 1
  }
  return new Date(low)
}

/**
 * The repository stores `DATE` columns; Prisma reads them as UTC midnight.
 * Their UTC year/month/day are the calendar date, independent of the zone the
 * calendar day is interpreted in.
 */
function dateOnlyParts(dateOnly: Date): { year: number; month: number; day: number } {
  return { year: dateOnly.getUTCFullYear(), month: dateOnly.getUTCMonth() + 1, day: dateOnly.getUTCDate() }
}

/** First instant of the calendar day `dateOnly` in `APP_TIME_ZONE`. */
export function dayStart(dateOnly: Date): Date {
  const { year, month, day } = dateOnlyParts(dateOnly)
  return startOfDayInZone(year, month, day, appTimeZone())
}

/** Last millisecond of the calendar day `dateOnly` in `APP_TIME_ZONE`. */
export function dayEnd(dateOnly: Date): Date {
  const { year, month, day } = dateOnlyParts(dateOnly)
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1))
  const nextStart = startOfDayInZone(
    nextDay.getUTCFullYear(),
    nextDay.getUTCMonth() + 1,
    nextDay.getUTCDate(),
    appTimeZone(),
  )
  return new Date(nextStart.valueOf() - 1)
}
