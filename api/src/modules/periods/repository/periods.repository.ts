import { Injectable } from '@nestjs/common'
import { and, count, desc, eq, gt, lt, or } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { periods, reports } from '../../../common/database/schema'
import { CreatePeriodDto } from '../dto/create-period.dto'

@Injectable()
export class PeriodsRepository {
  constructor(private readonly database: DatabaseService) {}

  findAll(workspaceId?: bigint) {
    return this.database.db
      .select()
      .from(periods)
      .where(workspaceId == null ? undefined : eq(periods.workspaceId, workspaceId))
      .orderBy(desc(periods.createdAt))
  }

  async findById(id: bigint) {
    const rows = await this.database.db.select().from(periods).where(eq(periods.id, id)).limit(1)
    return rows[0] ?? null
  }

  async create(dto: CreatePeriodDto, startedAt: Date, endedAt: Date) {
    const rows = await this.database.db
      .insert(periods)
      .values({
        workspaceId: BigInt(dto.workspaceId),
        name: dto.name,
        environment: dto.environment,
        startedAt,
        endedAt,
        updatedAt: new Date(),
      })
      .returning()
    return rows[0]
  }

  async update(id: bigint, data: { name: string; environment: string; startedAt: Date; endedAt: Date }) {
    const rows = await this.database.db
      .update(periods)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(periods.id, id))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Period not found')
    return rows[0]
  }

  async countReportsOutsideRange(periodId: bigint, startedAt: Date, endedAt: Date) {
    const rows = await this.database.db
      .select({ count: count() })
      .from(reports)
      .where(and(eq(reports.periodId, periodId), or(lt(reports.startDate, startedAt), gt(reports.endDate, endedAt))))
    return Number(rows[0]?.count ?? 0)
  }

  async delete(id: bigint) {
    const rows = await this.database.db.delete(periods).where(eq(periods.id, id)).returning({ id: periods.id })
    if (!rows[0]) throw new RecordNotFoundError('Period not found')
    return rows[0]
  }
}
