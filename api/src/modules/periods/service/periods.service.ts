import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { RecordNotFoundError } from '../../../common/database/errors'
import { RangeBoundary, parseRangeBoundary, rangeEnd, rangeStart } from '../../../common/dates/day-range'
import { CreatePeriodDto } from '../dto/create-period.dto'
import { UpdatePeriodDto } from '../dto/update-period.dto'
import { PeriodsRepository } from '../repository/periods.repository'

const INVALID_WINDOW = 'Start and end must be YYYY-MM-DD or YYYY-MM-DDTHH:mm dates'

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
    const started = parseRangeBoundary(dto.startedAt)
    const ended = parseRangeBoundary(dto.endedAt)
    if (!started || !ended) throw new BadRequestException(INVALID_WINDOW)
    if (rangeEnd(ended.date, ended.time) < rangeStart(started.date, started.time)) {
      throw new BadRequestException('End date cannot be before start date')
    }
    const environment = dto.environment.trim().toLowerCase()
    const period = await this.periodsRepository.create({ ...dto, environment }, started, ended)
    // A new period cannot be scheduled yet; the payload keeps the shape stable.
    return { ...period, schedule: null }
  }

  /** Partial update: omitted fields keep their stored values. */
  async update(id: bigint, dto: UpdatePeriodDto) {
    const period = await this.findById(id)
    const started: RangeBoundary | null = dto.startedAt
      ? parseRangeBoundary(dto.startedAt)
      : { date: period.startedAt, time: period.startedAtTime }
    const ended: RangeBoundary | null = dto.endedAt
      ? parseRangeBoundary(dto.endedAt)
      : { date: period.endedAt, time: period.endedAtTime }
    if (!started || !ended) throw new BadRequestException(INVALID_WINDOW)
    const windowStart = rangeStart(started.date, started.time)
    const windowEnd = rangeEnd(ended.date, ended.time)
    if (windowEnd < windowStart) {
      throw new BadRequestException('End date cannot be before start date')
    }
    // Shrinking the period would leave its reports outside the period window.
    const reportsOutside = (await this.periodsRepository.findReportBounds(id)).some(
      (bounds) =>
        rangeStart(bounds.startDate, bounds.startTime) < windowStart
        || rangeEnd(bounds.endDate, bounds.endTime) > windowEnd,
    )
    if (reportsOutside) {
      throw new BadRequestException('Period dates must include the date range of all its reports')
    }
    const environment = dto.environment ? dto.environment.trim().toLowerCase() : period.environment
    try {
      const updated = await this.periodsRepository.update(id, {
        name: dto.name ?? period.name,
        environment,
        started,
        ended,
      })
      // The schedule is untouched by this update, so the fetched one is current.
      return { ...updated, schedule: period.schedule }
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
