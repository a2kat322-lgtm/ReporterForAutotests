import { Injectable } from '@nestjs/common'
import { desc, eq } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { Period, periods, ReportSchedule, reportSchedules, reports } from '../../../common/database/schema'
import { RangeBoundary } from '../../../common/dates/day-range'
import { CreatePeriodDto } from '../dto/create-period.dto'

/** A period with its optional automatic report schedule. */
export type PeriodWithSchedule = Period & { schedule: ReportSchedule | null }

@Injectable()
export class PeriodsRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Periods of one workspace (or all). The LEFT JOIN keeps unscheduled periods. */
  findAll(workspaceId?: bigint): Promise<PeriodWithSchedule[]> {
    return this.database.db
      .select({ period: periods, schedule: reportSchedules })
      .from(periods)
      .leftJoin(reportSchedules, eq(reportSchedules.periodId, periods.id))
      .where(workspaceId == null ? undefined : eq(periods.workspaceId, workspaceId))
      .orderBy(desc(periods.createdAt))
      .then((rows) => rows.map((row) => ({ ...row.period, schedule: row.schedule })))
  }

  async findById(id: bigint): Promise<PeriodWithSchedule | null> {
    const rows = await this.database.db
      .select({ period: periods, schedule: reportSchedules })
      .from(periods)
      .leftJoin(reportSchedules, eq(reportSchedules.periodId, periods.id))
      .where(eq(periods.id, id))
      .limit(1)
    const row = rows[0]
    return row ? { ...row.period, schedule: row.schedule } : null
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
