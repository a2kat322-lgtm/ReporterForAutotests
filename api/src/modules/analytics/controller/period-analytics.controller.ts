import { Controller, Get, Param } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { PeriodAnalyticsService } from '../service/period-analytics.service'

@Controller('periods/:periodId/analytics')
export class PeriodAnalyticsController {
  constructor(private readonly analyticsService: PeriodAnalyticsService) {}

  @Get()
  findForPeriod(@Param('periodId', ParseBigIntPipe) periodId: bigint) {
    return this.analyticsService.getPeriodAnalytics(periodId)
  }
}
