import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { RunOrigin } from '../../../common/database/enums'
import { NewTestResult, TestResultUpdate } from '../../../common/database/schema'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { LaunchesRepository } from '../../launches/repository/launches.repository'
import { TestsRepository } from '../../tests/repository/tests.repository'
import { WorkspacesService } from '../../workspaces/service/workspaces.service'
import { AllureRepository, DetailData, ImportedRun, MergeCandidate } from '../repository/allure.repository'
import { AttachmentStorageService, StoredAttachment } from './attachment-storage.service'
import {
  AttachmentRef,
  ParsedArchive,
  ParsedResult,
  ParsedStep,
  parseAllureArchive,
} from './allure-parser'
import { readZip, ZipFormatError } from './zip-reader'
export interface ImportOptions {
  workspaceId?: bigint
  projectName?: string
  /** `circuit` written to every run; must match the period environment to appear in reports. */
  environment: string
  launchId?: string
  /** Name of the uploaded archive, shown on the «История запусков» page. */
  fileName?: string
  /** `ci`, `local` or `unknown` (default) — where the archive was executed. */
  origin?: string
}

export interface ImportSummary {
  imported: number
  enriched: number
  duplicates: number
  totalResults: number
  attachments: number
  launchId: string
  workspaceId: bigint
  projectName: string
  environment: string
  catalogCreated: number
  warnings: string[]
}

/**
 * A posted run (ResultWriter) and the Allure result of the same execution start
 * within milliseconds of each other. The window is generous because the form
 * contract truncates timestamps to seconds.
 */
const MERGE_WINDOW_MS = 10_000

interface StoredStep {
  name: string
  status: string
  start: number | null
  stop: number | null
  durationMs: number | null
  message: string | null
  trace: string | null
  parameters: Array<{ name: string; value: string }>
  attachments: StoredAttachment[]
  steps: StoredStep[]
}

/** Step trees and attachments of one result, attachments already persisted. */
interface StoredDetail {
  /** Case steps (the test body). */
  steps: StoredStep[]
  /** Steps of the `before` fixtures. */
  beforeSteps: StoredStep[]
  /** Steps of the `after` fixtures. */
  afterSteps: StoredStep[]
  attachments: StoredAttachment[]
}

/**
 * Imports an `allure-results` archive (one ZIP, one CI run) into the regular
 * `TestResult` table, so imported runs are shown by the existing report pages
 * next to runs posted through the form contract.
 *
 * Catalog entries are registered automatically: an imported run whose path is
 * not in the catalog would otherwise be invisible in reports, because the
 * catalog is the report filter.
 */
@Injectable()
export class AllureImportService {
  private readonly logger = new Logger(AllureImportService.name)
  private readonly maxBytes: number

  constructor(
    private readonly config: ConfigService,
    private readonly storage: AttachmentStorageService,
    private readonly repository: AllureRepository,
    private readonly workspacesService: WorkspacesService,
    private readonly testsRepository: TestsRepository,
    private readonly launchesRepository: LaunchesRepository,
  ) {
    this.maxBytes = this.config.get<number>('app.allureImportMaxBytes') as number
  }

  async importArchive(buffer: Buffer, options: ImportOptions): Promise<ImportSummary> {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new BadRequestException(
        'Request body must be a ZIP archive of allure-results sent with Content-Type: application/zip',
      )
    }
    if (buffer.length > this.maxBytes) {
      throw new BadRequestException(
        `Archive is too large: ${buffer.length} bytes, limit is ${this.maxBytes} bytes`,
      )
    }

    const environment = options.environment.trim().toLowerCase()
    if (!environment) throw new BadRequestException('environment must not be empty')
    if (environment.length > 120) throw new BadRequestException('environment is longer than 120 characters')

    const origin = parseOrigin(options.origin)

