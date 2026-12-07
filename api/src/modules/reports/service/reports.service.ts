import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { RecordNotFoundError, isUniqueViolation } from '../../../common/database/errors'
import { FeedbackInheritanceIndex } from '../../../common/feedback/feedback-inheritance'
import { PeriodsService } from '../../periods/service/periods.service'
import { ResultsRepository } from '../../results/repository/results.repository'
import { ReportResultRow } from '../../results/dto/run-payload'
import { RunSummary } from '../../results/dto/run-summary'
import { TestsRepository } from '../../tests/repository/tests.repository'
import { CreateReportDto } from '../dto/create-report.dto'
import { UpdateReportDto } from '../dto/update-report.dto'
import { UpdateResultFeedbackDto } from '../dto/update-result-feedback.dto'
import { UpdateResultsFeedbackDto } from '../dto/update-results-feedback.dto'
import { ReportsRepository } from '../repository/reports.repository'
import { RangeBoundary, parseRangeBoundary, rangeEnd, rangeStart } from '../../../common/dates/day-range'
import { toRow } from './report-view.utils'

const INVALID_WINDOW = 'Start and end must be YYYY-MM-DD or YYYY-MM-DDTHH:mm dates'

@Injectable()
export class ReportsService {
  constructor(
    private readonly reportsRepository: ReportsRepository,
    private readonly periodsService: PeriodsService,
    private readonly resultsRepository: ResultsRepository,
    private readonly testsRepository: TestsRepository,
  ) {}

  async findById(id: bigint) {
    const report = await this.reportsRepository.findById(id)
    if (!report) throw new NotFoundException('Report not found')
    return report
  }

  async findByPeriodId(periodId: bigint) {
    await this.periodsService.ensureExists(periodId)
    return this.reportsRepository.findByPeriodId(periodId)
  }

  async findResultsByPeriodId(periodId: bigint) {
    const period = await this.periodsService.findById(periodId)
    const reports = await this.reportsRepository.findByPeriodId(periodId)
    if (!reports.length) return []

    const periodStart = new Date(
      Math.min(...reports.map((report) => rangeStart(report.startDate, report.startTime).getTime())),
    )
    const periodEnd = new Date(
      Math.max(...reports.map((report) => rangeEnd(report.endDate, report.endTime).getTime())),
    )
    const environment = period.environment.trim()
    const [catalog, runs] = await Promise.all([
      this.testsRepository.findForEnvironment(environment, period.workspaceId),
      this.resultsRepository.findRunsCoveringWindow(period.workspaceId, periodStart, periodEnd, environment),
    ])
    const visibleCatalog = catalog.filter((test) => test.visible)

    const passedAcrossReports = new Set<string>()
    const executedAcrossReports = new Set<string>()
    const reportSummaries = reports.map((report) => {
      const start = rangeStart(report.startDate, report.startTime)
      const end = rangeEnd(report.endDate, report.endTime)
      const latestRunByPath = new Map<string, RunSummary>()
      for (const run of runs) {
        if (run.startDate > end || run.endDate < start) continue
        const current = latestRunByPath.get(run.path)
        if (!current || (current.status !== 'passed' && run.status === 'passed')) {
          latestRunByPath.set(run.path, run)
        }
      }
      // Only tests that actually ran in this report's window are counted: the
      // report no longer pads itself with catalog entries that never executed.
      const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
      let total = 0
      for (const test of visibleCatalog) {
        const run = latestRunByPath.get(test.resultPath)
        if (!run) continue
        if (counts[run.status] !== undefined) counts[run.status] += 1
        total += 1
        executedAcrossReports.add(test.resultPath)
        if (run.status === 'passed') passedAcrossReports.add(test.resultPath)
      }
      return { reportId: report.id, counts, total }
    })

    return {
      reportSummaries,
      cumulative: { passed: passedAcrossReports.size, total: executedAcrossReports.size },
    }
  }

  /**
   * Creates a report in the period. `author` marks a manual report (`You`, the
   * column default) or an automated one; the period schedule passes its own.
   */
  async createForPeriod(periodId: bigint, dto: CreateReportDto, author?: string) {
    const period = await this.periodsService.findById(periodId)
    const start = parseRangeBoundary(dto.startDate)
    const end = parseRangeBoundary(dto.endDate)
    if (!start || !end) throw new BadRequestException(INVALID_WINDOW)
    const startInstant = rangeStart(start.date, start.time)
    const endInstant = rangeEnd(end.date, end.time)
    if (endInstant < startInstant) {
      throw new BadRequestException('End date cannot be before start date')
    }
    if (
      startInstant < rangeStart(period.startedAt, period.startedAtTime)
      || endInstant > rangeEnd(period.endedAt, period.endedAtTime)
    ) {
      throw new BadRequestException('Report dates must be within the period date range')
    }
    try {
      return await this.reportsRepository.createForPeriod(periodId, dto, start, end, author)
    } catch (error) {
      throw this.toHttpError(error)
    }
  }

  /** Partial update: omitted fields keep their stored values. */
  async update(id: bigint, dto: UpdateReportDto) {
    const report = await this.findById(id)
    const start: RangeBoundary | null = dto.startDate
      ? parseRangeBoundary(dto.startDate)
      : { date: report.startDate, time: report.startTime }
    const end: RangeBoundary | null = dto.endDate
      ? parseRangeBoundary(dto.endDate)
      : { date: report.endDate, time: report.endTime }
    if (!start || !end) throw new BadRequestException(INVALID_WINDOW)
    const startInstant = rangeStart(start.date, start.time)
    const endInstant = rangeEnd(end.date, end.time)
    if (endInstant < startInstant) {
      throw new BadRequestException('End date cannot be before start date')
    }
    if (
      startInstant < rangeStart(report.period.startedAt, report.period.startedAtTime)
      || endInstant > rangeEnd(report.period.endedAt, report.period.endedAtTime)
    ) {
      throw new BadRequestException('Report dates must be within the period date range')
    }
    try {
      return await this.reportsRepository.update(id, { name: dto.name ?? report.name, start, end })
    } catch (error) {
      throw this.toHttpError(error)
    }
  }

