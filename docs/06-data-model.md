# 06. Модель данных

СУБД — PostgreSQL 16, схема описана в `api/src/common/database/schema.ts` (Drizzle), изменения —
SQL-файлами в `api/db/migrations/`.

## ER-диаграмма

```mermaid
erDiagram
    Workspace ||--o{ Period : "workspaceId"
    Workspace ||--o{ AutomatedTest : "workspaceId"
    Workspace ||--o{ TestResult : "workspaceId"
    Workspace ||--o{ AllureLaunch : "workspaceId"
    Period ||--o{ Report : "periodId"
    Period ||--o| ReportSchedule : "periodId"
    ReportSchedule }o--o| Report : "lastReportId"
    AutomatedTest ||--o{ AutomatedTestEnvironment : "automatedTestId"
    AutomatedTest ||..o{ TestResult : "path = resultPath (логическая связь, без FK)"
    AllureLaunch ||..o{ TestResult : "launchId (логическая связь, без FK)"
```

Связи:

- Все сущности, кроме `AutomatedTestEnvironment`, имеют `workspaceId` и каскадно удаляются вместе
  с workspace.
- `Period → Report` — каскадное удаление.
- `Period → ReportSchedule` — 1:1 (уникальный `periodId`) и каскадное удаление; отчёты расписания при
  этом не удаляются, они принадлежат периоду.
- `ReportSchedule → Report` (`lastReportId`) — `ON DELETE SET NULL`: удаление последнего отчёта не
  ломает расписание.
- `AutomatedTest → AutomatedTestEnvironment` — каскадное удаление.
- `TestResult` **не связан** ни с `Report`, ни с `AutomatedTest`: отчёт выбирает запуски по окну
  дат, а каталог сопоставляется по строковому `path = resultPath`. Это позволяет хранить запуски
  тестов, ещё не добавленных в каталог.
- `AllureLaunch` связан с запусками логически по строковому `launchId`; отдельного FK нет, потому
  что строка истории — это метаданные импорта, а запуски могут попасть в неё только при импорте.

## Таблицы

### `Workspace`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `name` | `VARCHAR(200)` | NOT NULL, UNIQUE; хранится после `trim`, регистр сохраняется; поиск — `lower(name) = lower(trim(input))` |
| `createdAt` | `TIMESTAMPTZ(3)` | NOT NULL, default `now()` |
| `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL, `@updatedAt` |

Индексы: `Workspace_name_key` (unique), `Workspace_createdAt_idx`.

Имя приходит из `projectName` запусков или вводится вручную в сайдбаре (имя «как ввели»: заглавные
буквы сохраняются). При первом запуске нового проекта workspace создаётся автоматически. Уникальность
и поиск по имени — без учёта регистра, поэтому `MyApp` и `myapp` — одно и то же пространство.

Удаление — один `DELETE FROM "Workspace"`; PostgreSQL каскадом убирает периоды, отчёты, каталог,
окружения, `TestResult` (а через него `TestResultDetail`) и `AllureLaunch`. Приложение не удаляет
детей по одному. Файлы вложений на диске каскадом не удаляются: они общие для одинакового
содержимого (`sha256`) и живут по `ATTACHMENT_TTL_HOURS`.

### `Period`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `workspaceId` | `BIGINT` | NOT NULL, FK → `Workspace.id`, `ON DELETE CASCADE` |
| `name` | `VARCHAR(200)` | NOT NULL |
| `environment` | `TEXT` | NOT NULL; CHECK `environment = lower(btrim(environment))` |
| `startedAt` | `DATE` | NOT NULL |
| `startedAtTime` | `TIME` | NULL; `HH:mm:ss` в `APP_TIME_ZONE`; `NULL` — сутки целиком |
| `endedAt` | `DATE` | NOT NULL |
| `endedAtTime` | `TIME` | NULL; `HH:mm:ss` в `APP_TIME_ZONE`; `NULL` — сутки целиком |
| `createdAt` | `TIMESTAMPTZ(3)` | NOT NULL, default `now()` |
| `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL, `@updatedAt` |

