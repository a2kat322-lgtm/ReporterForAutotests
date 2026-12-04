# 02. Архитектура

## Общая картина

```mermaid
flowchart LR
    CI["CI / автотесты<br/>JUnit, Surefire"] -->|"POST /api/results<br/>form-urlencoded"| API["NestJS API<br/>:3001"]
    QA["QA / разработчик"] --> UI["React SPA<br/>:5173"]
    UI -->|"fetch JSON<br/>/api/*"| API
    API -->|"Drizzle ORM (pg)"| DB[("PostgreSQL 16<br/>:5432")]
    UI -.->|"статические файлы"| Vite["Vite dev / static build"]
```

Приложение состоит из двух независимых приложений и одной БД:

| Компонент | Расположение | Запуск | Ответственность |
| --- | --- | --- | --- |
| SPA | `src/` | `npm run dev` (Vite, :5173) | UI, ручной роутинг, вызовы API, аналитика отчёта на клиенте |
| API | `api/src/` | `npm run api:dev` (Nest, :3001) | валидация, бизнес-логика, доступ к БД |
| БД | Docker Compose | `npm run db:up` | хранение, ограничения целостности, индексы |

Сборка фронтенда (`vite build`) кладёт статику в `dist/`; API собирается `nest build` в
`api/dist/` и запускается `node dist/main.js`. Отдельного Dockerfile для приложений нет — контейнером
поставляется только PostgreSQL.

Продакшен-схема (VPS + Nginx + systemd + PostgreSQL, TLS, бэкапы) описана в
[10-deployment.md](10-deployment.md).

## Frontend: слои и поток данных

```text
index.html
└── src/main.jsx                 React.StrictMode + createRoot
    └── src/App.jsx              ConfigProvider (antd theme) + AntApp + ручной роутер
        └── pages/Dashboard.jsx  загрузка данных, обработка ошибок, выбор страницы
            ├── components/Shell.jsx        каркас: сайдбар, workspace switcher, тема
            ├── pages/PeriodsPage.jsx       список периодов (+ расписание отчётов)
            ├── pages/ReportsPage.jsx       отчёты периода + сводный график
            ├── pages/ReportPage.jsx        результаты отчёта
            ├── pages/ReportDashboard.jsx   barrel → pages/report-dashboard/ (аналитика отчёта, ленивый чанк)
            └── pages/PeriodAnalytics.jsx   barrel → pages/period-analytics/ (аналитика периода, ленивый чанк)
```

Правила:

- **Единственная точка доступа к API** — `src/services/dataService.js`; компоненты не вызывают
  `fetch` напрямую.
- **Маршрутизация ручная**: `App.jsx` парсит `window.location.pathname`, `navigate()` делает
  `history.pushState`, подписка на `popstate` возвращает состояние при кнопках браузера.
  `react-router` не используется.
- **Данные страницы загружаются в `Dashboard`** одним вызовом `getData(route)`, после чего
  передаются странице как prop `data`. Страница не знает, откуда пришли данные.
- **Загрузка зависит от маршрута** (route-level fetch): список периодов, отчёты периода и результаты
  отчёта запрашиваются разными наборами эндпоинтов; лишние данные не грузятся.
- **Тема** хранится в `localStorage` и применяется двумя способами: токены antd `ConfigProvider`
  и CSS-переменные `:root[data-theme]`.

Подробности — [03-frontend.md](03-frontend.md).

## Backend: слоистая архитектура

API следует слоистой схеме, вдохновлённой Spring Boot, но остаётся модульным NestJS-приложением:

```text
api/src/
├── main.ts                     bootstrap: префикс /api, BigInt→Number, парсеры, CORS, pipes
├── app.module.ts               корневой модуль: config, throttler, Database, фичи
├── config/app.config.ts        типизированная конфигурация из env
├── common/
│   ├── database/               DatabaseModule (global) + DatabaseService + schema.ts
│   ├── dates/                  dayStart/dayEnd, rangeStart/rangeEnd, parseDateOnly/parseRangeBoundary (в APP_TIME_ZONE)
│   └── pipes/                  ParseBigIntPipe
└── modules/
    ├── workspaces/  controller → service → repository → Drizzle
    ├── periods/     controller → service → repository → Drizzle (LEFT JOIN расписания)
    ├── reports/     controller(s) → service → repository → Drizzle (+ PeriodsService, ResultsRepository, TestsRepository)
    ├── schedules/   controller → service → repository → Drizzle (+ периодический раннер; использует PeriodsService и ReportsService)
    ├── results/     controller → service → repository → Drizzle (+ WorkspacesService)
    ├── tests/       controller → service → repository → Drizzle (+ ResultsRepository)
    ├── analytics/   controller → service (read-only, поверх Periods/Reports/Results/Tests)
    └── import/      controller → service → repository → Drizzle
```

