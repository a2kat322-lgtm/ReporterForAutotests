import { BadRequestException, Injectable } from '@nestjs/common'
import { and, eq, sql } from 'drizzle-orm'
import { dateInZone, parseDateOnly, parseDateTime } from '../../../common/dates/day-range'
import { DatabaseService } from '../../../common/database/database.service'
import { TestStatus } from '../../../common/database/enums'
import { periods, reports, testResultDetails, testResults, workspaces } from '../../../common/database/schema'

export interface LegacyPeriod {
  id: unknown
  name?: string
  environment?: string
  startedAt?: string
  endedAt?: string
}

export interface LegacyReport {
  id: unknown
  periodId?: unknown
  name?: string
  author?: string
  createdAt?: string
}

export interface LegacyResult {
  reportId?: unknown
  automatedTestId?: string
  name?: string
  status?: string
  lastRunAt?: string
  errorMessage?: string | null
}

export interface LegacyImportPayload {
  periods: LegacyPeriod[]
  reports: LegacyReport[]
  results: LegacyResult[]
}

// Legacy rows used a `running` status that the run contract no longer has.
const LEGACY_STATUS_MAP: Record<string, TestStatus> = {
  passed: TestStatus.passed,
  failed: TestStatus.failed,
  broken: TestStatus.broken,
  skipped: TestStatus.skipped,
}

@Injectable()
export class ImportRepository {
  constructor(private readonly database: DatabaseService) {}

  executeImport(body: LegacyImportPayload) {
    return this.database.db.transaction(async (tx) => {
      // Legacy imports have no project identity: they land in the default workspace.
      // The lookup ignores case, so a manually created `Default` is reused instead of
      // producing a second workspace that differs only in casing.
      const existingWorkspace = await tx
        .select()
        .from(workspaces)
        .where(sql`lower(${workspaces.name}) = 'default'`)
        .limit(1)
      const defaultWorkspace = existingWorkspace[0]
        ?? (await tx.insert(workspaces).values({ name: 'default', updatedAt: new Date() }).returning())[0]
      const workspaceId = defaultWorkspace.id

      const periodIds = new Map<unknown, bigint>()
      for (const period of body.periods) {
        const environment = period?.environment
        const startedAt = new Date(`${period?.startedAt}T00:00:00.000Z`)
        const endedAt = new Date(`${period?.endedAt}T00:00:00.000Z`)
        if (
          !period?.name
          || typeof environment !== 'string'
          || !environment.trim()
          || Number.isNaN(startedAt.valueOf())
          || Number.isNaN(endedAt.valueOf())
          || endedAt < startedAt
        ) {
          throw new BadRequestException('Invalid legacy period')
        }
        const existing = await tx
          .select({ id: periods.id })
          .from(periods)
          .where(and(eq(periods.name, period.name), eq(periods.startedAt, startedAt), eq(periods.workspaceId, workspaceId)))
          .limit(1)
        const saved = existing[0]
          ?? (await tx
            .insert(periods)
            .values({
              workspaceId,
              name: period.name,
              environment: environment.trim().toLowerCase(),
              startedAt,
              endedAt,
              updatedAt: new Date(),
            })
            .returning())[0]
        periodIds.set(period.id, saved.id)
      }

      const reportIds = new Map<unknown, { id: bigint; createdAt: Date }>()
      for (const report of body.reports) {
        const periodId = periodIds.get(report.periodId)
        if (!periodId || !report.name) throw new BadRequestException('Legacy report references an unknown period')
        const createdAt = (report.createdAt ? parseDateTime(report.createdAt) : null) ?? new Date()
        // A legacy report is dated by the calendar day it was created on in the
        // application time zone, not by the UTC day of the timestamp.
        const startDate = parseDateOnly(dateInZone(createdAt))
        const endDate = startDate
        const existing = await tx
          .select({ id: reports.id, createdAt: reports.createdAt })
          .from(reports)
          .where(and(eq(reports.periodId, periodId), eq(reports.name, report.name)))
          .limit(1)
        const saved = existing[0]
          ?? (await tx
            .insert(reports)
            .values({
              periodId,
              name: report.name,
              author: report.author || 'Imported',
              createdAt,
              startDate,
              endDate,
              updatedAt: new Date(),
            })
            .returning({ id: reports.id, createdAt: reports.createdAt }))[0]
        reportIds.set(report.id, { id: saved.id, createdAt: saved.createdAt })
      }

      let importedResults = 0
      let skippedResults = 0
      for (const result of body.results) {
        const report = reportIds.get(result.reportId)
        const status = result.status ? LEGACY_STATUS_MAP[result.status] : undefined
        // Rows without a known status (legacy `running`) or without an identity are skipped:
        // the run contract cannot represent them, and inventing a status would corrupt the data.
        if (!report || !result.automatedTestId || !status) {
          skippedResults += 1
          continue
        }
        const ranAt = result.lastRunAt ? parseDateTime(result.lastRunAt) : report.createdAt
        if (!ranAt || Number.isNaN(ranAt.valueOf())) {
          skippedResults += 1
          continue
        }
        const path = result.automatedTestId.slice(0, 300)
        const existing = await tx
          .select({ id: testResults.id })
          .from(testResults)
          .where(and(eq(testResults.workspaceId, workspaceId), eq(testResults.path, path), eq(testResults.startDate, ranAt)))
          .limit(1)
        if (existing[0]) {
          skippedResults += 1
          continue
        }
        const created = await tx
          .insert(testResults)
          .values({
            workspaceId,
            projectName: defaultWorkspace.name,
            path,
            caseName: result.name?.slice(0, 300) ?? null,
            status,
            startDate: ranAt,
            endDate: ranAt,
            tags: [],
            updatedAt: new Date(),
          })
          .returning({ id: testResults.id })
        const message = result.errorMessage ?? null
        if (message) {
          await tx.insert(testResultDetails).values({ resultId: created[0].id, message })
        }
        importedResults += 1
      }

      return { imported: true, periods: periodIds.size, reports: reportIds.size, results: importedResults, skippedResults }
    })
  }
}
