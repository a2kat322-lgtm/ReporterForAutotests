import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PhasesService } from '../../phases/service/phases.service'
import { ResultsRepository } from '../../results/repository/results.repository'
import { ReportResultRow } from '../../results/dto/run-payload'
import { RunSummary } from '../../results/dto/run-summary'
import { TestsRepository } from '../../tests/repository/tests.repository'
import { CreateReportDto } from '../dto/create-report.dto'
import { UpdateReportDto } from '../dto/update-report.dto'
import { UpdateResultFeedbackDto } from '../dto/update-result-feedback.dto'
import { ReportsRepository } from '../repository/reports.repository'
import { dayEnd, dayStart, parseDateOnly } from '../../../common/dates/day-range'
import { toRow } from './report-view.utils'

@Injectable()
export class ReportsService {
  constructor(
    private readonly reportsRepository: ReportsRepository,
    private readonly phasesService: PhasesService,
    private readonly resultsRepository: ResultsRepository,
    private readonly testsRepository: TestsRepository,
  ) {}

  async findById(id: bigint) {
    const report = await this.reportsRepository.findById(id)
    if (!report) throw new NotFoundException('Report not found')
    return report
  }

  async findByPhaseId(phaseId: bigint) {
    await this.phasesService.ensureExists(phaseId)
    return this.reportsRepository.findByPhaseId(phaseId)
  }

  async findResultsByPhaseId(phaseId: bigint) {
    const phase = await this.phasesService.findById(phaseId)
    const reports = await this.reportsRepository.findByPhaseId(phaseId)
    if (!reports.length) return []

    const periodStart = dayStart(new Date(Math.min(...reports.map((report) => report.startDate.getTime()))))
    const periodEnd = dayEnd(new Date(Math.max(...reports.map((report) => report.endDate.getTime()))))
    const environment = phase.environment.trim()
    const [catalog, runs] = await Promise.all([
      this.testsRepository.findForEnvironment(environment, phase.workspaceId),
      this.resultsRepository.findRunsCoveringWindow(phase.workspaceId, periodStart, periodEnd, environment),
    ])
    const visibleCatalog = catalog.filter((test) => test.visible)

    const passedAcrossReports = new Set<string>()
    const reportSummaries = reports.map((report) => {
      const start = dayStart(report.startDate)
      const end = dayEnd(report.endDate)
      const latestRunByPath = new Map<string, RunSummary>()
      for (const run of runs) {
        if (run.startDate > end || run.endDate < start) continue
        const current = latestRunByPath.get(run.path)
        if (!current || (current.status !== 'passed' && run.status === 'passed')) {
          latestRunByPath.set(run.path, run)
        }
      }
      const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, no_run: 0 }
      for (const test of visibleCatalog) {
        const status = latestRunByPath.get(test.resultPath)?.status ?? 'no_run'
        if (counts[status] !== undefined) counts[status] += 1
        if (status === 'passed') passedAcrossReports.add(test.resultPath)
      }
      return { reportId: report.id, counts, total: visibleCatalog.length }
    })

    return {
      reportSummaries,
      cumulative: { passed: passedAcrossReports.size, total: visibleCatalog.length },
    }
  }

  async createForPhase(phaseId: bigint, dto: CreateReportDto) {
    const phase = await this.phasesService.findById(phaseId)
    const startDate = parseDateOnly(dto.startDate)
    const endDate = parseDateOnly(dto.endDate)
    if (Number.isNaN(startDate.valueOf()) || Number.isNaN(endDate.valueOf()) || endDate < startDate) {
      throw new BadRequestException('End date cannot be before start date')
    }
    if (startDate < phase.startedAt || endDate > phase.endedAt) {
      throw new BadRequestException('Report dates must be within the phase date range')
    }
    try {
      return await this.reportsRepository.createForPhase(phaseId, dto, startDate, endDate)
    } catch (error) {
      throw this.toHttpError(error)
    }
  }

  /** Partial update: omitted fields keep their stored values. */
  async update(id: bigint, dto: UpdateReportDto) {
    const report = await this.findById(id)
    const startDate = dto.startDate ? parseDateOnly(dto.startDate) : report.startDate
    const endDate = dto.endDate ? parseDateOnly(dto.endDate) : report.endDate
    if (Number.isNaN(startDate.valueOf()) || Number.isNaN(endDate.valueOf()) || endDate < startDate) {
      throw new BadRequestException('End date cannot be before start date')
    }
    if (startDate < report.phase.startedAt || endDate > report.phase.endedAt) {
      throw new BadRequestException('Report dates must be within the phase date range')
    }
    try {
      return await this.reportsRepository.update(id, { name: dto.name ?? report.name, startDate, endDate })
    } catch (error) {
      throw this.toHttpError(error)
    }
  }

  /** Maps the Prisma errors callers can trigger to HTTP ones, so no DB text leaks. */
  private toHttpError(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') return new ConflictException('Report with this name already exists in the phase')
      if (error.code === 'P2025') return new NotFoundException('Report not found')
    }
    return error
  }

  async delete(id: bigint) {
    try {
      await this.reportsRepository.delete(id)
    } catch (error) {
      // P2025: record to delete does not exist (e.g. deleted concurrently)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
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
   * The report view: every visible catalog test plus runs overlapping the
   * report's inclusive date range. Catalog tests without a matching run are
   * returned with status `no_run`; runs appear only for paths explicitly
   * registered in the catalog. Runs and catalog entries are scoped to the
   * phase's environment; catalog membership comes from explicit Harvest.
   */
  async findResults(id: bigint): Promise<ReportResultRow[]> {
    const report = await this.findById(id)
    const environment = report.phase.environment.trim()
    const [catalog, runs] = await Promise.all([
      this.testsRepository.findForEnvironment(environment, report.phase.workspaceId),
      this.resultsRepository.findRunsCoveringWindow(report.phase.workspaceId, dayStart(report.startDate), dayEnd(report.endDate), environment),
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
    return rows
  }
}