    const workspace = options.workspaceId != null
      ? await this.workspacesService.findById(options.workspaceId)
      : await this.workspacesService.findOrCreateByName(options.projectName ?? 'default')

    const entries = tryReadZip(buffer)
    const archive = parseAllureArchive(entries)
    if (!archive.results.length) {
      throw new BadRequestException(
        'No *-result.json files found in the archive. Zip the allure-results directory itself, not its parent.',
      )
    }

    const launchId = (options.launchId?.trim() || randomUUID()).slice(0, 128)
    const warnings = [...archive.warnings]
    const rows: ImportedRun[] = []
    const catalog = new Map<string, { resultPath: string; defaultCaseName: string; defaultSuiteName?: string; defaultOwner?: string; tags: string[] }>()
    let attachmentCount = 0
    let enriched = 0

    // ResultWriter posts a run per test for fast local feedback; the archive
    // then only adds steps and screenshots to that row. Matching by path +
    // circuit + start time keeps one row per execution and stops the import
    // from inflating retry/flaky analytics with a duplicate.
    const startTimes = archive.results.map((result) => result.startDate.getTime())
    const candidates = await this.repository.findUnlinkedRuns(
      workspace.id,
      environment,
      new Date(Math.min(...startTimes) - MERGE_WINDOW_MS),
      new Date(Math.max(...startTimes) + MERGE_WINDOW_MS),
    )
    const candidatesByPath = new Map<string, MergeCandidate[]>()
    for (const candidate of candidates) {
      const list = candidatesByPath.get(candidate.path)
      if (list) list.push(candidate)
      else candidatesByPath.set(candidate.path, [candidate])
    }
    const usedCandidates = new Set<bigint>()

    for (const result of archive.results) {
      const detail: StoredDetail = {
        steps: await this.storeSteps(result.steps, archive, warnings),
        beforeSteps: await this.storeSteps(result.beforeSteps, archive, warnings),
        afterSteps: await this.storeSteps(result.afterSteps, archive, warnings),
        attachments: await this.storeAttachments(result.attachments, archive, warnings),
      }
      attachmentCount += detail.attachments.length
        + countStepAttachments(detail.steps)
        + countStepAttachments(detail.beforeSteps)
        + countStepAttachments(detail.afterSteps)

      const candidate = this.pickCandidate(candidatesByPath.get(result.path), usedCandidates, result.startDate)
      if (candidate) {
        usedCandidates.add(candidate.id)
        if (candidate.status !== result.status) {
          warnings.push(
            `${result.path}: imported status "${result.status}" differs from the posted status "${candidate.status}", the posted status is kept`,
          )
        }
        await this.repository.enrich(candidate.id, this.toResultUpdate(result, launchId, candidate), this.toDetailUpdate(result, detail, candidate))
        enriched += 1
      } else {
        rows.push(this.toRow(result, workspace.id, workspace.name, environment, launchId, detail))
      }

      if (!catalog.has(result.path)) {
        catalog.set(result.path, {
          resultPath: result.path,
          defaultCaseName: result.displayName ?? result.caseName ?? result.path,
          defaultSuiteName: result.suiteName ?? undefined,
          defaultOwner: result.owner ?? undefined,
          tags: result.tags,
        })
      }
    }

    const { count } = await this.repository.createMany(workspace.id, rows)
    const catalogCreated = await this.testsRepository.harvestBatch(
      [...catalog.values()],
      environment,
      workspace.id,
      'allure',
    )

    // The history row is bookkeeping that runs after the runs are stored. A
    // failure here must not turn a successful import into an error response.
    const startedAt = new Date(Math.min(...startTimes))
    const finishedAt = new Date(Math.max(...archive.results.map((result) => result.endDate.getTime())))
    try {
      await this.launchesRepository.recordImport({
        id: launchId,
        workspaceId: workspace.id,
        environment,
        origin,
        projectName: workspace.name,
        fileName: options.fileName ? basename(options.fileName).slice(0, 255) : null,
        imported: count,
        enriched,
        duplicates: rows.length - count,
        totalResults: archive.results.length,
        attachments: attachmentCount,
        catalogCreated: catalogCreated.created,
        warnings: warnings.slice(0, 100),
        startedAt,
        finishedAt,
      })
    } catch (error) {
      this.logger.error(
        `Launch ${launchId} was imported but not recorded in the launch history: ${(error as Error).message}`,
      )
    }

