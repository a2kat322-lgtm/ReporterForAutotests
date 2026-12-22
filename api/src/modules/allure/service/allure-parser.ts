import { basename } from 'node:path'
import type { ZipEntry } from './zip-reader'

/**
 * Reads the `allure-results` file format produced by every Allure adapter:
 * `*-result.json` (one file per test) and the attachment files they reference.
 *
 * The parser is intentionally tolerant: the format is external and evolves
 * between Allure versions, so unknown fields are ignored, broken files become
 * warnings instead of failing the whole archive, and no field is trusted to be
 * present.
 *
 * Containers (`*-container.json`) hold the `before`/`after` fixtures of a test:
 * a container names its tests in `children` (some exports also list container
 * UUIDs in `beforeStages`/`afterStages` on the result). The fixtures are
 * returned separately from the case steps, so the report can show setup and
 * teardown without mixing them into the test body.
 */

export type NormalizedStatus = 'passed' | 'failed' | 'broken' | 'skipped'

export interface AttachmentRef {
  name: string
  type: string
  source: string
}

export interface ParsedParameter {
  name: string
  value: string
}

/**
 * Allure links: `@TmsLink` and `@Issue` produce `{ name, url, type }` entries
 * with `type` `tms` / `issue`; `@Link` uses its own type (default `link`).
 */
export interface ParsedLink {
  name: string
  url: string | null
  type: string
}

export interface ParsedStep {
  name: string
  status: NormalizedStatus
  start: number | null
  stop: number | null
  durationMs: number | null
  steps: ParsedStep[]
  attachments: AttachmentRef[]
  parameters: ParsedParameter[]
  message: string | null
  trace: string | null
}

/**
 * Fixtures of one `*-container.json`: the setup (`befores`) and teardown
 * (`afters`) step trees. A container is linked to test results by its
 * `children` UUID list (and, in some exports, by `beforeStages`/`afterStages`
 * on the result itself).
 */
export interface ParsedContainer {
  befores: ParsedStep[]
  afters: ParsedStep[]
}

/** Container with the metadata needed to attach it to a result. */
interface ContainerRecord extends ParsedContainer {
  uuid: string
  /** Earliest `start` of the container, used to keep fixture order stable. */
  start: number | null
  children: string[]
}

export interface ParsedStatusDetails {
  message: string | null
  trace: string | null
  known: boolean
  muted: boolean
  flaky: boolean
}

export interface ParsedResult {
  externalId: string
  path: string
  suiteName: string | null
  caseName: string | null
  /** Method-level `@DisplayName`: explicit `displayName` or a non-generated Allure `name`. */
  displayName: string | null
  /** Allure `labels.suite` when it is a human-readable class title, not the raw FQCN. */
  classDisplayName: string | null
  /** Allure `labels.epic`; the report filters by it. */
  epic: string | null
  owner: string | null
  /**
   * Allure `labels.host` / `labels.thread`. The timeline groups executions by
   * this pair, exactly like the original Allure report.
   */
  host: string | null
  thread: string | null
  status: NormalizedStatus
  message: string | null
  startDate: Date
  endDate: Date
  tags: string[]
  /** Case steps: what the test body executed. */
  steps: ParsedStep[]
  /** Steps of the `before` fixtures (`setUp`, `@BeforeEach`, ...). */
  beforeSteps: ParsedStep[]
  /** Steps of the `after` fixtures (`tearDown`, `@AfterEach`, ...). */
  afterSteps: ParsedStep[]
  attachments: AttachmentRef[]
  parameters: ParsedParameter[]
  links: ParsedLink[]
  statusDetails: ParsedStatusDetails | null
}

export interface ParsedArchive {
  results: ParsedResult[]
  files: Map<string, Buffer>
  /** Attachment lookup by file name: users often zip the containing folder. */
  byBasename: Map<string, Buffer>
  warnings: string[]
}

const MAX_STEPS_PER_LEVEL = 500
const MAX_STEP_DEPTH = 40
const MAX_TAGS = 100

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