Индексы: `Period_createdAt_idx`, `Period_workspaceId_idx`.
Ограничение `Period_environment_lowercase_check` входит в baseline-миграцию
`20261018000000_baseline` (исторически оно появилось в
`20261020000000_canonicalize_environment_and_paths`).

`startedAt`/`endedAt` — календарные даты без часового пояса. Необязательные
`startedAtTime`/`endedAtTime` уточняют границу до минуты; `NULL` означает «сутки целиком».
Границы окна для отчётов, аналитики и автосбора каталога вычисляются в `APP_TIME_ZONE`
(IANA, по умолчанию `Europe/Moscow`): начало — `00:00:00.000` дня или указанное время,
конец — `23:59:59.999` дня или указанное время. В БД зона не хранится, это настройка приложения.

### `Report`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `periodId` | `BIGINT` | NOT NULL, FK → `Period.id`, `ON DELETE CASCADE` |
| `name` | `VARCHAR(200)` | NOT NULL; UNIQUE в паре с `periodId` |
| `startDate` | `DATE` | NOT NULL |
| `startTime` | `TIME` | NULL; `HH:mm:ss` в `APP_TIME_ZONE`; `NULL` — сутки целиком |
| `endDate` | `DATE` | NOT NULL |
| `endTime` | `TIME` | NULL; `HH:mm:ss` в `APP_TIME_ZONE`; `NULL` — сутки целиком |
| `createdAt` | `TIMESTAMPTZ(3)` | NOT NULL, default `now()` |
| `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL, `@updatedAt` |
| `author` | `VARCHAR(120)` | NOT NULL, default `'You'`; отчеты расписания пишут `'Расписание'` |

Индексы: `Report_periodId_name_key` (unique), `Report_periodId_createdAt_idx`,
`Report_periodId_startDate_endDate_idx`.

Бизнес-правило «окно отчёта внутри периода» проверяется в сервисе, а не в БД: сравниваются
точные границы окон, собранные из даты и необязательного времени.

### `ReportSchedule`

Необязательное расписание автоматического создания отчётов: у периода не больше одного.

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `periodId` | `BIGINT` | NOT NULL, UNIQUE, FK → `Period.id`, `ON DELETE CASCADE` |
| `enabled` | `BOOLEAN` | NOT NULL, default `true`; `false` — сохранено, но не запускается (выключено вручную или автоматически) |
| `frequency` | `TEXT` | NOT NULL, CHECK `daily` \| `weekdays` (будни, Пн–Пт) |
| `timeOfDay` | `TIME` | NOT NULL, `HH:mm:ss` в `APP_TIME_ZONE` |
| `windowHours` | `INTEGER` | NOT NULL, CHECK 1–720 |
| `nameTemplate` | `VARCHAR(200)` | NOT NULL; подстановки `{date}`, `{time}`, `{period}` |
| `nextRunAt` | `TIMESTAMPTZ(3)` | NOT NULL; ближайшая точка запуска |
| `lastRunAt` | `TIMESTAMPTZ(3)` | NULL; когда раннер последний раз обрабатывал точку |
| `lastReportId` | `BIGINT` | NULL, FK → `Report.id`, `ON DELETE SET NULL` |
| `lastError` | `TEXT` | NULL; безопасный текст последней неудачи для интерфейса |
| `createdAt` / `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL |

Индексы: `ReportSchedule_periodId_key` (unique), `ReportSchedule_nextRunAt_idx` (`enabled`, `nextRunAt`).
CHECK `ReportSchedule_frequency_check` ограничивает периодичность значениями `daily`/`weekdays`, а
`ReportSchedule_window_hours_check` держит окно в диапазоне 1–720 часов.

Моменты (`nextRunAt`, `lastRunAt`) — абсолютный `TIMESTAMPTZ`; `timeOfDay` интерпретируется в
`APP_TIME_ZONE`, как и границы периодов/отчётов. Окно создаваемого отчёта —
`[nextRunAt, nextRunAt + windowHours]`, обрезанное по концу периода: окно смотрит вперёд и
наполняется результатами по мере их поступления. Раннер (`ReportScheduleRunner`)
тикает раз в минуту, обрабатывает просроченные точки по одной и сдвигает `nextRunAt` условным
`UPDATE`, поэтому несколько экземпляров API не создают дубль. Перед обработкой очереди тик выключает
включённые расписания, чей `nextRunAt` оказался вне окна периода, а по исчерпании периода расписание
получает `enabled = false`.

