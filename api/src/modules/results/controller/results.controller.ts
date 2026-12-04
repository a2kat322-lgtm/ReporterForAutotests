import { Body, Controller, Get, Param, Post } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { ResultsService } from '../service/results.service'

@Controller('results')
export class ResultsController {
  constructor(private readonly resultsService: ResultsService) {}

  /**
   * Endpoint for the automation system: posts one finished run as
   * application/x-www-form-urlencoded (or JSON). The global urlencoded parser
   * exposes the fields as strings; JSON bodies work too.
   */
  @Post()
  @Throttle({ short: { limit: 50, ttl: 1000 }, long: { limit: 5000, ttl: 60_000 } })
  ingest(@Body() body: Record<string, unknown>) {
    return this.resultsService.ingestRun(body)
  }

  /**
   * Batch variant for CI: one JSON array carries the runs of a whole class or
   * suite, so the reporter does not open one HTTP request per test. Valid runs
   * are stored, invalid ones are reported back in `errors`.
   */
  @Post('batch')
  @Throttle({ short: { limit: 50, ttl: 1000 }, long: { limit: 5000, ttl: 60_000 } })
  ingestBatch(@Body() body: unknown) {
    return this.resultsService.ingestBatch(body)
  }

  /** Detail payload used by the report drawer (steps, attachments, parameters). */
  @Get(':resultId/details')
  findDetails(@Param('resultId', ParseBigIntPipe) resultId: bigint) {
    return this.resultsService.findDetails(resultId)
  }
}
