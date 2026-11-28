import { Injectable } from '@nestjs/common'
import { asc, count, eq, sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { testResultDetails, testResults, workspaces } from '../../../common/database/schema'

@Injectable()
export class WorkspacesRepository {
  constructor(private readonly database: DatabaseService) {}

  findAll() {
    return this.database.db.select().from(workspaces).orderBy(asc(workspaces.createdAt))
  }

  async findById(id: bigint) {
    const rows = await this.database.db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1)
    return rows[0] ?? null
  }

  /**
   * Case-insensitive lookup: the stored name keeps the casing it was created
   * with, so `MyApp` is found by `myapp` and vice versa.
   */
  async findByName(name: string) {
    const canonical = name.trim().toLowerCase()
    const rows = await this.database.db
      .select()
      .from(workspaces)
      .where(sql`lower(${workspaces.name}) = ${canonical}`)
      .limit(1)
    return rows[0] ?? null
  }

  async create(name: string) {
    const rows = await this.database.db
      .insert(workspaces)
      .values({ name, updatedAt: new Date() })
      .returning()
    return rows[0]
  }

  /**
   * Deletes the workspace; PostgreSQL cascades periods, reports, catalog,
   * environments, launches, runs and their details. The counts are read just
   * before the delete and are informational (the UI shows them in the success
   * message).
   */
  async deleteWithResultCounts(id: bigint) {
    const runRows = await this.database.db
      .select({ count: count() })
      .from(testResults)
      .where(eq(testResults.workspaceId, id))
    const detailRows = await this.database.db
      .select({ count: count() })
      .from(testResultDetails)
      .innerJoin(testResults, eq(testResultDetails.resultId, testResults.id))
      .where(eq(testResults.workspaceId, id))
    const deleted = await this.database.db.delete(workspaces).where(eq(workspaces.id, id)).returning({ id: workspaces.id })
    if (!deleted[0]) throw new RecordNotFoundError('Workspace not found')
    return { runs: Number(runRows[0]?.count ?? 0), details: Number(detailRows[0]?.count ?? 0) }
  }
}
