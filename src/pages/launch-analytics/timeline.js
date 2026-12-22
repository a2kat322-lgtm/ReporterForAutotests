/**
 * Timeline of a launch: every attempt of every test becomes a bar.
 *
 * A new import stores Allure's `host` and `thread` labels, so the bars are
 * grouped into the same worker rows as in the original Allure timeline: one
 * lane per `host + thread` pair. Runs without those labels (form-posted rows,
 * older imports, adapters that do not set them) are packed into lanes by their
 * start/end intervals, so the parallel pattern is still visible.
 */

import { testDisplayName } from '../../utils/reportView'

function toTime(value) {
  const time = new Date(value).valueOf()
  return Number.isFinite(time) ? time : null
}

function trim(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function byStart(left, right) {
  return left.start - right.start || left.end - right.end || left.resultId - right.resultId
}

function withOffsets(item, origin) {
  return { ...item, offsetStart: item.start - origin, offsetEnd: item.end - origin }
}

/**
 * One bar per attempt. Retries are separate result files in the archive and
 * separate attempts in the payload, so they get their own bar, like in Allure.
 */
export function collectTimelineItems(results) {
  const items = []
  for (const row of results || []) {
    const attempts = Array.isArray(row.attempts) && row.attempts.length ? row.attempts : [row]
    const ordered = [...attempts].sort((left, right) => (toTime(left.startDate) ?? 0) - (toTime(right.startDate) ?? 0))
    ordered.forEach((attempt, index) => {
      const start = toTime(attempt.startDate)
      const end = toTime(attempt.endDate)
      if (start == null || end == null) return
      items.push({
        resultId: Number(attempt.resultId ?? row.resultId ?? row.rowKey),
        path: row.path,
        name: testDisplayName(row),
        status: attempt.status || row.status,
        host: attempt.host ?? row.host ?? null,
        thread: attempt.thread ?? row.thread ?? null,
        start,
        end: Math.max(end, start),
        duration: Math.max(0, end - start),
        attemptIndex: index,
        attemptTotal: ordered.length,
      })
    })
  }
  return items
}

/** Minimum number of lanes such that executions on one lane do not overlap. */
function packLanes(items, origin) {
  const laneEnds = []
  const lanes = []
  for (const item of [...items].sort(byStart)) {
    // A zero-duration test still occupies its lane for a moment, otherwise two
    // parallel instant tests would stack on the same row.
    const packEnd = Math.max(item.end, item.start + 1)
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= item.start)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(packEnd)
      lanes.push([])
    } else {
      laneEnds[lane] = packEnd
    }
    lanes[lane].push(withOffsets(item, origin))
  }
  return lanes
}

/**
 * Bounds of the whole timeline (origin = first start, span = wall-clock) and
 * the lane layout of `items`.
 *
 * A lane is either one real Allure worker (`host` + `thread`) or a synthetic
 * lane reconstructed from intervals when the archive has no worker labels.
 * `fixedOrigin` keeps the x-axis stable when the duration filter hides short
 * executions.
 */
export function buildTimeline(items, fixedOrigin) {
  if (!items.length) {
    return { origin: 0, span: 1, maxDuration: 0, lanes: [], workerLanes: 0, unkeyed: 0 }
  }

  const origin = fixedOrigin ?? Math.min(...items.map((item) => item.start))
  const end = Math.max(...items.map((item) => item.end), origin + 1)
  const ordered = [...items].sort(byStart)
  const maxDuration = ordered.reduce((max, item) => Math.max(max, item.duration), 0)

  const groups = new Map()
  const unkeyed = []
  for (const item of ordered) {
    const host = trim(item.host)
    const thread = trim(item.thread)
    if (!host && !thread) {
      unkeyed.push(item)
      continue
    }
    const key = `${host}\u0000${thread}`
    let group = groups.get(key)
    if (!group) {
      group = { host: host || null, thread: thread || null, items: [] }
      groups.set(key, group)
    }
    group.items.push(withOffsets(item, origin))
  }

  // Natural sort keeps worker-2 before worker-10 and hosts together.
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const hosts = new Set([...groups.values()].map((group) => group.host).filter(Boolean))
  const workerLanes = [...groups.values()]
    .sort((left, right) => (
      collator.compare(left.host ?? '', right.host ?? '')
      || collator.compare(left.thread ?? '', right.thread ?? '')
    ))
    .map((group) => {
      const title = [group.host, group.thread].filter(Boolean).join(' / ')
      return {
        host: group.host,
        thread: group.thread,
        // Allure labels a row by thread. When the launch spans several hosts,
        // the host prefix keeps equal thread names unambiguous.
        label: hosts.size > 1 && group.host
          ? title
          : (group.thread ?? group.host ?? title),
        title,
        items: group.items,
        synthetic: false,
      }
    })

  const syntheticLanes = packLanes(unkeyed, origin).map((laneItems, index) => ({
    host: null,
    thread: null,
    label: workerLanes.length ? `Без host/thread ${index + 1}` : `Поток ${index + 1}`,
    title: workerLanes.length ? 'Allure не передал host/thread для этих запусков' : 'Дорожка восстановлена по интервалам',
    items: laneItems,
    synthetic: true,
  }))

  return {
    origin,
    span: Math.max(1, end - origin),
    maxDuration,
    lanes: [...workerLanes, ...syntheticLanes],
    workerLanes: workerLanes.length,
    unkeyed: unkeyed.length,
  }
}
