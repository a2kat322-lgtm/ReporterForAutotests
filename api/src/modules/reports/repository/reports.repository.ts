import { Injectable } from '@nestjs/common'
import { desc, eq, SQL } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { Period, periods, Report, ReportSchedule, reportSchedules, reports } from '../../../common/database/schema'
import { RangeBoundary } from '../../../common/dates/day-range'
import { CreateReportDto } from '../dto/create-report.dto'

/** A report with its period, which in turn carries the period's schedule (or `null`). */
export type ReportWithPeriod = Report & { period: Period & { schedule: ReportSchedule | null } }

/** Author stored on a report created by hand; the period schedule uses its own. */
const DEFAULT_AUTHOR = 'You'

@Injectable()
export class ReportsRepository {
  constructor(private readonly database: DatabaseService) {}

  /** `include: { period: { include: { schedule: true } } }` equivalent. */
  private async findWithPeriod(where: SQL | undefined) {
    const rows = await this.database.db
      .select({ report: reports, period: periods, schedule: reportSchedules })
      .from(reports)
      .innerJoin(periods, eq(reports.periodId, periods.id))
      .leftJoin(reportSchedules, eq(reportSchedules.periodId, periods.id))
      .where(where)
      .limit(1)
    const row = rows[0]
    return row
      ? ({
          ...row.report,
          // Gives the report view the same period payload as `GET /periods`.
          period: { ...row.period, schedule: row.schedule },
        } satisfies ReportWithPeriod)
      : null
  }

  findById(id: bigint) {
    return this.findWithPeriod(eq(reports.id, id))
  }

  findByPeriodId(periodId: bigint) {
    return this.database.db.select().from(reports).where(eq(reports.periodId, periodId)).orderBy(desc(reports.createdAt))
  }

  async createForPeriod(
    periodId: bigint,
    dto: CreateReportDto,
    start: RangeBoundary,
    end: RangeBoundary,
    author: string = DEFAULT_AUTHOR,
  ) {
    const rows = await this.database.db
      .insert(reports)
      .values({
        name: dto.name,
        startDate: start.date,
        startTime: start.time,
        endDate: end.date,
        endTime: end.time,
        periodId,
        author,
        updatedAt: new Date(),
      })
      .returning()
    return rows[0]
  }

  async update(id: bigint, data: { name: string; start: RangeBoundary; end: RangeBoundary }) {
    const rows = await this.database.db
      .update(reports)
      .set({
        name: data.name,
        startDate: data.start.date,
        startTime: data.start.time,
        endDate: data.end.date,
        endTime: data.end.time,
        updatedAt: new Date(),
      })
      .where(eq(reports.id, id))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Report not found')
    return rows[0]
  }

  async delete(id: bigint) {
    const rows = await this.database.db.delete(reports).where(eq(reports.id, id)).returning({ id: reports.id })
    if (!rows[0]) throw new RecordNotFoundError('Report not found')
    return rows[0]
  }
}