### `AutomatedTest`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `workspaceId` | `BIGINT` | NOT NULL, FK → `Workspace.id`, `ON DELETE CASCADE` |
| `resultPath` | `VARCHAR(300)` | NOT NULL; CHECK `resultPath = btrim(resultPath) AND resultPath <> ''`; UNIQUE с `workspaceId` |
| `fullResponsibility` | `VARCHAR(200)` | NULL |
| `defaultSuiteName` | `VARCHAR(200)` | NULL |
| `defaultCaseName` | `VARCHAR(300)` | NULL |
| `defaultOwner` | `VARCHAR(120)` | NULL |
| `tags` | `JSONB` | NOT NULL, default `'[]'` |
| `visible` | `BOOLEAN` | NOT NULL, default `true` |
| `source` | `VARCHAR(30)` | NOT NULL, default `'manual'` (`manual`, `harvested`; у старых записей может быть `file`) |
| `createdAt` / `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL |

Индексы: `AutomatedTest_workspaceId_resultPath_key` (unique).

### `AutomatedTestEnvironment`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `automatedTestId` | `BIGINT` | FK → `AutomatedTest.id`, `ON DELETE CASCADE` |
| `environment` | `TEXT` | CHECK `environment = lower(btrim(environment)) AND environment <> ''` |

PK — составной `(automatedTestId, environment)`; индекс `AutomatedTestEnvironment_environment_idx`.
Таблица определяет, в каких окружениях тест участвует (какие периоды его видят).

### `TestResult`

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `BIGINT` | PK, autoincrement |
| `workspaceId` | `BIGINT` | NOT NULL, FK → `Workspace.id`, `ON DELETE CASCADE` |
| `projectName` | `VARCHAR(200)` | NOT NULL; каноническая форма `projectName` запуска |
| `path` | `VARCHAR(300)` | NOT NULL; CHECK `path = btrim(path) AND path <> ''` |
| `suiteName` | `VARCHAR(200)` | NULL |
| `caseName` | `VARCHAR(300)` | NULL |
| `displayName` | `VARCHAR(300)` | NULL; `@DisplayName` метода: явное поле `displayName` архива или неслужебный `name` Allure — заголовок теста |
| `classDisplayName` | `VARCHAR(200)` | NULL; `@DisplayName` класса или `labels.suite` Allure, отличный от FQCN |
| `status` | `TestStatus` | NOT NULL (`passed`, `failed`, `broken`, `skipped`) |
| `epic` | `VARCHAR(200)` | NULL; Allure `labels.epic` — верхний уровень иерархии Behaviour |
| `owner` | `VARCHAR(120)` | NULL |
| `circuit` | `VARCHAR(120)` | NULL; CHECK `circuit IS NULL OR circuit = lower(circuit)` |
| `host` | `VARCHAR(200)` | NULL; Allure `labels.host` — машина, на которой выполнялся запуск |
| `thread` | `VARCHAR(200)` | NULL; Allure `labels.thread` — воркер; пара `host + thread` задаёт дорожку таймлайна |
| `failureReason` | `VARCHAR(120)` | NULL |
| `failureComment` | `TEXT` | NULL |
| `startDate` / `endDate` | `TIMESTAMPTZ(3)` | NOT NULL |
| `tags` | `JSONB` | NOT NULL, default `'[]'` |
| `externalId` | `VARCHAR(128)` | NULL; `uuid` результата Allure, ключ идемпотентности импорта |
| `launchId` | `VARCHAR(128)` | NULL; один загруженный архив = один прогон CI |
| `createdAt` / `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL |

