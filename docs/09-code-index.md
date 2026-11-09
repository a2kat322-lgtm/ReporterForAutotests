# 09. Индекс кода

Навигационная карта репозитория: где что лежит, какие символы экспортирует файл и где
обрабатывается каждый эндпоинт. Цифры актуальны на 07.11.2026 (без `node_modules`, `dist`,
`.dsh-code-index`).

## Сводка

| Область | Файлов | Строк | Комментарий |
| --- | ---: | ---: | --- |
| `src/` (frontend) | 94 | ~7 700 | React-компоненты, страницы, сервис, SVG-графики, стили |
| `api/src/` (backend) | 76 | ~4 370 | 10 доменных модулей, 12 контроллеров, 12 сервисов, 9 репозиториев |
| `api/prisma/` | 9 | ~470 | схема, baseline-миграция и накопительные миграции, lock-файл |
| **Итого** | **179** | **~12 570** | плюс `scripts/`, конфиги и документация |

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
| `App.jsx` | 91 | провайдеры, тема, роутинг | `default App`; внутренние `getRoute`, `getPath`, `getInitialTheme`, `getInitialWorkspaceId` |
| `constants.js` | 18 | константы UI | `envColors`, `environmentOptions`, `runOriginMeta`, `runOriginOptions` |
| `styles.css` | 209 | темы и стили | CSS-переменные `:root`, `[data-theme="light"]`, стили таблиц, аналитики, матриц |
| `services/dataService.js` | 226 | HTTP-клиент | `getData`, `getPhaseAnalytics`, `getWorkspaces`, `getLaunches`, `getLaunch`, `getStorageUsage`, `purgeStorage`, `createWorkspace`, `deleteWorkspace`, `createPhase`, `updatePhase`, `deletePhase`, `createReport`, `updateReport`, `deleteReport`, `updateResultFeedback`, `getAutomatedTests`, `createAutomatedTest`, `createAutomatedTestsBulk`, `updateAutomatedTestsVisibility`, `deleteAutomatedTest`, `harvestAutomatedTests`, `importAllureResults`, `importLegacyData` |
| `utils/format.js` | 36 | форматирование | `formatDate`, `formatDuration`, `formatBytes`, `formatCount` |
| `utils/errorSignature.js` | 27 | нормализация ошибок | `normalizeErrorMessage` (id, line numbers, URL, числа) |
| `utils/reportView.js` | 39 | сводка результатов | `buildReportView` (фильтры, статусы, группировка по наборам) |
| `utils/testFileParser.js` | 79 | парсер JSON-каталога | `parseTestsFile`; внутренние `cleanString`, `cleanTags`, `normalizeEntry` |
| `pages/Dashboard.jsx` | 87 | загрузка данных и выбор страницы | `default Dashboard`; ленивые `PhaseAnalytics`, `ReportDashboard`, `HelpPage`, `RunsHistoryPage`, `LaunchReportPage`, `LaunchAnalytics`, `SettingsPage` |
| `pages/SettingsPage.jsx` | 50 | настройки | `default SettingsPage`; тумблер «Allure style таблицы» и `StorageCard` (размеры хранилища, очистка) |
| `pages/PhasesPage.jsx` | 160 | список фаз | `default PhasesPage`; создание/редактирование через `PhaseModal`, `openCreate`/`openEdit` |
| `pages/ReportsPage.jsx` | 144 | отчёты фазы | `default ReportsPage`; внутри `save`, `remove`, колонки; `ReportModal` в режимах создания/редактирования |
| `pages/ReportPage.jsx` | 48 | результаты отчёта | `default ReportPage`; `ResultsExplorer`, импорт архива, drawer деталей |
| `pages/RunsHistoryPage.jsx` | 186 | история запусков | `default RunsHistoryPage`; `LaunchStatusBadges`, фильтры поиска/окружения/источника, таблица прогонов |
| `pages/LaunchReportPage.jsx` | 85 | отчёт одного прогона | `default LaunchReportPage`; шапка прогона, источник, предупреждения импорта, `ResultsExplorer`, кнопка «Открыть аналитику» |
| `pages/LaunchAnalytics.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/launch-analytics/` |
| `pages/launch-analytics/` | 4 файла, ~270 | аналитика прогона | `LaunchAnalytics.jsx` (композиция), `metrics.js` (`buildLaunchMetrics`: wall-clock, параллелизм, уникальные тесты, повторы), `RetriesTable.jsx`, `index.js`; разделы переиспользуются из `report-dashboard` |
| `pages/ReportDashboard.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/report-dashboard/` |
| `pages/report-dashboard/` | 21 файл, ~670 | аналитика отчёта | `ReportDashboard.jsx` (композиция страницы), `metrics.js` (`buildReportMetrics`), `constants.js`, `utils.js`; `components/*` — секции (`OwnerSection`, `AnalysisSection`, `SlowTests`) и таблицы/графики |
| `pages/PhaseAnalytics.jsx` | 3 | barrel ленивого маршрута | реэкспорт из `pages/phase-analytics/` |
| `pages/phase-analytics/` | 15 файлов, ~520 | аналитика фазы | `PhaseAnalytics.jsx`, `constants.js`, `utils.js`; `components/*` — графики, `PhaseMatrix`, `ReportComparison`, таблицы ошибок/владельцев/наборов, `Hygiene` |
| `components/charts/` | 10 файлов, ~560 | SVG-графики аналитики | `index.js` — barrel; `StackedBarChart`, `ColumnChart`, `LineChart`, `DonutChart`, `BoxPlot`, `DurationProfile`, `ParetoChart`; общие `chartUtils.js` и `ChartPrimitives.jsx` |
| `components/MetricCard.jsx` | 11 | плитка KPI | общая для аналитики отчёта и фазы |
| `components/Shell.jsx` | 141 | каркас, workspace switcher, тема | `default Shell` |
| `components/PageHeading.jsx` | 16 | заголовок страницы | `default PageHeading` |
| `components/StatusTag.jsx` | 15 | тег статуса | `default StatusTag` |
| `components/ReportTables.jsx` | 177 | таблицы наборов/кейсов | `SuiteTable`, `CaseTable`; внутри `getCaseColumns` |
| `components/RunDetails.jsx` | 59 | детали запуска, обратная связь | `default RunDetails`, `FailureFeedbackFields`, `failureReasons` |
| `components/ResultsChart.jsx` | 46 | SVG-донат результатов | `default ResultsChart` |
| `components/ResultsExplorer.jsx` | 95 | результаты отчёта/прогона | `default ResultsExplorer`; `ResultsChart` + фильтры + `SuiteTable` |
| `components/ReportsSummaryChart.jsx` | 77 | сводка по отчётам фазы | `default ReportsSummaryChart`; накопительный результат, стековые полосы |
| `components/CatalogTableParts.jsx` | 109 | колонки каталога | `toDtoPayload`, `getCaseColumns`, `getSuiteColumns`, `caseEmptyText`, `catalogEmptyText` |
| `components/catalog/` | 2 файла, ~64 | таблица каталога | `CatalogTable.jsx` (раскрывающиеся наборы), `catalogUtils.js` (`groupCatalog`, `compareCatalogNames`) |
| `components/TestCatalogModal.jsx` | 212 | модальное окно каталога | `default TestCatalogModal`; состояние, импорт, Harvest, видимость |
| `components/HarvestModal.jsx` | 44 | окно Harvest | `default HarvestModal` |
| `components/PhaseModal.jsx` | 75 | создание и редактирование фазы | `default PhaseModal`; `phase` включает режим редактирования |
| `components/ReportModal.jsx` | 70 | создание и редактирование отчёта | `default ReportModal`; `report` включает режим редактирования |

