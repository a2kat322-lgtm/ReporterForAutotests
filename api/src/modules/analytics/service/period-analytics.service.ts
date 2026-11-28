import { Injectable } from '@nestjs/common'
import { dayEnd, dayStart } from '../../../common/dates/day-range'
import { PeriodsService } from '../../periods/service/periods.service'
import { ReportsRepository } from '../../reports/repository/reports.repository'
import { ResultsRepository } from '../../results/repository/results.repository'
import { RunSummaryWithMessage } from '../../results/dto/run-summary'
import { TestsRepository } from '../../tests/repository/tests.repository'
import { PeriodAnalytics } from '../dto/analytics.types'
import { compareReports } from './lib/analytics.utils'
import { buildEntries, fillStatus } from './lib/entries'
import { buildReportRows, collectFailurePaths, collectFlakyPaths } from './lib/report-rows'
import { buildKpi } from './lib/kpi'
import { buildOwners } from './lib/owners'
import { buildSuites } from './lib/suites'
import { buildFailures } from './lib/failures'
import { buildLifecycle } from './lib/lifecycle'
import { buildFailureAging } from './lib/failure-aging'
import { buildMatrix } from './lib/matrix'
import { buildHygiene } from './lib/hygiene'

@Injectable()
export class PeriodAnalyticsService {
  constructor(
    private readonly periodsService: PeriodsService,
    private readonly reportsRepository: ReportsRepository,
    private readonly testsRepository: TestsRepository,
    private readonly resultsRepository: ResultsRepository,
  ) {}

  async getPeriodAnalytics(periodId: bigint): Promise<PeriodAnalytics> {
    const period = await this.periodsService.findById(periodId)
    const environment = period.environment.trim().toLowerCase()
    const periodStart = dayStart(period.startedAt)
    const periodEnd = dayEnd(period.endedAt)

    const [reports, catalog, runsInEnvironment, windowRuns, failureMessages] = await Promise.all([
      this.reportsRepository.findByPeriodId(periodId),
      this.testsRepository.findForEnvironment(environment, period.workspaceId),
      // The circuit filter runs in SQL: runs of other environments are counted,
      // not loaded. They are only needed as a hygiene counter.
      this.resultsRepository.findRunsCoveringWindow(
        period.workspaceId,
        periodStart,
        periodEnd,
        environment,
      ),
      this.resultsRepository.countRunsCoveringWindow(period.workspaceId, periodStart, periodEnd),
      // Failure signatures are the only analytics that need the failure text,
      // and they only need it for failed/broken runs.
      this.resultsRepository.findFailureMessages(period.workspaceId, periodStart, periodEnd, environment),
    ])

    const orderedReports = [...reports].sort(compareReports)
    const visibleCatalog = catalog.filter((test) => test.visible)
    const environmentRuns: RunSummaryWithMessage[] = runsInEnvironment
      .map((run) => {
        const message = failureMessages.get(run.id.toString())
        return message === undefined ? run : { ...run, message }
      })
      .sort((left, right) => right.startDate.valueOf() - left.startDate.valueOf())
    const visiblePaths = new Set(visibleCatalog.map((test) => test.resultPath))

    const entries = buildEntries(orderedReports, environmentRuns)
    for (const entry of entries) fillStatus(entry, visibleCatalog)

    const reportRows = buildReportRows(entries, visibleCatalog, environmentRuns)
    const flakyPaths = collectFlakyPaths(environmentRuns, visiblePaths)
    const failurePaths = collectFailurePaths(environmentRuns, visiblePaths)

    return {
      period,
      kpi: buildKpi(reportRows, visibleCatalog, environmentRuns, flakyPaths, entries),
      reports: reportRows,
      matrix: buildMatrix(entries, visibleCatalog, failurePaths, flakyPaths),
      owners: buildOwners(visibleCatalog, entries, flakyPaths),
      suites: buildSuites(visibleCatalog, entries),
      failures: buildFailures(environmentRuns),
      lifecycle: buildLifecycle(visibleCatalog, environmentRuns),
      failureAging: buildFailureAging(visibleCatalog, environmentRuns, dayEnd(period.endedAt)),
      hygiene: buildHygiene(windowRuns, environmentRuns, new Set(catalog.map((test) => test.resultPath)), orderedReports),
    }
  }
}
