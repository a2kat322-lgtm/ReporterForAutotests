import { Injectable } from '@nestjs/common'
import { desc, eq } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { periods, reports } from '../../../common/database/schema'
import { RangeBoundary } from '../../../common/dates/day-range'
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

  async create(dto: CreatePeriodDto, started: RangeBoundary, ended: RangeBoundary) {
    const rows = await this.database.db
      .insert(periods)
      .values({
        workspaceId: BigInt(dto.workspaceId),
        name: dto.name,
        environment: dto.environment,
        startedAt: started.date,
        startedAtTime: started.time,
        endedAt: ended.date,
        endedAtTime: ended.time,
        updatedAt: new Date(),
      })
      .returning()
    return rows[0]
  }

  async update(
    id: bigint,
    data: { name: string; environment: string; started: RangeBoundary; ended: RangeBoundary },
  ) {
    const rows = await this.database.db
      .update(periods)
      .set({
        name: data.name,
        environment: data.environment,
        startedAt: data.started.date,
        startedAtTime: data.started.time,
        endedAt: data.ended.date,
        endedAtTime: data.ended.time,
        updatedAt: new Date(),
      })
      .where(eq(periods.id, id))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Period not found')
    return rows[0]
  }

  /** Boundaries of the period's reports, so the service can compare exact windows. */
  findReportBounds(periodId: bigint) {
    return this.database.db
      .select({
        startDate: reports.startDate,
        startTime: reports.startTime,
        endDate: reports.endDate,
        endTime: reports.endTime,
      })
      .from(reports)
      .where(eq(reports.periodId, periodId))
  }

  async delete(id: bigint) {
    const rows = await this.database.db.delete(periods).where(eq(periods.id, id)).returning({ id: periods.id })
    if (!rows[0]) throw new RecordNotFoundError('Period not found')
    return rows[0]
  }
}
