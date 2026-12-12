# 04. Backend (NestJS API)

API — приложение NestJS 10 на TypeScript, работающее с PostgreSQL через Drizzle ORM 0.45 и `pg`. Все маршруты
доступны под префиксом `/api`.

## Запуск и bootstrap

`api/src/main.ts`:

1. `NestFactory.create(AppModule)`.
2. Переопределяет `BigInt.prototype.toJSON` → `Number(this)`, чтобы ID сериализовались числами
   (в JSON нет BigInt).
3. `app.setGlobalPrefix('api')`.
4. Подключает `json({ limit: '10mb' })` и `urlencoded({ extended: true, limit: '10mb' })` —
   второй нужен контракту автоматизации.
5. Глобальный `ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })`.
6. `enableCors({ origin: CORS_ORIGIN })`, `enableShutdownHooks()`.
7. `listen(API_PORT ?? 3001)`; если задан `API_HOST`, сервер биндится на этот адрес (например,
   `127.0.0.1` за reverse proxy).

Скрипты (`api/package.json`): `start:dev` (nest watch), `build` (nest build), `start` (node dist/main.js),
`test` (jest, тестов сейчас нет), `db:migrate`, `db:verify`.

## Конфигурация

`api/src/config/app.config.ts` регистрирует namespace `app`:

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `DATABASE_URL` | — (обязательна) | строка подключения PostgreSQL, читается `DatabaseService` |
| `API_PORT` | `3001` | порт HTTP-сервера |
| `API_HOST` | не задан (все интерфейсы) | адрес привязки; в продакшене рекомендуется `127.0.0.1` |
| `CORS_ORIGIN` | `http://localhost:5173` | единственный разрешённый origin |
| `ENABLE_LEGACY_IMPORT` | `false` | включает `POST /api/import` только при `true` |
| `TRUST_PROXY` | `false` | доверять одному хопу `X-Forwarded-For` (включать только за reverse proxy) |
| `REPORT_SCHEDULES_ENABLED` | `true` | фоновый тик расписаний отчётов; `false` оставляет сохранённые расписания, но останавливает создание отчётов |

`ConfigModule.forRoot({ isGlobal: true, load: [appConfig] })` — конфигурация доступна во всех
модулях; `ImportService` получает её через `@Inject(appConfig.KEY)`.

`TRUST_PROXY=true` обязателен при работе за Nginx/балансировщиком: без него `req.ip` для всех
запросов равен адресу прокси, и глобальный throttle (10/сек) становится общим для всех
пользователей. Включать флаг можно только тогда, когда API недоступен напрямую (firewall,
`API_HOST=127.0.0.1`), иначе клиент сможет подделать `X-Forwarded-For`.

## Корневой модуль

`app.module.ts` подключает:

- `ConfigModule` (глобальный);
- `ThrottlerModule` с двумя окнами: `short` — 10 запросов/сек, `long` — 300/мин;
- `DatabaseModule` (глобальный, экспортирует `DatabaseService` и схему Drizzle);
- `PeriodsModule`, `ReportsModule`, `ReportSchedulesModule`, `ResultsModule`, `TestsModule`,
  `WorkspacesModule`, `ImportModule`, `AllureModule`, `LaunchesModule`, `StorageModule`;
- `ScheduleModule.forRoot()` — фоновые задачи (`AttachmentStorageService.removeExpired` раз в час,
  `ReportScheduleRunner.tick` раз в минуту);
- глобальный guard `ThrottlerGuard`.

## Модули