### UI-поток

```text
main.jsx → App.jsx → Dashboard.jsx
                         ├─ Shell.jsx (sidebar/header/theme)
                         ├─ PhasesPage → PhaseModal
                         ├─ ReportsPage → ReportModal, TestCatalogModal
                         │                   ├─ HarvestModal
                         │                   └─ CatalogTableParts + catalog/CatalogTable
                         │                   └─ ReportsSummaryChart
                         ├─ ReportPage → ResultsExplorer → ResultsChart, ReportTables → RunDetails
                         ├─ RunsHistoryPage (lazy) → таблица прогонов
                         ├─ LaunchReportPage (lazy) → ResultsExplorer
                         ├─ LaunchAnalytics (lazy) → launch-analytics/{metrics, RetriesTable} + report-dashboard/*
                         ├─ ReportDashboard (lazy) → report-dashboard/{metrics, components}
                         └─ PhaseAnalytics (lazy) → phase-analytics/components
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
применяются. `PhaseAnalytics` получает
готовый серверный агрегат `GET /phases/:id/analytics`: KPI, тренд, сравнение отчётов, матрицу,
ошибки, владельцев, наборы, гигиену; клиент только фильтрует и сортирует. Подробный каталог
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
| `common/database/prisma.module.ts` | 5 | глобальный Prisma-модуль | `PrismaModule` |
| `common/database/prisma.service.ts` | 7 | lifecycle Prisma | `PrismaService` (`$connect`, `$disconnect`) |
| `common/dates/day-range.ts` | 180 | границы дня в `APP_TIME_ZONE`, разбор дат | `parseDateOnly`, `parseDateTime`, `dateInZone`, `dayStart`, `dayEnd`, `appTimeZone` |
| `common/pipes/parse-bigint.pipe.ts` | 13 | валидация числового path-параметра | `ParseBigIntPipe` |

### Модули

| Модуль | Файлы | Ключевые методы |
| --- | --- | --- |
| `workspaces` | 5: `workspaces.module.ts`, `controller`, `service`, `repository`, `dto/create-workspace.dto.ts` | `findAll`, `findById`, `create`, `findOrCreateByName`, `canonicalName`, `delete` (каскад + `deletedRuns`/`deletedDetails` из `deleteWithResultCounts`) |
| `phases` | 6: `phases.module.ts`, `controller`, `service`, `repository`, `dto/create-phase.dto.ts`, `dto/update-phase.dto.ts` | `findAll(workspaceId)`, `findById`, `create`, `update` (частичное, проверяет окна отчётов), `ensureExists`, `delete` |
| `reports` | 9: `reports.module.ts`, `controller/phase-reports`, `controller/reports`, `service/reports`, `service/report-view.utils`, `repository/reports`, `dto/create-report`, `dto/update-report`, `dto/update-result-feedback` | `findByPhaseId`, `findResultsByPhaseId`, `createForPhase`, `update`, `findResults`, `updateResultFeedback`, `delete`; `toRow` собирает run-агрегаты (флаки, stale green, ретраи) |
| `results` | 5: `results.module.ts`, `controller`, `service`, `repository`, `dto/run-payload.ts`, `dto/run-summary.ts` | `normalize`, `ingestRun`; `create`, `findById`, `updateFeedback`, `findRunsCoveringWindow`, `countRunsCoveringWindow`, `findMessagesByIds`, `findFailureMessages`, `findDistinctPaths`, `findLatestRunPerPath`, `circuitFilter`; типы `RunPayload`, `NormalizedRun`, `RunSummary`, `ReportResultRow` |
| `launches` | 5: `launches.module.ts`, `controller/launches`, `service/launches`, `repository/launches`, `dto/launch.dto.ts` | `findAll(workspaceId)`, `findOne(launchId)`; `findAll`, `findById`, `statusCounts` (один счётчик на `path`, последняя попытка), `findRuns`, `recordImport`; `findOne` сворачивает ретраи в одну строку с `attempts`; типы `LaunchSummary`, `LaunchDetail`, `LaunchRunRow`, `LaunchAttempt`, `LaunchImportRecord`, enum `RunOrigin` |
| `storage` | 6: `storage.module.ts`, `controller/storage`, `service/storage`, `repository/storage`, `dto/purge-storage.dto.ts`, `dto/storage-usage.ts` | `usage(workspaceId, beforeDate)`, `purge(dto)`, `startCompaction`, `getCompactionStatus`, `runCompaction` (фон); репозиторий: `usage`, `databaseUsage`, `clearDetails`, `deleteRuns`, `compactTables`; типы `StorageUsage`, `StorageDatabaseUsage`, `StorageCompactionStatus`, `PurgeStorageResult`, `PurgeScope` |
| `tests` | 7: `tests.module.ts`, `controller`, `service`, `repository`, `dto/create-automated-test`, `dto/bulk-automated-tests`, `dto/update-visibility` | `findForEnvironment`, `create`, `createBulk`, `updateVisibility`, `harvestFromResults`, `delete`; `harvestBatch`, `findByResultPath`, `update`, `addEnvironment` (не используется) |
| `analytics` | 15: `analytics.module.ts`, `controller/phase-analytics`, `dto/analytics.types.ts`, `service/phase-analytics.service.ts` (оркестратор), `service/lib/*` (11 файлов) | `getPhaseAnalytics`; билдеры `buildEntries`, `fillStatus`, `buildReportRows`, `buildKpi`, `buildOwners`, `buildSuites`, `buildFailures`, `buildLifecycle`, `buildFailureAging`, `buildMatrix`, `buildHygiene`; утилиты `normalizeMessage`, `percentile`, `ratio`, `isFailure` |
| `import` | 4: `import.module.ts`, `controller`, `service`, `repository` | `importLegacy`, `executeImport`; интерфейсы `LegacyPhase`, `LegacyReport`, `LegacyResult`, `LegacyImportPayload` |
| `allure` | 8: `allure.module.ts`, `controller/allure`, `controller/attachment`, `service/allure-import.service.ts`, `service/allure-parser.ts`, `service/zip-reader.ts`, `service/attachment-storage.service.ts`, `repository/allure.repository.ts` | `importArchive`, `pickCandidate` (слияние с запуском формы), `toEnrichment`, `storeSteps`, `storeAttachments`, `findFile`; `parseAllureArchive`, `readZip`; `save`, `resolve`, `contentType`, `removeExpired` (`@Cron`); `findUnlinkedRuns`, `enrich` |

`analytics/service/lib/` разбит по доменам: `entries.ts`, `report-rows.ts`, `kpi.ts`, `owners.ts`,
`suites.ts`, `failures.ts`, `lifecycle.ts`, `failure-aging.ts`, `matrix.ts`, `hygiene.ts` и общие
`analytics.utils.ts`. `PhaseAnalyticsService` только загружает данные и собирает результат.

### Карта эндпоинтов

| Метод и путь | Контроллер :: метод | Сервис |
| --- | --- | --- |
| `GET /workspaces` | `WorkspacesController::findAll` | `WorkspacesService.findAll` |
| `POST /workspaces` | `WorkspacesController::create` | `WorkspacesService.create` |
| `GET /workspaces/:workspaceId` | `WorkspacesController::findById` | `WorkspacesService.findById` |
| `DELETE /workspaces/:workspaceId` | `WorkspacesController::delete` | `WorkspacesService.delete` |
| `GET /phases` | `PhasesController::findAll` | `PhasesService.findAll` |
| `POST /phases` | `PhasesController::create` | `PhasesService.create` |
| `GET /phases/:phaseId` | `PhasesController::findById` | `PhasesService.findById` |
| `PATCH /phases/:phaseId` | `PhasesController::update` | `PhasesService.update` |
| `DELETE /phases/:phaseId` | `PhasesController::delete` | `PhasesService.delete` |
| `GET /phases/:phaseId/reports` | `PhaseReportsController::findByPhase` | `ReportsService.findByPhaseId` |
| `GET /phases/:phaseId/reports/results-summary` | `PhaseReportsController::findResultsSummary` | `ReportsService.findResultsByPhaseId` |
| `GET /phases/:phaseId/analytics` | `PhaseAnalyticsController::findForPhase` | `PhaseAnalyticsService.getPhaseAnalytics` |
| `POST /phases/:phaseId/reports` | `PhaseReportsController::create` | `ReportsService.createForPhase` |
| `GET /reports/:reportId` | `ReportsController::findById` | `ReportsService.findById` |
| `PATCH /reports/:reportId` | `ReportsController::update` | `ReportsService.update` |
| `GET /reports/:reportId/results` | `ReportsController::findResults` | `ReportsService.findResults` |
| `PATCH /reports/results/:resultId/feedback` | `ReportsController::updateResultFeedback` | `ReportsService.updateResultFeedback` |
| `DELETE /reports/:reportId` | `ReportsController::delete` | `ReportsService.delete` |
| `POST /results` | `ResultsController::ingest` | `ResultsService.ingestRun` |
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
| `POST /tests/bulk` | `TestsController::createBulk` | `TestsService.createBulk` |
| `POST /tests/visibility` | `TestsController::updateVisibility` | `TestsService.updateVisibility` |
| `POST /tests/harvest` | `TestsController::harvest` | `TestsService.harvestFromResults` |
| `DELETE /tests/:testId` | `TestsController::delete` | `TestsService.delete` |
| `POST /import` | `ImportController::importLegacy` | `ImportService.importLegacy` |

`results-summary` возвращает `{ reportSummaries: [{ reportId, counts, total }], cumulative: { passed, total } }`.
Счётчики считаются по видимому каталогу окружения фазы и правилу «последний запуск, но `passed`
побеждает», тому же, что и в представлении отчёта.

`analytics` возвращает `{ phase, kpi, reports, matrix, owners, suites, failures, hygiene }`.
Матрица компактна: ячейки — коды `p/f/b/s/n`; `hygiene` включает запуски вне каталога, дубли,
чужой `circuit` и пересечения окон отчётов.

### Межмодульные зависимости

```text
ReportsService   → PhasesService (ensureExists, findById)
                 → ResultsRepository (findRunsCoveringWindow)
                 → TestsRepository (findForEnvironment)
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
AnalyticsService → PhasesService (findById)
                 → ReportsRepository (findByPhaseId)
                 → TestsRepository (findForEnvironment)
                 → ResultsRepository (findRunsCoveringWindow, countRunsCoveringWindow, findFailureMessages)
ScheduleModule   → AttachmentStorageService (removeExpired — @Cron, раз в час; и при старте)
```

Все репозитории используют глобальный `PrismaService`.

---

## Prisma

| Путь | Роль |
| --- | --- |
| `api/prisma/schema.prisma` | модели `Workspace`, `Phase`, `Report`, `AutomatedTest`, `AutomatedTestEnvironment`, `TestResult`, `TestResultDetail`, `AllureLaunch`; enum `TestStatus`, `RunOrigin` |
| `api/prisma/migrations/20261018000000_baseline/migration.sql` | baseline: таблицы, индексы (включая GiST), CHECK-ограничения, FK, сброс последовательности `Workspace` |
| `api/prisma/migrations/migration_lock.toml` | провайдер `postgresql` |

---

## Скрипты и конфигурация

| Файл | Роль |
| --- | --- |
| `scripts/send-test-runs.ps1` | демо-нагрузка `POST /api/results`: позитивные и негативные кейсы, ретраи, теги, `-DryRun`, `-BaseUrl` |
| `api/scripts/verify-db-invariants.cjs` | `db:verify`: GiST-индекс, CHECK-ограничения, каскады `TestResultDetail → TestResult`, `Workspace → Phase/AutomatedTest/TestResult/AllureLaunch`, предупреждение о недостающих вложениях |
| `api/scripts/attachments-gc.cjs` | `attachments:gc`: уборка файлов вложений по TTL, `--dry-run`, `--ttl-hours` |
| `api/scripts/storage-compact.cjs` | `storage:compact`: dry-run размеров и `VACUUM (FULL, ANALYZE)` таблиц `TestResultDetail`/`TestResult` для возврата диска |
| `docker-compose.yml` | PostgreSQL 16 (`test_insights` / `test_insights_dev`), порт 5432, healthcheck |
| `vite.config.js` | React-плагин, `dedupe: react/react-dom`, `manualChunks` (react/antd/dayjs); SVG-чарты идут в ленивые чанки страниц |
| `index.html` | HTML-оболочка SPA |
| `package.json` | скрипты фронтенда/API, зависимости |
| `api/package.json` | скрипты Nest/Prisma/Jest, зависимости API |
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
| `dayjs` | `utils/format.js`, `App.jsx`, `PhasesPage`, `PhaseModal`, `ReportModal` |
| `@ant-design/charts` | **удалён** из `package.json`: чарты реализованы собственными SVG-компонентами в `src/components/charts/` |
| `@nestjs/common`, `core`, `platform-express` | каркас API |
| `@nestjs/config` | `appConfig`, `ConfigModule` |
| `@nestjs/throttler` | глобальный guard и `@Throttle` |
| `@nestjs/schedule` | ежечасная уборка вложений (`@Cron` в `AttachmentStorageService`) |
| `@prisma/client`, `prisma` | доступ к БД и миграции |
| `class-validator`, `class-transformer` | DTO и трансформация query/body |
| `reflect-metadata`, `rxjs` | обязательные зависимости Nest |
| `jest`, `ts-jest`, `@nestjs/testing` | заявлены в `api/package.json`, тестов и конфигов нет |

---

## Postman-клиент

Каталог `postman/` появился после снятия снимка выше и в сводку не входит: это отдельный
Node.js-клиент, а не часть React/NestJS-приложения.

| Файл | Роль | Экспорты / ключевые сущности |
| --- | --- | --- |
| `postman/newman-reporter-report/index.js` | Newman-репортер: форма + архив | `module.exports = Reporter`; `locationOf`, `statusOf`, `buildAllureResult`, `post`, `uploadArchive` |
| `postman/newman-reporter-report/package.json` | локальный npm-пакет `newman-reporter-report` | подключается в `newman -r report` |
| `postman/run.js` | запуск коллекции без публикации пакета | `main`, `parseArgs`; ждёт `report-done` |
| `postman/instrument.js` | автоинструментирование существующей коллекции | `instrumentScript`, `convertTests`, `instrumentRequest`; маркеры `reporter:*` |
| `postman/collection-runner/` | готовая коллекция для импорта в Postman UI | `Reporter-for-autotests.postman_collection.json`, `build.js`, `README.md` |
| `postman/postman-ui-snippet.js` | сниппет для Collection Runner | `check()` + `pm.sendRequest` (только форма) |
| `postman/smoke.js` | смоук-тест клиента | мок-API, 3 запроса, проверка формы и архива |
| `postman/package.json` | зависимости клиента | `newman`, `adm-zip`, `newman-reporter-report` (file:) |

Подробности — [13-postman-integration.md](13-postman-integration.md).

## Состояние репозитория

- Ветка `master`; актуальный список коммитов — `git log --oneline`.
- Workspace, документация и deployment-настройки закоммичены; аналитика фазы добавлена в рабочее
  дерево и на момент обновления индекса не закоммичена (`git status`).
- `api/prisma/seed.ts` удалён: установка пустая, демо-данных нет. Workspace создаётся в UI или
  автоматически при приёме запуска с `projectName`.
- `.dsh-code-index/19326952e60a.json` — **устаревший служебный снимок**: в поле `root` указан
  `C:\Users\PC\Documents\zxzx`, снимок сделан 16.10.2026 и содержит 65 файлов, включая удалённый
  `api/prisma/seed.ts`. Как источник истины его использовать нельзя; актуальная карта — этот
  документ. В git каталог не входит.
- `dist/` и `api/dist/` — результаты сборки, в git не входят.

## Как пользоваться индексом

- Ищете поведение экрана — начните с `src/pages/*`, затем `components/*`.
- Ищете правило API — `api/src/modules/<feature>/service/*.service.ts`.
- Ищете SQL/выборку — `api/src/modules/<feature>/repository/*.repository.ts`.
- Ищете метрику аналитики — `api/src/modules/analytics/service/lib/*` (билдеры)
  и `src/pages/report-dashboard/metrics.js` / `src/pages/phase-analytics/PhaseAnalytics.jsx`.
- Ищете ограничение БД — `api/prisma/migrations/`.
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
- [13-postman-integration.md](13-postman-integration.md) — Postman и Newman