Это «горячая» строка запуска: её выбирают списковые запросы (отчёт — тысячи строк за запрос,
аналитика — сотни тысяч), поэтому в ней остались только поля, нужные для таблицы и агрегатов.
`epic` хранится здесь же, а не в `TestResultDetail`: страница отчёта фильтрует по нему каждую
строку, и отдельная догрузка добавила бы запрос на каждый отчёт.

`host`/`thread` тоже лежат на горячей строке, но в общий `runSummarySelect` не входят: их читает
только выборка одного прогона (`LaunchesRepository.findRuns`). Так отчёты и аналитика не тянут
две дополнительные колонки на каждом скане, а таймлайн получает воркеры всех попыток одним
запросом.

Индексы:

| Индекс | Назначение |
| --- | --- |
| `TestResult_workspaceId_path_startDate_idx` | история запусков по пути |
| `TestResult_workspaceId_startDate_endDate_idx` | диапазонные выборки |
| `TestResult_workspaceId_circuit_startDate_idx` | контур + диапазон дат одним индексом |
| `TestResult_period_overlap_gist_idx` | `GIST (tstzrange("startDate","endDate",'[]'))` — пересечение интервалов |
| `TestResult_workspaceId_externalId_key` | UNIQUE — идемпотентность импорта архивов |
| `TestResult_workspaceId_launchId_idx` | группировка запусков одного прогона CI |

### `TestResultDetail`

«Холодная» часть запуска, связь 1:1 по `resultId` (PK, FK → `TestResult.id`, `ON DELETE CASCADE`):

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `resultId` | `BIGINT` | PK, FK → `TestResult.id`, `ON DELETE CASCADE` |
| `message` | `TEXT` | NULL; текст ошибки от формы или из `allure-results` |
| `steps` | `JSONB` | NOT NULL, default `'[]'`; дерево шагов из `allure-results` (тело теста; встроенные шаги Allure 3 `Before: …`/`After: …` лежат здесь, API отдаёт их отдельно) |
| `beforeSteps` | `JSONB` | NOT NULL, default `'[]'`; шаги `before`-фикстур из контейнеров `*-container.json` |
| `afterSteps` | `JSONB` | NOT NULL, default `'[]'`; шаги `after`-фикстур из контейнеров |
| `attachments` | `JSONB` | NOT NULL, default `'[]'`; метаданные вложений (`name`, `type`, `size`, `key`) |
| `parameters` | `JSONB` | NOT NULL, default `'[]'`; параметры параметризованного запуска |
| `links` | `JSONB` | NOT NULL, default `'[]'`; ссылки Allure: `[{ name, url, type }]` (`tms`, `issue`, `link`); `@Issues` даёт несколько записей `type = "issue"` |
| `statusDetails` | `JSONB` | NULL; `{ message, trace, known, muted, flaky }` |

Почему отдельно: списковые запросы (`findRunsCoveringWindow`) отдают тысячи строк запусков, а
сообщение и Allure-детали нужны либо для одного запуска (рисование деталей), либо только для
упавших (аналитика подписей ошибок). Колонки в горячей строке заставляли бы каждое чтение
пролистывать в разы больше страниц. Поэтому:

- строка `TestResultDetail` создаётся только если у запуска есть текст ошибки или Allure-детали
  (у «сухих» прогонов её нет);
- сообщения для строки отчёта читаются точечно по PK — только для выбранного и последнего запуска
  пути (`ResultsRepository.findMessagesByIds`);
- аналитика догружает сообщения только по `failed`/`broken` (`findFailureMessages`);
- `GET /api/results/:resultId/details` склеивает обе таблицы обратно в плоский объект, поэтому
  контракт API не менялся.

`steps`, `beforeSteps`, `afterSteps`, `attachments`, `parameters`, `links`, `statusDetails`
заполняются только импортом `allure-results`; у запусков, отправленных формой, их нет. Файлы вложений в PostgreSQL **не
хранятся**: в JSONB лежат метаданные с ключом `sha256`, сами байты — в `ATTACHMENTS_DIR`
(по умолчанию `api/storage/attachments`, каталог нужно бэкапить отдельно от БД). Байты живут по
жёсткому TTL (`ATTACHMENT_TTL_HOURS`, 48 ч): API удаляет их по возрасту, поэтому метаданные старых
запусков переживают свои файлы.

