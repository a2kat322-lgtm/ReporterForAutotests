import { Injectable } from '@nestjs/common'
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, lte, max, or, sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { testResultDetails, testResults } from '../../../common/database/schema'
import { TestStatus } from '../../../common/database/enums'
import { NormalizedRun } from '../dto/run-payload'
import { RunSummary, RunSummaryWithMessage, runSummarySelect } from '../dto/run-summary'

/** Statuses whose failure text is needed by the failure analytics. */
const FAILURE_STATUSES: TestStatus[] = [TestStatus.failed, TestStatus.broken]

/**
 * Allure 3 writes the `before`/`after` fixtures of a test as ordinary steps
 * named `Before: …` / `After: …` in the result, unlike Allure 2, which puts
 * them into a container. Rows imported before containers were supported keep
 * that shape, so the details endpoint moves such steps into the fixture arrays
 * it already returns; otherwise setup and teardown would be listed as part of
 * the test body.
 */
const FIXTURE_STEP_PATTERN = /^\s*(before|after)\s*:\s*/i

interface SplitSteps {
  steps: unknown[]
  before: unknown[]
  after: unknown[]
}

/** Splits `Before: …` / `After: …` steps out of the top-level step list. */
function splitFixtureSteps(value: unknown): SplitSteps {
  const result: SplitSteps = { steps: [], before: [], after: [] }
  if (!Array.isArray(value)) return result
  for (const step of value) {
    const name = step && typeof step === 'object' ? (step as { name?: unknown }).name : null
    if (typeof name !== 'string') {
      result.steps.push(step)
      continue
    }
    const match = FIXTURE_STEP_PATTERN.exec(name)
    if (!match) {
      result.steps.push(step)
      continue
    }
    // The section header already says "before"/"after", so the marker is
    // dropped from the step name.
    const target = match[1].toLowerCase() === 'before' ? result.before : result.after
    target.push({ ...(step as Record<string, unknown>), name: name.slice(match[0].length) })
  }
  return result
}

@Injectable()
export class ResultsRepository {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Inserts the run and, when it carries a failure message, its cold detail row.
   * Both writes are one transaction so a run never ends up with a half-written
   * detail.
   */
  create(run: NormalizedRun) {
    const { message, ...rest } = run
    return this.database.db.transaction(async (tx) => {
      const saved = await tx
        .insert(testResults)
        .values({ ...rest, updatedAt: new Date() })
        .returning()
      const result = saved[0]
      if (message) {
        await tx.insert(testResultDetails).values({ resultId: result.id, message })
      }
      return result
    })
  }

  /**
   * Batch variant of `create`: one INSERT for every run plus one INSERT for the
   * failure messages, both in a single transaction. PostgreSQL returns the rows
   * of a multi-row VALUES insert in the order of the VALUES list, so the detail
   * rows are zipped with the input runs by index.
   *
   * The caller caps a batch at 1000 runs, which keeps the statement well below
   * the 65535 bind-parameter limit (~13 parameters per row).
   */
  createMany(runs: NormalizedRun[]) {
    if (!runs.length) return Promise.resolve([])
    const updatedAt = new Date()
    return this.database.db.transaction(async (tx) => {
      const saved = await tx
        .insert(testResults)
        .values(runs.map(({ message, ...run }) => ({ ...run, updatedAt })))
        .returning({
          id: testResults.id,
          path: testResults.path,
          status: testResults.status,
          workspaceId: testResults.workspaceId,
          projectName: testResults.projectName,
        })
      const details = saved.flatMap((row, index) => {
        const message = runs[index]?.message
        return message ? [{ resultId: row.id, message }] : []
      })
      if (details.length) {
        await tx.insert(testResultDetails).values(details)
      }
      return saved
    })
  }

