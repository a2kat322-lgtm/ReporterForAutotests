# 05. Справочник API

Базовый URL: `http://localhost:3001/api`. Все ответы — JSON (`Content-Type: application/json`),
кроме запроса запусков, который принимает и `application/x-www-form-urlencoded`.

## Общие соглашения

- **Идентификаторы** в БД — `BIGINT`, в JSON — числа (`BigInt` сериализуется через `toJSON`).
- **Даты без времени** (`Period.startedAt/endedAt`, `Report.startDate/endDate`) — в запросах
  `YYYY-MM-DD` (сутки целиком) или `YYYY-MM-DDTHH:mm` (граница с точностью до минуты); в ответах
  календарный день приходит как ISO 8601 с `00:00:00.000Z`, а время суток — отдельными полями
  `startedAtTime`/`endedAtTime` (период) и `startTime`/`endTime` (отчёт): `HH:mm:ss` или `null`
  (значит «сутки целиком»).
- **Часовой пояс календарных дат** — `APP_TIME_ZONE` (IANA, по умолчанию `Europe/Moscow`). Окна отчётов,
  сводка, аналитика и harvest считают сутки в этом поясе; запуски остаются абсолютными моментами.
  Веб-интерфейс показывает тот же пояс из `VITE_APP_TIME_ZONE` — значения должны совпадать.
- **Даты-время** (`TestResult.startDate/endDate`, `createdAt`) — ISO 8601 с UTC.
- **Ошибки** — формат Nest:
  ```json
  { "statusCode": 400, "message": ["workspaceId must be an integer number"], "error": "Bad Request" }
  ```
