import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { CreatePhaseDto } from '../dto/create-phase.dto'
import { UpdatePhaseDto } from '../dto/update-phase.dto'
import { PhasesService } from '../service/phases.service'

@Controller('phases')
export class PhasesController {
  constructor(private readonly phasesService: PhasesService) {}

  @Get()
  findAll(@Query('workspaceId') workspaceId?: string) {
    return this.phasesService.findAll(workspaceId ? BigInt(workspaceId) : undefined)
  }

  @Post()
  create(@Body() dto: CreatePhaseDto) { return this.phasesService.create(dto) }

  @Get(':phaseId')
  findById(@Param('phaseId', ParseBigIntPipe) phaseId: bigint) { return this.phasesService.findById(phaseId) }

  @Patch(':phaseId')
  update(@Param('phaseId', ParseBigIntPipe) phaseId: bigint, @Body() dto: UpdatePhaseDto) {
    return this.phasesService.update(phaseId, dto)
  }

  @Delete(':phaseId')
  @HttpCode(200)
  delete(@Param('phaseId', ParseBigIntPipe) phaseId: bigint) { return this.phasesService.delete(phaseId) }
}
