import { Injectable } from '@nestjs/common'
import { rangeEnd, rangeStart } from '../../../common/dates/day-range'
import { FeedbackInheritanceIndex } from '../../../common/feedback/feedback-inheritance'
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
    const periodStart = rangeStart(period.startedAt, period.startedAtTime)
    const periodEnd = rangeEnd(period.endedAt, period.endedAtTime)

    const [reports, catalog, runsInEnvironment, failureMessages] = await Promise.all([
      this.reportsRepository.findByPeriodId(periodId),
      // Period catalog: only tests that actually ran somewhere in the period.
      this.testsRepository.findForEnvironment(environment, period.workspaceId, periodStart, periodEnd),
      this.resultsRepository.findRunsCoveringWindow(
        period.workspaceId,
        periodStart,
        periodEnd,
        environment,
      ),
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

    // The report view carries feedback of the same error over from an earlier
    // report. Analysis coverage must follow the same rule, otherwise a
    // carried-over failure still counts as unanalyzed in the period.
    const inheritance = new FeedbackInheritanceIndex()
    const runsByEnd = [...environmentRuns].sort((left, right) => left.endDate.valueOf() - right.endDate.valueOf())
    let inheritedUpTo = 0
    for (const entry of entries) {
      while (inheritedUpTo < runsByEnd.length && runsByEnd[inheritedUpTo].endDate < entry.start) {
        inheritance.add(runsByEnd[inheritedUpTo])
        inheritedUpTo += 1
      }
      for (const [path, run] of entry.selected) {
        const feedback = inheritance.lookup(run)
        if (!feedback) continue
        entry.selected.set(path, { ...run, ...feedback })
      }
    }

    // Flakiness comes from the report results, not from individual runs: a test
    // that failed and then passed on a rerun inside one report is not flaky in
    // the period, because that report shows `passed`.
    const flakyPaths = collectFlakyPaths(entries, visiblePaths)
    const failurePaths = collectFailurePaths(environmentRuns, visiblePaths)
    const reportRows = buildReportRows(entries, visibleCatalog, flakyPaths)

    return {
      period,
      kpi: buildKpi(reportRows, visibleCatalog, environmentRuns, flakyPaths, entries),
      reports: reportRows,
      matrix: buildMatrix(entries, visibleCatalog, failurePaths, flakyPaths),
      owners: buildOwners(visibleCatalog, entries, flakyPaths),
      suites: buildSuites(visibleCatalog, entries),
      failures: buildFailures(environmentRuns),
      lifecycle: buildLifecycle(visibleCatalog, environmentRuns),
      failureAging: buildFailureAging(visibleCatalog, environmentRuns, periodStart, periodEnd),
    }
  }
}
