import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { RecordNotFoundError, isUniqueViolation } from '../../../common/database/errors'
import { CreateWorkspaceDto } from '../dto/create-workspace.dto'
import { WorkspacesRepository } from '../repository/workspaces.repository'

@Injectable()
export class WorkspacesService {
  constructor(private readonly workspacesRepository: WorkspacesRepository) {}

  findAll() {
    return this.workspacesRepository.findAll()
  }

  async findById(id: bigint) {
    const workspace = await this.workspacesRepository.findById(id)
    if (!workspace) throw new NotFoundException('Workspace not found')
    return workspace
  }

  async create(dto: CreateWorkspaceDto) {
    return this.createUnique(this.normalizeName(dto.name))
  }

  /**
   * Workspace names keep the casing they were created with (`MyApp` stays
   * `MyApp`); only the surrounding whitespace is trimmed. Lookups ignore case —
   * see `WorkspacesRepository.findByName`.
   */
  normalizeName(name: string) {
    return name.trim()
  }

  private async createUnique(name: string) {
    const existing = await this.workspacesRepository.findByName(name)
    if (existing) throw new ConflictException(`Workspace "${existing.name}" already exists`)
    try {
      return await this.workspacesRepository.create(name)
    } catch (error) {
      // A concurrent request created the same name after the check above.
      if (isUniqueViolation(error)) throw new ConflictException(`Workspace "${name}" already exists`)
      throw error
    }
  }

  /**
   * Resolve a workspace by name, creating it on first use (the automation
   * system may post runs for a project that has no workspace yet).
   */
  async findOrCreateByName(name: string) {
    const normalized = this.normalizeName(name)
    const existing = await this.workspacesRepository.findByName(normalized)
    if (existing) return existing
    try {
      return await this.workspacesRepository.create(normalized)
    } catch (error) {
      // P2002: unique violation — a concurrent ingest created it first.
      if (isUniqueViolation(error)) {
        const winner = await this.workspacesRepository.findByName(normalized)
        if (winner) return winner
      }
      throw error
    }
  }

  async delete(id: bigint) {
    try {
      const { runs, details } = await this.workspacesRepository.deleteWithResultCounts(id)
      return { deleted: true, id, deletedRuns: runs, deletedDetails: details }
    } catch (error) {
      if (error instanceof RecordNotFoundError) {
        throw new NotFoundException('Workspace not found')
      }
      throw error
    }
  }
}
