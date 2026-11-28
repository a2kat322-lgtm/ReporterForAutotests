import { Injectable } from '@nestjs/common'
import { and, asc, eq, exists, gte, inArray, lte, sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import {
  AutomatedTest,
  AutomatedTestUpdate,
  automatedTestEnvironments,
  automatedTests,
  testResults,
} from '../../../common/database/schema'
import { CreateAutomatedTestDto } from '../dto/create-automated-test.dto'

@Injectable()
export class TestsRepository {
  constructor(private readonly database: DatabaseService) {}

  findAll(workspaceId?: bigint): Promise<AutomatedTest[]> {
    return this.database.db
      .select()
      .from(automatedTests)
      .where(workspaceId == null ? undefined : eq(automatedTests.workspaceId, workspaceId))
      .orderBy(asc(automatedTests.createdAt))
  }

  /**
   * Catalog entries scoped by workspace and environment. With a window, only
   * tests that have a run of that environment overlapping the window are
   * returned — the same date rule the report uses for its rows.
   */
  findForEnvironment(
    environment: string,
    workspaceId?: bigint,
    windowStart?: Date,
    windowEnd?: Date,
  ): Promise<AutomatedTest[]> {
    const canonical = environment.trim().toLowerCase()
    return this.database.db
      .select()
      .from(automatedTests)
      .where(
        and(
          workspaceId == null ? undefined : eq(automatedTests.workspaceId, workspaceId),
          exists(
            this.database.db
              .select({ one: sql`1` })
              .from(automatedTestEnvironments)
              .where(
                and(
                  eq(automatedTestEnvironments.automatedTestId, automatedTests.id),
                  eq(automatedTestEnvironments.environment, canonical),
                ),
              ),
          ),
          windowStart && windowEnd
            ? exists(
                this.database.db
                  .select({ one: sql`1` })
                  .from(testResults)
                  .where(
                    and(
                      eq(testResults.workspaceId, automatedTests.workspaceId),
                      eq(testResults.path, automatedTests.resultPath),
                      eq(testResults.circuit, canonical),
                      lte(testResults.startDate, windowEnd),
                      gte(testResults.endDate, windowStart),
                    ),
                  ),
              )
            : undefined,
        ),
      )
      .orderBy(asc(automatedTests.createdAt))
  }

  /** Batch-register memberships and create missing catalog rows idempotently. */
  async harvestBatch(
    entries: Array<{
      resultPath: string
      defaultCaseName: string
      defaultSuiteName?: string
      defaultOwner?: string
      tags: string[]
    }>,
    environment: string,
    workspaceId: bigint,
    source = 'harvested',
  ) {
    if (!entries.length) return { created: 0 }
    const canonicalEnvironment = environment.trim().toLowerCase()
    const paths = entries.map((entry) => entry.resultPath)
    return this.database.db.transaction(async (tx) => {
      const before = await tx
        .select({ resultPath: automatedTests.resultPath })
        .from(automatedTests)
        .where(and(eq(automatedTests.workspaceId, workspaceId), inArray(automatedTests.resultPath, paths)))
      await tx
        .insert(automatedTests)
        .values(
          entries.map((entry) => ({
            workspaceId,
            resultPath: entry.resultPath,
            defaultCaseName: entry.defaultCaseName,
            defaultSuiteName: entry.defaultSuiteName,
            defaultOwner: entry.defaultOwner,
            tags: entry.tags,
            source,
            updatedAt: new Date(),
          })),
        )
        .onConflictDoNothing({ target: [automatedTests.workspaceId, automatedTests.resultPath] })
      const tests = await tx
        .select({ id: automatedTests.id })
        .from(automatedTests)
        .where(and(eq(automatedTests.workspaceId, workspaceId), inArray(automatedTests.resultPath, paths)))
      if (tests.length) {
        await tx
          .insert(automatedTestEnvironments)
          .values(tests.map((test) => ({ automatedTestId: test.id, environment: canonicalEnvironment })))
          .onConflictDoNothing()
      }
      return { created: Math.max(0, tests.length - before.length) }
    })
  }

  /** Add one membership; lowercase canonicalization makes this case-insensitive. */
  async addEnvironment(resultPath: string, environment: string, workspaceId?: bigint) {
    const test = await this.database.db
      .select({ id: automatedTests.id })
      .from(automatedTests)
      .where(
        and(
          eq(automatedTests.resultPath, resultPath),
          workspaceId == null ? undefined : eq(automatedTests.workspaceId, workspaceId),
        ),
      )
      .limit(1)
    if (!test[0]) return false
    const inserted = await this.database.db
      .insert(automatedTestEnvironments)
      .values([{ automatedTestId: test[0].id, environment: environment.trim().toLowerCase() }])
      .onConflictDoNothing()
      .returning({ automatedTestId: automatedTestEnvironments.automatedTestId })
    return inserted.length > 0
  }

  async findByResultPath(resultPath: string, workspaceId?: bigint) {
    const rows = await this.database.db
      .select()
      .from(automatedTests)
      .where(
        and(
          eq(automatedTests.resultPath, resultPath),
          workspaceId == null ? undefined : eq(automatedTests.workspaceId, workspaceId),
        ),
      )
      .limit(1)
    return rows[0] ?? null
  }

  create(dto: CreateAutomatedTestDto, source: string, workspaceId: bigint, environment?: string) {
    return this.database.db.transaction(async (tx) => {
      const rows = await tx
        .insert(automatedTests)
        .values({
          workspaceId,
          resultPath: dto.resultPath,
          tags: dto.tags ?? [],
          source,
          updatedAt: new Date(),
        })
        .returning()
      const test = rows[0]
      if (environment?.trim()) {
        await tx.insert(automatedTestEnvironments).values({
          automatedTestId: test.id,
          environment: environment.trim().toLowerCase(),
        })
      }
      return test
    })
  }

  async updateVisibility(resultPaths: string[], visible: boolean, workspaceId: bigint) {
    const updated = await this.database.db
      .update(automatedTests)
      .set({ visible, updatedAt: new Date() })
      .where(and(eq(automatedTests.workspaceId, workspaceId), inArray(automatedTests.resultPath, resultPaths)))
      .returning({ id: automatedTests.id })
    return { count: updated.length }
  }

  async update(resultPath: string, dto: CreateAutomatedTestDto, workspaceId: bigint) {
    const set: AutomatedTestUpdate = {
      fullResponsibility: dto.fullResponsibility ?? null,
      defaultSuiteName: dto.defaultSuiteName ?? null,
      defaultCaseName: dto.defaultCaseName ?? null,
      defaultOwner: dto.defaultOwner ?? null,
      tags: dto.tags ?? [],
      updatedAt: new Date(),
    }
    // undefined keeps the current flag (file imports may omit it)
    if (dto.visible !== undefined) set.visible = dto.visible
    const rows = await this.database.db
      .update(automatedTests)
      .set(set)
      .where(and(eq(automatedTests.workspaceId, workspaceId), eq(automatedTests.resultPath, resultPath)))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Automated test not found')
    return rows[0]
  }

  async delete(id: bigint) {
    const rows = await this.database.db.delete(automatedTests).where(eq(automatedTests.id, id)).returning({ id: automatedTests.id })
    if (!rows[0]) throw new RecordNotFoundError('Automated test not found')
    return rows[0]
  }
}
