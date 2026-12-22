import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { TestStatus } from '../../../common/database/enums'
import { parseDateTime } from '../../../common/dates/day-range'
import { WorkspacesService } from '../../workspaces/service/workspaces.service'
import { ResultsRepository } from '../repository/results.repository'
import { BatchIngestResult, BatchRunError, NormalizedRun } from '../dto/run-payload'

const STATUSES = new Set<string>(Object.values(TestStatus))

/**
 * Upper bound for one batch. The request body limit (10 MB) is the hard cap;
 * this keeps the single INSERT below the PostgreSQL bind-parameter budget
 * (~13 parameters per run) and the response small enough to read in logs.
 */
const MAX_BATCH_RUNS = 1000

function firstString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    const trimmed = value[0].trim()
    return trimmed === '' ? null : trimmed
  }
  return null
}

/** Form values may arrive as `string | string[]`; normalize before parsing. */
function parseDate(value: unknown): Date | null {
  const raw = firstString(value)
  return raw ? parseDateTime(raw) : null
}

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  const raw = firstString(value)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.map((item) => String(item).trim()).filter(Boolean)
  } catch {
    // fall through to delimiter split
  }
  return raw.split(/[,;]/).map((item) => item.trim()).filter(Boolean)
}

function truncate(value: string | null, max: number): string | null {
  return value && value.length > max ? value.slice(0, max) : value
}

@Injectable()
export class ResultsService {
  constructor(
    private readonly resultsRepository: ResultsRepository,
    private readonly workspacesService: WorkspacesService,
  ) {}

  /** Accepts the raw form body (urlencoded may yield string|string[]) and validates it by hand. */
  normalize(body: Record<string, unknown>): Omit<NormalizedRun, 'workspaceId'> {
    const path = firstString(body?.path)
    if (!path) throw new BadRequestException('path is required')

    const rawStatus = firstString(body?.status)
    const status = rawStatus?.toLowerCase()
    if (!status || !STATUSES.has(status)) {
      throw new BadRequestException(`status must be one of ${[...STATUSES].join(', ')}`)
    }

    const startDate = parseDate(body?.startDate)
    if (!startDate) throw new BadRequestException('startDate is required and must be a valid date')
    const endDate = parseDate(body?.endDate) ?? startDate
    if (endDate < startDate) throw new BadRequestException('endDate cannot be before startDate')

    // A missing/blank project falls back to the "default" workspace so existing
    // automation contracts keep working without a project identifier.
    const rawProject = firstString(body?.projectName) ?? 'default'
    const projectName = truncate(rawProject, 200) as string

    return {
      projectName: projectName.trim().toLowerCase(),
      path: truncate(path, 300) as string,
      suiteName: truncate(firstString(body?.suiteName), 200),
      caseName: truncate(firstString(body?.caseName), 300),
      displayName: truncate(firstString(body?.displayName), 300),
      classDisplayName: truncate(firstString(body?.classDisplayName), 200),
      status: status as TestStatus,
      epic: truncate(firstString(body?.epic), 200),
      owner: truncate(firstString(body?.owner), 120),
      circuit: truncate(firstString(body?.circuit)?.toLowerCase() ?? null, 120),
      message: firstString(body?.message),
      startDate,
      endDate,
      // `tag` is the original form key (possibly repeated); JSON clients and the
      // docs use `tags`. Accept both without breaking the old contract.
      tags: parseTags(body?.tags ?? body?.tag),
    }
  }

  async ingestRun(body: Record<string, unknown>) {
    const run = this.normalize(body)
    const workspace = await this.workspacesService.findOrCreateByName(run.projectName)
    const saved = await this.resultsRepository.create({ ...run, workspaceId: workspace.id })
    return { received: true, id: saved.id, path: saved.path, status: saved.status, workspaceId: workspace.id, projectName: workspace.name }
  }

  /**
   * Batch ingress for CI: one JSON array carries the finished runs of a whole
   * class or suite. Invalid items are rejected individually and reported in
   * `errors` while the valid ones are stored, so a single malformed run does
   * not throw away the rest of the batch. A batch where nothing is valid is a
   * `400` with the same per-item errors.
   */
  async ingestBatch(body: unknown): Promise<BatchIngestResult> {
    if (!Array.isArray(body)) {
      throw new BadRequestException('body must be a JSON array of runs')
    }
    if (body.length === 0) {
      throw new BadRequestException('body must contain at least one run')
    }
    if (body.length > MAX_BATCH_RUNS) {
      throw new BadRequestException(`body cannot contain more than ${MAX_BATCH_RUNS} runs`)
    }

    const accepted: Array<{ index: number; run: Omit<NormalizedRun, 'workspaceId'> }> = []
    const errors: BatchRunError[] = []

    body.forEach((item, index) => {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        errors.push({ index, message: 'run must be a JSON object' })
        return
      }
      try {
        accepted.push({ index, run: this.normalize(item as Record<string, unknown>) })
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error
        errors.push({ index, message: this.batchErrorMessage(error) })
      }
    })

    if (!accepted.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'no runs in the batch are valid',
        errors,
      })
    }

    const workspaceIds = await this.resolveWorkspaces(accepted.map((item) => item.run.projectName))
    const runs: NormalizedRun[] = accepted.map(({ run }) => {
      const workspaceId = workspaceIds.get(run.projectName)
      if (workspaceId === undefined) {
        throw new Error(`Workspace "${run.projectName}" was not resolved`)
      }
      return { ...run, workspaceId }
    })
    const saved = await this.resultsRepository.createMany(runs)

    return {
      received: saved.length,
      rejected: errors.length,
      results: saved.map((row, index) => ({
        index: accepted[index].index,
        id: row.id,
        path: row.path,
        status: row.status,
        workspaceId: row.workspaceId,
        projectName: row.projectName,
      })),
      errors,
    }
  }

  /** One lookup per distinct project, in request order (the batch usually has one). */
  private async resolveWorkspaces(projectNames: string[]) {
    const ids = new Map<string, bigint>()
    for (const name of new Set(projectNames)) {
      const workspace = await this.workspacesService.findOrCreateByName(name)
      ids.set(name, workspace.id)
    }
    return ids
  }

  private batchErrorMessage(error: BadRequestException): string {
    const response = error.getResponse()
    if (typeof response === 'string') return response
    if (response && typeof response === 'object' && 'message' in response) {
      const message = (response as { message: unknown }).message
      if (Array.isArray(message)) return message.join('; ')
      if (typeof message === 'string') return message
    }
    return error.message
  }

  /**
   * Full run detail for the report drawer: steps, attachment metadata,
   * parameters and the Allure status details (message + stack trace). Runs
   * posted through the form contract simply have empty arrays here.
   */
  async findDetails(id: bigint) {
    const result = await this.resultsRepository.findById(id)
    if (!result) throw new NotFoundException('Test result not found')
    return result
  }
}