Встроенные шаги Allure 3 `Before: …`/`After: …` хранятся в `steps` как есть: `findById` в
`ResultsRepository` переносит их в `beforeSteps`/`afterSteps` при чтении, поэтому старые строки не
требуют повторного импорта.

Объём этих данных и очистку даёт модуль `storage` («Настройки» → «Хранилище»,
`GET /storage/usage` и `POST /storage/purge`; контракт — в [05-api.md](05-api.md)). Размер —
оценка по `pg_column_size` строк workspace (страницы и индексы не учитываются). Очистка
`scope = "details"` зануляет `steps`/`beforeSteps`/`afterSteps`/`attachments`/`parameters`/`links`/
`statusDetails`, но сохраняет `message`; `scope = "runs"` удаляет строки `TestResult`, а
`TestResultDetail` уходят каскадом. Файлы таблиц после очистки не уменьшаются — место возвращает только перезапись
(`VACUUM FULL`: кнопка «Сжать» в карточке или `npm run storage:compact`;
см. [10-deployment.md](10-deployment.md)).

### `AllureLaunch`

История загруженных архивов `allure-results`; одна строка — один прогон CI (`launchId`).

| Колонка | Тип | Ограничения |
| --- | --- | --- |
| `id` | `VARCHAR(128)` | PK; Allure `launchId`, он же в `TestResult.launchId` |
| `workspaceId` | `BIGINT` | NOT NULL, FK → `Workspace.id`, `ON DELETE CASCADE` |
| `environment` | `VARCHAR(120)` | NOT NULL; канонический `circuit` архива |
| `origin` | `RunOrigin` | NOT NULL, default `unknown`; `ci`, `local` или `unknown` (не передан клиентом) |
| `projectName` | `VARCHAR(200)` | NOT NULL; имя workspace на момент импорта |
| `fileName` | `VARCHAR(255)` | NULL; имя последнего загруженного ZIP |
| `archives` | `INTEGER` | NOT NULL, default `1`; сколько архивов объединено в прогон |
| `imported` / `enriched` / `duplicates` | `INTEGER` | NOT NULL, default `0`; итог импорта |
| `totalResults` | `INTEGER` | NOT NULL, default `0`; импортированных результатов (попыток) в архивах |
| `attachments` / `catalogCreated` | `INTEGER` | NOT NULL, default `0` |
| `warnings` | `JSONB` | NOT NULL, default `'[]'`; не более 100 записей |
| `startedAt` / `finishedAt` | `TIMESTAMPTZ(3)` | NULL; окно запусков из архива |
| `createdAt` / `updatedAt` | `TIMESTAMPTZ(3)` | NOT NULL |

Индекс `AllureLaunch_workspaceId_createdAt_idx` обслуживает историю рабочего пространства.
Статусы (`passed/failed/broken/skipped`) в строке не хранятся: `GET /launches` считает их по
`TestResult.launchId`, по одному на уникальный `path` (последняя попытка побеждает) — поэтому
ретраи не завышают счётчики, а отчёт прогона всегда отражает фактическое состояние запусков.
При нескольких архивах с одним `launchId` счётчики складываются, окно расширяется,
`fileName` остаётся от последнего архива. Если архив целиком состоял из дублей, строка всё равно
создаётся — иначе отправка исчезла бы из истории. `origin` задаётся при первом импорте; повторный
импорт с тем же `launchId` не перезаписывает уже известный источник, но может заполнить `unknown`.

Индекс GiST объявлен **только в baseline-миграции** (`20261018000000_baseline`), его нет в
`schema.ts`: Drizzle не описывает индексы по выражениям. Без него окно отчёта падает в
последовательное сканирование (на 1,5 млн строк замер дал 194 мс против 4,3 мс с индексом),
поэтому существование индекса закреплено проверкой `npm --prefix api run db:verify`
(`api/scripts/verify-db-invariants.cjs`): она падает, если индекс пропал или его удаляет какая-то
миграция. Та же проверка следит за `UNIQUE(periodId)`, индексом очереди `(enabled, nextRunAt)` и
CHECK-ограничениями `ReportSchedule`. Прогоняйте её после `npm --prefix api run db:migrate`.