function ms(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function normalizeStatus(value: unknown): NormalizedStatus {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (status === 'passed' || status === 'failed' || status === 'broken' || status === 'skipped') return status
  return 'skipped'
}

/**
 * Allure always writes a title into `name`. Without `@DisplayName` it is the
 * generated method/parameter title (`test()`, `test(String)[1]`, `[1] value`).
 * A `story` label makes that generated title shadow the story in older form
 * rows, so only treat non-generated titles as an explicit display name.
 */
function isGeneratedAllureTitle(title: string | null, testMethod: string | null): boolean {
  if (!title) return true
  if (testMethod) {
    if (title === testMethod || title === `${testMethod}()`) return true
    if (title.startsWith(`${testMethod}(`) || title.startsWith(`${testMethod}[`)) return true
  }
  return title.startsWith('[')
}

function parseAttachmentRefs(value: unknown): AttachmentRef[] {
  if (!Array.isArray(value)) return []
  const refs: AttachmentRef[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const source = text((item as { source?: unknown }).source, 300)
    if (!source) continue
    refs.push({
      name: text((item as { name?: unknown }).name, 200) ?? 'attachment',
      type: text((item as { type?: unknown }).type, 100) ?? 'application/octet-stream',
      source,
    })
  }
  return refs
}

function parseParameters(value: unknown): ParsedParameter[] {
  if (!Array.isArray(value)) return []
  const parameters: ParsedParameter[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const name = text((item as { name?: unknown }).name, 200)
    if (!name) continue
    const rawValue = (item as { value?: unknown }).value
    parameters.push({ name, value: rawValue == null ? '' : String(rawValue).slice(0, 2000) })
  }
  return parameters
}

function parseLinks(value: unknown): ParsedLink[] {
  if (!Array.isArray(value)) return []
  const links: ParsedLink[] = []
  const seen = new Set<string>()
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { name?: unknown; url?: unknown; type?: unknown }
    const url = text(entry.url, 2000)
    const name = text(entry.name, 300) ?? url
    if (!name) continue
    const type = (text(entry.type, 30) ?? 'link').toLowerCase()
    const key = `${type}|${name}|${url ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    links.push({ name, url, type })
  }
  return links
}

function parseStep(value: unknown, depth: number): ParsedStep | null {
  if (!value || typeof value !== 'object' || depth > MAX_STEP_DEPTH) return null
  const step = value as Record<string, unknown>
  const start = ms(step.start)
  const stop = ms(step.stop)
  const details = (step.statusDetails ?? {}) as Record<string, unknown>
  return {
    name: text(step.name, 500) ?? 'step',
    status: normalizeStatus(step.status),
    start,
    stop,
    durationMs: start != null && stop != null ? Math.max(0, stop - start) : null,
    steps: parseSteps(step.steps, depth + 1),
    attachments: parseAttachmentRefs(step.attachments),
    parameters: parseParameters(step.parameters),
    message: text(details.message, 20_000),
    trace: text(details.trace, 50_000),
  }
}

function parseSteps(value: unknown, depth: number): ParsedStep[] {
  if (!Array.isArray(value)) return []
  const steps: ParsedStep[] = []
  for (const item of value.slice(0, MAX_STEPS_PER_LEVEL)) {
    const step = parseStep(item, depth)
    if (step) steps.push(step)
  }
  return steps
}

/**
 * Fixtures of the containers attached to one result. Allure links a container
 * to its tests through `children`; the `beforeStages`/`afterStages` UUID lists
 * on the result are accepted too, because some exports carry them. Duplicate
 * links are collapsed, and containers are ordered by their start time so a
 * class-level fixture stays before a per-test one.
 */
function collectFixtures(
  stages: unknown,
  side: keyof ParsedContainer,
  direct: Map<string, ContainerRecord>,
  byChild: Map<string, ContainerRecord[]>,
  resultUuid: string,
): ParsedStep[] {
  const seen = new Set<string>()
  const linked: ContainerRecord[] = []
  const add = (record: ContainerRecord | undefined) => {
    if (!record || seen.has(record.uuid)) return
    seen.add(record.uuid)
    linked.push(record)
  }

  if (Array.isArray(stages)) {
    for (const stage of stages.slice(0, MAX_STEPS_PER_LEVEL)) {
      if (typeof stage === 'string') add(direct.get(stage))
    }
  }
  for (const record of byChild.get(resultUuid) ?? []) add(record)

  linked.sort((a, b) => (a.start ?? Number.MAX_SAFE_INTEGER) - (b.start ?? Number.MAX_SAFE_INTEGER))
  const steps: ParsedStep[] = []
  for (const record of linked) steps.push(...record[side])
  return steps.slice(0, MAX_STEPS_PER_LEVEL)
}

function parseContainer(value: Record<string, unknown>): ContainerRecord | null {
  const uuid = text(value.uuid, 128)
  if (!uuid) return null
  const children: string[] = []
  if (Array.isArray(value.children)) {
    for (const child of value.children.slice(0, MAX_STEPS_PER_LEVEL)) {
      if (typeof child === 'string') children.push(child)
    }
  }
  return {
    uuid,
    start: ms(value.start),
    children,
    befores: parseSteps(value.befores, 0),
    afters: parseSteps(value.afters, 0),
  }
}

function parseResult(
  value: Record<string, unknown>,
  containers: Map<string, ContainerRecord>,
  containersByChild: Map<string, ContainerRecord[]>,
): ParsedResult | null {
  const resultUuid = text(value.uuid, 128)
  const externalId = resultUuid ?? text(value.historyId, 128)
  if (!externalId) return null

  const start = ms(value.start)
  if (start == null) return null
  const startDate = new Date(start)
  if (Number.isNaN(startDate.valueOf())) return null
  const stop = ms(value.stop)
  const endDate = stop != null && stop >= start ? new Date(stop) : startDate

  const labels = Array.isArray(value.labels) ? value.labels : []
  const label = (wanted: string): string | null => {
    for (const item of labels) {
      if (!item || typeof item !== 'object') continue
      const entry = item as { name?: unknown; value?: unknown }
      if (typeof entry.name !== 'string' || entry.name.trim().toLowerCase() !== wanted) continue
      return text(entry.value, 300)
    }
    return null
  }

  const testClass = label('testclass') ?? label('class')
  const testMethod = label('testmethod') ?? label('method')
  const rawFullName = text(value.fullName, 300)
  const resultName = text(value.name, 300)
  const story = label('story')
  const explicitDisplayName = text(value.displayName, 300)
  const displayName = explicitDisplayName
    ?? (story && isGeneratedAllureTitle(resultName, testMethod) ? null : resultName)
  const fallbackPath = rawFullName ?? resultName ?? 'unknown'
  const path = testClass && testMethod
    // Matches the path used by the JUnit extension (Class#method), so imported
    // and posted runs land in the same catalog entry.
    ? `${testClass}#${testMethod}`.slice(0, 300)
    : fallbackPath.replace(/\(\)$/, '').slice(0, 300)

  // JUnit 5 Allure writes a class-level @DisplayName into labels.suite, replacing
  // the raw class name. Without the annotation the label is the FQCN itself.
  // `testClass` is absent in some exports, so derive the class from fullName.
  const classIdentity = testClass
    ?? (rawFullName?.includes('.') ? rawFullName.slice(0, rawFullName.lastIndexOf('.')) : null)
  const suiteLabel = label('suite')
  const classDisplayName = suiteLabel && suiteLabel !== classIdentity
    ? suiteLabel.slice(0, 200)
    : null

  // Current Allure writes worker metadata as labels; older exports may put the
  // same names on the result itself. The timeline uses host + thread to rebuild
  // the worker rows of the original Allure report.
  const host = (label('host') ?? text(value.host, 200))?.slice(0, 200) ?? null
  const thread = (label('thread') ?? text(value.thread, 200))?.slice(0, 200) ?? null

  const rawDetails = (value.statusDetails ?? {}) as Record<string, unknown>
  const message = text(rawDetails.message, 20_000)
  const trace = text(rawDetails.trace, 50_000)
  const statusDetails: ParsedStatusDetails | null = message || trace
    ? {
        message,
        trace,
        known: rawDetails.known === true,
        muted: rawDetails.muted === true,
        flaky: rawDetails.flaky === true,
      }
    : null

  const tags: string[] = []
  for (const item of labels) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { name?: unknown; value?: unknown }
    if (typeof entry.name !== 'string' || entry.name.trim().toLowerCase() !== 'tag') continue
    const tag = text(entry.value, 100)
    if (tag && !tags.includes(tag) && tags.length < MAX_TAGS) tags.push(tag)
  }

  return {
    externalId,
    path,
    suiteName: (label('feature') ?? label('suite') ?? label('parentsuite'))?.slice(0, 200) ?? null,
    caseName: (story ?? resultName)?.slice(0, 300) ?? null,
    displayName,
    classDisplayName,
    epic: label('epic')?.slice(0, 200) ?? null,
    owner: label('owner')?.slice(0, 120) ?? null,
    host,
    thread,
    status: normalizeStatus(value.status),
    message,
    startDate,
    endDate,
    tags,
    steps: parseSteps(value.steps, 0),
    beforeSteps: collectFixtures(value.beforeStages, 'befores', containers, containersByChild, resultUuid ?? externalId),
    afterSteps: collectFixtures(value.afterStages, 'afters', containers, containersByChild, resultUuid ?? externalId),
    attachments: parseAttachmentRefs(value.attachments),
    parameters: parseParameters(value.parameters),
    links: parseLinks(value.links),
    statusDetails,
  }
}

