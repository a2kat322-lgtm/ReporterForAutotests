import { Module } from '@nestjs/common'
import { PeriodsModule } from '../periods/periods.module'
import { ReportsModule } from '../reports/reports.module'
import { ReportSchedulesController } from './controller/report-schedules.controller'
import { ReportSchedulesRepository } from './repository/report-schedules.repository'
import { ReportScheduleRunner } from './service/report-schedule-runner.service'
import { ReportSchedulesService } from './service/report-schedules.service'

@Module({
  imports: [PeriodsModule, ReportsModule],
  controllers: [ReportSchedulesController],
  providers: [ReportSchedulesService, ReportSchedulesRepository, ReportScheduleRunner],
  exports: [ReportSchedulesService],
})
export class ReportSchedulesModule {}
