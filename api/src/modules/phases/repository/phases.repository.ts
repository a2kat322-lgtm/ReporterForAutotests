import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../common/database/prisma.service'
import { CreatePhaseDto } from '../dto/create-phase.dto'

@Injectable()
export class PhasesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(workspaceId?: bigint) {
    return this.prisma.phase.findMany({ where: workspaceId == null ? {} : { workspaceId }, orderBy: { createdAt: 'desc' } })
  }

  findById(id: bigint) {
    return this.prisma.phase.findUnique({ where: { id } })
  }

  create(dto: CreatePhaseDto, startedAt: Date, endedAt: Date) {
    return this.prisma.phase.create({
      data: { workspaceId: BigInt(dto.workspaceId), name: dto.name, environment: dto.environment, startedAt, endedAt },
    })
  }

  update(id: bigint, data: { name: string; environment: string; startedAt: Date; endedAt: Date }) {
    return this.prisma.phase.update({ where: { id }, data })
  }

  countReportsOutsideRange(phaseId: bigint, startedAt: Date, endedAt: Date) {
    return this.prisma.report.count({
      where: { phaseId, OR: [{ startDate: { lt: startedAt } }, { endDate: { gt: endedAt } }] },
    })
  }

  delete(id: bigint) {
    return this.prisma.phase.delete({ where: { id } })
  }
}
