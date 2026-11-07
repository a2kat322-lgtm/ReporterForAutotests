import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common'
import { ParseBigIntPipe } from '../../../common/pipes/parse-bigint.pipe'
import { PurgeStorageDto } from '../dto/purge-storage.dto'
import { StorageService } from '../service/storage.service'

@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  /** Sizes of the workspace's runs and of their Allure detail payload. */
  @Get('usage')
  usage(
    @Query('workspaceId', ParseBigIntPipe) workspaceId: bigint | undefined,
    @Query('beforeDate') beforeDate?: string,
  ) {
    return this.storageService.usage(workspaceId, beforeDate)
  }

  @Post('purge')
  @HttpCode(200)
  purge(@Body() dto: PurgeStorageDto) {
    return this.storageService.purge(dto)
  }

  /** State of the background `VACUUM FULL`; safe to poll, does not touch the DB. */
  @Get('compact')
  compactionStatus() {
    return this.storageService.getCompactionStatus()
  }

  /** Starts `VACUUM FULL`; the response is `202` and the work happens in the background. */
  @Post('compact')
  @HttpCode(202)
  startCompaction() {
    return this.storageService.startCompaction()
  }
}