  /** Maps database errors callers can trigger to HTTP ones, so no DB text leaks. */
  private toHttpError(error: unknown) {
    if (isUniqueViolation(error)) return new ConflictException('Report with this name already exists in the period')
    if (error instanceof RecordNotFoundError) return new NotFoundException('Report not found')
    return error
  }

  async delete(id: bigint) {
    try {
      await this.reportsRepository.delete(id)
    } catch (error) {
      // P2025: record to delete does not exist (e.g. deleted concurrently)
      if (error instanceof RecordNotFoundError) {
        throw new NotFoundException('Report not found')
      }
      throw error
    }
    return { deleted: true, id }
  }

  async updateResultFeedback(resultId: bigint, dto: UpdateResultFeedbackDto) {
    const result = await this.resultsRepository.findById(resultId)
    if (!result) throw new NotFoundException('Test result not found')
    if (result.status !== 'failed' && result.status !== 'broken') {
      throw new BadRequestException('Feedback can only be added to failed or broken tests')
    }
    return this.resultsRepository.updateFeedback(resultId, {
      failureReason: dto.failureReason?.trim() || null,
      failureComment: dto.failureComment?.trim() || null,
    })
  }

  /**
   * Bulk feedback for one error group: the report view sends every failed/broken
   * run with the same normalized message, so the reason and comment are written
   * in one statement. Non-failure ids are ignored; `updated` reports the count.
   */
  async updateResultsFeedback(dto: UpdateResultsFeedbackDto) {
    const updated = await this.resultsRepository.updateFeedbackMany(
      dto.resultIds.map((id) => BigInt(id)),
      {
        failureReason: dto.failureReason?.trim() || null,
        failureComment: dto.failureComment?.trim() || null,
      },
    )
    return { updated }
  }

  /**
   * The report view: only visible catalog tests that have a run in the report's
   * inclusive window. The catalog is not padded with tests that never executed
   * in the window, so every row is backed by at least one run.
   */
  async findResults(id: bigint): Promise<ReportResultRow[]> {
    const report = await this.findById(id)
    const environment = report.period.environment.trim()
    const start = rangeStart(report.startDate, report.startTime)
    const end = rangeEnd(report.endDate, report.endTime)
    const periodStart = rangeStart(report.period.startedAt, report.period.startedAtTime)
    const [catalog, runs, analyzedFailures] = await Promise.all([
      this.testsRepository.findForEnvironment(environment, report.period.workspaceId, start, end),
      this.resultsRepository.findRunsCoveringWindow(report.period.workspaceId, start, end, environment),
      // Analyzed failures that ended before this report. They feed the carried-over
      // feedback below; runs without a reaction can never be a source.
      this.resultsRepository.findAnalyzedFailures(report.period.workspaceId, periodStart, start, environment),
    ])

    const latestRunByPath = new Map<string, RunSummary>()
    const runsByPath = new Map<string, RunSummary[]>()
    for (const run of runs) {
      const pathRuns = runsByPath.get(run.path)
      if (pathRuns) pathRuns.push(run)
      else runsByPath.set(run.path, [run])

      const current = latestRunByPath.get(run.path)
      // runs are sorted by startDate desc; keep a passing run so a later
      // failure does not override an earlier pass in the report view.
      if (!current || (current.status !== 'passed' && run.status === 'passed')) {
        latestRunByPath.set(run.path, run)
      }
    }

    // Only the selected run and the chronologically latest run of a path are
    // displayed with their failure text, so the message is read for at most two
    // rows per path instead of every row of the window.
    const messageIds = new Map<string, bigint>()
    for (const test of catalog) {
      const pathRuns = runsByPath.get(test.resultPath)
      if (!test.visible || !pathRuns?.length) continue
      const selected = latestRunByPath.get(test.resultPath)
      if (selected) messageIds.set(selected.id.toString(), selected.id)
      messageIds.set(pathRuns[0].id.toString(), pathRuns[0].id)
    }
    const messages = await this.resultsRepository.findMessagesByIds([...messageIds.values()])

    const rows: ReportResultRow[] = []
    for (const test of catalog) {
      // Hidden catalog tests are excluded from the report, including their runs.
      if (!test.visible) continue
      const run = latestRunByPath.get(test.resultPath)
      const pathRuns = runsByPath.get(test.resultPath) ?? []
      rows.push(toRow(test, run ?? null, pathRuns, messages))
    }

    // The nearest earlier analyzed failure of the same test with the same
    // normalized error carries its reason and comment into this report. Own
    // feedback wins; there is no separate "cleared" marker, so after clearing
    // both fields the carried-over value is shown again on the next read.
    const inheritance = new FeedbackInheritanceIndex()
    for (const run of analyzedFailures) inheritance.add(run)

    for (const row of rows) {
      const feedback = inheritance.lookup({
        path: row.path,
        status: row.status,
        message: row.message,
        failureReason: row.failureReason,
        failureComment: row.failureComment,
      })
      if (!feedback) continue
      row.failureReason = feedback.failureReason
      row.failureComment = feedback.failureComment
    }

    return rows
  }
}