/** Parses every `*-result.json` in the archive; attachments are resolved by the importer. */
export function parseAllureArchive(entries: ZipEntry[]): ParsedArchive {
  const files = new Map<string, Buffer>()
  const byBasename = new Map<string, Buffer>()
  for (const entry of entries) {
    files.set(entry.name, entry.data)
    const name = basename(entry.name)
    if (!byBasename.has(name)) byBasename.set(name, entry.data)
  }

  const results: ParsedResult[] = []
  const warnings: string[] = []

  // Containers are the second half of a test: they are read first because a
  // result is linked to them by UUID (`children`, or `beforeStages` /
  // `afterStages` on the result). A broken or missing container costs the
  // fixtures of that test, not the import.
  const containers = new Map<string, ContainerRecord>()
  const containersByChild = new Map<string, ContainerRecord[]>()
  for (const entry of entries) {
    if (!basename(entry.name).endsWith('-container.json')) continue
    let raw: unknown
    try {
      raw = JSON.parse(entry.data.toString('utf8'))
    } catch {
      warnings.push(`${entry.name}: not valid JSON, fixtures skipped`)
      continue
    }
    if (!raw || typeof raw !== 'object') continue
    const parsed = parseContainer(raw as Record<string, unknown>)
    if (!parsed) continue
    containers.set(parsed.uuid, parsed)
    for (const child of parsed.children) {
      const list = containersByChild.get(child)
      if (list) list.push(parsed)
      else containersByChild.set(child, [parsed])
    }
  }

  for (const entry of entries) {
    const name = basename(entry.name)
    if (!name.endsWith('-result.json')) continue
    let raw: unknown
    try {
      raw = JSON.parse(entry.data.toString('utf8'))
    } catch {
      warnings.push(`${entry.name}: not valid JSON, skipped`)
      continue
    }
    if (!raw || typeof raw !== 'object') {
      warnings.push(`${entry.name}: unexpected JSON shape, skipped`)
      continue
    }
    const result = parseResult(raw as Record<string, unknown>, containers, containersByChild)
    if (!result) {
      warnings.push(`${entry.name}: no uuid or start timestamp, skipped`)
      continue
    }
    results.push(result)
  }

  return { results, files, byBasename, warnings }
}
