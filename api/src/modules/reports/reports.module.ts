import { Module } from '@nestjs/common'
import { ResultsModule } from '../results/results.module'
import { PeriodsModule } from '../periods/periods.module'
import { TestsModule } from '../tests/tests.module'
import { PeriodReportsController } from './controller/period-reports.controller'
import { ReportsController } from './controller/reports.controller'
import { ReportsRepository } from './repository/reports.repository'
import { ReportsService } from './service/reports.service'

@Module({
  imports: [PeriodsModule, ResultsModule, TestsModule],
  controllers: [PeriodReportsController, ReportsController],
  providers: [ReportsService, ReportsRepository],
  exports: [ReportsService, ReportsRepository],
})
export class ReportsModule {}
