import { Injectable } from '@nestjs/common'
import { and, asc, count, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import {
  NewTestResult,
  NewTestResultDetail,
  TestResult,
  TestResultUpdate,
  testResultDetails,
  testResults,
} from '../../../common/database/schema'
import { withoutUndefined } from '../../../common/database/utils'

export interface MergeCandidate {
  id: bigint
  path: string
  startDate: Date
  status: TestResult['status']
  message: string | null
  suiteName: string | null
  caseName: string | null
  displayName: string | null
  classDisplayName: string | null
  epic: string | null
  owner: string | null
  tags: unknown
}

/**
 * Cold part of a run. The importer builds it for every parsed result and the
 * repository writes it to `TestResultDetail` next to the run row.
 */
export interface DetailData {
  message?: string | null
  steps?: unknown
  /** Allure `before` fixtures (setup), kept out of `steps`. */
  beforeSteps?: unknown
  /** Allure `after` fixtures (teardown), kept out of `steps`. */
  afterSteps?: unknown
  attachments?: unknown
  parameters?: unknown
  links?: unknown
  statusDetails?: unknown
}

export interface ImportedRun {
  /** Row of `TestResult` (hot columns only). */
  result: Omit<NewTestResult, 'updatedAt'>
  /** Detail row; `null` when the run carries neither failure text nor Allure detail. */
  detail: DetailData | null
}

const BATCH_SIZE = 500
/** PostgreSQL bind-parameter budget for `externalId IN (...)`. */
const ID_CHUNK = 5000

@Injectable()
export class AllureRepository {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Inserts imported runs in batches. The unique `(workspaceId, externalId)`
   * index plus `onConflictDoNothing` make a repeated upload of the same archive
   * a no-op.
   *
   * Batches keep the statement below the PostgreSQL bind-parameter limit
   * (65535): ~20 columns per row means a single 2000-row INSERT would already be
   * close, and a bigger archive would fail outright.
   *
   * The detail rows are written after the run rows because they need the
   * generated ids. Ids are resolved through `externalId` (not "rows just
   * inserted"), so a repeated upload also completes a detail row that a previous,
   * interrupted import left missing.
   */
  async createMany(workspaceId: bigint, runs: ImportedRun[]) {
    const keyed = runs.filter((run) => run.result.externalId != null)
    const unkeyed = runs.filter((run) => run.result.externalId == null)
    let count = 0

    for (let index = 0; index < keyed.length; index += BATCH_SIZE) {
      const batch = keyed.slice(index, index + BATCH_SIZE)
      const inserted = await this.database.db
        .insert(testResults)
        .values(batch.map((run) => ({ ...run.result, updatedAt: new Date() })))
        .onConflictDoNothing({ target: [testResults.workspaceId, testResults.externalId] })
        .returning({ id: testResults.id })
      count += inserted.length
    }

    const idByExternalId = await this.resolveIds(
      workspaceId,
      keyed.map((run) => run.result.externalId as string),
    )
    await this.backfillDisplayNames(workspaceId, keyed)
    const details: NewTestResultDetail[] = []
    for (const run of keyed) {
      if (!run.detail) continue
      const resultId = idByExternalId.get(run.result.externalId as string)
      if (resultId == null) continue
      details.push(this.toDetailRow(resultId, run.detail))
    }
    await this.insertDetails(details)

    // Rows without an Allure uuid cannot be matched back by key, so they are
    // inserted one by one to obtain their ids. Allure always writes a uuid; this
    // is the fallback for hand-made archives.
    for (const run of unkeyed) {
      const saved = await this.database.db
        .insert(testResults)
        .values({ ...run.result, updatedAt: new Date() })
        .returning({ id: testResults.id })
      const resultId = saved[0].id
      if (run.detail) {
        await this.database.db.insert(testResultDetails).values(this.toDetailRow(resultId, run.detail))
      }
      count += 1
    }

    return { count }
  }

  /**
   * A repeated archive upload is a duplicate, but an older import may not have
   * stored `@DisplayName` yet. Fill only missing display fields so the original
   * status, timing and an already-known custom title stay untouched.
   */
  private async backfillDisplayNames(workspaceId: bigint, runs: ImportedRun[]) {
    const rows = runs
      .map((run) => ({
        externalId: run.result.externalId,
        displayName: run.result.displayName ?? null,
        classDisplayName: run.result.classDisplayName ?? null,
      }))
      .filter((row) => row.externalId != null && (row.displayName != null || row.classDisplayName != null))
    for (let index = 0; index < rows.length; index += BATCH_SIZE) {
      const chunk = rows.slice(index, index + BATCH_SIZE)
      const values = sql.join(
        chunk.map((row) => sql`(${row.externalId}::varchar(128), ${row.displayName}::varchar(300), ${row.classDisplayName}::varchar(200))`),
        sql`, `,
      )
      await this.database.run(sql`
        UPDATE "TestResult" AS result
        SET "displayName" = COALESCE(result."displayName", source."displayName"),
            "classDisplayName" = COALESCE(result."classDisplayName", source."classDisplayName")
        FROM (VALUES ${values}) AS source("externalId", "displayName", "classDisplayName")
        WHERE result."workspaceId" = ${workspaceId}
          AND result."externalId" = source."externalId"
      `)
    }
  }

  private async resolveIds(workspaceId: bigint, externalIds: string[]) {
    const idByExternalId = new Map<string, bigint>()
    for (let index = 0; index < externalIds.length; index += ID_CHUNK) {
      const rows = await this.database.db
        .select({ id: testResults.id, externalId: testResults.externalId })
        .from(testResults)
        .where(
          and(
            eq(testResults.workspaceId, workspaceId),
            inArray(testResults.externalId, externalIds.slice(index, index + ID_CHUNK)),
          ),
        )
      for (const row of rows) {
        if (row.externalId) idByExternalId.set(row.externalId, row.id)
      }
    }
    return idByExternalId
  }

  private async insertDetails(details: NewTestResultDetail[]) {
    for (let index = 0; index < details.length; index += BATCH_SIZE) {
      await this.database.db
        .insert(testResultDetails)
        .values(details.slice(index, index + BATCH_SIZE))
        .onConflictDoNothing({ target: testResultDetails.resultId })
    }
  }

  private toDetailRow(resultId: bigint, detail: DetailData): NewTestResultDetail {
    return {
      resultId,
      message: detail.message ?? null,
      steps: detail.steps ?? [],
      beforeSteps: detail.beforeSteps ?? [],
      afterSteps: detail.afterSteps ?? [],
      attachments: detail.attachments ?? [],
      parameters: detail.parameters ?? [],
      links: detail.links ?? [],
      statusDetails: detail.statusDetails,
    }
  }

  /**
   * Runs posted by the automation form (`externalId IS NULL`) that could be the
   * same execution as an imported Allure result. They are enriched instead of
   * duplicated, so the ResultWriter stays the primary channel and the archive
   * only adds steps and attachments to the row the report already shows.
   */
  async findUnlinkedRuns(workspaceId: bigint, circuit: string, from: Date, to: Date): Promise<MergeCandidate[]> {
    const rows = await this.database.db
      .select({
        id: testResults.id,
        path: testResults.path,
        startDate: testResults.startDate,
        status: testResults.status,
        suiteName: testResults.suiteName,
        caseName: testResults.caseName,
        displayName: testResults.displayName,
        classDisplayName: testResults.classDisplayName,
        epic: testResults.epic,
        owner: testResults.owner,
        tags: testResults.tags,
        message: testResultDetails.message,
      })
      .from(testResults)
      .leftJoin(testResultDetails, eq(testResultDetails.resultId, testResults.id))
      .where(
        and(
          eq(testResults.workspaceId, workspaceId),
          eq(testResults.circuit, circuit),
          sql`${testResults.externalId} IS NULL`,
          gte(testResults.startDate, from),
          lte(testResults.startDate, to),
        ),
      )
      .orderBy(asc(testResults.startDate))
    return rows.map(({ message, ...row }) => ({ ...row, message: message ?? null }))
  }

  /**
   * Adds Allure detail to an already reported run: the run row keeps the values
   * the automation system posted, the detail row is created or completed.
   */
  async enrich(id: bigint, result: TestResultUpdate, detail: DetailData) {
    const updateSet = withoutUndefined({ ...result, updatedAt: new Date() })
    const detailSet = withoutUndefined(detail)
    await this.database.db.transaction(async (tx) => {
      await tx.update(testResults).set(updateSet).where(eq(testResults.id, id))
      await tx
        .insert(testResultDetails)
        .values(this.toDetailRow(id, detail))
        .onConflictDoUpdate({ target: testResultDetails.resultId, set: detailSet })
    })
  }

  async countByLaunch(workspaceId: bigint, launchId: string) {
    const rows = await this.database.db
      .select({ count: count() })
      .from(testResults)
      .where(and(eq(testResults.workspaceId, workspaceId), eq(testResults.launchId, launchId)))
    return Number(rows[0]?.count ?? 0)
  }
}
