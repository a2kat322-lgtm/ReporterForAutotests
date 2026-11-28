import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { RecordNotFoundError } from '../../../common/database/errors'
import { parseRangeBoundary, rangeEnd, rangeStart } from '../../../common/dates/day-range'
import { CreateAutomatedTestDto } from '../dto/create-automated-test.dto'
import { UpdateVisibilityDto } from '../dto/update-visibility.dto'
import { TestsRepository } from '../repository/tests.repository'
import { ResultsRepository } from '../../results/repository/results.repository'

const INVALID_WINDOW = 'Start and end must be YYYY-MM-DD or YYYY-MM-DDTHH:mm dates'

@Injectable()
export class TestsService {
  constructor(
    private readonly testsRepository: TestsRepository,
    private readonly resultsRepository: ResultsRepository,
  ) {}

  findAll(workspaceId?: bigint) {
    return this.testsRepository.findAll(workspaceId)
  }

  /**
   * Catalog scoped to one workspace (and optionally one environment): a test belongs
   * to a period's environment when it is explicitly assigned to it via
   * `AutomatedTestEnvironment` (catalog harvest). Blank environment falls back to the workspace catalog.
   *
   * A `startDate`/`endDate` pair narrows the catalog to tests whose runs overlap
   * that window, which is what the period's catalog dialog shows by default.
   */
  async findForEnvironment(
    environment?: string,
    workspaceId?: bigint,
    startDateValue?: string,
    endDateValue?: string,
  ) {
    const normalized = environment?.trim()
    if (!normalized) return this.testsRepository.findAll(workspaceId)
    if (Boolean(startDateValue) !== Boolean(endDateValue)) {
      throw new BadRequestException('Both startDate and endDate are required')
    }
    if (!startDateValue || !endDateValue) {
      return this.testsRepository.findForEnvironment(normalized, workspaceId)
    }
    const start = parseRangeBoundary(startDateValue)
    const end = parseRangeBoundary(endDateValue)
    if (!start || !end) throw new BadRequestException(INVALID_WINDOW)
    const windowStart = rangeStart(start.date, start.time)
    const windowEnd = rangeEnd(end.date, end.time)
    if (windowEnd < windowStart) {
      throw new BadRequestException('A valid date range is required; endDate cannot be before startDate')
    }
    return this.testsRepository.findForEnvironment(normalized, workspaceId, windowStart, windowEnd)
  }

  /** Idempotent upsert keyed by (workspaceId, resultPath): posting a known path updates its entry. */
  async create(dto: CreateAutomatedTestDto, source = 'manual') {
    const resultPath = dto.resultPath.trim()
    if (!resultPath) throw new NotFoundException('resultPath is required')
    const workspaceId = BigInt(dto.workspaceId)
    const existing = await this.testsRepository.findByResultPath(resultPath, workspaceId)
    if (existing) {
      const updated = await this.testsRepository.update(resultPath, dto, workspaceId)
      return { test: updated, created: false }
    }
    const test = await this.testsRepository.create({ ...dto, resultPath }, source, workspaceId)
    return { test, created: true }
  }

  updateVisibility(dto: UpdateVisibilityDto) {
    const resultPaths = [...new Set(dto.resultPaths.map((path) => path.trim()).filter(Boolean))]
    if (!resultPaths.length) throw new BadRequestException('At least one resultPath is required')
    return this.testsRepository.updateVisibility(resultPaths, dto.visible, BigInt(dto.workspaceId))
      .then(({ count }) => ({ updated: count, total: resultPaths.length }))
  }

  /**
   * Registers catalog entries for distinct paths seen within the selected period.
   * The period window may carry a time of day (`YYYY-MM-DDTHH:mm`); a run counts
   * when its own interval overlaps that window, so the catalog follows the same
   * date rule as the report. When `environment` is supplied, only runs whose
   * circuit matches it are considered, so harvested tests stay scoped to the
   * environment of the period that opened the catalog.
   */
  async harvestFromResults(startDateValue?: string, endDateValue?: string, environment?: string, workspaceIdValue?: string) {
    if (Boolean(startDateValue) !== Boolean(endDateValue)) {
      throw new BadRequestException('Both startDate and endDate are required')
    }

    const normalizedEnvironment = environment?.trim()
    if (normalizedEnvironment === '') {
      throw new BadRequestException('environment must not be blank when provided')
    }

    if (!workspaceIdValue) throw new BadRequestException('workspaceId is required')
    const workspaceId = BigInt(workspaceIdValue)

    let periodStart: Date
    let periodEnd: Date
    if (startDateValue && endDateValue) {
      const start = parseRangeBoundary(startDateValue)
      const end = parseRangeBoundary(endDateValue)
      if (!start || !end) throw new BadRequestException(INVALID_WINDOW)
      periodStart = rangeStart(start.date, start.time)
      periodEnd = rangeEnd(end.date, end.time)
      if (periodEnd < periodStart) {
        throw new BadRequestException('A valid date range is required; endDate cannot be before startDate')
      }
    } else {
      // Preserve existing API behavior when no period is supplied.
      periodStart = new Date(0)
      periodEnd = new Date('9999-12-31T23:59:59.999Z')
    }

    const groups = await this.resultsRepository.findDistinctPaths(workspaceId, periodStart, periodEnd, normalizedEnvironment)
    const paths = groups.map((group) => group.path)
    const latestRuns = await this.resultsRepository.findLatestRunPerPath(
      workspaceId,
      paths,
      periodStart,
      periodEnd,
      normalizedEnvironment,
    )
    const latestByPath = new Map<string, (typeof latestRuns)[number]>()
    for (const run of latestRuns) {
      if (!latestByPath.has(run.path)) latestByPath.set(run.path, run)
    }

    const entries = paths.map((path) => {
      const run = latestByPath.get(path)
      return {
        resultPath: path,
        defaultCaseName: run?.caseName || path,
        defaultSuiteName: run?.suiteName ?? undefined,
        defaultOwner: run?.owner ?? undefined,
        tags: Array.isArray(run?.tags) ? (run.tags as unknown[]).map(String) : [],
      }
    })
    const { created } = await this.testsRepository.harvestBatch(entries, normalizedEnvironment ?? '', workspaceId)
    return { created, skipped: paths.length - created, paths: paths.length }
  }

  async delete(id: bigint) {
    try {
      await this.testsRepository.delete(id)
    } catch (error) {
      // P2025: record to delete does not exist (e.g. deleted concurrently)
      if (error instanceof RecordNotFoundError) {
        throw new NotFoundException('Automated test not found')
      }
      throw error
    }
    return { deleted: true, id }
  }
}
