import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { APP_GUARD } from '@nestjs/core'
import { ScheduleModule } from '@nestjs/schedule'
import { AllureModule } from './modules/allure/allure.module'
import { AnalyticsModule } from './modules/analytics/analytics.module'
import { ImportModule } from './modules/import/import.module'
import { LaunchesModule } from './modules/launches/launches.module'
import { PeriodsModule } from './modules/periods/periods.module'
import { ReportSchedulesModule } from './modules/schedules/report-schedules.module'
import { ReportsModule } from './modules/reports/reports.module'
import { ResultsModule } from './modules/results/results.module'
import { StorageModule } from './modules/storage/storage.module'
import { TestsModule } from './modules/tests/tests.module'
import { WorkspacesModule } from './modules/workspaces/workspaces.module'
import { DatabaseModule } from './common/database/database.module'
import { appConfig } from './config/app.config'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [appConfig] }),
    // Drives the in-process jobs: the hourly attachment retention sweep
    // (AttachmentStorageService) and the per-minute report schedule tick
    // (ReportScheduleRunner).
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      { name: 'short', ttl: 1000, limit: 10 },
      { name: 'long', ttl: 60_000, limit: 300 },
    ]),
    DatabaseModule,
    AllureModule,
    AnalyticsModule,
    PeriodsModule,
    ReportsModule,
    ReportSchedulesModule,
    ResultsModule,
    TestsModule,
    WorkspacesModule,
    ImportModule,
    LaunchesModule,
    StorageModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