- **Пагинации нет**: списки возвращаются целиком, сортировка фиксирована в репозиториях.
- **Аутентификации нет**: сервис рассчитан на доверенный контур.
- **Лимиты** — см. [04-backend.md](04-backend.md#ограничение-частоты). При превышении — `429`.
- **`workspaceId`** — необязательный query-параметр списков; без него возвращаются данные всех
  workspace (кроме Harvest, где он обязателен).

### Сводная таблица эндпоинтов

| Метод | Путь | Назначение | Успех |
| --- | --- | --- | --- |
| `GET` | `/workspaces` | список проектов | `200` |
| `POST` | `/workspaces` | создать проект | `201` |
| `GET` | `/workspaces/:workspaceId` | проект по ID | `200` |
| `DELETE` | `/workspaces/:workspaceId` | удалить проект (каскадно) | `200` |
| `GET` | `/periods` | периоды (опц. `?workspaceId=`) | `200` |
| `POST` | `/periods` | создать период | `201` |
| `GET` | `/periods/:periodId` | период по ID | `200` |
| `PATCH` | `/periods/:periodId` | изменить настройки периода | `200` |
| `DELETE` | `/periods/:periodId` | удалить период и его отчёты | `200` |
| `GET` | `/periods/:periodId/schedule` | расписание автоматических отчётов периода | `200` |
| `PUT` | `/periods/:periodId/schedule` | создать или заменить расписание | `200` |
| `POST` | `/periods/:periodId/schedule/run` | создать отчёт расписания сейчас | `201` |
| `DELETE` | `/periods/:periodId/schedule` | удалить расписание | `200` |
| `GET` | `/periods/:periodId/reports` | отчёты периода | `200` |
| `GET` | `/periods/:periodId/reports/results-summary` | сводка статусов по отчётам | `200` |
| `GET` | `/periods/:periodId/analytics` | аналитика периода: KPI, сравнение, матрица | `200` |
| `POST` | `/periods/:periodId/reports` | создать отчёт | `201` |
| `GET` | `/reports/:reportId` | отчёт с периодом | `200` |
| `PATCH` | `/reports/:reportId` | изменить настройки отчёта | `200` |
| `GET` | `/reports/:reportId/results` | результаты отчёта | `200` |
| `PATCH` | `/reports/results/:resultId/feedback` | обратная связь по падению | `200` |
| `PATCH` | `/reports/results/feedback` | обратная связь по падению для группы запусков | `200` |
| `DELETE` | `/reports/:reportId` | удалить отчёт | `200` |
| `POST` | `/results` | принять запуск от автоматизации | `201` |
| `POST` | `/results/batch` | принять пачку запусков (JSON-массив) | `201` |
| `GET` | `/results/:resultId/details` | шаги, вложения, параметры запуска | `200` |
| `POST` | `/allure/import` | импорт zip-архива `allure-results` | `201` |
| `GET` | `/launches` | история загруженных архивов (опц. `?workspaceId=`) | `200` |
| `GET` | `/launches/:launchId` | прогон и его запуски | `200` |
| `GET` | `/attachments/:key` | файл вложения из архива | `200` |
| `GET` | `/storage/usage` | оценка размера запусков и детализации workspace | `200` |
| `POST` | `/storage/purge` | очистить детализацию или запуски (всё / старше даты) | `200` |
| `GET` | `/storage/compact` | состояние фонового `VACUUM FULL` | `200` |
| `POST` | `/storage/compact` | запустить сжатие таблиц результатов | `202` |
| `GET` | `/tests` | каталог тестов | `200` |
| `POST` | `/tests` | создать/обновить тест каталога | `201` |
| `POST` | `/tests/visibility` | показать/скрыть тесты | `200` |
| `POST` | `/tests/harvest` | собрать каталог из запусков | `200` |
| `DELETE` | `/tests/:testId` | удалить тест из каталога | `200` |
| `POST` | `/import` | legacy-импорт (по флагу) | `201` |

> `README.md` в корне содержит устаревший список эндпоинтов (в частности, `POST /api/reports/:id/results`).
> Актуальный контракт — в этом документе и в коде контроллеров.

---

## Workspaces

### `GET /workspaces`

Все проекты, сортировка по `createdAt` (возрастание).

```json
[
  { "id": 1, "name": "default", "createdAt": "2026-10-17T09:00:00.000Z", "updatedAt": "2026-10-17T09:00:00.000Z" }
]
```

### `POST /workspaces`

Создать проект. Имя обрезается по краям (`trim()`) и сохраняется в том регистре, в котором его ввели
(`MyApp` остаётся `MyApp`); поиск и проверка дубликата идут без учёта регистра.

```bash
curl -X POST http://localhost:3001/api/workspaces \
  -H "Content-Type: application/json" \
  -d '{"name":"MyApp"}'
```

| Поле | Тип | Ограничения |
| --- | --- | --- |
| `name` | string | 1–200, regex `^[\p{L}\p{Nd}][\p{L}\p{Nd} ._\-]*$` (буквы любого алфавита, цифры, пробел и `. _ -`) |

Ответ `201` — созданная запись. `400` — невалидное имя или лишние поля. `409` — пространство с таким
именем уже есть: `{ "message": "Workspace \"MyApp\" already exists" }`. Сравнение регистронезависимое,
поэтому `myapp` и `MyApp` считаются одним пространством.

### `GET /workspaces/:workspaceId`

`200` — запись; `404` — `{ "message": "Workspace not found" }`; `400` — нечисловой ID.

### `DELETE /workspaces/:workspaceId`

Удаляет проект **каскадно**: периоды, отчёты, каталог, окружения, запуски, их детализацию
(`TestResultDetail`) и историю загрузок (`AllureLaunch`). Приложение делает один `DELETE`, всё
остальное удаляет PostgreSQL по `ON DELETE CASCADE`; `db:verify` проверяет эти ограничения.

```json
{ "deleted": true, "id": 1, "deletedRuns": 42, "deletedDetails": 17 }
```

`deletedRuns`/`deletedDetails` читаются непосредственно перед удалением и используются в сообщении
интерфейса (информационные счётчики, не часть транзакции удаления). `404` — если записи нет.

Файлы вложений на диске каскадом не удаляются: они общие для одинакового содержимого
(`sha256`) и живут по TTL, поэтому после удаления пространства их уберёт обычная уборка
(`ATTACHMENT_TTL_HOURS`). Физический размер БД после удаления не уменьшается — для возврата
места ОС нужно сжатие (`storage:compact`, см. [10-deployment.md](10-deployment.md)).

---

## Periods

Модель периода:

```json
{
  "id": 1,
  "workspaceId": 1,
  "name": "Release 2.4.0",
  "environment": "stage",
  "startedAt": "2025-04-18T00:00:00.000Z",
  "startedAtTime": "09:15:00",
  "endedAt": "2025-04-21T00:00:00.000Z",
  "endedAtTime": "18:45:00",
  "createdAt": "2026-10-17T09:00:00.000Z",
  "updatedAt": "2026-10-17T09:00:00.000Z",
  "schedule": null
}
```

`schedule` — расписание автоматических отчётов периода (см. [Расписания отчётов](#расписания-отчётов))
или `null`, если оно не настроено. Поле присутствует в `GET /periods`, `GET /periods/:periodId` и в
`period` у `GET /reports/:reportId`.

### `GET /periods`

Query: `workspaceId?` — фильтр по проекту. Сортировка `createdAt DESC`.

### `POST /periods`

```bash
curl -X POST http://localhost:3001/api/periods \
  -H "Content-Type: application/json" \
  -d '{"workspaceId":1,"name":"Release 2.5.0","environment":"Stage","startedAt":"2026-10-01","endedAt":"2026-10-10"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `workspaceId` | number | целое, существует в БД |
| `name` | string | 1–200 |
| `environment` | string | 1–100, приводится к нижнему регистру |
| `startedAt`, `endedAt` | string | `YYYY-MM-DD` (сутки целиком) или `YYYY-MM-DDTHH:mm`; `endedAt >= startedAt` |

Ответ `201` — период. Ошибки: `400` (валидация, даты), `500` при несуществующем `workspaceId`
(нарушение FK).

### `GET /periods/:periodId` · `DELETE /periods/:periodId`

`GET` → период или `404`. `DELETE` → `{ "deleted": true, "id": 1 }`; каскадно удаляются отчёты,
**но не запуски** (они не привязаны к периоду).

### `PATCH /periods/:periodId`

Частичное обновление настроек периода: любое подмножество полей `name`, `environment`, `startedAt`,
`endedAt`; `workspaceId` не меняется. Ответ `200` — обновлённый период.

```bash
curl -X PATCH http://localhost:3001/api/periods/1 \
  -H "Content-Type: application/json" \
  -d '{"name":"Release 2.5.1","endedAt":"2026-10-12"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `name` | string | 1–200 |
| `environment` | string | 1–100, приводится к нижнему регистру |
| `startedAt`, `endedAt` | string | `YYYY-MM-DD` или `YYYY-MM-DDTHH:mm`; итоговый период с учётом сохранённых значений: `endedAt >= startedAt` |

Ошибки: `400` — валидация или конец раньше начала; `400` — новый период не включает окно
существующих отчётов периода (`Period dates must include the date range of all its reports`) — сначала
поправьте отчёты; `404` — периода нет. Изменение `environment` сразу меняет окружение, по которому
отчёты периода выбирают каталог и запуски.

---

## Reports

### `GET /periods/:periodId/reports`

Все отчёты периода, `createdAt DESC`. Предварительно проверяется существование периода (`404`).

### `GET /periods/:periodId/reports/results-summary`

Сводка по каждому отчёту периода: для видимых тестов каталога окружения периода выбирается запуск по тому же
правилу, что и в отчёте (последний успешный, иначе последний), но в окне конкретного отчёта.
Тесты, которые в этом окне не запускались, в счётчики и `total` не попадают.

```json
[
  {
    "reportId": 2,
    "counts": { "passed": 3, "failed": 1, "broken": 0, "skipped": 1, "no_run": 0 },
    "total": 5
  }
]
```

Если у периода нет отчётов — `[]`. Если каталог для окружения пуст — `total: 0` и все счётчики `0`.

### `POST /periods/:periodId/reports`

```bash
curl -X POST http://localhost:3001/api/periods/1/reports \
  -H "Content-Type: application/json" \
  -d '{"name":"Smoke tests","startDate":"2025-04-21","endDate":"2025-04-21"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `name` | string | непустое; уникально в пределах периода (БД `UNIQUE(periodId, name)`) |
| `startDate`, `endDate` | string | `YYYY-MM-DD` (сутки целиком) или `YYYY-MM-DDTHH:mm`, `endDate >= startDate`, окно внутри `period.startedAt…endedAt`; сутки и время — в `APP_TIME_ZONE` |

Ошибки: `400` — даты вне периода или конец раньше начала; `404` — периода нет; `409` — имя уже занято
в этом периоде (нарушение `UNIQUE(periodId, name)`).

Окно отчёта — включительно. Без времени: от `00:00:00.000` первого дня до `23:59:59.999` последнего
дня **в `APP_TIME_ZONE`**; с временем граница берётся точно (например, `2025-04-21T10:00` — с 10:00
этого дня). Запуск попадает в отчёт, если пересекается с окном.

### `GET /reports/:reportId`

Отчёт вместе с периодом (поле `period` рядом с отчётом; у периода — его `schedule`):

```json
{
  "id": 2,
  "periodId": 1,
  "name": "Smoke tests",
  "startDate": "2025-04-21T00:00:00.000Z",
  "startTime": "10:00:00",
  "endDate": "2025-04-21T00:00:00.000Z",
  "endTime": null,
  "createdAt": "2025-04-21T10:42:00.000Z",
  "updatedAt": "2025-04-21T10:42:00.000Z",
  "author": "You",
  "period": { "id": 1, "name": "Release 2.4.0", "environment": "stage", "...": "..." }
}
```

### `PATCH /reports/:reportId`

Частичное обновление настроек отчёта: любое подмножество `name`, `startDate`, `endDate`. Ответ
`200` — обновлённый отчёт.

```bash
curl -X PATCH http://localhost:3001/api/reports/2 \
  -H "Content-Type: application/json" \
  -d '{"name":"Smoke tests 21.04","startDate":"2025-04-20"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `name` | string | непустое; уникально в пределах периода (БД `UNIQUE(periodId, name)`) |
| `startDate`, `endDate` | string | `YYYY-MM-DD` или `YYYY-MM-DDTHH:mm`; итоговое окно: `endDate >= startDate` и внутри `period.startedAt…endedAt` |

Ошибки: `400` — даты вне периода или конец раньше начала; `404` — отчёта нет; `409` — имя уже занято
в этом периоде. Запуски не меняются: новое окно просто меняет выборку, которую показывает отчёт.

### `GET /reports/:reportId/results`

Главный эндпоинт отчёта. Возвращает массив `ReportResultRow`:

| Поле | Тип | Описание |
| --- | --- | --- |
| `rowKey` | number \| string | `resultId` или `catalog-<id>` |
| `path` | string | `resultPath` / `path` |
| `name` | string | `displayName` → `caseName` → `defaultCaseName` → `path` |
| `suiteName`, `caseName` | string \| null | из запуска, иначе из каталога |
| `displayName` | string \| null | `@DisplayName` метода (`name` результата Allure); заголовок теста |
| `classDisplayName` | string \| null | `@DisplayName` класса (`labels.suite` Allure, если он не совпадает с FQCN) |
| `epic` | string \| null | Allure `labels.epic` выбранного запуска |
| `owner` | string \| null | из запуска, иначе `defaultOwner` |
| `circuit` | string \| null | окружение запуска |
| `message` | string \| null | сообщение об ошибке |
| `failureReason`, `failureComment` | string \| null | обратная связь: своя или перенесённая из более раннего отчёта периода |
| `status` | enum | статус запуска: `passed \| failed \| broken \| skipped` (строк с `no_run` в отчёте нет) |
| `startDate`, `endDate` | ISO \| null | окно запуска |
| `durationMs` | number \| null | `end - start`, не меньше 0 |
| `tags` | string[] | теги запуска или каталога |
| `inCatalog` | boolean | сейчас всегда `true` |
| `catalogId` | number \| null | ID записи каталога |
| `fullResponsibility` | string \| null | ответственность из каталога |
| `resultId` | number \| null | ID выбранного запуска |
| `runCount` | number | сколько запусков пути попало в окно отчёта |
| `firstStatus`, `latestStatus` | enum \| null | хронологически первый статус и последний **не** `skipped` (если все запуски пропущены — `skipped`) |
| `firstStartDate`, `latestStartDate` | ISO \| null | окно первого и последнего запуска |
| `firstFailedStartDate`, `latestFailedStartDate` | ISO \| null | первое и последнее падение |
| `latestResultId` | number \| null | ID последнего запуска (для drill-down) |
| `passedRuns`, `failedRuns` | number | число успешных и упавших/сломанных запусков |
| `everPassed`, `everFailed`, `flaky` | boolean | были ли успехи/падения и оба одновременно |
| `staleGreen` | boolean | отчёт показывает `passed`, но последний не `skipped` запуск — `failed/broken` |
| `retryFixed` | boolean | первый запуск упал, последний исполненный прошёл (`skipped` не учитывается) |
| `regressed` | boolean | первый запуск прошёл, последний исполненный упал (`skipped` не учитывается) |
| `recentStatuses` | enum[] | до пяти последних статусов, новые первыми |
| `latestMessage`, `latestFailureReason` | string \| null | сообщение последнего запуска и причина последнего падения |

Правила выборки:

1. Только каталог периода и его workspace, отфильтрованный по `environment` периода (через
   `AutomatedTestEnvironment`) и по наличию запуска в окне отчёта.
2. Скрытые (`visible = false`) тесты исключаются вместе с их запусками.
3. Запуски берутся с пересечением интервала с **инклюзивным** окном отчёта
   (`00:00:00.000` первого дня … `23:59:59.999` последнего).
4. Для пути выбирается запуск по старшинству статуса: `passed` побеждает любое падение,
   `failed`/`broken` побеждает `skipped`, внутри одного статуса побеждает более поздний запуск.
   Пропуск (`skipped`) не перекрывает падение — игнорируемый тест не скрывает ошибку; `skipped`
   остаётся строкой отчёта, только если других запусков в окне нет.
5. Каждая строка отчёта опирается на реальный запуск; тест без запуска в окне не возвращается.
6. Обратная связь переносится вперёд внутри периода: если у выбранного запуска нет
   `failureReason` и `failureComment`, а в более раннем отчёте периода этот же `path` падал с той же
   нормализованной ошибкой и был разобран, причина и комментарий возвращаются как значения строки.
   Своя обратная связь приоритетнее и не перезаписывается. Отдельного признака «разобрали и
   очистили» нет: если очистить оба поля, при следующем чтении перенос подставит значения из более
   раннего отчёта снова.

Поля `runCount`…`latestFailureReason` считаются по **всем** запускам пути в окне, поэтому
позволяют отличить `status` отчёта (правило «`passed` побеждает») от фактического последнего
результата (`latestStatus`, без учёта `skipped`), увидеть флаки, ретраи и `staleGreen`.

### `PATCH /reports/results/:resultId/feedback`

Обратная связь по упавшему/сломанному тесту.

```bash
curl -X PATCH http://localhost:3001/api/reports/results/42/feedback \
  -H "Content-Type: application/json" \
  -d '{"failureReason":"Таймаут","failureComment":"Ждём фикс в 2.5.1"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `failureReason` | string \| null | ≤120; пустая строка → `null` |
| `failureComment` | string \| null | ≤5000; пустая строка → `null` |

`200` — обновлённая строка `TestResult`. Ошибки: `404` — запуска нет; `400` — статус не `failed`
и не `broken`.

Сохранение изменяет только выбранный запуск. Если очистить оба поля, перенос из прошлых отчётов
может снова подставить значения при следующем чтении — отдельного признака «очищено вручную» нет.

### `PATCH /reports/results/feedback`

Групповая обратная связь: та же причина и комментарий для всех упавших/сломанных запусков с одной
и той же ошибкой. Отчёт присылает `resultIds` всей группы (клиент группирует строки по
нормализованному сообщению), поэтому вместо N запросов уходит один.

```bash
curl -X PATCH http://localhost:3001/api/reports/results/feedback \
  -H "Content-Type: application/json" \
  -d '{"resultIds":[6624,6625],"failureReason":"Дефект","failureComment":"Ждём фикс в 2.5.1"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `resultIds` | int[] | 1–2000 элементов, каждое ≥1 |
| `failureReason` | string \| null | ≤120; пустая строка → `null` |
| `failureComment` | string \| null | ≤5000; пустая строка → `null` |

`200` — `{ "updated": 2 }`: сколько строк реально изменилось. Запуски не в статусе `failed`/`broken`
пропускаются, а не отдают ошибку; несуществующие id просто не попадают в счётчик.
`400` — пустой `resultIds` или лишнее поле в теле.

Правило переноса и очистки — как у одиночного `PATCH` выше.

### `DELETE /reports/:reportId`

`{ "deleted": true, "id": 2 }`. Запуски сохраняются. `404` — отчёта нет.

---

## Расписания отчётов

Необязательное расписание автоматического создания отчётов: одно на период (1:1). Период приходит
вместе с расписанием (`schedule` или `null`) — в `GET /periods`, `GET /periods/:periodId` и в `period`
у `GET /reports/:reportId`.

```json
{
  "id": 1,
  "periodId": 36,
  "enabled": true,
  "frequency": "weekdays",
  "timeOfDay": "10:00:00",
  "windowHours": 24,
  "nameTemplate": "Автоотчёт {date}",
  "nextRunAt": "2026-11-30T07:00:00.000Z",
  "lastRunAt": "2026-11-30T06:59:12.000Z",
  "lastReportId": 57,
  "lastError": null,
  "createdAt": "2026-11-28T21:17:39.443Z",
  "updatedAt": "2026-11-30T06:59:12.000Z"
}
```

`timeOfDay` — время суток в `APP_TIME_ZONE` (в запросе `HH:mm`, в ответе `HH:mm:ss`);
`nextRunAt`, `lastRunAt`, `createdAt`, `updatedAt` — абсолютные моменты ISO 8601 с UTC.
`lastError` — текст последней неудачи (ошибки валидации без SQL), `null` после успешного запуска.

### `GET /periods/:periodId/schedule`

Расписание периода или `null` (`200`), если автоматическое создание не настроено. `404` — периода нет.

### `PUT /periods/:periodId/schedule`

Создаёт или заменяет расписание (полная замена, не patch). Сервер сам считает `nextRunAt` — первую
подходящую точку начиная с текущего момента; если она оказывается вне окна периода, расписание
сохраняется выключенным (см. ниже).

```bash
curl -X PUT http://localhost:3001/api/periods/36/schedule \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"frequency":"daily","timeOfDay":"10:00","windowHours":24,"nameTemplate":"Автоотчёт {date}"}'
```

| Поле | Тип | Правила |
| --- | --- | --- |
| `enabled` | boolean | необязательное, по умолчанию `true`; `false` — расписание сохранено, но не запускается |
| `frequency` | string | `daily` — каждый день; `weekdays` — только будни (Пн–Пт) |
| `timeOfDay` | string | `HH:mm` в `APP_TIME_ZONE`; одновременно начало окна отчёта |
| `windowHours` | int | 1–720; окно начинается в момент запуска и длится N часов вперёд |
| `nameTemplate` | string | 1–200; подстановки `{date}`/`{time}` — момент запуска (начало окна), `{period}` — имя периода |

Каждый запуск создаёт отчёт с окном `[runAt, runAt + windowHours]`, обрезанным по концу периода: окно
смотрит **вперёд**, поэтому запуск в 01:15 с окном 24 ч создаёт отчёт за 01:15 сегодня — 01:15 завтра,
и он наполняется результатами по мере их поступления. Следующая точка расписания открывает следующее
окно. Имя строится из `nameTemplate`; если такой отчёт в периоде уже есть, добавляется ` (2)`,
` (3)`… (до пяти попыток). Автор отчёта, созданного расписанием, — `Расписание`.

Ошибки: `400` — валидация (в том числе `frequency` вне `daily`/`weekdays`); `404` — периода нет.

Если ближайший запуск выходит за конец периода (в том числе период уже завершён), расписание
сохраняется **выключенным** (`enabled: false`): `nextRunAt` при этом рассчитан, а после продления
периода достаточно включить расписание — сохранение пересчитает точку. Поэтому `PUT` на завершённый
период не является ошибкой.

`weekdays` пропускает субботу и воскресенье: календарный день считается в `APP_TIME_ZONE`, поэтому
граница будней не зависит от часового пояса сервера. Окно пятницы заканчивается в субботу, а следующее
начинается в понедельник, поэтому при окне 24 ч выходные не попадают ни в один отчёт; окно длиннее
выходных (например, 72 ч) их захватит.

### `POST /periods/:periodId/schedule/run`

Создаёт отчёт с окном от текущего момента на `windowHours` вперёд, не сдвигая `nextRunAt` (кнопка
«Создать отчёт сейчас»). `201` — созданный отчёт. `404` — расписания нет. Если период уже завершён,
окно начать не из чего — `400`. Правила окна — как у `POST /periods/:periodId/reports`.

### `DELETE /periods/:periodId/schedule`

`{ "deleted": true, "periodId": 36 }`. Уже созданные отчёты остаются. `404` — периода или расписания нет.

Плановый запуск выполняет сам API: `ReportScheduleRunner` тикает раз в минуту и берёт только
`enabled = true AND nextRunAt <= now()`, поэтому точки, пропущенные за время простоя API, отрабатывают
по очереди, а не теряются. Occurrence «занимается» условным `UPDATE nextRunAt` (и только у включённого
расписания), так что несколько экземпляров API создают один отчёт на точку. Перед обработкой очереди
тик проверяет все включённые расписания: если `nextRunAt` вышел за окно периода (период сократили через
`PATCH /periods/:periodId` или сменили `APP_TIME_ZONE`), расписание выключается. Когда очередная точка
выходит за конец периода, расписание также переводится в `enabled = false` с `lastError = null` —
удалять его не обязательно. Фоновый запуск целиком отключается переменной
`REPORT_SCHEDULES_ENABLED=false`.

---

## Analytics

### `GET /periods/:periodId/analytics`

Read-only агрегат по всему периоду: KPI, сравнение отчётов, матрица «тест × отчёт», владельцы, наборы,
подписи ошибок. Один запрос — один период; пагинации нет. `404` — периода нет.

```json
{
  "period": { "id": 1, "name": "Release 2.4.0", "environment": "stage", "...": "..." },
  "kpi": {
    "reports": 4, "catalog": 8, "executed": 7, "passedOnce": 6,
    "neverPassed": 2, "alwaysFailed": 1, "flaky": 2,
    "passRate": 0.75, "coverage": 0.875, "totalRuns": 42
  },
  "reports": [
    {
      "reportId": 1, "name": "Smoke 01.10",
      "startDate": "2026-10-01T00:00:00.000Z", "startTime": "10:00:00",
      "endDate": "2026-10-03T00:00:00.000Z", "endTime": null,
      "counts": { "passed": 6, "failed": 1, "broken": 0, "skipped": 0, "no_run": 1 },
      "total": 8, "passRate": 0.75, "effectivePassRate": 0.86, "coverage": 0.88,
      "p90": 3900, "flaky": 1, "newFailures": 0, "fixed": 0, "analysisRate": 0.8
    }
  ],
  "matrix": {
    "columns": [{ "reportId": 1, "name": "Smoke 01.10", "startDate": "...", "startTime": "10:00:00", "endDate": "...", "endTime": null }],
    "rows": [{ "path": "com.acme.CheckoutTest", "name": "checkout", "suiteName": "Checkout", "owner": "alex.kim", "cells": ["p", "f", "p"], "failed": true, "flaky": true }]
  },
  "owners": [{ "owner": "alex.kim", "total": 3, "passed": 2, "failed": 1, "broken": 0, "skipped": 0, "no_run": 0, "passRate": 0.67, "analysisRate": 0.8, "flaky": 1 }],
  "suites": [{ "suiteName": "Auth", "total": 2, "passed": 1, "failed": 1, "broken": 0, "no_run": 0, "passRate": 0.5, "p90": 4100 }],
  "failures": {
    "totalFailures": 9,
    "signatures": [{ "signature": "expected: <n> but was: <n> at <location>", "message": "...", "count": 4, "share": 0.44 }],
    "reasons": [{ "reason": "Дефект", "count": 4, "share": 0.44 }]
  },
  "lifecycle": {
    "stableGreen": 3, "stableRed": 1, "recovered": 2,
    "regressed": 1, "neverRun": 1, "other": 0
  },
  "failureAging": {
    "totalCurrentFailures": 3,
    "buckets": [{ "label": "<1д", "count": 0 }, { "label": "1–3д", "count": 1 }, { "label": "3–7д", "count": 1 }, { "label": ">7д", "count": 1 }]
  }
}
```

Правила расчёта:

1. Каталог — видимые тесты окружения периода, у которых есть запуск в окне периода. Отчёт
   дополнительно оставляет только те из них, у которых есть запуск в своём окне. Поэтому `no_run`
   встречается в аналитике периода (тест периода не запускался в конкретном отчёте), но не в
   строках отчёта.
2. Запуски — все `TestResult` workspace за период `period.startedAt…endedAt` (границы окна —
   в `APP_TIME_ZONE`: без времени сутки целиком, с временем — точная минута); для KPI и матрицы
   учитываются только `circuit = period.environment`.
3. Статус отчёта — по тому же правилу, что `GET /reports/:id/results`: `passed` побеждает, затем
   падение побеждает `skipped`, затем более поздний запуск. Поэтому `reports[].counts` сходится с
   `results-summary`.
4. `passRate` — `passed / catalog` (накопительный, как в сводке); `effectivePassRate` —
   `passed / executed`; `coverage` — `executed / catalog`.
5. `flaky` — у пути в периоде есть `passed` в одном отчёте и `failed/broken` в другом; сравниваются
   выбранные статусы отчётов, поэтому перепрогон внутри одного отчёта флаки не создаёт.
   `reports[].flaky` — сколько таких тестов есть в отчёте (`no_run` не считается);
   `newFailures` — регресс (`passed` в предыдущем отчёте → `failed/broken` в этом),
   `fixed` — обратный переход.
6. `alwaysFailed` — все запуски пути в периоде `failed/broken`; `neverPassed` — путь ни разу не
   показан как `passed` ни в одном отчёте.
7. `p90` — ближайший ранг по длительностям выбранных запусков (`durationMs > 0`).
8. Матрица: `cells[i]` соответствует `columns[i]`, коды `p/f/b/s/n` — passed/failed/broken/
   skipped/no_run. Ячейка — выбранный запуск отчёта (`passed` побеждает, падение побеждает
   `skipped`). `flaky` строки — тест прошёл в одном отчёте и упал в другом, как KPI, поэтому
   флаки-строка всегда видна в ячейках. `failed` считается по всем запускам периода и шире
   ячеек: падение может быть скрыто прошедшим запуском того же отчёта (перепрогон) или лежать
   вне окон отчётов.
9. `failures.signatures` — топ-10 по нормализованному сообщению (нижний регистр; удалены
   timestamp, UUID, hex, `file:line`, числа и URL), `share` — доля от всех упавших запусков.
10. `lifecycle` — взаимоисключающие категории по всем запускам пути:
    `stableGreen` (все passed), `stableRed` (все failed/broken), `recovered` (последний исполненный
    passed, раньше были падения), `regressed` (последний исполненный failed/broken, раньше был
    passed), `neverRun` (нет запусков), `other` (например, только `skipped`). Пропуски не считаются
    последним исполненным запуском и не переводят тест в `recovered`/`regressed`.
11. `failureAging.totalCurrentFailures` — пути, у которых последний исполненный запуск failed/broken
    (`skipped` после падения не закрывает текущее падение);
    `buckets` — сколько дней текущая серия падений занимает **внутри периода**: начало серии
    ограничено `period.startedAt`, конец — `period.endedAt`; серия не прерывается на `skipped`.
12. `suites` и `owners` — аккумулированный лучший результат теста по всем отчётам: статус
    теста — лучший из выбранных статусов отчётов (`passed` > `failed` > `broken` > `skipped` >
    `no_run`). Поэтому `passed` (PASS/SUCCESS в UI) — тесты, прошедшие хотя бы раз,
    `passRate = passed / total`, `p90` — по запуску с этим лучшим статусом (при равенстве
    берётся более новый отчёт). Имя набора и владелец — из последнего отчёта;
    `analysisRate` у владельцев — доля падений (по лучшему статусу), у которых заполнена
    причина. Перенесённая обратная связь считается заполненной: к выбранному запуску каждого
    отчёта применяется то же правило, что в `GET /reports/:id/results`.
13. `failures.reasons` группирует только сохранённые `failureReason` упавших запусков;
    перенесённая обратная связь в это распределение не входит.

---

## Results (приём запусков)

### `POST /results`

Контракт подробно описан в [07-ingestion-and-import.md](07-ingestion-and-import.md).

```bash
curl -X POST http://localhost:3001/api/results \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data-urlencode "projectName=myapp" \
  --data-urlencode "path=com.acme.shop.checkout.PaymentFlowTest" \
  --data-urlencode "status=passed" \
  --data-urlencode "startDate=2026-10-17T09:00:00Z" \
  --data-urlencode "endDate=2026-10-17T09:00:08Z" \
  --data-urlencode "owner=alex.kim" \
  --data-urlencode "epic=Checkout" \
  --data-urlencode "circuit=stage" \
  --data-urlencode "tags=checkout,smoke"
```

Ответ `201`:

```json
{
  "received": true,
  "id": 101,
  "path": "com.acme.shop.checkout.PaymentFlowTest",
  "status": "passed",
  "workspaceId": 2,
  "projectName": "myapp"
}
```

Ошибки `400`: нет `path`, неверный `status`, отсутствует/невалиден `startDate`, `endDate < startDate`.
Rate limit: 50/сек, 5000/мин.

### `POST /results/batch`

Пакетный вариант для CI: один JSON-массив несёт запуски целого класса или suite, чтобы не открывать
HTTP-запрос на каждый тест. Тело — **только JSON-массив** тех же объектов, что и у `POST /results`;
`application/x-www-form-urlencoded` для пачки не поддерживается. Максимум — **1000** запусков в одном
запросе (лимит тела — 10 МБ).

Валидация индивидуальная: валидные запуски сохраняются, невалидные перечисляются в `errors` с
индексом в исходном массиве — одна плохая запись не отменяет всю пачку. Если невалиден **весь**
массив, ответ — `400` с тем же списком ошибок и ничего не сохраняется.

```bash
curl -X POST http://localhost:3001/api/results/batch \
  -H "Content-Type: application/json" \
  -d '[{"projectName":"myapp","path":"com.acme.shop.auth.LoginTest","status":"passed","startDate":"2026-10-17T09:00:00Z","circuit":"stage"},{"projectName":"myapp","path":"com.acme.shop.auth.LogoutTest","status":"failed","startDate":"2026-10-17T09:00:05Z","circuit":"stage","message":"expected 200"}]'
```

Ответ `201`:

```json
{
  "received": 2,
  "rejected": 0,
  "results": [
    { "index": 0, "id": 101, "path": "com.acme.shop.auth.LoginTest", "status": "passed", "workspaceId": 2, "projectName": "myapp" },
    { "index": 1, "id": 102, "path": "com.acme.shop.auth.LogoutTest", "status": "failed", "workspaceId": 2, "projectName": "myapp" }
  ],
  "errors": []
}
```

Частичный приём (`201`, `rejected > 0`):

```json
{
  "received": 1,
  "rejected": 1,
  "results": [
    { "index": 0, "id": 103, "path": "com.acme.shop.auth.LoginTest", "status": "passed", "workspaceId": 2, "projectName": "myapp" }
  ],
  "errors": [
    { "index": 1, "message": "status must be one of passed, failed, broken, skipped" }
  ]
}
```

Тело не массив, пустой массив, больше 1000 элементов или все элементы невалидны — `400`.
Rate limit: 50/сек, 5000/мин (один батч считается одним запросом).

### `GET /results/:resultId/details`

Полная карточка запуска для отчёта: `steps` (дерево шагов с вложенными шагами и вложениями),
`beforeSteps` и `afterSteps` (шаги `before`/`after`-фикстур, отдельно от шагов тела теста),
`attachments`, `parameters`, `links` (`@TmsLink`/`@Issue`/`@Issues`/`@Link`), `statusDetails` (`message`,
`trace`), `launchId`, `externalId`. Запуски, отправленные формой, возвращают пустые массивы и
`statusDetails: null`.

Фикстуры собираются из двух форматов: контейнеров (`*-container.json`, `befores`/`afters`; контейнер
привязан к запуску через `children`, `beforeStages`/`afterStages` также принимаются) и встроенных
шагов Allure 3, которые лежат прямо в `steps` с именем `Before: …`/`After: …`. В ответе такие шаги
уже перенесены в `beforeSteps`/`afterSteps`, а маркер `Before:`/`After:` из имени убран — секция
карточки сама говорит, куда относится шаг. Поэтому `steps` содержит только шаги тела теста.

### `POST /allure/import`

Импорт одного архива `allure-results` — один архив соответствует одному прогону CI. Тело — сырой
ZIP (`Content-Type: application/zip`), multipart не нужен.

| Query | Обязателен | Смысл |
| --- | --- | --- |
| `environment` | да | записывается в `circuit`; должен совпадать с окружением периода |
| `workspaceId` | одно из двух | проект по ID |
| `projectName` | одно из двух | проект по имени (создаётся при отсутствии) |
| `launchId` | нет | идентификатор прогона; по умолчанию случайный UUID |
| `fileName` | нет | имя архива для страницы «История запусков» |
| `origin` | нет | где выполнялся прогон: `ci`, `local` или `unknown` (по умолчанию); невалидное значение → `400` |

```bash
curl -X POST "http://localhost:3001/api/allure/import?workspaceId=1&environment=dso" \
  -H "Content-Type: application/zip" \
  --data-binary @allure-results.zip
```

Ответ `201`:

```json
{
  "imported": 42,
  "enriched": 7,
  "duplicates": 0,
  "totalResults": 49,
  "attachments": 17,
  "launchId": "8c7b9691-1962-4bf8-9fc7-caae7df0e96e",
  "workspaceId": 1,
  "projectName": "dso",
  "environment": "dso",
  "catalogCreated": 42,
  "warnings": []
}
```

Особенности:

- **уже отправленный запуск дополняется, а не дублируется.** Если `ResultWriter` (или любой клиент
  формы) уже прислал запуск с тем же `path`, `circuit` и временем старта (±10 с), импорт пишет
  `steps`, `beforeSteps`, `afterSteps`, `attachments`, `parameters`, `statusDetails`, `externalId`,
  `launchId` в эту строку и увеличивает `enriched`. Статус, время, окружение и проект остаются от
  формы, поэтому отчёт и метрики ретраев/флаки не меняются;
- **шаги `before`/`after` отделяются от тела теста.** Их источники: контейнеры (`*-container.json`
  с фикстурами `befores`/`afters`; результат связан с контейнером через его `children`, а списки
  `beforeStages`/`afterStages` принимаются как дополнительный вариант) и встроенные шаги Allure 3 с
  именем `Before: …`/`After: …` прямо в `steps`. В обоих случаях шаги и вложения хранятся/отдаются
  отдельно от шагов тела теста и показываются в карточке запуска секциями «Подготовка (before)» и
  «Завершение (after)». Битый контейнер стоит только своих фикстур: результат импортируется, файл
  попадает в `warnings`;
- **один архив = один прогон.** Повторная загрузка того же архива не создаёт дублей:
  `imported = 0`, `duplicates = N` (уникальность по `(workspaceId, externalId)`); при этом
  отсутствующие `displayName`/`classDisplayName` у уже импортированной строки дозаполняются
  из новой копии, статус и остальные поля не перезаписываются;
- отсутствующие пути автоматически попадают в каталог с членством в окружении `environment`
  (`source = 'allure'`), иначе запуски были бы не видны в отчётах;
- `path` собирается как `testClass#testMethod` из labels (как у JUnit-расширения), иначе берётся
  `fullName`;
- статус берётся из Allure как есть: `skipped`, `unknown` и отсутствие статуса дают `skipped`
  (игнорируемые тесты и прерванные прогоны не попадают в `broken`);
- `suiteName` ← label `feature` (иначе `suite`/`parentSuite`), `caseName` ← label `story` (или `name`),
  `displayName` ← явное поле `displayName` результата или его `name`, если это не сгенерированный
  заголовок вида `method()`/`[n] ...`; `classDisplayName` ← label `suite`, если он не совпадает с
  именем тест-класса; `epic` ← label `epic`, `owner` ← label `owner`, теги ← labels `tag`;
- лимит архива — 512 МиБ (`ALLURE_IMPORT_MAX_BYTES`), rate limit 2/10 сек и 30/мин;
- файлы вложений пишутся в `ATTACHMENTS_DIR` (по умолчанию `api/storage/attachments`) под именем
  `sha256`, поэтому одинаковые скриншоты не дублируются; файлы старше `ATTACHMENT_TTL_HOURS`
  (48 ч) API удаляет сам раз в час, независимо от ссылок в БД;
- если в архиве нет какого-то файла вложения, запуск всё равно импортируется, а в `warnings`
  появляется запись; битый JSON-файл результата пропускается с предупреждением;
- после успешного импорта создаётся (или дополняется) строка `AllureLaunch` — она и есть запись
  на странице «История запусков». Даже архив, целиком состоящий из дублей, попадает в историю;
- `origin` записывается в `AllureLaunch.origin` и показывается в истории; клиенты CI передают
  `origin=ci`, загрузка из веб-интерфейса позволяет выбрать источник (по умолчанию `local`), без
  параметра остаётся `unknown`.

### `GET /attachments/:key`

Отдаёт файл вложения по ключу из `steps[].attachments[].key` / `attachments[].key`.
Ключ — `sha256` с расширением; ответ кешируется на год (`Cache-Control: immutable`).

---

## Launches (история запусков)

`AllureLaunch` — одна строка на прогон CI, ключ — `launchId`. Если CI переиспользует один
`launchId` для нескольких архивов, счётчики и окно запуска объединяются, а `fileName` хранит имя
последнего архива. Статусы считаются на чтении по строкам `TestResult` с этим `launchId`.
Allure пишет отдельный `*-result.json` на каждую попытку ретрая, поэтому один `path` может
встречаться в прогоне несколько раз. Как и в Allure-отчёте, прогон считается по **уникальным
тестам**: для каждого `path` берётся последняя по `startDate` (и `id`) попытка.

### `GET /launches`

Query `workspaceId` необязателен (без него — все workspace). Сортировка — `createdAt` по убыванию.

```json
[
  {
    "id": "2eecd83c-c592-466a-a2b9-4422325d7e15",
    "workspaceId": 2,
    "environment": "dso",
    "origin": "ci",
    "projectName": "cwi",
    "fileName": "allure-results.zip",
    "archives": 1,
    "imported": 42,
    "enriched": 0,
    "duplicates": 0,
    "totalResults": 42,
    "attachments": 17,
    "catalogCreated": 5,
    "warnings": [],
    "startedAt": "2026-11-02T20:55:11.142Z",
    "finishedAt": "2026-11-02T20:58:19.442Z",
    "durationMs": 188300,
    "createdAt": "2026-11-02T20:58:11.569Z",
    "updatedAt": "2026-11-02T20:58:11.569Z",
    "counts": { "passed": 30, "failed": 10, "broken": 1, "skipped": 1 },
    "total": 42
  }
]
```

`counts` и `total` — результаты **уникальных тестов** прогона (ретраи не увеличивают счётчики), а
`imported`/`enriched`/`duplicates` — результат импорта и могут отличаться (например, при повторной
загрузке: `imported = 0`, `duplicates = N`). `totalResults` — счётчик импортированных результатов
(попыток), поэтому при ретраях он больше `total`.

### `GET /launches/:launchId`

Прогон и его тесты для страницы отчёта:

```json
{
  "launch": { "id": "…", "fileName": "allure-results.zip", "counts": { "…": 0 }, "total": 13, "…": "…" },
  "results": [
    {
      "rowKey": 6334,
      "resultId": 6334,
      "path": "com.example.AdminTest#tk1",
      "name": "ТК_1. STORY1",
      "suiteName": "ADMINKA",
      "caseName": "ТК_1. STORY1",
      "displayName": "ТК_1. STORY1",
      "classDisplayName": null,
      "epic": "ТК",
      "owner": "qa",
      "circuit": "dso",
      "host": "ci-runner-1",
      "thread": "2",
      "message": "Ожидался код 200",
      "failureReason": null,
      "failureComment": null,
      "status": "failed",
      "startDate": "2026-11-02T20:55:12.142Z",
      "endDate": "2026-11-02T20:55:12.198Z",
      "durationMs": 56,
      "tags": ["smoke"],
      "inCatalog": true,
      "attempts": [
        {
          "resultId": 6333,
          "status": "failed",
          "startDate": "2026-11-02T20:55:11.142Z",
          "endDate": "2026-11-02T20:55:11.198Z",
          "durationMs": 56,
          "host": "ci-runner-1",
          "thread": "1"
        },
        {
          "resultId": 6334,
          "status": "failed",
          "startDate": "2026-11-02T20:55:12.142Z",
          "endDate": "2026-11-02T20:55:12.198Z",
          "durationMs": 56,
          "host": "ci-runner-1",
          "thread": "2"
        }
      ]
    }
  ]
}
```

`results` — одна строка на **уникальный тест** (`path`), как в Allure-отчёте: ретраи не дают
отдельных строк. Поля строки описывают последнюю попытку (её `resultId` открывает детали и форму
обратной связи), а `attempts` хранит все попытки архива, старые первыми; вкладка «Повторы» в
Allure-style отчёте показывает этот список. Строки не сливаются с каталогом, строк `no_run` нет,
скрытые в каталоге тесты остаются видимыми (`inCatalog` всегда `true`, потому что импорт
регистрирует пути). Сообщение об ошибке читается только для последней попытки, если она
`failed`/`broken`. Неизвестный `launchId` → `404`.

`host`/`thread` — Allure `labels.host`/`labels.thread`: строка отдаёт значения последней попытки,
а `attempts` — каждой. По паре `host + thread` страница прогона строит дорожки таймлайна, как
оригинальный Allure Timeline. У запусков, отправленных формой, и у старых импортов оба поля
`null`.

---

## Storage (размер и очистка данных)

Очистка необратима и не требует аутентификации — сервис рассчитан на доверенный контур.
Эндпоинты использует карточка «Хранилище» на странице «Настройки».

### `GET /storage/usage`

Query: `workspaceId` (обязателен), `beforeDate` (необязателен, `YYYY-MM-DD`).

```json
{
  "workspace": { "id": 1, "name": "default" },
  "runs": {
    "count": 53,
    "bytes": 10176,
    "oldestStart": "2026-10-13T15:00:50.000Z",
    "newestStart": "2026-11-03T17:52:12.383Z",
    "older": { "count": 45, "bytes": 9008 }
  },
  "details": {
    "count": 23,
    "bytes": 1088,
    "payloadCount": 0,
    "withSteps": 0,
    "messageBytes": 1088,
    "payloadBytes": 0,
    "breakdown": {
      "stepsBytes": 0, "attachmentsBytes": 0, "parametersBytes": 0,
      "linksBytes": 0, "statusDetailsBytes": 0
    },
    "older": { "count": 21, "bytes": 956, "payloadCount": 0, "payloadBytes": 0 }
  },
  "attachments": {
    "files": 0, "bytes": 0, "ttlHours": 48, "retentionEnabled": true, "shared": true
  },
  "database": {
    "name": "test_insights",
    "bytes": 10695475,
    "runsTableBytes": 196608,
    "detailsTableBytes": 196608,
    "launchesTableBytes": 8192
  },
  "beforeDate": null,
  "measuredAt": "2026-11-07T12:29:16.036Z"
}
```

- `runs.bytes` — `sum(pg_column_size(TestResult))` по строкам пространства; `details.messageBytes` —
  текст причины падения (остаётся после очистки детализации); `details.payloadBytes` — шаги (включая
  `before`/`after`-фикстуры), вложения, параметры, ссылки и `statusDetails` (пустые JSON-массивы не
  считаются).
- Блоки `older` появляются только при `beforeDate`: это срез `startDate < YYYY-MM-DDT00:00:00Z`.
  Сама дата в срез не входит. В отличие от окон отчётов (`APP_TIME_ZONE`), очистка хранилища
  использует UTC-границу — это указано в интерфейсе.
- `attachments` — файлы в `ATTACHMENTS_DIR` (не в БД), каталог общий для всех пространств;
  `ttlHours` и `retentionEnabled` — те же значения, что у фоновой уборки.
- `database` — **физические** размеры: `bytes` = `pg_database_size(current_database())`,
  остальные поля — `pg_total_relation_size` таблиц (heap + TOAST + индексы), тоже по всем
  пространствам. Эти цифры не уменьшаются после `purge` — только после `VACUUM FULL`
  (см. `storage:compact` в [10-deployment.md](10-deployment.md)).
- Цифры `runs`/`details` — **оценка**: `pg_column_size` не учитывает страницы таблиц, индексы и
  сжатие TOAST. `pg_total_relation_size` не привязан к workspace, поэтому точного «размера
  workspace» в PostgreSQL нет.
- `400` — нет `workspaceId` или дата не `YYYY-MM-DD`; `404` — неизвестный workspace.

### `POST /storage/purge`

```bash
curl -X POST http://localhost:3001/api/storage/purge \
  -H "Content-Type: application/json" \
  -d '{"workspaceId":1,"scope":"details","beforeDate":"2025-09-01"}'
```

| Поле | Тип | Обязательно | Смысл |
| --- | --- | --- | --- |
| `workspaceId` | integer | да | пространство, данные которого удаляются |
| `scope` | `details` \| `runs` | да | что удалять |
| `beforeDate` | `YYYY-MM-DD` | нет | только запуски со `startDate` раньше 00:00 UTC этой даты; без поля — вся история |

- `scope = "details"` — очищаются JSON-поля `steps`, `beforeSteps`, `afterSteps`, `attachments`,
  `parameters`, `links` и `statusDetails`; строка `TestResult` и `message` остаются, отчёты
  продолжают работать.
  Обход идёт пакетами по 2 000 строк, ответ возвращается после завершения.
- `scope = "runs"` — удаляются строки `TestResult` (детализация каскадом) и строки `AllureLaunch`,
  у которых не осталось ни одного запуска; при `beforeDate` удаляются только прогоны,
  у которых `startedAt` раньше этой даты. Каталог, периоды и отчёты не затрагиваются.
- Файлы вложений на диске очистка не трогает: их удаляет TTL (`ATTACHMENT_TTL_HOURS`).
- Освободившееся место PostgreSQL переиспользует, но файл таблицы сам не уменьшается
  (для возврата места ОС нужен `VACUUM FULL` или `pg_repack`). Для этого есть
  `npm run storage:compact` — см. [10-deployment.md](10-deployment.md).

Успех — `200`:

```json
{
  "scope": "details",
  "beforeDate": "2025-09-01",
  "clearedDetails": 1200,
  "deletedRuns": 0,
  "deletedLaunches": 0
}
```

При `scope = "runs"` заполняются `deletedRuns` и `deletedLaunches`, `clearedDetails` = 0.
Повторный вызов идемпотентен: удалять больше нечего — все счётчики 0. `400` — неверные поля,
`404` — неизвестный workspace. Пока идёт сжатие таблиц, `purge` отвечает `409`.

### `GET /storage/compact`

Состояние фонового `VACUUM FULL`, который запускает карточка «Хранилище» кнопкой «Сжать» или
переключателем «Сжать таблицы после очистки». Состояние живёт **в памяти процесса API**, а не в БД:

```json
{
  "state": "done",
  "startedAt": "2026-11-07T13:06:41.315Z",
  "finishedAt": "2026-11-07T13:06:41.613Z",
  "beforeBytes": 10688191,
  "afterBytes": 10504191,
  "freedBytes": 184000,
  "error": null,
  "tables": ["TestResultDetail", "TestResult"]
}
```

- `state`: `idle` (ещё не запускали), `running`, `done`, `error`;
- `beforeBytes`/`afterBytes` — `pg_database_size(current_database())` до и после;
  `freedBytes` — разница (не меньше 0, «шум» каталога возможен);
- `error` — сообщение последней ошибки (обрезано до 500 символов), иначе `null`;
- перезапуск API сбрасывает состояние в `idle`; незавершённый `VACUUM FULL` PostgreSQL откатывает;
- запрос не обращается к БД, поэтому его безопасно опрашивать каждые несколько секунд даже во
  время блокировки таблиц; `tables` — переписываемые таблицы в порядке выполнения.

### `POST /storage/compact`

Запускает в фоне `VACUUM (FULL, ANALYZE) "TestResultDetail"` и `"TestResult"` — переписывает
heap, TOAST и индексы, возвращая диску место, которое освободила очистка. Ответ — `202 Accepted`
с состоянием `running`; прогресс — через `GET /storage/compact`.

- `ACCESS EXCLUSIVE` на всё время перезаписи: запросы к этим таблицам ждут, импорты могут упасть
  по таймауту; интерфейс и приём результатов на это время могут не отвечать;
- нужно свободное место на диске ≈ размеру таблиц; на больших базах — минуты;
- `409`, если сжатие уже запущено (второй запрос или `purge` во время сжатия);
- состояние не разделяется между экземплярами API: не запускайте сжатие из второго экземпляра
  и не совмещайте его с `npm run storage:compact:apply`; для остановленного API используйте CLI.
- операция не меняет данные логически: отчёты и статусы остаются на месте, меняется только
  физическая раскладка файлов.

---

## Tests (каталог)

Модель `AutomatedTest`:

```json
{
  "id": 5,
  "workspaceId": 1,
  "resultPath": "com.acme.shop.checkout.PaymentFlowTest",
  "fullResponsibility": "Payments squad",
  "defaultSuiteName": "Checkout IT",
  "defaultCaseName": "paymentSucceedsWithValidCard",
  "defaultOwner": "alex.kim",
  "tags": ["checkout", "smoke"],
  "visible": true,
  "source": "harvested",
  "createdAt": "...",
  "updatedAt": "..."
}
```

### `GET /tests`

Query: `environment?`, `workspaceId?`, `startDate?`, `endDate?`.

- без `environment` — весь каталог (с учётом workspace);
- с `environment` — только тесты, у которых есть членство в этом окружении
  (`lower(trim(environment))`);
- с `startDate`/`endDate` (пара) — дополнительно только те тесты, у которых есть запуск
  с `circuit = environment`, интервал которого пересекает окно; границы — `YYYY-MM-DD`
  (сутки) или `YYYY-MM-DDTHH:mm` (`APP_TIME_ZONE`);
- сортировка `createdAt ASC`.

### `POST /tests`

Upsert по `(workspaceId, resultPath)`: если запись есть — обновляет поля, иначе создаёт.

```json
{
  "workspaceId": 1,
  "resultPath": "com.acme.shop.cart.AddItemToCartTest",
  "defaultCaseName": "addItemIncreasesCount",
  "defaultSuiteName": "Cart",
  "defaultOwner": "dana.lee",
  "tags": ["cart"],
  "visible": true
}
```

Ответ `201`: `{ "test": { ... }, "created": true|false }`.

Особенности:

- `source` при создании — `manual`;
- при обновлении `visible: undefined` сохраняет текущее значение;
- **окружение не назначается** — новый тест не попадёт в отчёт, пока каталог окружения не собран
  автосбором (открытие «Каталога тестов» периода).

### `POST /tests/visibility`

```json
{ "workspaceId": 1, "resultPaths": ["com.acme.X", "com.acme.Y"], "visible": false }
```

Ответ `200`: `{ "updated": 2, "total": 2 }`. `400` — пустой список, невалидные поля.

### `POST /tests/harvest`

Query: `startDate`, `endDate` (обе границы или ни одной), `environment?`, `workspaceId` (обязателен).
Граница — `YYYY-MM-DD` (целые сутки) или `YYYY-MM-DDTHH:mm` (время в `APP_TIME_ZONE`).

```bash
curl -X POST "http://localhost:3001/api/tests/harvest?startDate=2026-10-01T09:00&endDate=2026-10-17T18:00&environment=stage&workspaceId=1"
```

- находит уникальные `path` в запусках, чей интервал `startDate…endDate` пересекается с окном
  (при наличии `environment` — только с совпадающим `circuit`);
- создаёт отсутствующие записи каталога (`source = 'harvested'`) и назначает им окружение;
- существующие записи не изменяет, но добавляет членство в окружении.

Веб-интерфейс вызывает эндпоинт автоматически при открытии «Каталога тестов» периода, подставляя
его окно дат. Ответ `200`: `{ "created": 4, "skipped": 6, "paths": 10 }`, где `skipped = paths - created`.

Ограничения: `1 запрос / 10 с`, `10 / мин`.

### `DELETE /tests/:testId`

`{ "deleted": true, "id": 5 }`. Запуски остаются.

---

## Import

### `POST /import`

Требует `ENABLE_LEGACY_IMPORT=true` и заголовок `X-Import-Confirmation: yes`.

```bash
curl -X POST http://localhost:3001/api/import \
  -H "Content-Type: application/json" \
  -H "X-Import-Confirmation: yes" \
  -d '{"periods":[],"reports":[],"results":[]}'
```

Ответ `201`:

```json
{ "imported": true, "periods": 2, "reports": 3, "results": 10, "skippedResults": 4 }
```

Ошибки: `400` — импорт выключен, нет подтверждения, отсутствуют массивы, невалидные ссылки/даты.
Лимит: `1 / мин`, `3 / час`.

---

## Примеры ошибок

```json
// 400 — невалидный DTO
{ "statusCode": 400, "message": ["startDate must be a valid ISO 8601 date string"], "error": "Bad Request" }

// 400 — нечисловой path-параметр
{ "statusCode": 400, "message": "Validation failed (numeric string is expected)", "error": "Bad Request" }

// 404 — сущность не найдена
{ "statusCode": 404, "message": "Report not found", "error": "Not Found" }

// 429 — throttle
{ "statusCode": 429, "message": "ThrottlerException: Too Many Requests" }
```

## Связанные документы

- Расширенный контракт приёма запусков — [07-ingestion-and-import.md](07-ingestion-and-import.md)
- Модель данных — [06-data-model.md](06-data-model.md)
- Валидация и слои — [04-backend.md](04-backend.md)
