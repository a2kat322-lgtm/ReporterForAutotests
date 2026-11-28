import { Injectable } from '@nestjs/common'
import { and, asc, eq, lte } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { periods, ReportSchedule, reportSchedules } from '../../../common/database/schema'

/** Stored schedule fields the service computes; the repository adds timestamps. */
export interface ScheduleValues {
  enabled: boolean
  frequency: string
  timeOfDay: string
  windowHours: number
  nameTemplate: string
  nextRunAt: Date
}

@Injectable()
export class ReportSchedulesRepository {
  constructor(private readonly database: DatabaseService) {}

  async findByPeriodId(periodId: bigint): Promise<ReportSchedule | null> {
    const rows = await this.database.db
      .select()
      .from(reportSchedules)
      .where(eq(reportSchedules.periodId, periodId))
      .limit(1)
    return rows[0] ?? null
  }

  /** Due schedules, oldest occurrence first; one tick processes a bounded batch. */
  findDue(now: Date, limit: number) {
    return this.database.db
      .select()
      .from(reportSchedules)
      .where(and(eq(reportSchedules.enabled, true), lte(reportSchedules.nextRunAt, now)))
      .orderBy(asc(reportSchedules.nextRunAt))
      .limit(limit)
  }

  /**
   * Enabled schedules together with their period. The tick uses this to switch
   * off a schedule whose next run no longer fits the period window (the dates
   * may have been shortened after the schedule was saved).
   */
  findEnabledWithPeriod() {
    return this.database.db
      .select({ schedule: reportSchedules, period: periods })
      .from(reportSchedules)
      .innerJoin(periods, eq(periods.id, reportSchedules.periodId))
      .where(eq(reportSchedules.enabled, true))
  }

  /** One schedule per period: the unique `periodId` turns a save into an upsert. */
  async upsert(periodId: bigint, values: ScheduleValues) {
    const rows = await this.database.db
      .insert(reportSchedules)
      .values({ periodId, ...values, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: reportSchedules.periodId,
        // A fresh save clears the previous error: the user has just fixed it.
        set: { ...values, lastError: null, updatedAt: new Date() },
      })
      .returning()
    return rows[0]
  }

  /**
   * Moves `nextRunAt` only while it still holds the occurrence that was read and
   * the schedule is still enabled. With several API instances processing the
   * same schedule the loser updates no row, so exactly one report is created per
   * occurrence; a schedule switched off by the window check is never claimed.
   */
  async claim(id: bigint, expected: Date, nextRunAt: Date): Promise<boolean> {
    const rows = await this.database.db
      .update(reportSchedules)
      .set({ nextRunAt, updatedAt: new Date() })
      .where(
        and(
          eq(reportSchedules.id, id),
          eq(reportSchedules.nextRunAt, expected),
          eq(reportSchedules.enabled, true),
        ),
      )
      .returning({ id: reportSchedules.id })
    return rows.length > 0
  }

  /** Records the outcome of one occurrence; `disabled` stops the last run in a period. */
  async markRun(
    id: bigint,
    data: { lastRunAt: Date; lastReportId?: bigint; lastError: string | null; disabled: boolean },
  ) {
    const rows = await this.database.db
      .update(reportSchedules)
      .set({
        lastRunAt: data.lastRunAt,
        lastError: data.lastError,
        ...(data.lastReportId == null ? {} : { lastReportId: data.lastReportId }),
        ...(data.disabled ? { enabled: false } : {}),
        updatedAt: new Date(),
      })
      .where(eq(reportSchedules.id, id))
      .returning({ id: reportSchedules.id })
    return rows[0] ?? null
  }

  /** Stops a schedule whose period ended before the next occurrence. */
  async stop(id: bigint) {
    await this.database.db
      .update(reportSchedules)
      .set({ enabled: false, lastError: null, updatedAt: new Date() })
      .where(eq(reportSchedules.id, id))
  }

  async deleteByPeriodId(periodId: bigint) {
    const rows = await this.database.db
      .delete(reportSchedules)
      .where(eq(reportSchedules.periodId, periodId))
      .returning({ id: reportSchedules.id })
    return rows[0] ?? null
  }
}
