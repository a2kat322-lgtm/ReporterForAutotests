import { Body, Controller, Delete, Get, HttpCode, Param, Patch } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { UpdateReportDto } from '../dto/update-report.dto'
import { UpdateResultFeedbackDto } from '../dto/update-result-feedback.dto'
import { UpdateResultsFeedbackDto } from '../dto/update-results-feedback.dto'
import { ReportsService } from '../service/reports.service'

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get(':reportId')
  findById(@Param('reportId', ParseBigIntPipe) reportId: bigint) { return this.reportsService.findById(reportId) }

  @Patch(':reportId')
  update(@Param('reportId', ParseBigIntPipe) reportId: bigint, @Body() dto: UpdateReportDto) {
    return this.reportsService.update(reportId, dto)
  }

  /** Merged view: catalog tests + runs covering the report date; `no_run` for unrun tests. */
  @Get(':reportId/results')
  findResults(@Param('reportId', ParseBigIntPipe) reportId: bigint) { return this.reportsService.findResults(reportId) }

  /** Bulk feedback for one error group: the same reason and comment for many runs. */
  @Patch('results/feedback')
  updateResultsFeedback(@Body() dto: UpdateResultsFeedbackDto) {
    return this.reportsService.updateResultsFeedback(dto)
  }

  @Patch('results/:resultId/feedback')
  updateResultFeedback(
    @Param('resultId', ParseBigIntPipe) resultId: bigint,
    @Body() dto: UpdateResultFeedbackDto,
  ) { return this.reportsService.updateResultFeedback(resultId, dto) }

  @Delete(':reportId')
  @HttpCode(200)
  delete(@Param('reportId', ParseBigIntPipe) reportId: bigint) { return this.reportsService.delete(reportId) }
}
