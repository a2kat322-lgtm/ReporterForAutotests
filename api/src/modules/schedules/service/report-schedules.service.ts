import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { rangeEnd, rangeStart } from '../../../common/dates/day-range'
import { Period, ReportSchedule } from '../../../common/database/schema'
import { PeriodsService } from '../../periods/service/periods.service'
import { ReportsService } from '../../reports/service/reports.service'
import { UpsertReportScheduleDto } from '../dto/upsert-report-schedule.dto'
import { ReportSchedulesRepository } from '../repository/report-schedules.repository'
import { nextOccurrence, renderReportName, windowFor } from '../report-schedule.utils'

/** Author of a report the runner created, so automated reports stay recognisable. */
const SCHEDULE_AUTHOR = 'Расписание'
/** A colliding template tries ` (2)`, ` (3)`… names before giving up. */
const NAME_ATTEMPTS = 5
/** One tick creates at most this many reports: an outage must not flood the database. */
const DUE_LIMIT = 25

/**
 * Automatic report creation for one period.
 *
 * The schedule stores the next occurrence only; the runner ([generateDue]) is
 * the single writer: it claims an occurrence by moving `nextRunAt`, creates the
 * report for the window that ends there, and records the outcome. Turning the
 * end of the period into `enabled = false` is what stops a schedule; nothing is
 * deleted automatically.
 */
@Injectable()
export class ReportSchedulesService {
  private readonly logger = new Logger(ReportSchedulesService.name)
  private readonly runnerEnabled: boolean
  /** Set while a tick runs, so two ticks cannot overlap on one instance. */
  private running = false

  constructor(
    private readonly repository: ReportSchedulesRepository,
    private readonly periodsService: PeriodsService,
    private readonly reportsService: ReportsService,
    config: ConfigService,
  ) {
    this.runnerEnabled = config.get<boolean>('app.reportSchedulesEnabled') as boolean
  }

  /** The period's schedule or `null`; a period without one is a normal state. */
  async findForPeriod(periodId: bigint) {
    await this.periodsService.ensureExists(periodId)
    return this.repository.findByPeriodId(periodId)
  }

  /** Creates or replaces the single schedule of a period. */
  async upsert(periodId: bigint, dto: UpsertReportScheduleDto) {
    const period = await this.periodsService.findById(periodId)
    const next = this.resolveNextRun(dto, period)
    return this.repository.upsert(periodId, {
      // A run outside the period cannot create a report, so the schedule is
      // stored switched off: extending the period and re-enabling it in the UI
      // is enough to bring it back. `nextRunAt` is still computed, so the user
      // sees which point is out of the window.
      enabled: (dto.enabled ?? true) && next.insidePeriod,
      frequency: dto.frequency,
      timeOfDay: dto.timeOfDay,
      windowHours: dto.windowHours,
      nameTemplate: dto.nameTemplate.trim(),
      nextRunAt: next.nextRunAt,
    })
  }

  async remove(periodId: bigint) {
    await this.periodsService.ensureExists(periodId)
    const removed = await this.repository.deleteByPeriodId(periodId)
    if (!removed) throw new NotFoundException('Report schedule not found')
    return { deleted: true, periodId }
  }

  /**
   * Creates the report of the current scheduled window immediately — the UI
   * uses it as a «проверить» button. `nextRunAt` keeps its own rhythm.
   */
  async runNow(periodId: bigint) {
    const schedule = await this.repository.findByPeriodId(periodId)
    if (!schedule) throw new NotFoundException('Report schedule not found')
    const period = await this.periodsService.findById(periodId)
    const report = await this.createReport(schedule, period, new Date())
    await this.repository.markRun(schedule.id, {
      lastRunAt: new Date(),
      lastReportId: report.id,
      lastError: null,
      disabled: false,
    })
    return report
  }

  /**
   * Creates the report of every due schedule. Called by the minute tick; returns
   * the number of created reports so the runner can log a digest.
   */
  async generateDue(): Promise<number> {
    if (!this.runnerEnabled) return 0
    if (this.running) {
      this.logger.warn('The previous report schedule tick is still running, skipping this minute')
      return 0
    }
    this.running = true
    let created = 0
    try {
      // The period can be shortened after the schedule was saved, so a next run
      // that no longer fits the window is switched off before any report.
      const disabled = await this.disableOutOfWindow()
      if (disabled > 0) this.logger.log(`Schedules disabled by the period window: ${disabled}`)
      const due = await this.repository.findDue(new Date(), DUE_LIMIT)
      for (const schedule of due) {
        try {
          if (await this.runSchedule(schedule)) created += 1
        } catch (error) {
          // One broken schedule must not stop the others in the same tick.
          this.logger.warn(`Schedule of period ${schedule.periodId}: ${(error as Error).message}`)
        }
      }
    } finally {
      this.running = false
    }
    return created
  }