| Модуль | Controllers | Providers | Экспортирует | Импортирует |
| --- | --- | --- | --- | --- |
| `workspaces` | `WorkspacesController` | `WorkspacesService`, `WorkspacesRepository` | `WorkspacesService` | — |
| `periods` | `PeriodsController` | `PeriodsService`, `PeriodsRepository` | `PeriodsService` | — |
| `reports` | `PeriodReportsController`, `ReportsController` | `ReportsService`, `ReportsRepository` | — | `PeriodsModule`, `ResultsModule`, `TestsModule` |
| `schedules` | `ReportSchedulesController` | `ReportSchedulesService`, `ReportSchedulesRepository`, `ReportScheduleRunner` (`@Cron` раз в минуту) | `ReportSchedulesService` | `PeriodsModule`, `ReportsModule` |
| `results` | `ResultsController` | `ResultsService`, `ResultsRepository` | `ResultsService`, `ResultsRepository` | `WorkspacesModule` |
| `tests` | `TestsController` | `TestsService`, `TestsRepository` | `TestsService`, `TestsRepository` | `ResultsModule` |
| `analytics` | `PeriodAnalyticsController` | `PeriodAnalyticsService` | — | `PeriodsModule`, `ReportsModule`, `ResultsModule`, `TestsModule` |
| `allure` | `AllureController`, `AttachmentController` | `AllureImportService`, `AttachmentStorageService`, `AllureRepository` | `AttachmentStorageService` | `WorkspacesModule`, `TestsModule`, `LaunchesModule` |
| `launches` | `LaunchesController` | `LaunchesService`, `LaunchesRepository` | `LaunchesRepository` | `ResultsModule` |
| `storage` | `StorageController` | `StorageService`, `StorageRepository` | — | `WorkspacesModule`, `AllureModule` |
| `import` | `ImportController` | `ImportService`, `ImportRepository` | — | — |

`DatabaseModule` помечен `@Global()`, поэтому репозитории получают `DatabaseService` без явного импорта.

## Слои и типовые паттерны

### Controller

Только HTTP: декораторы маршрутов, извлечение параметров, вызов сервиса. Числовые path-параметры
проходят через `ParseBigIntPipe`. Пример — `periods.controller.ts`:

```ts
@Get(':periodId')
findById(@Param('periodId', ParseBigIntPipe) periodId: bigint) {
  return this.periodsService.findById(periodId)
}
```

Query-параметры `workspaceId` парсятся вручную через `BigInt(workspaceId)` (см. «Нюансы»).

### Service

Бизнес-правила и оркестрация: проверка дат, канонизация строк, преобразование ошибок БД в HTTP,
вычисления отчёта. Примеры:

- `PeriodsService.create` собирает границы окна (`parseRangeBoundary` + `rangeStart`/`rangeEnd`),
  проверяет `endedAt >= startedAt` с учётом необязательного времени и нормализует `environment`
  в нижний регистр.
- `WorkspacesService.create` обрезает имя (`trim`) и сохраняет регистр; поиск и проверка дубликата
  идут без учёта регистра (`findByName` сравнивает `lower(name)`), дубликат — `409`.
- `PeriodsService.update` — частичное обновление: берёт сохранённые значения для пропущенных полей,
  проверяет итоговый период и запрещает сокращать его за пределы точных окон существующих отчётов
  (границы сравниваются как моменты времени, не как даты).
- `ReportsService.createForPeriod` проверяет, что окно отчёта лежит внутри периода; границы —
  моменты времени, собранные из даты и необязательного `HH:mm`.
- `ReportsService.update` повторяет те же проверки для нового окна отчёта; `P2002` по
  `UNIQUE(periodId, name)` транслируется в `409`, `P2025` — в `404`.
- `ReportsService.updateResultsFeedback` пишет причину/комментарий одной группы ошибки одним
  `UPDATE … WHERE id IN (…) AND status IN ('failed','broken')`; не-failed id игнорируются,
  в ответе — `updated`.
- `TestsService.create` делает upsert по `(workspaceId, resultPath)`.
- `ResultsService.normalize` вручную валидирует внешний контракт; `ingestBatch` применяет его к
  каждому элементу JSON-массива и сохраняет валидные запуски, перечисляя отклонённые по индексам
  (`ResultsRepository.createMany` — один INSERT + один INSERT детализации в транзакции).

### Repository

Все обращения к БД через Drizzle (`DatabaseService.db`). Здесь же — `db.transaction` и сырой SQL (выборка запусков по пересечению
интервалов). HTTP-исключения не бросаются, кроме доменных проверок внутри импорта.

### DTO и валидация

DTO — классы `class-validator`; глобальный pipe включён с `forbidNonWhitelisted`, поэтому лишние поля
в теле запроса дают `400`. Основные DTO:

