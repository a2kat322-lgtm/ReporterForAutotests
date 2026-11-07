import { Injectable } from '@nestjs/common'
import { PrismaService } from '../../../common/database/prisma.service'

@Injectable()
export class WorkspacesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.workspace.findMany({ orderBy: { createdAt: 'asc' } })
  }

  findById(id: bigint) {
    return this.prisma.workspace.findUnique({ where: { id } })
  }

  /** Canonical name lookup (lowercase + trimmed). */
  findByName(name: string) {
    return this.prisma.workspace.findUnique({ where: { name } })
  }

  create(name: string) {
    return this.prisma.workspace.create({ data: { name } })
  }

  /**
   * Deletes the workspace; PostgreSQL cascades phases, reports, catalog,
   * environments, launches, runs and their details. The counts are read just
   * before the delete and are informational (the UI shows them in the success
   * message). They stay outside a transaction on purpose: a large cascade may
   * exceed Prisma's interactive-transaction timeout.
   */
  async deleteWithResultCounts(id: bigint) {
    const runs = await this.prisma.testResult.count({ where: { workspaceId: id } })
    const details = await this.prisma.testResultDetail.count({ where: { result: { workspaceId: id } } })
    await this.prisma.workspace.delete({ where: { id } })
    return { runs, details }
  }
}
