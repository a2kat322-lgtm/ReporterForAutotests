import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { RecordNotFoundError } from '../../../common/database/errors'
import { parseDateOnly } from '../../../common/dates/day-range'
import { CreatePeriodDto } from '../dto/create-period.dto'
import { UpdatePeriodDto } from '../dto/update-period.dto'
import { PeriodsRepository } from '../repository/periods.repository'

@Injectable()
export class PeriodsService {
  constructor(private readonly periodsRepository: PeriodsRepository) {}

  findAll(workspaceId?: bigint) {
    return this.periodsRepository.findAll(workspaceId)
  }

  async findById(id: bigint) {
    const period = await this.periodsRepository.findById(id)
    if (!period) throw new NotFoundException('Period not found')
    return period
  }

  async create(dto: CreatePeriodDto) {
    const startedAt = new Date(`${dto.startedAt}T00:00:00.000Z`)
    const endedAt = new Date(`${dto.endedAt}T00:00:00.000Z`)
    if (Number.isNaN(startedAt.valueOf()) || Number.isNaN(endedAt.valueOf()) || endedAt < startedAt) {
      throw new BadRequestException('End date cannot be before start date')
    }
    const environment = dto.environment.trim().toLowerCase()
    return this.periodsRepository.create({ ...dto, environment }, startedAt, endedAt)
  }

  /** Partial update: omitted fields keep their stored values. */
  async update(id: bigint, dto: UpdatePeriodDto) {
    const period = await this.findById(id)
    const startedAt = dto.startedAt ? parseDateOnly(dto.startedAt) : period.startedAt
    const endedAt = dto.endedAt ? parseDateOnly(dto.endedAt) : period.endedAt
    if (Number.isNaN(startedAt.valueOf()) || Number.isNaN(endedAt.valueOf()) || endedAt < startedAt) {
      throw new BadRequestException('End date cannot be before start date')
    }
    // Shrinking the period would leave its reports outside the period window.
    const reportsOutside = await this.periodsRepository.countReportsOutsideRange(id, startedAt, endedAt)
    if (reportsOutside > 0) {
      throw new BadRequestException('Period dates must include the date range of all its reports')
    }
    const environment = dto.environment ? dto.environment.trim().toLowerCase() : period.environment
    try {
      return await this.periodsRepository.update(id, { name: dto.name ?? period.name, environment, startedAt, endedAt })
    } catch (error) {
      // P2025: record was deleted between the lookup and the update.
      if (error instanceof RecordNotFoundError) {
        throw new NotFoundException('Period not found')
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
      await this.periodsRepository.delete(id)
    } catch (error) {
      // P2025: record to delete does not exist (e.g. deleted concurrently)
      if (error instanceof RecordNotFoundError) {
        throw new NotFoundException('Period not found')
      }
      throw error
    }
    return { deleted: true, id }
  }
}
