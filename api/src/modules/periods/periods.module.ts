import { Module } from '@nestjs/common'
import { PeriodsController } from './controller/periods.controller'
import { PeriodsRepository } from './repository/periods.repository'
import { PeriodsService } from './service/periods.service'

@Module({
  controllers: [PeriodsController],
  providers: [PeriodsService, PeriodsRepository],
  exports: [PeriodsService],
})
export class PeriodsModule {}