Правила слоёв:

| Слой | Где | Можно | Нельзя |
| --- | --- | --- | --- |
| Controller | `controller/*.ts` | HTTP-декораторы, параметры, вызов сервиса | обращаться к БД напрямую, содержать бизнес-правила |
| Service | `service/*.ts` | валидация бизнес-правил, оркестрация, доменные вычисления | формировать SQL/Drizzle-запросы |
| Repository | `repository/*.ts` | Drizzle-запросы, транзакции | HTTP-исключения, знание DTO-валидации |
| DTO | `dto/*.ts` | `class-validator`-декораторы, типы контракта | логика доступа к данным |
| Module | `*.module.ts` | сборка providers/controllers, импорты | — |

### Граф модулей

```mermaid
flowchart TD
    App["AppModule"] --> Config["ConfigModule (global)"]
    App --> Throttler["ThrottlerModule + global guard"]
    App --> Database["DatabaseModule (global)"]
    App --> Workspaces
    App --> Periods
    App --> Reports
    App --> Schedules
    App --> Results
    App --> Tests
    App --> Analytics
    App --> Import

    Results --> Workspaces
    Tests --> Results
    Reports --> Periods
    Reports --> Results
    Reports --> Tests
    Schedules --> Periods
    Schedules --> Reports
    Analytics --> Periods
    Analytics --> Reports
    Analytics --> Results
    Analytics --> Tests

    Workspaces --> Database
    Periods --> Database
    Reports --> Database
    Schedules --> Database
    Results --> Database
    Tests --> Database
    Import --> Database
```

- `WorkspacesModule` экспортирует `WorkspacesService` — его использует приём запусков
  (автосоздание workspace).
- `ResultsModule` экспортирует `ResultsService` и `ResultsRepository` — репозиторий нужен отчётам
  (выборка запусков по окну) и автосбору каталога.
- `TestsModule` экспортирует `TestsService` и `TestsRepository` — каталог нужен отчётам.
- `ReportsModule` импортирует `PeriodsModule` (проверка существования периода и того, что отчёты лежат в его окне).
- `ReportSchedulesModule` импортирует `PeriodsModule` и `ReportsModule`: окно отчёта проверяется по
  периоду, а сам отчёт создаётся тем же `ReportsService.createForPeriod`, что и вручную. Обратных
  зависимостей нет, цикла модулей не возникает.

### Поток «открыть отчёт»

```mermaid
sequenceDiagram
    participant U as Браузер
    participant D as Dashboard
    participant S as dataService
    participant C as ReportsController
    participant RS as ReportsService
    participant DB as PostgreSQL

    U->>D: GET /period/1/report/2
    D->>S: getData({page:'report', periodId:1, reportId:2})
    S->>C: GET /api/reports/2
    C->>RS: findById(2)
    RS->>DB: report.findUnique(include period)
    DB-->>RS: report + period
    RS-->>S: JSON (BigInt → number)
    S->>C: GET /api/reports/2/results
    C->>RS: findResults(2)
    RS->>DB: catalog by workspace+environment with a run in [start, end]
    RS->>DB: runs overlapping [start, end] (GiST)
    DB-->>RS: catalog + runs
    RS->>RS: latestRunByPath + toRow
    RS-->>S: ReportResultRow[]
    S-->>D: { periods: [period], reports: [report], results }
    D-->>U: ReportPage
```

## Приём запуска

```mermaid
sequenceDiagram
    participant CI as Автоматизация
    participant RC as ResultsController
    participant RS as ResultsService
    participant WS as WorkspacesService
    participant R as ResultsRepository
    participant DB as PostgreSQL

    CI->>RC: POST /api/results (form-urlencoded) или /results/batch (JSON)
    RC->>RS: ingestRun(raw body)
    RS->>RS: normalize(): path/status/dates/tags/projectName
    RS->>WS: findOrCreateByName(projectName ?? 'default')
    WS->>DB: findByName / create (P2002 → повторный поиск)
    WS-->>RS: workspace
    RS->>R: create({...run, workspaceId})
    R->>DB: INSERT TestResult
    RS-->>CI: 201 { received, id, path, status, workspaceId, projectName }
```

Дубликаты запусков не отсекаются: повторный POST создаёт новую строку (это осознанно — один и тот
же тест может запускаться многократно). Идемпотентны только операции каталога (upsert по
`(workspaceId, resultPath)`) и legacy-импорт (проверка `path + startDate`).