| DTO | Где | Поля |
| --- | --- | --- |
| `CreateWorkspaceDto` | workspaces | `name`: 1–200, regex `^[\p{L}\p{Nd}][\p{L}\p{Nd} ._\-]*$` (буквы любого алфавита, регистр сохраняется) |
| `CreatePeriodDto` | periods | `workspaceId: int`, `name: 1–200`, `environment: 1–100`, `startedAt/endedAt: YYYY-MM-DD` или `YYYY-MM-DDTHH:mm` |
| `UpdatePeriodDto` | periods | те же поля, кроме `workspaceId`, все опциональные (частичное обновление) |
| `CreateReportDto` | reports | `name: string (min 1)`, `startDate/endDate: YYYY-MM-DD` или `YYYY-MM-DDTHH:mm` |
| `UpdateReportDto` | reports | `name?`, `startDate?/endDate?` — любое подмножество DTO создания |
| `UpdateResultFeedbackDto` | reports | `failureReason?: ≤120`, `failureComment?: ≤5000` |
| `UpdateResultsFeedbackDto` | reports | `resultIds: int[1..2000]`, `failureReason?: ≤120`, `failureComment?: ≤5000` |
| `UpsertReportScheduleDto` | schedules | `enabled?`, `frequency: daily\|weekdays` (будни, Пн–Пт), `timeOfDay: HH:mm`, `windowHours: 1–720`, `nameTemplate: 1–200` |
| `CreateAutomatedTestDto` | tests | `workspaceId: int`, `resultPath ≤300`, `fullResponsibility ≤200`, `defaultSuiteName ≤200`, `defaultCaseName ≤300`, `defaultOwner ≤120`, `tags ≤100`, `visible?: boolean` |
| `UpdateVisibilityDto` | tests | `workspaceId: int`, `resultPaths: string[1..2000]`, `visible: boolean` |

Булевы поля принимают строки: `visible` конвертируется трансформером (`"false"`, `"0"`, `"n"` → `false`).

### Валидация контракта запусков

`POST /api/results` **не использует DTO**: тело приходит как `application/x-www-form-urlencoded`,
где значения могут быть `string | string[]`. `ResultsService.normalize`:

- `path` обязателен, обрезается до 300;
- `status` обязателен, приводится к нижнему регистру, должен быть из `passed|failed|broken|skipped`;
- `startDate` обязателен, парсится `new Date(...)`;
- `endDate` опционален, по умолчанию равен `startDate`; `endDate < startDate` → `400`;
- `projectName` по умолчанию `default`, приводится к нижнему регистру и обрезается до 200;
- `circuit` приводится к нижнему регистру, обрезается до 120;
- `tags`: массив, JSON-массив в строке или строка с разделителями `,`/`;`; читаются оба ключа —
  `tags` и `tag` (повторяющийся ключ формы);
- неизвестные поля игнорируются — контракт внешний и может расширяться.

`POST /api/results/batch` принимает JSON-массив таких же объектов (не более 1000) и валидирует
каждый элемент тем же `normalize`. Невалидные элементы не мешают сохранению остальных: ответ `201`
с `received`, `rejected`, `results` и `errors[{ index, message }]`; если невалиден весь массив —
`400` и ничего не сохраняется. Тело читается как `unknown`, поэтому DTO и глобальный
`forbidNonWhitelisted` к нему не применяются — лишние поля в объектах по-прежнему игнорируются.

## Обработка ошибок

| Ситуация | Ответ |
| --- | --- |
| Невалидное тело DTO / лишнее поле | `400` (Nest `BadRequestException`, массив сообщений) |
| Невалидный `:id` в пути | `400` («Validation failed (numeric string is expected)») |
| Сущность не найдена | `404` (`NotFoundException`) |
| `RecordNotFoundError` (update/delete не нашли строку) | `404` |
| SQLSTATE `23505` при создании workspace | повторный поиск по имени, затем успешный ответ |
| SQLSTATE `23505` при создании/обновлении отчёта (имя занято в периоде) | `409` |
| Неверные бизнес-правила (даты, статус, обратная связь) | `400` |
| Часть запусков пачки невалидна | `201`, валидные сохранены, `errors[{ index, message }]` |
| Все запуски пачки невалидны | `400` с `errors`, ничего не сохранено |
| Превышен rate limit | `429` |
| Невалидный `workspaceId` в query | `500` — `BigInt('abc')` бросает исключение (см. нюансы) |

Формат ошибки — стандартный Nest: `{ "statusCode": 400, "message": [...], "error": "Bad Request" }`.
Клиент (`dataService.js`) показывает `message` в UI.

## Ограничение частоты

| Область | `short` | `long` |
| --- | --- | --- |
| Глобально | 10 / 1 с | 300 / 1 мин |
| `POST /api/results` | 50 / 1 с | 5000 / 1 мин |
| `POST /api/results/batch` | 50 / 1 с | 5000 / 1 мин |
| `POST /api/tests/harvest` | 1 / 10 с | 10 / 1 мин |
| `POST /api/import` | 1 / 1 мин | 3 / 1 час |

