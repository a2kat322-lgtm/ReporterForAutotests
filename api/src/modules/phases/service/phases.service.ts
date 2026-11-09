import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { parseDateOnly } from '../../../common/dates/day-range'
import { CreatePhaseDto } from '../dto/create-phase.dto'
import { UpdatePhaseDto } from '../dto/update-phase.dto'
import { PhasesRepository } from '../repository/phases.repository'

@Injectable()
export class PhasesService {
  constructor(private readonly phasesRepository: PhasesRepository) {}

  findAll(workspaceId?: bigint) {
    return this.phasesRepository.findAll(workspaceId)
  }

  async findById(id: bigint) {
    const phase = await this.phasesRepository.findById(id)
    if (!phase) throw new NotFoundException('Phase not found')
    return phase
  }

  async create(dto: CreatePhaseDto) {
    const startedAt = new Date(`${dto.startedAt}T00:00:00.000Z`)
    const endedAt = new Date(`${dto.endedAt}T00:00:00.000Z`)
    if (Number.isNaN(startedAt.valueOf()) || Number.isNaN(endedAt.valueOf()) || endedAt < startedAt) {
      throw new BadRequestException('End date cannot be before start date')
    }
    const environment = dto.environment.trim().toLowerCase()
    return this.phasesRepository.create({ ...dto, environment }, startedAt, endedAt)
  }

  /** Partial update: omitted fields keep their stored values. */
  async update(id: bigint, dto: UpdatePhaseDto) {
    const phase = await this.findById(id)
    const startedAt = dto.startedAt ? parseDateOnly(dto.startedAt) : phase.startedAt
    const endedAt = dto.endedAt ? parseDateOnly(dto.endedAt) : phase.endedAt
    if (Number.isNaN(startedAt.valueOf()) || Number.isNaN(endedAt.valueOf()) || endedAt < startedAt) {
      throw new BadRequestException('End date cannot be before start date')
    }
    // Shrinking the phase would leave its reports outside the phase window.
    const reportsOutside = await this.phasesRepository.countReportsOutsideRange(id, startedAt, endedAt)
    if (reportsOutside > 0) {
      throw new BadRequestException('Phase dates must include the date range of all its reports')
    }
    const environment = dto.environment ? dto.environment.trim().toLowerCase() : phase.environment
    try {
      return await this.phasesRepository.update(id, { name: dto.name ?? phase.name, environment, startedAt, endedAt })
    } catch (error) {
      // P2025: record was deleted between the lookup and the update.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Phase not found')
      }
      throw error
    }
  }

  async ensureExists(id: bigint) {
    await this.findById(id)
    return id
  }

  async delete(id: bigint) {
    try {
      await this.phasesRepository.delete(id)
    } catch (error) {
      // P2025: record to delete does not exist (e.g. deleted concurrently)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Phase not found')
      }
      throw error
    }
    return { deleted: true, id }
  }
}
