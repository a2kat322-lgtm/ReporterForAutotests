import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { UpsertReportScheduleDto } from '../dto/upsert-report-schedule.dto'
import { ReportSchedulesService } from '../service/report-schedules.service'

@Controller('periods/:periodId/schedule')
export class ReportSchedulesController {
  constructor(private readonly schedulesService: ReportSchedulesService) {}

  /** The period's schedule, or `null` when the period is not automated. */
  @Get()
  find(@Param('periodId', ParseBigIntPipe) periodId: bigint) {
    return this.schedulesService.findForPeriod(periodId)
  }

  /** Creates or replaces the single schedule of the period. */
  @Put()
  upsert(
    @Param('periodId', ParseBigIntPipe) periodId: bigint,
    @Body() dto: UpsertReportScheduleDto,
  ) {
    return this.schedulesService.upsert(periodId, dto)
  }

  /** «Проверить»: creates the report of the current window without moving the schedule. */
  @Post('run')
  runNow(@Param('periodId', ParseBigIntPipe) periodId: bigint) {
    return this.schedulesService.runNow(periodId)
  }

  @Delete()
  @HttpCode(200)
  remove(@Param('periodId', ParseBigIntPipe) periodId: bigint) {
    return this.schedulesService.remove(periodId)
  }
}