`POST /api/results/batch` — тот же путь, но тело — JSON-массив: `normalize` вызывается для каждого
элемента, валидные запуски пишутся одним `INSERT` (`ResultsRepository.createMany`) в одной
транзакции с детализацией, отклонённые возвращаются в `errors` по индексам.

## Сквозные механизмы

| Механизм | Реализация | Комментарий |
| --- | --- | --- |
| Сериализация BigInt | `BigInt.prototype.toJSON = Number` в `main.ts` | все ID в JSON — числа |
| Валидация DTO | глобальный `ValidationPipe` (`whitelist`, `transform`, `forbidNonWhitelisted`) | неизвестные поля → `400` |
| Ручная валидация | `POST /api/results` и `/results/batch` без DTO | контракт внешний, лишние поля игнорируются |
| Ограничение частоты | `ThrottlerModule` + `ThrottlerGuard` глобально | переопределения на `results`, `harvest`, `import` |
| Плановые задачи | `ScheduleModule` (глобально) | `AttachmentStorageService.removeExpired` — раз в час и при старте; `ReportScheduleRunner.tick` — раз в минуту создаёт отчёты по расписаниям периодов |
| Ошибки | `NotFoundException` / `BadRequestException` Nest | `RecordNotFoundError` → `404`, SQLSTATE `23505` → `409` |
| Транзакции | `db.transaction` в `harvestBatch`, `create` (каталог), `executeImport` | атомарность пакетных операций |
| CORS | `app.enableCors({ origin: CORS_ORIGIN })` | по умолчанию `http://localhost:5173` |
| Лимит тела | `json({ limit: '10mb' })`, `urlencoded({ limit: '10mb' })` | пакетная отправка результатов |

## Ключевые проектные решения

| Решение | Причина | Следствие |
| --- | --- | --- |
| Отчёт = окно дат, запуски не привязаны к отчёту | отчёт можно создать/удалить, не трогая данные; один запуск виден в нескольких отчётах | выборка по пересечению интервалов, GiST-индекс |
| Каталог как фильтр отчёта | в отчёт попадают только известные тесты, которые запускались в окне отчёта | каталог периода строится по запускам периода; отчёт дополнительно фильтрует его по своему окну; запуски без каталога невидимы |
| `resultPath` — бизнес-ключ, а не ID | стабильная связь запусков и каталога при переимпорте | upsert, уникальность в рамках workspace |
| Workspace-скоупинг | несколько проектов в одной БД, изоляция данных | все выборки фильтруются по `workspaceId`; удаление workspace каскадно |
| Канонизация строк в БД (`lower`, `btrim`) | избежать расхождений при сравнении окружений и путей | CHECK-ограничения, индексы по точному равенству |
| `environment`/`circuit` как TEXT, а не enum | произвольные названия окружений | нормализация в коде и CHECK-констрейнты |
| BigInt-ключи | рост данных, стабильные числовые ID | ограничение точности при экспорте в JS (см. ниже) |
| Отдельная таблица `AutomatedTestEnvironment` | тест может участвовать в нескольких окружениях | составной PK, каскад, GIN больше не нужен |
| Ручной роутинг на History API | минимальные зависимости, 5 экранов | нет вложенных layout-роутов; ленивые чанки у обеих страниц аналитики |

## Риски и технический долг архитектуры

- **Нет аутентификации**: API доверяет сети. Legacy-импорт защищён только флагом окружения и
  заголовком подтверждения.
- **BigInt → Number**: ID больше `2^53` потеряют точность при сериализации. Практически недостижимо
  при текущих объёмах, но ограничение стоит держать в голове.
- **Клиентская аналитика отчёта**: при большом отчёте агрегация выполняется в браузере. Аналитика
  периода, наоборот, считается на сервере одним запросом (`GET /periods/:id/analytics`).
- **`workspaceId` в клиенте** хранится в `localStorage`; при его отсутствии создание периода/теста
  уйдёт с `workspaceId: null` и получит `400`. Выбор workspace — обязательный первый шаг.
- **Дублирование CSS**: `src/styles.css` содержит повторяющиеся блоки `:root` и стилей — правки
  нужно вносить в оба места либо провести чистку.
- **Baseline-миграция**: история схлопнута в `20261018000000_baseline`; на существующей БД её
  нужно отметить применённой вручную (см. [06-data-model.md](06-data-model.md#история-миграций)).

## Связанные документы

- Контракты API — [05-api.md](05-api.md)
- Модель данных и индексы — [06-data-model.md](06-data-model.md)
- Приём данных и импорт — [07-ingestion-and-import.md](07-ingestion-and-import.md)