## Инварианты

1. **Канонические строки.** `Period.environment`, `TestResult.circuit`,
   `AutomatedTestEnvironment.environment`, `TestResult.path`, `AutomatedTest.resultPath`
   хранятся в нижнем регистре и/или обрезанными по краям; CHECK-ограничения не дают записать
   неканонические значения в обход приложения.
2. **Уникальность.**
   - workspace name — глобально;
   - `(workspaceId, resultPath)` — в каталоге;
   - `(periodId, name)` — у отчётов;
   - `(automatedTestId, environment)` — членство;
   - `periodId` — у расписания отчётов (не больше одного на период).
3. **Ссылочная целостность.** Удаление workspace удаляет всё; удаление периода — его отчёты и
   расписание; удаление каталога — его членства. Запуски не удаляются ни при удалении периода, ни
   при удалении отчёта; `ReportSchedule.lastReportId` при удалении отчёта становится `NULL`.
4. **Логическая связь запуск ↔ каталог** по `path = resultPath` и одному workspace; FK нет
   намеренно, чтобы принимать запуски до регистрации теста.
5. **Нет идемпотентности запусков**: `POST /results` и каждый элемент `POST /results/batch` всегда
   создают новую строку; одинаковые `path + startDate` допускаются (в отличие от legacy-импорта,
   который их пропускает).
6. **История импорта не теряется.** `AllureLaunch` создаётся после каждого успешного импорта,
   включая архивы без новых запусков; повторный импорт с тем же `launchId` дополняет ту же строку,
   а не создаёт вторую.

## Алгоритм сопоставления отчёта и запусков

Вход: `report` (с периодом), `environment = trim(report.period.environment)`, окно
`[rangeStart(report.startDate, report.startTime), rangeEnd(report.endDate, report.endTime)]`, где
границы считаются в `APP_TIME_ZONE`: без времени — от `00:00:00.000` до `23:59:59.999`, с временем —
точная минута.

1. Каталог: `AutomatedTest` этого workspace, у которого есть членство в `environment` и есть запуск
   с `circuit = environment`, пересекающийся с окном отчёта.
2. Запуски: `TestResult` этого workspace, у которых `tstzrange(startDate, endDate, '[]')`
   пересекается с окном, и `circuit = environment` (точное совпадение, оба в нижнем регистре).
   Сортировка `startDate DESC`.
3. Скрытые записи каталога (`visible = false`) отбрасываются.
4. Для каждого `path` выбирается одна строка по старшинству статуса: `passed` побеждает любое
   падение, `failed`/`broken` побеждает `skipped`, внутри одного статуса побеждает более поздний
   запуск. Поэтому `skipped` остаётся строкой отчёта, только если других запусков в окне нет.
5. Строка отчёта собирается из каталога и запуска: значения запуска приоритетны. Тест без запуска
   в окне в выборку не попадает, поэтому `no_run` в строках отчёта не встречается.
6. `durationMs = max(0, endDate - startDate)`.

Это же правило используется в `results-summary` для подсчёта статусов по каждому отчёту периода
(без построения строк): тест, не запускавшийся в окне отчёта, не добавляет строку.

> Из-за правила 4 отчет может показать `passed`, хотя последний прогон упал. Это осознанное
> решение (коммит «Prefer earliest passing run over later failures in report view»), но комментарий
> в `scripts/send-test-runs.ps1` («должен победить более поздний broken») ему противоречит — верьте
> реализации и этому документу.

## Идентификаторы

- Все ключи — `BIGINT` с автоинкрементом: `Period`/`Report` через последовательности (`SERIAL` →
  `BIGINT`), `AutomatedTest`/`TestResult` — через `GENERATED BY DEFAULT AS IDENTITY`; в самых ранних
  версиях использовались CUID-строки.
