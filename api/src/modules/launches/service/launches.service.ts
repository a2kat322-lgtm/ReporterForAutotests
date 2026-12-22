import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { TestStatus } from '../../../common/database/enums'
import { AllureLaunch } from '../../../common/database/schema'
import { ResultsRepository } from '../../results/repository/results.repository'
import { RunSummary } from '../../results/dto/run-summary'
import { LaunchDetail, LaunchRunRow, LaunchStatusCounts, LaunchSummary } from '../dto/launch.dto'
import { LaunchesRepository } from '../repository/launches.repository'

const MAX_LAUNCH_ID_LENGTH = 128
const FAILURE_STATUSES: TestStatus[] = [TestStatus.failed, TestStatus.broken]

/** Run row plus the Allure worker labels selected only by the launch page. */
type LaunchRun = RunSummary & { host: string | null; thread: string | null }

function emptyCounts(): LaunchStatusCounts {
  return { passed: 0, failed: 0, broken: 0, skipped: 0 }
}

function warningList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

@Injectable()
export class LaunchesService {
  constructor(
    private readonly launchesRepository: LaunchesRepository,
    private readonly resultsRepository: ResultsRepository,
  ) {}

  /** The history table: every uploaded archive of the workspace, newest first. */
  async findAll(workspaceId?: bigint): Promise<LaunchSummary[]> {
    const launches = await this.launchesRepository.findAll(workspaceId)
    if (!launches.length) return []

    const grouped = await this.launchesRepository.statusCounts(launches.map((launch) => launch.id))
    const byLaunch = new Map<string, LaunchStatusCounts>()
    for (const row of grouped) {
      if (!row.launchId) continue
      const counts = byLaunch.get(row.launchId) ?? emptyCounts()
      counts[row.status] = Number(row.count)
      byLaunch.set(row.launchId, counts)
    }
    return launches.map((launch) => this.toSummary(launch, byLaunch.get(launch.id) ?? emptyCounts()))
  }

  /**
   * One launch with its tests. This is the page a history row opens: the rows
   * are not merged with the catalog and hidden catalog tests stay visible,
   * because the page answers "what did this archive report", not "what is the
   * current state of the test catalog".
   *
   * Allure writes one result file per retry, so the archive of a single launch
   * may hold several runs of the same `path`. Like the Allure report, the page
   * shows one row per test: the row describes the chronologically last attempt,
   * and earlier attempts travel with it in `attempts`.
   */
  async findOne(launchId: string): Promise<LaunchDetail> {
    const id = launchId.trim()
    if (!id || id.length > MAX_LAUNCH_ID_LENGTH) {
      throw new BadRequestException(`launchId must be 1..${MAX_LAUNCH_ID_LENGTH} characters long`)
    }

    const launch = await this.launchesRepository.findById(id)
    if (!launch) throw new NotFoundException('Launch not found')

    const runs = await this.launchesRepository.findRuns(id)
    const attemptsByPath = new Map<string, LaunchRun[]>()
    for (const run of runs) {
      const attempts = attemptsByPath.get(run.path)
      if (attempts) attempts.push(run)
      else attemptsByPath.set(run.path, [run])
    }

    // One row per test, its attempts oldest first. The map keeps the order the
    // repository returned (suite, case, start date), so the list stays stable.
    const chains = [...attemptsByPath.values()].map((attempts) => [...attempts].sort((left, right) => (
      left.startDate.valueOf() - right.startDate.valueOf()
      || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
    )))
    const lastAttempts = chains.map((attempts) => attempts[attempts.length - 1])
    const failureIds = lastAttempts
      .filter((run) => FAILURE_STATUSES.includes(run.status))
      .map((run) => run.id)
    const messages = await this.resultsRepository.findMessagesByIds(failureIds)

    const counts = emptyCounts()
    const results: LaunchRunRow[] = chains.map((attempts) => {
      const last = attempts[attempts.length - 1]
      counts[last.status] += 1
      return {
        rowKey: Number(last.id),
        resultId: Number(last.id),
        path: last.path,
        name: last.displayName || last.caseName || last.path,
        suiteName: last.suiteName,
        caseName: last.caseName,
        displayName: last.displayName,
        classDisplayName: last.classDisplayName,
        epic: last.epic,
        owner: last.owner,
        circuit: last.circuit,
        host: last.host,
        thread: last.thread,
        message: messages.get(last.id.toString()) ?? null,
        failureReason: last.failureReason,
        failureComment: last.failureComment,
        status: last.status,
        startDate: last.startDate,
        endDate: last.endDate,
        durationMs: Math.max(0, last.endDate.getTime() - last.startDate.getTime()),
        tags: Array.isArray(last.tags) ? last.tags.map((tag) => String(tag)) : [],
        // The archive registers every path it contains in the catalog, so a row
        // of a launch is normally catalogued; the flag only hides the "not
        // registered" hint in the case table.
        inCatalog: true,
        attempts: attempts.map((run) => ({
          resultId: Number(run.id),
          status: run.status,
          startDate: run.startDate,
          endDate: run.endDate,
          durationMs: Math.max(0, run.endDate.getTime() - run.startDate.getTime()),
          host: run.host,
          thread: run.thread,
        })),
      }
    })

    return { launch: this.toSummary(launch, counts), results }
  }

  private toSummary(launch: AllureLaunch, counts: LaunchStatusCounts): LaunchSummary {
    const startedAt = launch.startedAt
    const finishedAt = launch.finishedAt
    return {
      id: launch.id,
      workspaceId: launch.workspaceId,
      environment: launch.environment,
      origin: launch.origin,
      projectName: launch.projectName,
      fileName: launch.fileName,
      archives: launch.archives,
      imported: launch.imported,
      enriched: launch.enriched,
      duplicates: launch.duplicates,
      totalResults: launch.totalResults,
      attachments: launch.attachments,
      catalogCreated: launch.catalogCreated,
      warnings: warningList(launch.warnings),
      startedAt,
      finishedAt,
      durationMs: startedAt && finishedAt ? Math.max(0, finishedAt.getTime() - startedAt.getTime()) : null,
      createdAt: launch.createdAt,
      updatedAt: launch.updatedAt,
      counts,
      total: counts.passed + counts.failed + counts.broken + counts.skipped,
    }
  }
}