`@Throttle` переопределяет **оба** именованных окна. Лимиты считаются по IP клиента; за прокси
клиентский IP берётся из `X-Forwarded-For` только при `TRUST_PROXY=true` (см. раздел
«Конфигурация»).

## Ключевые реализации

### Выборка запусков по окну

`ResultsRepository.findRunsCoveringWindow` использует `$queryRaw` с оператором пересечения
интервалов и GiST-индексом. Колонки перечислены явно, а не `SELECT *`: текст ошибки и
Allure-детали лежат в `TestResultDetail` и не должны ехать с каждой загрузкой отчёта.

```sql
SELECT "id", "workspaceId", "projectName", "path", "suiteName", "caseName", "status",
       "epic", "owner", "circuit", "failureReason", "failureComment",
       "startDate", "endDate", "tags", "externalId", "launchId", "createdAt", "updatedAt"
FROM "TestResult"
WHERE "workspaceId" = $1
  AND tstzrange("startDate", "endDate", '[]') && tstzrange($2, $3, '[]')
  AND "circuit" = $4            -- если environment задан
ORDER BY "startDate" DESC
```

Фрагменты `sql` собирают условие безопасно: значения передаются параметрами.

Обратная связь по падению переносится между отчётами периода: `findAnalyzedFailures` достаёт
разобранные падения, закончившиеся до начала окна, `FeedbackInheritanceIndex` (`common/feedback`)
сопоставляет их по `path` и нормализованному тексту ошибки (`common/text/error-signature`), а
`findResults` подставляет причину и комментарий в строку без обратной связи. Собственные значения
приоритетнее; отдельного признака «очищено вручную» нет, поэтому после очистки обоих полей перенос
снова подставит значения из более раннего отчёта. Аналитика периода применяет к выбранному запуску
каждого отчёта то же правило.

Кто догружает «холодные» данные и когда:

| Потребитель | Запрос | Что читает |
| --- | --- | --- |
| Строка отчёта | `findMessagesByIds` | сообщение только выбранного и последнего запуска пути (≤2 на путь) |
| Строка отчёта (перенос обратной связи) | `findAnalyzedFailures` | причина и комментарий разобранных падений до начала окна, вместе с их сообщениями |
| Аналитика периода | `findFailureMessages` | сообщения только `failed`/`broken` в окне (подписи ошибок) |
| Детали запуска | `findById` | вся `TestResultDetail` для одной строки |

### Сборка строк отчёта

`ReportsService.findResults`:

1. Загружает отчёт с периодом.
2. Параллельно: каталог окружения с запуском в окне отчёта (`findForEnvironment` с границами)
   и запуски за это окно.
3. Складывает запуски в `Map<path, run>` через `preferRun` (`common/reports/run-selection.ts`):
   `passed` побеждает любое падение, `failed`/`broken` побеждает `skipped`, внутри одного статуса
   побеждает более поздний запуск. Итог: **последний успешный запуск в окне**, иначе последний
   непропущенный, и только если все запуски пропущены — `skipped`.
4. Для каждой видимой записи каталога строит `ReportResultRow` (`toRow`): значения запуска имеют
   приоритет над значениями каталога; `durationMs = max(0, end - start)`. Тест без запуска в окне
   в каталог-выборку не попадает, поэтому строк с `no_run` в отчёте нет.

### История запусков

`LaunchesService.findAll` читает `AllureLaunch` (новые сверху) и одним `$queryRaw` с
`DISTINCT ON ("launchId", "path")` считает статусы всех прогонов страницы — по одному на уникальный
тест, последняя попытка побеждает; без запроса на каждую строку. `findOne` отдаёт строку истории и
тесты этого `launchId`, свёрнутые по `path`: поля строки — последняя попытка, вся цепочка лежит в
`attempts` (Allure пишет отдельный `*-result.json` на каждый ретрай). Строки отсортированы по набору
и кейсу; сообщения об ошибках догружаются только для последних попыток со статусом `failed`/`broken`
через `ResultsRepository.findMessagesByIds`. Тесты **не** сливаются с каталогом: страница прогона
показывает ровно содержимое архива, включая скрытые в каталоге.