- В JSON `BigInt` превращается в `Number` (глобальный `toJSON`).
- Точность `Number` — до `2^53 - 1` (≈ 9·10^15). При текущих объёмах недостижимо, но при экспорте
  больших ID возможна потеря точности; при необходимости возвращайте ID строками.

## История миграций

> **18.10.2026 история схлопнута.** В `api/db/migrations/` остался один baseline-файл
> `20261018000000_baseline.sql`, который создаёт финальную схему на чистой БД. Таблица ниже —
> историческая хронология до схлопывания: на новой установке этих файлов нет, а в старой БД
> остаётся таблица `_prisma_migrations` (её записи `scripts/migrate.cjs` переносит в `_migrations`
> при первом запуске). Порядок применения — лексикографический по имени файла.

> В строках ниже сохранены исторические имена: до миграции `20261126210000_rename_phase_to_period`
> сущность называлась `Phase`, а колонка отчёта — `phaseId`.

| Миграция | Что делает |
| --- | --- |
| `20260501000000_init` | начальная схема: enum `Environment`, `TestStatus` (с `running`), `Phase`, `Report`, `TestResult` с `steps`, привязкой к отчёту и FK |
| `20261013104649_add_automated_tests` | первая версия каталога (`name`, `description`, `suite`) |
| `20261013110000_automated_tests_external_id` | `automatedTestId`, уникальность вместо `name` |
| `20261013120000_automation_contract` | новый контракт: `broken` вместо `running`; `TestResult` — самостоятельный запуск без FK на отчёт; каталог по `resultPath` |
| `20261013130000_add_failure_feedback` | добавляет `TestResult.failureReason`, `failureComment` (после пересоздания таблицы; `IF NOT EXISTS`) |
| `20261013200000_automated_tests_visible_flag` | флаг `visible` |
| `20261013210000_report_integer_id` | `Report.id` → autoincrement integer, перенумерация |
| `20261013220000_remove_automated_test_display` | `display` → `defaultCaseName`, удаление колонки |
| `20261013230000_report_date_range` | `Report.startDate/endDate` + индекс |
| `20261014090000_environment_as_string` | `environment` из enum в `TEXT` |
| `20261014100000_bigint_autoincrement_ids` | все ID → `BIGINT` |
| `20261015120000_catalog_environment` | временная `AutomatedTest.environments TEXT[]` + GIN |
| `20261016120000_normalize_test_environments` | нормализация в `AutomatedTestEnvironment`, CHECK нижнего регистра |
| `20261020000000_canonicalize_environment_and_paths` | канонизация окружений/путей, CHECK-ограничения, индекс `circuit` |
| `20261020010000_report_unique_name_per_phase` | переименование дублей и `UNIQUE(phaseId, name)` |
| `20261020020000_add_updated_at` | `updatedAt` в `Phase`, `Report`, `TestResult` |
| `20261020030000_gist_overlap_index` | GiST-индекс по `tstzrange(startDate, endDate)` |
| `20261021000000_workspaces` | `Workspace`, сквозной `workspaceId`, `projectName`, FK, скоуп-индексы |
| `20261022000000_remove_empty_default_workspace` | удаляет пустой служебный workspace `default` на чистой установке (создан для бэкфилла) |

После схлопывания добавлены миграции: `20261101150000_allure_results_import` — колонки
`steps`, `attachments`, `parameters`, `statusDetails`, `externalId`, `launchId` в `TestResult` и
два индекса (уникальный по `(workspaceId, externalId)`, обычный по `(workspaceId, launchId)`);
`20261101170000_allure_links` — колонка `links`; `20261101180000_test_result_detail_split` — вынос
`message`, `steps`, `attachments`, `parameters`, `links`, `statusDetails` в `TestResultDetail`
(данные переносятся, колонки удаляются) и замена индекса `(workspaceId, circuit)` на
`(workspaceId, circuit, startDate)`; `20261102130000_test_result_epic` — колонка `TestResult.epic`
для фильтра отчёта по Epic; `20261102235500_allure_launch_history` — таблица `AllureLaunch` для
страницы «История запусков» с бэкфиллом уже импортированных `launchId` из `TestResult`;
`20261103003100_allure_launch_origin` — enum `RunOrigin` и колонка `AllureLaunch.origin`
(`ci`/`local`/`unknown`) для разделения CI/CD и локальных прогонов.

