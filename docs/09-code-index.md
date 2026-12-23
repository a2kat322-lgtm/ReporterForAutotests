# 09. Индекс кода

Навигационная карта репозитория: где что лежит, какие символы экспортирует файл и где
обрабатывается каждый эндпоинт. Цифры актуальны на 29.11.2026 (без `node_modules`, `dist`,
`.dsh-code-index`).

## Сводка

| Область | Файлов | Строк | Комментарий |
| --- | ---: | ---: | --- |
| `src/` (frontend) | 88 | ~9 100 | React-компоненты, страницы, сервис, SVG-графики, стили |
| `api/src/` (backend) | 89 | ~6 990 | 11 доменных модулей, 13 контроллеров, 13 сервисов, 10 репозиториев |
| `api/db/` | 12 | ~385 | SQL-миграции `migrations/*.sql` (baseline и накопительные) |
| **Итого** | **187** | **~16 445** | плюс `scripts/`, конфиги и документация |

Дополнительно: `scripts/send-test-runs.ps1` (136 строк) — демо-генератор запусков;
`vite.config.js`, `docker-compose.yml`, `index.html`, `package.json`, `api/package.json`,
`api/tsconfig.json`, `.env.example`.

История миграций схлопнута: вместо накопительных миграций в репозитории одна
`20261018000000_baseline` (149 строк), описывающая финальную схему. Таблица старой истории
сохранена в [06-data-model.md](06-data-model.md#история-миграций) как историческая справка.

---

## Frontend

Корень — `src/`.

| Файл | Строк | Роль | Экспорты / ключевые сущности |
| --- | ---: | --- | --- |
| `main.jsx` | 5 | точка входа React | монтирует `<App />` в `#root`, `StrictMode` |
| `App.jsx` | 109 | провайдеры, тема, роутинг | `default App`; внутренние `getRoute`, `getPath`, `getInitialTheme`, `getInitialWorkspaceId` |
| `constants.js` | 18 | константы UI | `envColors`, `environmentOptions`, `runOriginMeta`, `runOriginOptions` |
| `styles.css` | 747 | темы и стили | primitive-шкалы и семантические токены `:root`, `[data-theme="light"]`, стили таблиц, аналитики, матриц |
| `theme/tokens.js` | 147 | токены Ant Design | `darkTokens`, `lightTokens` — зеркало семантических CSS-переменных для `ConfigProvider` |
| `services/dataService.js` | 244 | HTTP-клиент | `getData`, `getPeriodAnalytics`, `getReportSchedule`, `upsertReportSchedule`, `deleteReportSchedule`, `runReportScheduleNow`, `getWorkspaces`, `getLaunches`, `getLaunch`, `getStorageUsage`, `purgeStorage`, `createWorkspace`, `deleteWorkspace`, `createPeriod`, `updatePeriod`, `deletePeriod`, `createReport`, `updateReport`, `deleteReport`, `updateResultFeedback`, `updateResultsFeedback`, `getAutomatedTests`, `createAutomatedTest`, `updateAutomatedTestsVisibility`, `deleteAutomatedTest`, `harvestAutomatedTests`, `importAllureResults` |
| `utils/format.js` | 148 | форматирование | `formatDate`, `formatDateOnly`, `dateOnly`, `timeOfDay`, `formatBoundary`, `boundaryMoment`, `boundaryValue`, `boundaryApiValue`, `formatZonedDateTime`, `todayInZone`, `formatDuration`, `formatBytes`, `formatCount`, `percentOf`, `formatPercent` (проценты обрезаются до сотых) |
| `utils/errorSignature.js` | 27 | нормализация ошибок | `normalizeErrorMessage` (id, line numbers, URL, числа) |
| `utils/clipboard.js` | 29 | копирование в буфер обмена | `copyText` (Clipboard API + fallback `execCommand`) |
| `utils/reportView.js` | 94 | сводка результатов | `buildResultsSummary` (кольцо и причины падения по всему отчёту, без фильтров), `needsAnalysis` (`failed`/`broken` без причины), `groupFailuresBySignature` (id запусков по сигнатуре ошибки), `buildReportView` (фильтры, статусы, группировка по наборам) |
| `pages/Dashboard.jsx` | 87 | загрузка данных и выбор страницы | `default Dashboard`; ленивые `PeriodAnalytics`, `ReportDashboard`, `HelpPage`, `RunsHistoryPage`, `LaunchReportPage`, `LaunchAnalytics`, `SettingsPage` |
| `pages/SettingsPage.jsx` | 50 | настройки | `default SettingsPage`; тумблер «Allure style таблицы» и `StorageCard` (размеры хранилища, очистка) |
| `pages/PeriodsPage.jsx` | 292 | список периодов и расписание отчётов | `default PeriodsPage`; создание/редактирование через `PeriodModal`, расписание — через `ReportScheduleModal` (`openSchedule`, `describeSchedule`), `openCreate`/`openEdit` |
| `pages/ReportsPage.jsx` | 144 | отчёты периода | `default ReportsPage`; внутри `save`, `remove`, колонки; `ReportModal` в режимах создания/редактирования |
| `pages/HelpPage.jsx` + `pages/helpCode.js` | 712 + 986 | страница «Как подключить отчёт» и Java-код клиентов | `default HelpPage`; вкладки по фреймворкам JUnit 4/5 и TestNG, внутри — «Ручное подключение» и «Через плагин ReporterSdk»; `helpCode.js` экспортирует `REPORTER_CLIENT`, `JUNIT5_RESULT_WRITER`, `JUNIT5_UPLOADER`, `JUNIT4_RESULT_WRITER`, `JUNIT4_RUNNER`, `JUNIT4_RULE`, `TESTNG_RESULT_WRITER`, `TESTNG_UPLOADER` (генерируется из `docs/12-client-integration.md` скриптом `scripts/generate-help-code.mjs`) |
| `pages/ReportPage.jsx` | 48 | результаты отчёта | `default ReportPage`; `ResultsExplorer`, импорт архива, drawer деталей |
| `pages/RunsHistoryPage.jsx` | 244 | история запусков | `default RunsHistoryPage`; `LaunchStatusBadges`, фильтры поиска/окружения/источника, таблица прогонов |
| `pages/LaunchReportPage.jsx` | 85 | отчёт одного прогона | `default LaunchReportPage`; шапка прогона, источник, предупреждения импорта, `ResultsExplorer`, кнопка «Открыть аналитику» |
| `pages/LaunchAnalytics.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/launch-analytics/` |
| `pages/launch-analytics/` | 6 файлов, ~440 | аналитика прогона | `LaunchAnalytics.jsx` (композиция), `metrics.js` (`buildLaunchMetrics`: wall-clock, параллелизм, уникальные тесты, повторы), `TimelineSection.jsx` + `timeline.js` (таймлайн: группировка по `host/thread`, fallback — упаковка интервалов), `RetriesTable.jsx`, `index.js`; разделы переиспользуются из `report-dashboard` |
| `pages/ReportDashboard.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/report-dashboard/` |
| `pages/report-dashboard/` | 15 файлов, ~720 | аналитика отчёта | `ReportDashboard.jsx` (композиция страницы), `metrics.js` (`buildReportMetrics`), `constants.js`, `utils.js`; `components/*` — секции (`OwnerSection`, `AnalysisSection`, `SlowTests`) и таблицы/графики |
| `pages/PeriodAnalytics.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/period-analytics/` |
| `pages/period-analytics/` | 13 файлов, ~710 | аналитика периода | `PeriodAnalytics.jsx`, `constants.js`, `utils.js`; `components/*` — графики, `PeriodMatrix`, `ReportComparison`, таблицы владельцев/наборов |
| `components/charts/` | 11 файлов, ~800 | SVG-графики аналитики | `index.js` — barrel; `StackedBarChart`, `ColumnChart`, `LineChart`, `DonutChart`, `BoxPlot`, `DurationProfile`, `ParetoChart`, `TimelineChart`; общие `chartUtils.js` и `ChartPrimitives.jsx` |
| `components/MetricCard.jsx` | 11 | плитка KPI | общая для аналитики отчёта и периода |
| `components/Shell.jsx` | 170 | каркас, workspace switcher, тема, сворачиваемый сайдбар | `default Shell` |
| `components/PageHeading.jsx` | 16 | заголовок страницы | `default PageHeading` |
| `components/StatusTag.jsx` | 15 | тег статуса | `default StatusTag` |
| `components/ReportTables.jsx` | 214 | таблицы наборов/кейсов | `SuiteTable`, `CaseTable`; внутри `getCaseColumns`; пробрасывает группы ошибок в форму падения |
| `components/RunDetails.jsx` | 147 | форма обратной связи по падению | `FailureFeedbackFields` (+ кнопка «Ко всем с такой же ошибкой» и боковое уведомление о групповой записи), `failureReasons` |
| `components/ResultsChart.jsx` | 65 | SVG-донат результатов | `default ResultsChart`; в правом верхнем углу карточки — причины падения с количеством |
| `components/ResultsExplorer.jsx` | 113 | результаты отчёта/прогона | `default ResultsExplorer`; `ResultsChart` + фильтры + `SuiteTable`; по умолчанию `failed` + `broken`, чекбокс «Требуют анализа»; группы ошибок для формы падения |
| `components/report-experimental/` | 5 файлов, 1 318 | Allure-style вид отчёта | `ExperimentalReportView` (фильтры, сортировка, выбор кейса, переключатель видов «Обзор/Категории/Наборы/Поведение/Пакеты»), `SuiteTree` (дерево, чипы статусов, копирование путей), `views.js` (модель видов и построение иерархий Обзор/Категории/Наборы/Поведение/Пакеты, группировка по ошибкам в «Категориях»), `TestDetailsPane` (вкладки «Обзор»/«История»/«Повторы», шаги, форма падения), `meta.jsx` (статусы/длительности) |
| `components/ReportsSummaryChart.jsx` | 103 | сводка по отчётам периода | `default ReportsSummaryChart`; накопительный результат, стековые полосы, числа и проценты под полосой |
| `components/CatalogTableParts.jsx` | 109 | колонки каталога | `toDtoPayload`, `getCaseColumns`, `getSuiteColumns`, `caseEmptyText`, `catalogEmptyText` |
| `components/catalog/` | 2 файла, ~64 | таблица каталога | `CatalogTable.jsx` (раскрывающиеся наборы), `catalogUtils.js` (`groupCatalog`, `compareCatalogNames`) |
| `components/TestCatalogModal.jsx` | 192 | модальное окно каталога | `default TestCatalogModal`; автосбор по окну периода, только тесты с запусками в периоде, видимость |
| `components/PeriodModal.jsx` | 75 | создание и редактирование периода | `default PeriodModal`; `period` включает режим редактирования |
| `components/ReportScheduleModal.jsx` | 272 | расписание автоматических отчётов периода | `default ReportScheduleModal`; периодичность, время в `APP_TIME_ZONE`, окно в часах, шаблон имени, удаление и «Создать отчёт сейчас»; колбэки `onSubmit`/`onDelete`/`onRunNow` |
| `components/ReportModal.jsx` | 70 | создание и редактирование отчёта | `default ReportModal`; `report` включает режим редактирования |

### UI-поток

```text
main.jsx → App.jsx → Dashboard.jsx
                         ├─ Shell.jsx (sidebar/header/theme)
                         ├─ PeriodsPage → PeriodModal, ReportScheduleModal
                         ├─ ReportsPage → ReportModal, TestCatalogModal
                         │                   └─ CatalogTableParts + catalog/CatalogTable
                         │                   └─ ReportsSummaryChart
                         ├─ ReportPage → ResultsExplorer → ResultsChart, ReportTables / report-experimental (ExperimentalReportView) → RunDetails
                         ├─ RunsHistoryPage (lazy) → таблица прогонов
                         ├─ LaunchReportPage (lazy) → ResultsExplorer
                         ├─ LaunchAnalytics (lazy) → launch-analytics/{metrics, TimelineSection, timeline, RetriesTable} + report-dashboard/*
                         ├─ ReportDashboard (lazy) → report-dashboard/{metrics, components}
                         └─ PeriodAnalytics (lazy) → period-analytics/components
```

### Аналитика: где считается

`ReportDashboard` считает метрики отчёта в `useMemo` по `data.results` (чистая функция
`buildReportMetrics` в `pages/report-dashboard/metrics.js`): статусы, эффективный
pass rate и покрытие, длительности, нормализованные подписи ошибок, владельцев, stale green,
флаки/ретраи и долг анализа. Run-агрегаты (`runCount`, `latestStatus`, `staleGreen`,
`recentStatuses`, …) приходят в строке `GET /reports/:id/results`. `LaunchAnalytics` работает по
тому же принципу на `GET /launches/:launchId`, где строка — уникальный тест с `attempts`:
`buildLaunchMetrics` переиспользует `buildReportMetrics` и добавляет wall-clock, параллелизм,
уникальные тесты и повторы по цепочке `attempts`; `no_run`, флаки и stale green к одному архиву не
применяются. `PeriodAnalytics` получает
готовый серверный агрегат `GET /periods/:id/analytics`: KPI, тренд, сравнение отчётов, матрицу,
ошибки, владельцев, наборы; клиент только фильтрует и сортирует. Подробный каталог
метрик — в [11-analytics.md](11-analytics.md).

---

## Backend

Корень — `api/src/`.

### Инфраструктура

| Файл | Строк | Роль | Символы |
| --- | ---: | --- | --- |
| `main.ts` | 26 | bootstrap | `bootstrap`; глобальные pipe/CORS/BigInt |
| `app.module.ts` | 30 | корневой модуль | `AppModule` |
| `config/app.config.ts` | 36 | env-конфиг | `appConfig` (`port`, `host`, `corsOrigin`, `timeZone`, `enableLegacyImport`, `trustProxy`, ...) |
| `common/database/database.module.ts` | 9 | глобальный Database-модуль | `DatabaseModule` |
| `common/database/database.service.ts` | 43 | `pg.Pool` + Drizzle, сырой SQL | `DatabaseService` (`db`, `pool`, `rows`, `run`, `onModuleDestroy`) |
| `common/database/schema.ts` | 282 | схема Drizzle: таблицы, enum, типы | `workspaces`, `periods`, `reports`, `reportSchedules`, `automatedTests`, `testResults`, `testResultDetails`, `allureLaunches`, `Period`, `ReportSchedule`, `TestResult`, `NewTestResult` |
| `common/database/enums.ts` | 21 | enum-значения и типы | `TestStatus`, `RunOrigin`, `TEST_STATUSES`, `RUN_ORIGINS` |
| `common/database/errors.ts` | 40 | ошибки БД → HTTP-сигналы | `RecordNotFoundError`, `isUniqueViolation`, `isForeignKeyViolation`, `violatedConstraint` (SQLSTATE читается из `cause` обёртки Drizzle) |
| `common/database/utils.ts` | 4 | хелперы | `withoutUndefined` |
| `common/dates/day-range.ts` | 251 | границы дня и окна в `APP_TIME_ZONE`, разбор дат и времени | `parseDateOnly`, `parseDateTime`, `parseRangeBoundary`, `dateInZone`, `timeInZone`, `dayStart`, `dayEnd`, `rangeStart`, `rangeEnd`, `appTimeZone` |
| `common/text/error-signature.ts` | 26 | нормализация текста ошибки | `normalizeMessage` (id, line numbers, URL, числа) |
| `common/feedback/feedback-inheritance.ts` | 67 | перенос обратной связи по падению между отчётами периода | `FeedbackInheritanceIndex` (`add`, `lookup`), `feedbackOf`, `isFailureRun`, `FeedbackRun`, `FeedbackValues` |
| `common/reports/run-selection.ts` | 34 | выбор запуска для строки отчёта и «последнего исполненного» запуска (пропуск не перекрывает падение) | `preferRun`, `latestExecutedRun` |
| `common/pipes/parse-bigint.pipe.ts` | 13 | валидация числового path-параметра | `ParseBigIntPipe` |

### Модули

| Модуль | Файлы | Ключевые методы |
| --- | --- | --- |
| `workspaces` | 5: `workspaces.module.ts`, `controller`, `service`, `repository`, `dto/create-workspace.dto.ts` | `findAll`, `findById`, `create`, `findOrCreateByName`, `canonicalName`, `delete` (каскад + `deletedRuns`/`deletedDetails` из `deleteWithResultCounts`) |
| `periods` | 6: `periods.module.ts`, `controller`, `service`, `repository`, `dto/create-period.dto.ts`, `dto/update-period.dto.ts` | `findAll(workspaceId)`, `findById`, `create`, `update` (частичное, проверяет окна отчётов), `ensureExists`, `delete`; `findAll`/`findById` через `LEFT JOIN` возвращают `schedule` |
| `reports` | 9: `reports.module.ts`, `controller/period-reports`, `controller/reports`, `service/reports`, `service/report-view.utils`, `repository/reports`, `dto/create-report`, `dto/update-report`, `dto/update-result-feedback` | `findByPeriodId`, `findResultsByPeriodId`, `createForPeriod(periodId, dto, author?)`, `update`, `findResults` (с переносом обратной связи из более раннего отчёта периода), `updateResultFeedback`, `delete`; `toRow` собирает run-агрегаты (флаки, stale green, ретраи) |
| `schedules` | 7: `report-schedules.module.ts`, `controller`, `service/report-schedules`, `service/report-schedule-runner`, `repository`, `dto/upsert-report-schedule`, `report-schedule.utils.ts` | `findForPeriod`, `upsert` (полная замена, считает `nextRunAt` и выключает расписание вне окна периода), `remove`, `runNow`, `generateDue` (тик раз в минуту: сначала `disableOutOfWindow`, затем создание отчётов, claim через `nextRunAt` + `enabled`); утилиты `nextOccurrence` (ежедневно или Пн–Пт), `windowFor`, `renderReportName`, `boundary` |
| `results` | 6: `results.module.ts`, `controller`, `service`, `repository`, `dto/run-payload.ts`, `dto/run-summary.ts` | `normalize`, `ingestRun`, `ingestBatch` (частичный приём массива), `resolveWorkspaces`, `batchErrorMessage`; `create`, `createMany`, `findById`, `updateFeedback`, `updateFeedbackMany`, `findRunsCoveringWindow`, `findMessagesByIds`, `findFailureMessages`, `findAnalyzedFailures`, `findDistinctPaths`, `findLatestRunPerPath`, `circuitFilter`; типы `RunPayload`, `NormalizedRun`, `BatchIngestResult`, `BatchRunReceipt`, `BatchRunError`, `RunSummary`, `ReportResultRow` |
| `launches` | 5: `launches.module.ts`, `controller/launches`, `service/launches`, `repository/launches`, `dto/launch.dto.ts` | `findAll(workspaceId)`, `findOne(launchId)`; `findAll`, `findById`, `statusCounts` (один счётчик на `path`, последняя попытка), `findRuns`, `recordImport`; `findOne` сворачивает ретраи в одну строку с `attempts`; типы `LaunchSummary`, `LaunchDetail`, `LaunchRunRow`, `LaunchAttempt`, `LaunchImportRecord`, enum `RunOrigin` |
| `storage` | 6: `storage.module.ts`, `controller/storage`, `service/storage`, `repository/storage`, `dto/purge-storage.dto.ts`, `dto/storage-usage.ts` | `usage(workspaceId, beforeDate)`, `purge(dto)`, `startCompaction`, `getCompactionStatus`, `runCompaction` (фон); репозиторий: `usage`, `databaseUsage`, `clearDetails`, `deleteRuns`, `compactTables`; типы `StorageUsage`, `StorageDatabaseUsage`, `StorageCompactionStatus`, `PurgeStorageResult`, `PurgeScope` |
| `tests` | 6: `tests.module.ts`, `controller`, `service`, `repository`, `dto/create-automated-test`, `dto/update-visibility` | `findForEnvironment`, `create`, `updateVisibility`, `harvestFromResults`, `delete`; `harvestBatch`, `findByResultPath`, `update` |
| `analytics` | 14: `analytics.module.ts`, `controller/period-analytics`, `dto/analytics.types.ts`, `service/period-analytics.service.ts` (оркестратор), `service/lib/*` (10 файлов) | `getPeriodAnalytics`; билдеры `buildEntries`, `fillStatus`, `buildReportRows`, `buildKpi`, `buildOwners`, `buildSuites`, `buildFailures`, `buildLifecycle`, `buildFailureAging`, `buildMatrix`; перенос обратной связи в `entry.selected` через `FeedbackInheritanceIndex`; утилиты `percentile`, `ratio`, `isFailure` |
| `import` | 4: `import.module.ts`, `controller`, `service`, `repository` | `importLegacy`, `executeImport`; интерфейсы `LegacyPeriod`, `LegacyReport`, `LegacyResult`, `LegacyImportPayload` |
| `allure` | 8: `allure.module.ts`, `controller/allure`, `controller/attachment`, `service/allure-import.service.ts`, `service/allure-parser.ts`, `service/zip-reader.ts`, `service/attachment-storage.service.ts`, `repository/allure.repository.ts` | `importArchive`, `pickCandidate` (слияние с запуском формы), `toEnrichment`, `storeSteps`, `storeAttachments`, `findFile`; `parseAllureArchive`, `readZip`; `save`, `resolve`, `contentType`, `removeExpired` (`@Cron`); `findUnlinkedRuns`, `enrich` |

`analytics/service/lib/` разбит по доменам: `entries.ts`, `report-rows.ts`, `kpi.ts`, `owners.ts`,
`suites.ts`, `failures.ts`, `lifecycle.ts`, `failure-aging.ts`, `matrix.ts` и общие
`analytics.utils.ts`. `PeriodAnalyticsService` только загружает данные и собирает результат.

### Карта эндпоинтов

| Метод и путь | Контроллер :: метод | Сервис |
| --- | --- | --- |
| `GET /workspaces` | `WorkspacesController::findAll` | `WorkspacesService.findAll` |
| `POST /workspaces` | `WorkspacesController::create` | `WorkspacesService.create` |
| `GET /workspaces/:workspaceId` | `WorkspacesController::findById` | `WorkspacesService.findById` |
| `DELETE /workspaces/:workspaceId` | `WorkspacesController::delete` | `WorkspacesService.delete` |
| `GET /periods` | `PeriodsController::findAll` | `PeriodsService.findAll` |
| `POST /periods` | `PeriodsController::create` | `PeriodsService.create` |
| `GET /periods/:periodId` | `PeriodsController::findById` | `PeriodsService.findById` |
| `PATCH /periods/:periodId` | `PeriodsController::update` | `PeriodsService.update` |
| `DELETE /periods/:periodId` | `PeriodsController::delete` | `PeriodsService.delete` |
| `GET /periods/:periodId/schedule` | `ReportSchedulesController::find` | `ReportSchedulesService.findForPeriod` |
| `PUT /periods/:periodId/schedule` | `ReportSchedulesController::upsert` | `ReportSchedulesService.upsert` |
| `POST /periods/:periodId/schedule/run` | `ReportSchedulesController::runNow` | `ReportSchedulesService.runNow` |
| `DELETE /periods/:periodId/schedule` | `ReportSchedulesController::remove` | `ReportSchedulesService.remove` |
| `GET /periods/:periodId/reports` | `PeriodReportsController::findByPeriod` | `ReportsService.findByPeriodId` |
| `GET /periods/:periodId/reports/results-summary` | `PeriodReportsController::findResultsSummary` | `ReportsService.findResultsByPeriodId` |
| `GET /periods/:periodId/analytics` | `PeriodAnalyticsController::findForPeriod` | `PeriodAnalyticsService.getPeriodAnalytics` |
| `POST /periods/:periodId/reports` | `PeriodReportsController::create` | `ReportsService.createForPeriod` |
| `GET /reports/:reportId` | `ReportsController::findById` | `ReportsService.findById` |
| `PATCH /reports/:reportId` | `ReportsController::update` | `ReportsService.update` |
| `GET /reports/:reportId/results` | `ReportsController::findResults` | `ReportsService.findResults` |
| `PATCH /reports/results/:resultId/feedback` | `ReportsController::updateResultFeedback` | `ReportsService.updateResultFeedback` |
| `DELETE /reports/:reportId` | `ReportsController::delete` | `ReportsService.delete` |
| `POST /results` | `ResultsController::ingest` | `ResultsService.ingestRun` |
| `POST /results/batch` | `ResultsController::ingestBatch` | `ResultsService.ingestBatch` |
| `GET /results/:resultId/details` | `ResultsController::findDetails` | `ResultsService.findDetails` |
| `POST /allure/import` | `AllureController::importArchive` | `AllureImportService.importArchive` |
| `GET /launches` | `LaunchesController::findAll` | `LaunchesService.findAll` |
| `GET /launches/:launchId` | `LaunchesController::findOne` | `LaunchesService.findOne` |
| `GET /attachments/:key` | `AttachmentController::find` | `AttachmentStorageService.resolve` |
| `GET /storage/usage` | `StorageController::usage` | `StorageService.usage` |
| `POST /storage/purge` | `StorageController::purge` | `StorageService.purge` |
| `GET /storage/compact` | `StorageController::compactionStatus` | `StorageService.getCompactionStatus` |
| `POST /storage/compact` | `StorageController::startCompaction` | `StorageService.startCompaction` (фон → `runCompaction`) |
| `GET /tests` | `TestsController::findAll` | `TestsService.findForEnvironment` |
| `POST /tests` | `TestsController::create` | `TestsService.create` |
| `POST /tests/visibility` | `TestsController::updateVisibility` | `TestsService.updateVisibility` |
| `POST /tests/harvest` | `TestsController::harvest` | `TestsService.harvestFromResults` (вызывается UI автоматически) |
| `DELETE /tests/:testId` | `TestsController::delete` | `TestsService.delete` |
| `POST /import` | `ImportController::importLegacy` | `ImportService.importLegacy` |

`results-summary` возвращает `{ reportSummaries: [{ reportId, counts, total }], cumulative: { passed, total } }`.
Счётчики включают только тесты, запускавшиеся в окне отчёта, по правилу «`passed` побеждает, затем
падение побеждает `skipped`».

`analytics` возвращает `{ period, kpi, reports, matrix, owners, suites, failures, lifecycle, failureAging }`.
Матрица компактна: ячейки — коды `p/f/b/s/n`.

### Межмодульные зависимости

```text
ReportsService   → PeriodsService (ensureExists, findById)
                 → ResultsRepository (findRunsCoveringWindow, findAnalyzedFailures)
                 → TestsRepository (findForEnvironment)
ReportSchedulesService → PeriodsService (findById, ensureExists)
                       → ReportsService (createForPeriod — правила окна и имени)
                       → ReportSchedulesRepository (upsert, claim, markRun, stop)
ResultsService   → WorkspacesService (findOrCreateByName)
AllureImportService → WorkspacesService (findById / findOrCreateByName)
                    → TestsRepository (harvestBatch — авто-регистрация каталога)
                    → AttachmentStorageService (save)
                    → AllureRepository (createMany)
                    → LaunchesRepository (recordImport — строка истории прогона)
LaunchesService   → ResultsRepository (findMessagesByIds)
StorageService    → WorkspacesService (findById — проверка существования)
                  → AttachmentStorageService (usage — размер каталога вложений)
                  → StorageRepository (usage, clearDetails, deleteRuns)
TestsService     → ResultsRepository (findDistinctPaths, findLatestRunPerPath)
AnalyticsService → PeriodsService (findById)
                 → ReportsRepository (findByPeriodId)
                 → TestsRepository (findForEnvironment)
                 → ResultsRepository (findRunsCoveringWindow, findFailureMessages)
ScheduleModule   → AttachmentStorageService (removeExpired — @Cron, раз в час; и при старте)
                 → ReportScheduleRunner (tick — @Cron каждую минуту → ReportSchedulesService.generateDue)
```

Все репозитории используют глобальный `DatabaseService` (`db` — клиент Drizzle).

---

## База данных (Drizzle)

| Путь | Роль |
| --- | --- |
| `api/src/common/database/schema.ts` | таблицы `Workspace`, `Period`, `Report`, `ReportSchedule`, `AutomatedTest`, `AutomatedTestEnvironment`, `TestResult`, `TestResultDetail`, `AllureLaunch`; enum `TestStatus`, `RunOrigin`; выведенные типы строк |
| `api/src/common/database/database.service.ts` | `pg.Pool` и `NodePgDatabase`: Drizzle-запросы и сырой SQL (`rows`, `run`) |
| `api/db/migrations/20261018000000_baseline.sql` | baseline: таблицы, индексы (включая GiST), CHECK-ограничения, FK, сброс последовательности `Workspace` |
| `api/db/migrations/*.sql` | накопительные миграции; применяются `db:migrate`, учёт — `_migrations` |

---

## Скрипты и конфигурация

| Файл | Роль |
| --- | --- |
| `scripts/send-test-runs.ps1` | демо-нагрузка `POST /api/results`: позитивные и негативные кейсы, ретраи, теги, `-DryRun`, `-BaseUrl`, `-Batch` (один запрос на `/api/results/batch` + проверка частичного приёма), `-Project` (одноразовый workspace) |
| `api/scripts/migrate.cjs` | `db:migrate`: применяет `api/db/migrations/*.sql`, ведёт `_migrations`, baseline из `_prisma_migrations` |
| `api/scripts/verify-db-invariants.cjs` | `db:verify`: GiST-индекс, CHECK-ограничения, индексы и CHECK расписания отчётов, каскады `TestResultDetail → TestResult`, `Workspace → Period/AutomatedTest/TestResult/AllureLaunch`, предупреждение о недостающих вложениях |
| `api/scripts/attachments-gc.cjs` | `attachments:gc`: уборка файлов вложений по TTL, `--dry-run`, `--ttl-hours` |
| `api/scripts/storage-compact.cjs` | `storage:compact`: dry-run размеров и `VACUUM (FULL, ANALYZE)` таблиц `TestResultDetail`/`TestResult` для возврата диска |
| `docker-compose.yml` | PostgreSQL 16 (`test_insights` / `test_insights_dev`), порт 5432, healthcheck |
| `vite.config.js` | React-плагин, `dedupe: react/react-dom`, `manualChunks` (react/antd/dayjs); SVG-чарты идут в ленивые чанки страниц |
| `index.html` | HTML-оболочка SPA |
| `package.json` | скрипты фронтенда/API, зависимости |
| `api/package.json` | скрипты Nest/Drizzle/Jest, зависимости API |
| `api/tsconfig.json` | CommonJS, ES2021, `strictNullChecks`, `noImplicitAny: false` |
| `api/.env.example` | шаблон окружения |
| `eslint.config.js` | flat-конфиг ESLint 9: `recommended`, `react`, `react-hooks`, `react-refresh`; скрипт `npm run lint` |
| `package-lock.json` | единственный lock-файл (npm); `pnpm-*` удалены |

---

## Зависимости и где они используются

| Пакет | Где |
| --- | --- |
| `react`, `react-dom` | всё приложение |
| `antd` | UI-компоненты (`Layout`, `Table`, `Modal`, `Form`, `Select`, `Progress`, …) |
| `@ant-design/icons` | иконки в компонентах |
| `dayjs` | `utils/format.js`, `App.jsx`, `PeriodsPage`, `PeriodModal`, `ReportModal`, `ReportScheduleModal` |
| `@ant-design/charts` | **удалён** из `package.json`: чарты реализованы собственными SVG-компонентами в `src/components/charts/` |
| `@nestjs/common`, `core`, `platform-express` | каркас API |
| `@nestjs/config` | `appConfig`, `ConfigModule` |
| `@nestjs/throttler` | глобальный guard и `@Throttle` |
| `@nestjs/schedule` | ежечасная уборка вложений (`AttachmentStorageService.removeExpired`) и ежеминутный тик расписаний отчётов (`ReportScheduleRunner.tick`) |
| `drizzle-orm`, `pg` | доступ к БД и сырой SQL; миграции — `api/scripts/migrate.cjs` |
| `class-validator`, `class-transformer` | DTO и трансформация query/body |
| `reflect-metadata`, `rxjs` | обязательные зависимости Nest |
| `jest`, `ts-jest`, `@nestjs/testing` | заявлены в `api/package.json`, тестов и конфигов нет |

---

## Состояние репозитория

- Ветка `feature/allure-import-and-testresult-detail-split`; рабочее дерево содержит незакоммиченную
  аналитику отчёта/периода, импорт Allure и расписания отчётов (`git status`).
- В работе — Allure-style переключатель видов (Обзор/Категории/Наборы/Поведение/Пакеты) в
  `report-experimental/`; в «Категориях» тесты внутри дефектной категории сгруппированы по ошибкам.
  Документация — [03-frontend.md](03-frontend.md), [11-analytics.md](11-analytics.md).
- Workspace, документация и deployment-настройки закоммичены.
- Seed-скрипта нет: установка пустая, демо-данных нет. Workspace создаётся в UI или
  автоматически при приёме запуска с `projectName`.
- `.dsh-code-index/19326952e60a.json` — **устаревший служебный снимок**: в поле `root` указан
  `C:\Users\PC\Documents\zxzx`, снимок сделан 16.10.2026 и содержит 65 файлов, включая удалённый
  удалённый seed-скрипт. Как источник истины его использовать нельзя; актуальная карта — этот
  документ. В git каталог не входит.
- `dist/` и `api/dist/` — результаты сборки, в git не входят.

## Как пользоваться индексом

- Ищете поведение экрана — начните с `src/pages/*`, затем `components/*`.
- Ищете правило API — `api/src/modules/<feature>/service/*.service.ts`.
- Ищете SQL/выборку — `api/src/modules/<feature>/repository/*.repository.ts`.
- Ищете метрику аналитики — `api/src/modules/analytics/service/lib/*` (билдеры)
  и `src/pages/report-dashboard/metrics.js` / `src/pages/period-analytics/PeriodAnalytics.jsx`.
- Ищете ограничение БД — `api/db/migrations/`.
- Ищете контракт запуска — `api/src/modules/results/service/results.service.ts` и
  [07-ingestion-and-import.md](07-ingestion-and-import.md).
- Ищете идеи по метрикам — [11-analytics.md](11-analytics.md).

## Связанные документы

- [README.md](README.md) — карта документации
- [02-architecture.md](02-architecture.md) — потоки и слои
- [05-api.md](05-api.md) — контракты
- [06-data-model.md](06-data-model.md) — схема и миграции
- [10-deployment.md](10-deployment.md) — развёртывание на сервере
- [11-analytics.md](11-analytics.md) — аналитика: текущее состояние и каталог метрик
- [12-client-integration.md](12-client-integration.md) — JUnit 4/5 и TestNG
