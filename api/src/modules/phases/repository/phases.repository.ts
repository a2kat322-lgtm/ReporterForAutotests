import { Injectable } from '@nestjs/common'
import { and, count, desc, eq, gt, lt, or } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { RecordNotFoundError } from '../../../common/database/errors'
import { phases, reports } from '../../../common/database/schema'
import { CreatePhaseDto } from '../dto/create-phase.dto'

@Injectable()
export class PhasesRepository {
  constructor(private readonly database: DatabaseService) {}

  findAll(workspaceId?: bigint) {
    return this.database.db
      .select()
      .from(phases)
      .where(workspaceId == null ? undefined : eq(phases.workspaceId, workspaceId))
      .orderBy(desc(phases.createdAt))
  }

  async findById(id: bigint) {
    const rows = await this.database.db.select().from(phases).where(eq(phases.id, id)).limit(1)
    return rows[0] ?? null
  }

  async create(dto: CreatePhaseDto, startedAt: Date, endedAt: Date) {
    const rows = await this.database.db
      .insert(phases)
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
      .update(phases)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(phases.id, id))
      .returning()
    if (!rows[0]) throw new RecordNotFoundError('Phase not found')
    return rows[0]
  }

  async countReportsOutsideRange(phaseId: bigint, startedAt: Date, endedAt: Date) {
    const rows = await this.database.db
      .select({ count: count() })
      .from(reports)
      .where(and(eq(reports.phaseId, phaseId), or(lt(reports.startDate, startedAt), gt(reports.endDate, endedAt))))
    return Number(rows[0]?.count ?? 0)
  }

  async delete(id: bigint) {
    const rows = await this.database.db.delete(phases).where(eq(phases.id, id)).returning({ id: phases.id })
    if (!rows[0]) throw new RecordNotFoundError('Phase not found')
    return rows[0]
  }
}
