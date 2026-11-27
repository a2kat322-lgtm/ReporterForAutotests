import { Body, Controller, Get, Param, Post } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { CreateReportDto } from '../dto/create-report.dto'
import { ReportsService } from '../service/reports.service'

@Controller('periods/:periodId/reports')
export class PeriodReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get()
  findByPeriod(@Param('periodId', ParseBigIntPipe) periodId: bigint) { return this.reportsService.findByPeriodId(periodId) }

  @Get('results-summary')
  findResultsSummary(@Param('periodId', ParseBigIntPipe) periodId: bigint) { return this.reportsService.findResultsByPeriodId(periodId) }

  @Post()
  create(@Param('periodId', ParseBigIntPipe) periodId: bigint, @Body() dto: CreateReportDto) { return this.reportsService.createForPeriod(periodId, dto) }
}
