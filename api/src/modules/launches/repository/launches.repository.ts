import { Injectable } from '@nestjs/common'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { TestStatus } from '../../../common/database/enums'
import { AllureLaunch, allureLaunches, testResults } from '../../../common/database/schema'
import { runSummarySelect } from '../../results/dto/run-summary'
import { LaunchImportRecord } from '../dto/launch.dto'

const MAX_WARNINGS = 100

function warningList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

function earliest(left: Date | null, right: Date | null): Date | null {
  if (!left) return right
  if (!right) return left
  return left < right ? left : right
}

function latest(left: Date | null, right: Date | null): Date | null {
  if (!left) return right
  if (!right) return left
  return left > right ? left : right
}

@Injectable()
export class LaunchesRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Newest uploads first, optionally scoped to one workspace. */
  findAll(workspaceId?: bigint): Promise<AllureLaunch[]> {
    return this.database.db
      .select()
      .from(allureLaunches)
      .where(workspaceId == null ? undefined : eq(allureLaunches.workspaceId, workspaceId))
      .orderBy(desc(allureLaunches.createdAt))
  }

  async findById(id: string): Promise<AllureLaunch | null> {
    const rows = await this.database.db.select().from(allureLaunches).where(eq(allureLaunches.id, id)).limit(1)
    return rows[0] ?? null
  }

  /**
   * Tests a launch ended with, one counter per `path`: a retried test is a
   * single test, so the last attempt decides its status — the same rule the
   * launch report uses for its rows. Without this, an archive with retries
   * would report every attempt as a separate result.
   */
  statusCounts(launchIds: string[]) {
    if (!launchIds.length) return Promise.resolve([])
    const ids = sql.join(launchIds.map((id) => sql`${id}`), sql`, `)
    return this.database.rows<{ launchId: string; status: TestStatus; count: bigint }>(sql`
      SELECT "launchId", "status", count(*)::bigint AS "count"
      FROM (
        SELECT DISTINCT ON ("launchId", "path") "launchId", "path", "status"
        FROM "TestResult"
        WHERE "launchId" IN (${ids})
        ORDER BY "launchId", "path", "startDate" DESC, "id" DESC
      ) AS one_per_test
      GROUP BY "launchId", "status"
    `)
  }

  findRuns(launchId: string) {
    return this.database.db
      .select({ ...runSummarySelect, host: testResults.host, thread: testResults.thread })
      .from(testResults)
      .where(eq(testResults.launchId, launchId))
      .orderBy(asc(testResults.suiteName), asc(testResults.caseName), asc(testResults.startDate))
  }

  /**
   * Writes (or extends) the history row of one launch. A CI run may arrive as
   * several archives sharing `launchId`; counters accumulate, while the run
   * window and the warning list are merged.
   *
   * Called after the runs are stored: the history is bookkeeping and must never
   * be the reason a successful import reports a failure.
   */
  async recordImport(record: LaunchImportRecord): Promise<AllureLaunch> {
    const existingRows = await this.database.db
      .select({
        fileName: allureLaunches.fileName,
        warnings: allureLaunches.warnings,
        startedAt: allureLaunches.startedAt,
        finishedAt: allureLaunches.finishedAt,
        origin: allureLaunches.origin,
      })
      .from(allureLaunches)
      .where(eq(allureLaunches.id, record.id))
      .limit(1)
    const existing = existingRows[0]

    if (!existing) {
      const rows = await this.database.db
        .insert(allureLaunches)
        .values({
          id: record.id,
          workspaceId: record.workspaceId,
          environment: record.environment,
          origin: record.origin,
          projectName: record.projectName,
          fileName: record.fileName,
          archives: 1,
          imported: record.imported,
          enriched: record.enriched,
          duplicates: record.duplicates,
          totalResults: record.totalResults,
          attachments: record.attachments,
          catalogCreated: record.catalogCreated,
          warnings: record.warnings,
          startedAt: record.startedAt,
          finishedAt: record.finishedAt,
          updatedAt: new Date(),
        })
        .returning()
      return rows[0]
    }

    const warnings = [...warningList(existing.warnings), ...record.warnings].slice(0, MAX_WARNINGS)
    const rows = await this.database.db
      .update(allureLaunches)
      .set({
        environment: record.environment,
        // A launch keeps the origin it was first recorded with. `unknown` is
        // the exception: a re-import may fill it with a known origin.
        origin: existing.origin === 'unknown' ? record.origin : existing.origin,
        projectName: record.projectName,
        fileName: record.fileName ?? existing.fileName,
        archives: sql`${allureLaunches.archives} + 1`,
        imported: sql`${allureLaunches.imported} + ${record.imported}`,
        enriched: sql`${allureLaunches.enriched} + ${record.enriched}`,
        duplicates: sql`${allureLaunches.duplicates} + ${record.duplicates}`,
        totalResults: sql`${allureLaunches.totalResults} + ${record.totalResults}`,
        attachments: sql`${allureLaunches.attachments} + ${record.attachments}`,
        catalogCreated: sql`${allureLaunches.catalogCreated} + ${record.catalogCreated}`,
        warnings,
        startedAt: earliest(existing.startedAt, record.startedAt),
        finishedAt: latest(existing.finishedAt, record.finishedAt),
        updatedAt: new Date(),
      })
      .where(eq(allureLaunches.id, record.id))
      .returning()
    return rows[0]
  }
}