`AllureImportService.importArchive` после записи запусков вызывает `LaunchesRepository.recordImport`.
Счётчики повторных архивов с тем же `launchId` складываются, окно `startedAt/finishedAt`
расширяется, `warnings` объединяются (не более 100). Ошибка записи истории логируется, но не
превращает уже успешный импорт в ошибку HTTP.

### Каталог и окружения

- `findForEnvironment(env, workspaceId, windowStart?, windowEnd?)` фильтрует по членству в
  окружении (`lower(env)`) и, если передано окно, — по наличию запуска этого окружения,
  пересекающегося с окном. Для обоих условий используется `EXISTS(SELECT 1 ...)`, а не
  `EXISTS(SELECT count(*))`: агрегат возвращает строку даже при нуле совпадений, и `EXISTS`
  всегда был бы истинным.
- `harvestBatch` в одной транзакции: находит существующие пути, вставляет новые
  (`skipDuplicates`), затем добавляет членства в `AutomatedTestEnvironment` (`skipDuplicates`).
  Вызывается автоматически из `TestCatalogModal` с окном периода, из импорта архива и вручную
  через `POST /tests/harvest`.
- `TestsService.create` (ручное создание/импорт) **не добавляет окружение**: параметр `environment`
  в `TestsRepository.create` есть, но сервис его не передаёт. Тест появится в отчётах только после
  автосбора каталога для нужного окружения или прямой записи в `AutomatedTestEnvironment`.
- `updateVisibility` обновляет `visible` по списку `resultPath` в рамках workspace.

### Legacy-импорт

`ImportRepository.executeImport` выполняет всё в одной транзакции:

1. Находит/создаёт workspace `default` (legacy-данные не содержат проекта); поиск без учёта регистра.
2. Периоды: валидирует имя/окружение/даты, дедуплицирует по `(name, startedAt, workspaceId)`.
3. Отчёты: дедуплицирует по `(periodId, name)`, `startDate = endDate = дата createdAt` в `APP_TIME_ZONE`.
4. Запуски: пропускает строки без `automatedTestId`, с неизвестным статусом (включая legacy
   `running`) и дубликаты `(path, startDate)`; создаёт `TestResult` с `projectName` = имя найденного
   workspace `default`.

Возвращает `{ imported, periods, reports, results, skippedResults }`.

## Тесты и качество

- В репозитории нет `*.spec.ts`/`*.e2e-spec.ts`; `api/package.json` содержит `test` и `test:e2e`,
  но каталог `api/test/` и конфиг `jest-e2e.json` отсутствуют.
- `npm --prefix api run db:verify` проходит (проверено).
- `npm run api:build` проходит без ошибок (проверено).

## Нюансы и известные проблемы

- **`BigInt()` без pipe в query**: `GET /periods?workspaceId=abc`, `GET /tests?workspaceId=abc` и
  `POST /tests/harvest?workspaceId=abc` возвращают `500`, а не `400`. Для path-параметров такой
  проблемы нет — там `ParseBigIntPipe`.
- **Harvest без `environment`**: сервис передаёт пустую строку в `harvestBatch`, а CHECK-ограничение
  `AutomatedTestEnvironment_environment_lowercase_check` запрещает `''` → транзакция падает с `500`.
  Передавайте `environment` (фронтенд передаёт `period.environment`).
- **Пустой `resultPath`**: `CreateAutomatedTestDto` не требует `MinLength`, поэтому пустая строка
  проходит валидацию и превращается в `404` («resultPath is required») в сервисе — семантически
  это `400`.
- **`CreateReportDto.name` без `MaxLength`**: значение длиннее 200 символов приведёт к ошибке БД
  (`VarChar(200)`), а не к `400`.
- **Неиспользуемый код**: `TestsRepository.addEnvironment`, `ReportsRepository.findPeriodWithReports`,
  `TestsService.findAll`, `ImportService` (используется только через контроллер) — кандидаты на
  удаление.
- **`ImportService` использует `ConfigType`** и `appConfig.KEY` — при добавлении новых настроек
  нужно обновлять `app.config.ts`.
- **Нет глобального фильтра исключений**: необработанные ошибки БД отдаются как `500`.

## Связанные документы

- Эндпоинты и примеры — [05-api.md](05-api.md)
- Схема БД — [06-data-model.md](06-data-model.md)
- Контракты приёма — [07-ingestion-and-import.md](07-ingestion-and-import.md)
