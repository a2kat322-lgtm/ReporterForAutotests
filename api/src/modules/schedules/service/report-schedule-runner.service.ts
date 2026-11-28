import { Injectable, Logger } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { ReportSchedulesService } from './report-schedules.service'

/**
 * In-process tick that turns due schedules into reports.
 *
 * It lives in its own provider so the schedule logic stays callable without the
 * scheduler (tests, an external cron driving `generateDue`). One tick is
 * idempotent: occurrences are claimed through `nextRunAt`, so a second API
 * instance or a retried tick cannot duplicate a report.
 */
@Injectable()
export class ReportScheduleRunner {
  private readonly logger = new Logger(ReportScheduleRunner.name)

  constructor(private readonly schedulesService: ReportSchedulesService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    try {
      const created = await this.schedulesService.generateDue()
      if (created > 0) this.logger.log(`Scheduled reports created: ${created}`)
    } catch (error) {
      // A database outage is expected to be transient; the next tick retries.
      this.logger.error(`Report schedule tick failed: ${(error as Error).message}`)
    }
  }
}