Миграция `20261126210000_rename_phase_to_period` переименовывает `Phase` → `Period`,
`Report.phaseId` → `periodId` и связанные индексы/ограничения; данные сохраняются.

Миграция `20261128163000_period_report_window_time` добавляет необязательные `TIME`-колонки
`Period.startedAtTime`, `Period.endedAtTime`, `Report.startTime`, `Report.endTime`; существующие
строки не меняются — `NULL` сохраняет прежнее значение «сутки целиком».

Миграция `20261129001000_report_schedules` добавляет таблицу `ReportSchedule` — расписание
автоматических отчётов (1:1 к периоду) с CHECK-ограничениями периодичности и индексами
`ReportSchedule_periodId_key`, `ReportSchedule_nextRunAt_idx`.

Миграция `20261129010000_report_schedule_weekdays` сужает периодичность до `daily` и `weekdays`:
значения `weekly`/`monthly` сводятся к `daily`, колонки `weekday`/`dayOfMonth` и их
CHECK-ограничения удаляются, `ReportSchedule_frequency_check` пересоздаётся.

Миграция `20261211120000_result_detail_fixtures_and_host_thread` добавляет в `TestResultDetail`
колонки `beforeSteps` и `afterSteps` (`JSONB`, default `'[]'`) — шаги `before`/`after`-фикстур из
Allure-контейнеров, которые раньше не импортировались, — и в `TestResult` колонки `host`/`thread`
для дорожек таймлайна. Существующие строки получают пустые массивы и `NULL`; фикстуры и воркеры
появляются после повторного импорта архива.

Миграция `20261222150000_test_result_display_names` добавляет в `TestResult` необязательные
колонки `displayName` и `classDisplayName` для заголовков из `@DisplayName`. Старые строки
получают `NULL` и продолжают отображаться по прежнему fallback (`caseName`/`name`/`path`).

### Порядок миграций

Применение — лексикографически по имени файла: `scripts/migrate.cjs` читает
`api/db/migrations/*.sql`, применяет каждый файл в транзакции и пишет имя в `_migrations`.
Старое имя `20260309000000_add_failure_feedback` (до исправления датировки) осталось только в
`_migrations`/`_prisma_migrations` и применению не мешает. Повторный запуск идемпотентен.

## Пустая установка

В проекте **нет seed-скрипта** и демо-данных. После `npm --prefix api run db:migrate` база пустая:

```text
Workspace = 0, Period = 0, Report = 0, ReportSchedule = 0, AutomatedTest = 0, TestResult = 0
```

Служебный workspace `default` больше не создаётся на чистой установке: baseline сразу сбрасывает
последовательность `Workspace`, поэтому первый созданный workspace получает `id = 1`.

Дальше workspace появляется одним из способов:

- пользователь создаёт его в интерфейсе (кнопка «Новое пространство»);
- `POST /api/results` с `projectName` создаёт workspace автоматически (в пачке — одно создание на
  каждое уникальное имя);
- запуск без `projectName` или legacy-импорт создают workspace `default` по требованию.

Для наполнения стенда используйте `scripts/send-test-runs.ps1` (отправляет запуски) и создайте
период/отчёт в интерфейсе; каталог наполняется автосбором при открытии.

## Работа со схемой

```powershell
npm --prefix api run db:migrate   # применить api/db/migrations/*.sql
npm --prefix api run db:verify    # инварианты, которые не выражает schema.ts
npm run api:build                 # проверка типов
```

Правила проекта:

- API **не** применяет миграции при старте;
- `db push`/`synchronize` не используются — ограничения (CHECK, GiST) живут только в миграциях;
- изменения схемы сопровождаются новой миграцией; демо-данные в репозиторий не добавляются.

## Связанные документы

- Как данные попадают в БД — [07-ingestion-and-import.md](07-ingestion-and-import.md)
- Сервисная логика выборки — [04-backend.md](04-backend.md)
- API — [05-api.md](05-api.md)