  /**
   * One run with the detail the drawer needs. The API contract is unchanged:
   * the split into `TestResultDetail` is an internal storage decision, so the
   * merged object keeps `message`, `steps`, `beforeSteps`, `afterSteps`,
   * `attachments`, `parameters`, `links` and `statusDetails` as flat fields.
   *
   * `beforeSteps`/`afterSteps` merge two sources: the container fixtures stored
   * by the importer and the inline `Before: …`/`After: …` steps of Allure 3
   * archives (see `splitFixtureSteps`).
   */
  async findById(id: bigint) {
    const rows = await this.database.db
      .select({ result: testResults, detail: testResultDetails })
      .from(testResults)
      .leftJoin(testResultDetails, eq(testResultDetails.resultId, testResults.id))
      .where(eq(testResults.id, id))
      .limit(1)
    const row = rows[0]
    if (!row) return null
    const { detail } = row
    const split = splitFixtureSteps(detail?.steps)
    const storedBefore = Array.isArray(detail?.beforeSteps) ? detail.beforeSteps : []
    const storedAfter = Array.isArray(detail?.afterSteps) ? detail.afterSteps : []
    return {
      ...row.result,
      message: detail?.message ?? null,
      steps: split.steps,
      beforeSteps: [...storedBefore, ...split.before],
      afterSteps: [...storedAfter, ...split.after],
      attachments: detail?.attachments ?? [],
      parameters: detail?.parameters ?? [],
      links: detail?.links ?? [],
      statusDetails: detail?.statusDetails ?? null,
    }
  }

