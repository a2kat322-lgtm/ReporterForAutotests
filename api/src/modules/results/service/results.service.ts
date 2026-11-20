import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { TestStatus } from '../../../common/database/enums'
import { parseDateTime } from '../../../common/dates/day-range'
import { WorkspacesService } from '../../workspaces/service/workspaces.service'
import { ResultsRepository } from '../repository/results.repository'
import { NormalizedRun, RunPayload } from '../dto/run-payload'

const STATUSES = new Set<string>(Object.values(TestStatus))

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
      status: status as TestStatus,
      epic: truncate(firstString(body?.epic), 200),
      owner: truncate(firstString(body?.owner), 120),
      circuit: truncate(firstString(body?.circuit)?.toLowerCase() ?? null, 120),
      message: firstString(body?.message),
      startDate,
      endDate,
      tags: parseTags(body?.tag),
    }
  }

  async ingestRun(body: Record<string, unknown>) {
    const run = this.normalize(body)
    const workspace = await this.workspacesService.findOrCreateByName(run.projectName)
    const saved = await this.resultsRepository.create({ ...run, workspaceId: workspace.id })
    return { received: true, id: saved.id, path: saved.path, status: saved.status, workspaceId: workspace.id, projectName: workspace.name }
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