    if (warnings.length) {
      this.logger.warn(`Import ${launchId} finished with ${warnings.length} warning(s): ${warnings[0]}`)
    }

    return {
      imported: count,
      enriched,
      duplicates: rows.length - count,
      totalResults: archive.results.length,
      attachments: attachmentCount,
      launchId,
      workspaceId: workspace.id,
      projectName: workspace.name,
      environment,
      catalogCreated: catalogCreated.created,
      warnings: warnings.slice(0, 100),
    }
  }

  private toRow(
    result: ParsedResult,
    workspaceId: bigint,
    projectName: string,
    environment: string,
    launchId: string,
    detail: StoredDetail,
  ): ImportedRun {
    const row: Omit<NewTestResult, 'updatedAt'> = {
      workspaceId,
      projectName,
      path: result.path,
      suiteName: result.suiteName,
      caseName: result.caseName,
      displayName: result.displayName,
      classDisplayName: result.classDisplayName,
      status: result.status,
      epic: result.epic,
      owner: result.owner,
      circuit: environment,
      host: result.host,
      thread: result.thread,
      startDate: result.startDate,
      endDate: result.endDate,
      tags: result.tags as unknown,
      externalId: result.externalId,
      launchId,
    }
    return { result: row, detail: this.toDetail(result, detail) }
  }

  /**
   * Cold part of the import. A run without failure text and without any Allure
   * detail gets no detail row at all, so the detail table stays sparse.
   */
  private toDetail(
    result: ParsedResult,
    detail: StoredDetail,
    candidate?: MergeCandidate,
  ): DetailData | null {
    const empty = detail.steps.length === 0
      && detail.beforeSteps.length === 0
      && detail.afterSteps.length === 0
      && detail.attachments.length === 0
      && result.parameters.length === 0
      && result.links.length === 0
      && result.statusDetails == null
      && !result.message
      && !candidate?.message
    if (empty) return null
    return {
      // Fill only what the form contract does not provide.
      message: candidate?.message ?? result.message,
      steps: detail.steps as unknown as unknown,
      beforeSteps: detail.beforeSteps as unknown as unknown,
      afterSteps: detail.afterSteps as unknown as unknown,
      attachments: detail.attachments as unknown as unknown,
      parameters: result.parameters as unknown as unknown,
      links: result.links as unknown as unknown,
      statusDetails: result.statusDetails
        ? (result.statusDetails as unknown as unknown)
        : undefined,
    }
  }

  /** Nearest not-yet-used posted run of the same path inside the merge window. */
  private pickCandidate(
    candidates: MergeCandidate[] | undefined,
    used: Set<bigint>,
    startDate: Date,
  ): MergeCandidate | null {
    if (!candidates) return null
    let best: MergeCandidate | null = null
    let bestDelta = Number.POSITIVE_INFINITY
    for (const candidate of candidates) {
      if (used.has(candidate.id)) continue
      const delta = Math.abs(candidate.startDate.getTime() - startDate.getTime())
      if (delta > MERGE_WINDOW_MS || delta >= bestDelta) continue
      best = candidate
      bestDelta = delta
    }
    return best
  }

  /**
   * Only Allure-owned detail is written: status, timing, circuit and project
   * stay exactly as ResultWriter posted them, so the report and the
   * retry/flaky counters do not change after importing an archive. The run row
   * receives what the form contract does not provide; the detail row receives
   * the Allure payload.
   */
  private toResultUpdate(
    result: ParsedResult,
    launchId: string,
    candidate: MergeCandidate,
  ): TestResultUpdate {
    const postedTags = Array.isArray(candidate.tags) ? candidate.tags : []
    return {
      externalId: result.externalId,
      launchId,
      suiteName: candidate.suiteName ?? result.suiteName,
      caseName: candidate.caseName ?? result.caseName,
      displayName: candidate.displayName ?? result.displayName,
      classDisplayName: candidate.classDisplayName ?? result.classDisplayName,
      epic: candidate.epic ?? result.epic,
      owner: candidate.owner ?? result.owner,
      // Worker metadata is Allure-owned; the form contract has no such fields.
      host: result.host ?? undefined,
      thread: result.thread ?? undefined,
      tags: postedTags.length ? undefined : (result.tags as unknown as unknown),
    }
  }

  private toDetailUpdate(
    result: ParsedResult,
    detail: StoredDetail,
    candidate: MergeCandidate,
  ): DetailData {
    return {
      steps: detail.steps as unknown as unknown,
      beforeSteps: detail.beforeSteps as unknown as unknown,
      afterSteps: detail.afterSteps as unknown as unknown,
      attachments: detail.attachments as unknown as unknown,
      parameters: result.parameters as unknown as unknown,
      links: result.links as unknown as unknown,
      statusDetails: result.statusDetails
        ? (result.statusDetails as unknown as unknown)
        : undefined,
      // Fill only what the form contract does not provide.
      message: candidate.message ?? result.message,
    }
  }

  private async storeSteps(
    steps: ParsedStep[],
    archive: ParsedArchive,
    warnings: string[],
  ): Promise<StoredStep[]> {
    const stored: StoredStep[] = []
    for (const step of steps) {
      stored.push({
        name: step.name,
        status: step.status,
        start: step.start,
        stop: step.stop,
        durationMs: step.durationMs,
        message: step.message,
        trace: step.trace,
        parameters: step.parameters,
        attachments: await this.storeAttachments(step.attachments, archive, warnings),
        steps: await this.storeSteps(step.steps, archive, warnings),
      })
    }
    return stored
  }

  private async storeAttachments(
    refs: AttachmentRef[],
    archive: ParsedArchive,
    warnings: string[],
  ): Promise<StoredAttachment[]> {
    const stored: StoredAttachment[] = []
    for (const ref of refs) {
      const data = this.findFile(archive, ref.source)
      if (!data) {
        warnings.push(`Attachment "${ref.name}" is missing from the archive (${ref.source})`)
        stored.push({ name: ref.name, type: ref.type, size: 0, key: null, missing: true })
        continue
      }
      stored.push(await this.storage.save(ref.name, ref.type, data))
    }
    return stored
  }

  private findFile(archive: ParsedArchive, source: string): Buffer | undefined {
    return archive.files.get(source)
      ?? archive.byBasename.get(basename(source))
      ?? archive.byBasename.get(source)
  }
}

function countStepAttachments(steps: StoredStep[]): number {
  let total = 0
  for (const step of steps) total += step.attachments.length + countStepAttachments(step.steps)
  return total
}

const RUN_ORIGINS = new Set<string>(Object.values(RunOrigin))

/** Missing/blank origin keeps `unknown` for clients that do not send the new parameter. */
function parseOrigin(value?: string): RunOrigin {
  if (!value?.trim()) return RunOrigin.unknown
  const normalized = value.trim().toLowerCase()
  if (!RUN_ORIGINS.has(normalized)) {
    throw new BadRequestException(`origin must be one of ${[...RUN_ORIGINS].join(', ')}`)
  }
  return normalized as RunOrigin
}

function tryReadZip(buffer: Buffer) {
  try {
    return readZip(buffer)
  } catch (error) {
    if (error instanceof ZipFormatError) throw new BadRequestException(error.message)
    throw error
  }
}