  async updateFeedback(id: bigint, data: { failureReason: string | null; failureComment: string | null }) {
    const rows = await this.database.db
      .update(testResults)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(testResults.id, id))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Test result not found')
    return rows[0]
  }

  /**
   * Bulk variant of `updateFeedback`: one statement for a whole error group.
   * Only failed/broken runs are touched, so a passed row passed in by mistake is
   * left as is; the returned count is what actually changed.
   */
  async updateFeedbackMany(ids: bigint[], data: { failureReason: string | null; failureComment: string | null }) {
    const unique = [...new Set(ids)]
    if (!unique.length) return 0
    const rows = await this.database.db
      .update(testResults)
      .set({ ...data, updatedAt: new Date() })
      .where(and(inArray(testResults.id, unique), inArray(testResults.status, FAILURE_STATUSES)))
      .returning({ id: testResults.id })
    return rows.length
  }

  /**
   * Runs whose [startDate, endDate] window overlaps the inclusive report period,
   * using an interval-overlap (&&) scan backed by the GiST index on
   * tstzrange(startDate, endDate). When `environment` is set, only runs whose
   * canonical (lowercase) circuit matches it are returned. Runs are always
   * scoped to `workspaceId`.
   *
   * Columns are listed explicitly (not `SELECT *`): the failure text lives in
   * `TestResultDetail` and must not travel with every report load.
   */
  async findRunsCoveringWindow(
    workspaceId: bigint,
    periodStart: Date,
    periodEnd: Date,
    environment?: string,
  ): Promise<RunSummary[]> {
    const circuit = environment?.trim().toLowerCase()
    const rows = await this.database.rows<RunSummary>(sql`
      SELECT "id", "workspaceId", "projectName", "path", "suiteName", "caseName",
             "displayName", "classDisplayName", "status",
             "epic", "owner", "circuit", "failureReason", "failureComment",
             "startDate", "endDate", "tags", "externalId", "launchId", "createdAt", "updatedAt"
      FROM "TestResult"
      WHERE "workspaceId" = ${workspaceId}
        AND tstzrange("startDate", "endDate", '[]') && tstzrange(${periodStart}, ${periodEnd}, '[]')
        ${circuit ? sql`AND "circuit" = ${circuit}` : sql``}
      ORDER BY "startDate" DESC
    `)
    return rows
  }

  /**
   * Failure text for a known set of runs. Report rows need the message of the
   * selected and of the latest run only, so this is a small lookup by primary
   * key instead of a column on the run scan.
   */
  async findMessagesByIds(ids: bigint[]) {
    if (!ids.length) return new Map<string, string | null>()
    const rows = await this.database.db
      .select({ resultId: testResultDetails.resultId, message: testResultDetails.message })
      .from(testResultDetails)
      .where(inArray(testResultDetails.resultId, ids))
    return new Map(rows.map((row) => [row.resultId.toString(), row.message]))
  }

  /**
   * Failure text of failed/broken runs in the window. Failure analytics groups
   * these messages into signatures; no other run needs its message there, so the
   * heavy column is loaded for the failing subset only.
   */
  async findFailureMessages(workspaceId: bigint, periodStart: Date, periodEnd: Date, environment?: string) {
    const circuit = environment?.trim().toLowerCase()
    const rows = await this.database.db
      .select({ id: testResults.id, message: testResultDetails.message })
      .from(testResults)
      .leftJoin(testResultDetails, eq(testResultDetails.resultId, testResults.id))
      .where(
        and(
          eq(testResults.workspaceId, workspaceId),
          inArray(testResults.status, FAILURE_STATUSES),
          lte(testResults.startDate, periodEnd),
          gte(testResults.endDate, periodStart),
          circuit ? eq(testResults.circuit, circuit) : undefined,
        ),
      )
    return new Map(rows.map((row) => [row.id.toString(), row.message ?? null]))
  }

  /**
   * Analyzed failures that ended before `before` inside the period, with their
   * failure text. The report view uses them as the source of carried-over
   * feedback, so only the runs that already have a reaction are loaded.
   */
  async findAnalyzedFailures(
    workspaceId: bigint,
    periodStart: Date,
    before: Date,
    environment?: string,
  ): Promise<RunSummaryWithMessage[]> {
    const circuit = environment?.trim().toLowerCase()
    return this.database.db
      .select({ ...runSummarySelect, message: testResultDetails.message })
      .from(testResults)
      .leftJoin(testResultDetails, eq(testResultDetails.resultId, testResults.id))
      .where(
        and(
          eq(testResults.workspaceId, workspaceId),
          inArray(testResults.status, FAILURE_STATUSES),
          gte(testResults.endDate, periodStart),
          lt(testResults.endDate, before),
          or(isNotNull(testResults.failureReason), isNotNull(testResults.failureComment)),
          circuit ? eq(testResults.circuit, circuit) : undefined,
        ),
      )
      .orderBy(desc(testResults.startDate), desc(testResults.id))
  }

  /**
   * Distinct paths seen in runs overlapping the inclusive harvest period.
   * When `environment` is set, only runs whose circuit matches it (exact, lowercase) count.
   */
  async findDistinctPaths(workspaceId: bigint, periodStart?: Date, periodEnd?: Date, environment?: string) {
    const circuit = environment?.trim().toLowerCase()
    return this.database.db
      .select({ path: testResults.path, count: count(), maxStartDate: max(testResults.startDate) })
      .from(testResults)
      .where(
        and(
          eq(testResults.workspaceId, workspaceId),
          periodStart && periodEnd ? lte(testResults.startDate, periodEnd) : undefined,
          periodStart && periodEnd ? gte(testResults.endDate, periodStart) : undefined,
          circuit ? eq(testResults.circuit, circuit) : undefined,
        ),
      )
      .groupBy(testResults.path)
  }

  findLatestRunPerPath(
    workspaceId: bigint,
    paths: string[],
    periodStart?: Date,
    periodEnd?: Date,
    environment?: string,
  ) {
    const circuit = environment?.trim().toLowerCase()
    return this.database.db
      .select(runSummarySelect)
      .from(testResults)
      .where(
        and(
          eq(testResults.workspaceId, workspaceId),
          inArray(testResults.path, paths),
          periodStart && periodEnd ? lte(testResults.startDate, periodEnd) : undefined,
          periodStart && periodEnd ? gte(testResults.endDate, periodStart) : undefined,
          circuit ? eq(testResults.circuit, circuit) : undefined,
        ),
      )
      .orderBy(desc(testResults.startDate)) as Promise<RunSummary[]>
  }
}