  /**
   * Disables enabled schedules whose next run left the period window. The dates
   * may have been shortened (or the application time zone changed) after the
   * schedule was saved; such a point would fail to create a report, so the
   * schedule is switched off exactly where the user expects it. Re-enabling it
   * after the period is extended recalculates the next run.
   */
  private async disableOutOfWindow(): Promise<number> {
    const rows = await this.repository.findEnabledWithPeriod()
    let disabled = 0
    for (const { schedule, period } of rows) {
      const start = rangeStart(period.startedAt, period.startedAtTime)
      const end = rangeEnd(period.endedAt, period.endedAtTime)
      if (schedule.nextRunAt >= start && schedule.nextRunAt <= end) continue
      await this.repository.stop(schedule.id)
      this.logger.log(`Schedule of period ${schedule.periodId} disabled: the next run is outside the period`)
      disabled += 1
    }
    return disabled
  }

  /**
   * Next occurrence of the schedule and whether it still falls into the period.
   * A point exactly at the period start (or at `now`) counts as runnable: the
   * comparison subtracts a millisecond.
   */
  private resolveNextRun(
    dto: UpsertReportScheduleDto,
    period: Period,
  ): { nextRunAt: Date; insidePeriod: boolean } {
    const periodStart = rangeStart(period.startedAt, period.startedAtTime)
    const periodEnd = rangeEnd(period.endedAt, period.endedAtTime)
    const after = new Date(Math.max(Date.now(), periodStart.getTime()) - 1)
    const nextRunAt = nextOccurrence(dto, after)
    if (!nextRunAt) throw new BadRequestException('The schedule has no upcoming run')
    return { nextRunAt, insidePeriod: nextRunAt <= periodEnd }
  }

  /**
   * One due occurrence. Returns `false` when another instance claimed it or the
   * period ended; both are normal and need no report.
   */
  private async runSchedule(schedule: ReportSchedule): Promise<boolean> {
    const period = await this.periodsService.findById(schedule.periodId)
    const periodEnd = rangeEnd(period.endedAt, period.endedAtTime)
    const runAt = schedule.nextRunAt
    const next = nextOccurrence(schedule, runAt)
    const nextInPeriod = next && next <= periodEnd ? next : null
    if (runAt > periodEnd) {
      // Normally the window sweep already disabled the schedule; this covers a
      // period shortened between the sweep and this run.
      await this.repository.stop(schedule.id)
      this.logger.log(`Schedule of period ${schedule.periodId} stopped: the period is over`)
      return false
    }
    // Claim before doing the work: only the instance that moves `nextRunAt`
    // creates the report, so several API processes stay idempotent.
    if (!(await this.repository.claim(schedule.id, runAt, nextInPeriod ?? runAt))) return false
    try {
      const report = await this.createReport(schedule, period, runAt)
      await this.repository.markRun(schedule.id, {
        lastRunAt: new Date(),
        lastReportId: report.id,
        lastError: null,
        // The last occurrence of the period: nothing left to wait for.
        disabled: nextInPeriod == null,
      })
      this.logger.log(`Scheduled report #${report.id} created for period ${period.id}`)
      return true
    } catch (error) {
      await this.repository.markRun(schedule.id, {
        lastRunAt: new Date(),
        lastError: this.failureMessage(error),
        disabled: nextInPeriod == null,
      })
      throw error
    }
  }

  /**
   * Text stored as `lastError` and shown in the period list. Only our own HTTP
   * exceptions are safe to publish: a database wrapper carries the SQL text and
   * its parameters, so anything else becomes a generic line and the details stay
   * in the log.
   */
  private failureMessage(error: unknown): string {
    return error instanceof HttpException
      ? error.message
      : 'The scheduled report could not be created'
  }

  private async createReport(schedule: ReportSchedule, period: Period, runAt: Date) {
    const window = windowFor(period, runAt, schedule.windowHours)
    if (!window) throw new BadRequestException('The report window is outside the period')
    for (let attempt = 0; attempt < NAME_ATTEMPTS; attempt += 1) {
      const name = renderReportName(schedule.nameTemplate, period.name, runAt, attempt)
      try {
        return await this.reportsService.createForPeriod(
          period.id,
          { name, ...window },
          SCHEDULE_AUTHOR,
        )
      } catch (error) {
        // The period keeps `UNIQUE(periodId, name)`, so a name that already
        // exists (manual run of the same window) is retried with a suffix.
        if (error instanceof ConflictException && attempt < NAME_ATTEMPTS - 1) continue
        throw error
      }
    }
    throw new BadRequestException('Could not pick a unique name for the scheduled report')
  }
}
