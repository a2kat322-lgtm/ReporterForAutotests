import { Module } from '@nestjs/common'
import { AllureModule } from '../allure/allure.module'
import { WorkspacesModule } from '../workspaces/workspaces.module'
import { StorageController } from './controller/storage.controller'
import { StorageRepository } from './repository/storage.repository'
import { StorageService } from './service/storage.service'

@Module({
  imports: [WorkspacesModule, AllureModule],
  controllers: [StorageController],
  providers: [StorageService, StorageRepository],
})
export class StorageModule {}
