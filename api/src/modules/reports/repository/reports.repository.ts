import { Injectable } from '@nestjs/common'
import { desc, eq, SQL } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { Phase, phases, Report, reports } from '../../../common/database/schema'
import { CreateReportDto } from '../dto/create-report.dto'

export type ReportWithPhase = Report & { phase: Phase }

@Injectable()
export class ReportsRepository {
  constructor(private readonly database: DatabaseService) {}

  /** `include: { phase: true }` equivalent: the report row plus its phase. */
  private async findWithPhase(where: SQL | undefined) {
    const rows = await this.database.db
      .select({ report: reports, phase: phases })
      .from(reports)
      .innerJoin(phases, eq(reports.phaseId, phases.id))
      .where(where)
      .limit(1)
    const row = rows[0]
    return row ? ({ ...row.report, phase: row.phase } satisfies ReportWithPhase) : null
  }

  findById(id: bigint) {
    return this.findWithPhase(eq(reports.id, id))
  }

  findByPhaseId(phaseId: bigint) {
    return this.database.db.select().from(reports).where(eq(reports.phaseId, phaseId)).orderBy(desc(reports.createdAt))
  }

  findPhaseWithReports(id: bigint) {
    return this.findWithPhase(eq(reports.id, id))
  }

  async createForPhase(phaseId: bigint, dto: CreateReportDto, startDate: Date, endDate: Date) {
    const rows = await this.database.db
      .insert(reports)
      .values({
        name: dto.name,
        startDate,
        endDate,
        phaseId,
        updatedAt: new Date(),
      })
      .returning()
    return rows[0]
  }

  async update(id: bigint, data: { name: string; startDate: Date; endDate: Date }) {
    const rows = await this.database.db
      .update(reports)
      .set({ ...data, updatedAt: new Date() })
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
