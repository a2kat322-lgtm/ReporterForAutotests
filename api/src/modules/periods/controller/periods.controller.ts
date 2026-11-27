import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { CreatePeriodDto } from '../dto/create-period.dto'
import { UpdatePeriodDto } from '../dto/update-period.dto'
import { PeriodsService } from '../service/periods.service'

@Controller('periods')
export class PeriodsController {
  constructor(private readonly periodsService: PeriodsService) {}

  @Get()
  findAll(@Query('workspaceId') workspaceId?: string) {
    return this.periodsService.findAll(workspaceId ? BigInt(workspaceId) : undefined)
  }

  @Post()
  create(@Body() dto: CreatePeriodDto) { return this.periodsService.create(dto) }

  @Get(':periodId')
  findById(@Param('periodId', ParseBigIntPipe) periodId: bigint) { return this.periodsService.findById(periodId) }

  @Patch(':periodId')
  update(@Param('periodId', ParseBigIntPipe) periodId: bigint, @Body() dto: UpdatePeriodDto) {
    return this.periodsService.update(periodId, dto)
  }

  @Delete(':periodId')
  @HttpCode(200)
  delete(@Param('periodId', ParseBigIntPipe) periodId: bigint) { return this.periodsService.delete(periodId) }
}
