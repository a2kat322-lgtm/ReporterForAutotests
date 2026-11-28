import { Injectable } from '@nestjs/common'
import { desc, eq, SQL } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { Period, periods, Report, reports } from '../../../common/database/schema'
import { RangeBoundary } from '../../../common/dates/day-range'
import { CreateReportDto } from '../dto/create-report.dto'

export type ReportWithPeriod = Report & { period: Period }

@Injectable()
export class ReportsRepository {
  constructor(private readonly database: DatabaseService) {}

  /** `include: { period: true }` equivalent: the report row plus its period. */
  private async findWithPeriod(where: SQL | undefined) {
    const rows = await this.database.db
      .select({ report: reports, period: periods })
      .from(reports)
      .innerJoin(periods, eq(reports.periodId, periods.id))
      .where(where)
      .limit(1)
    const row = rows[0]
    return row ? ({ ...row.report, period: row.period } satisfies ReportWithPeriod) : null
  }

  findById(id: bigint) {
    return this.findWithPeriod(eq(reports.id, id))
  }

  findByPeriodId(periodId: bigint) {
    return this.database.db.select().from(reports).where(eq(reports.periodId, periodId)).orderBy(desc(reports.createdAt))
  }

  findPeriodWithReports(id: bigint) {
    return this.findWithPeriod(eq(reports.id, id))
  }

  async createForPeriod(periodId: bigint, dto: CreateReportDto, start: RangeBoundary, end: RangeBoundary) {
    const rows = await this.database.db
      .insert(reports)
      .values({
        name: dto.name,
        startDate: start.date,
        startTime: start.time,
        endDate: end.date,
        endTime: end.time,
        periodId,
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
