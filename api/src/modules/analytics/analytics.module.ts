import { Module } from '@nestjs/common'
import { PeriodsModule } from '../periods/periods.module'
import { ReportsModule } from '../reports/reports.module'
import { ResultsModule } from '../results/results.module'
import { TestsModule } from '../tests/tests.module'
import { PeriodAnalyticsController } from './controller/period-analytics.controller'
import { PeriodAnalyticsService } from './service/period-analytics.service'

@Module({
  imports: [PeriodsModule, ReportsModule, ResultsModule, TestsModule],
  controllers: [PeriodAnalyticsController],
  providers: [PeriodAnalyticsService],
})
export class AnalyticsModule {}
