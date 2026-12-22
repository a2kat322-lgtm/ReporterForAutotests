# 07. Приём запусков и импорт

Документ описывает все способы попадания данных в систему:

1. `POST /api/results` — основной поток от автоматизации (один запуск),
   `POST /api/results/batch` — пачка запусков.
2. `POST /api/allure/import` — импорт архива `allure-results` (шаги, скриншоты, параметры).
3. `POST /api/tests/harvest` — автосбор каталога из уже сохранённых запусков (UI вызывает сам).
4. `POST /api/tests` — ручное создание теста каталога.
5. `POST /api/import` — разовый legacy-импорт старого снимка.

## 1. `POST /api/results` — контракт запуска

Автоматизация отправляет **один запрос на один завершённый тест** (или пачку на
`POST /api/results/batch`, см. ниже). Формат тела — `application/x-www-form-urlencoded`
(как в Java/CI), JSON тоже принимается. Лимит тела — 10 МБ, частота — 50 запросов/сек и 5000/мин.

### Поля

| Поле | Обязательно | Нормализация | Ограничение |
| --- | --- | --- | --- |
| `path` | да | `trim` | 300 символов, непустой |
| `status` | да | `lower(trim)`, одно из `passed/failed/broken/skipped` | — |
| `startDate` | да | `new Date(value)` | валидная дата |
| `endDate` | нет | `new Date(value)`, по умолчанию = `startDate` | не раньше `startDate` |
| `projectName` | нет | `lower(trim)`, по умолчанию `default` | 200 символов |
| `suiteName` | нет | `trim` | 200 |
| `caseName` | нет | `trim` | 300 |
| `displayName` | нет | `trim` | 300; заголовок теста из `@DisplayName` метода |
| `classDisplayName` | нет | `trim` | 200; заголовок тест-класса из `@DisplayName` класса |
| `epic` | нет | `trim` | 200; у импортированных запусков берётся из `labels.epic` |
| `owner` | нет | `trim` | 120 |
| `circuit` | нет | `lower(trim)` | 120 |
| `message` | нет | `trim` | без обрезки (TEXT); пишется в `TestResultDetail.message` |
| `tags` | нет | см. ниже | до 100 элементов в UI-каталоге, в запуске без жёсткого лимита |

Ключи `tags` и `tag` равнозначны: форма и Java-клиент шлют повторяющийся `tag`, JSON-тела и
примеры — массив `tags`. Если переданы оба, используется `tags`.

Неизвестные поля **игнорируются** (контракт внешний). Пустые строки превращаются в `null`.
`displayName` и `classDisplayName` необязательны: без них отчёт использует прежний fallback
(`caseName`/`name`/`path`, а для класса — простое имя из `path`). Если `@DisplayName` есть и в
форме, и в архиве Allure, сервер сохраняет значение формы, а архив дополняет его только при
отсутствии.

### Кодирование повторяющихся полей

`urlencoded` с `extended: true` разворачивает повторяющиеся ключи в массивы
(`tags=a&tags=b` → `['a','b']`). `firstString()` берёт первый элемент массива для скалярных полей,
`parseTags()` обрабатывает массив целиком.

### Теги

Поддерживаются все варианты, которые встречаются в CI:

| Формат | Пример | Результат |
| --- | --- | --- |
| JSON-массив в строке | `["auth","smoke"]` | `["auth","smoke"]` |
| Строка с разделителями | `checkout,smoke` или `export;feature-flag` | `["checkout","smoke"]` |
| Повторяющиеся ключи формы | `tags=a&tags=b` | `["a","b"]` |
| Настоящий массив в JSON-теле | `["a","b"]` | `["a","b"]` |
| Пусто / null | — | `[]` |

Значения обрезаются по краям, пустые отбрасываются.

### Даты

`startDate`/`endDate` принимают ISO 8601, RFC 2822 и другие форматы, которые понимает JS.
Рекомендуемый формат — `YYYY-MM-DDTHH:mm:ssZ` (UTC). Если в строке **нет явного offset**,
она трактуется как UTC: `2026-11-08T00:30:00` → `2026-11-08T00:30:00Z`, а не локальное время
сервера. Дата без времени (`2026-11-08`) — полночь UTC. Время хранится с таймзоной
(`TIMESTAMPTZ`); окно отчёта считается по календарным дням в `APP_TIME_ZONE` (по умолчанию
`Europe/Moscow`) и может быть сужено временем `Report.startTime`/`endTime`.

### Workspace

`projectName` обрезается по краям и ищется `Workspace` с таким именем **без учёта регистра**
(`lower(name) = lower(trim(projectName))`). Приём через форму (`POST /results`) дополнительно
приводит `projectName` к нижнему регистру (`trim().toLowerCase()`) — так работали существующие
клиенты; импорт Allure передаёт имя в исходном регистре:

- найден — используется (в том числе workspace, созданный вручную как `MyApp`);
- не найден — создаётся с именем в том регистре, в котором оно пришло (гонка двух одновременных
  запросов обрабатывается: при `P2002` выполняется повторный поиск);
- `projectName` не передан — используется workspace `default` (создаётся при необходимости).

Если имя проекта длиннее 200 символов, оно обрезается **до** поиска. Пустое имя после trim
превращается в `null` и заменяется на `default` (см. `firstString`).

### Ответ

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

HTTP `201`. Ошибки `400`:

- `path is required`;
- `status must be one of passed, failed, broken, skipped`;
- `startDate is required and must be a valid date`;
- `endDate cannot be before startDate`.

### Примеры

`curl` (форма):

```bash
curl -X POST http://localhost:3001/api/results \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data-urlencode "projectName=myapp" \
  --data-urlencode "path=com.acme.shop.auth.LoginValidCredentialsTest" \
  --data-urlencode "status=passed" \
  --data-urlencode "startDate=2026-10-17T09:00:00Z" \
  --data-urlencode "endDate=2026-10-17T09:00:03Z" \
  --data-urlencode "suiteName=Auth" \
  --data-urlencode "caseName=loginWithValidCredentials" \
  --data-urlencode "epic=Auth" \
  --data-urlencode "owner=maria.petrova" \
  --data-urlencode "circuit=stage" \
  --data-urlencode "tags=auth,smoke"
```

PowerShell:

```powershell
$body = @{
  projectName = 'myapp'
  path        = 'com.acme.shop.auth.LoginValidCredentialsTest'
  status      = 'passed'
  startDate   = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  endDate     = (Get-Date).ToUniversalTime().AddSeconds(3).ToString('yyyy-MM-ddTHH:mm:ssZ')
  epic        = 'Auth'
  owner       = 'maria.petrova'
  circuit     = 'stage'
  tags        = 'auth,smoke'
}
Invoke-RestMethod -Method Post -Uri 'http://localhost:3001/api/results' `
  -Body $body -ContentType 'application/x-www-form-urlencoded'
```

JSON:

```bash
curl -X POST http://localhost:3001/api/results \
  -H "Content-Type: application/json" \
  -d '{"path":"com.acme.X","status":"failed","startDate":"2026-10-17T09:00:00Z","endDate":"2026-10-17T09:00:05Z","tags":["smoke"],"projectName":"myapp"}'
```

### Демо-генератор `scripts/send-test-runs.ps1`

Скрипт отправляет 12 положительных и 4 отрицательных кейса, используя все форматы тегов,
повторные прогоны, незарегистрированные классы и минимальный payload.

```powershell
pwsh -File scripts/send-test-runs.ps1 -DryRun   # только печать payload'ов
pwsh -File scripts/send-test-runs.ps1            # отправка на http://localhost:3001/api
pwsh -File scripts/send-test-runs.ps1 -BaseUrl http://localhost:3001/api
pwsh -File scripts/send-test-runs.ps1 -Batch     # все запуски одним POST /results/batch
pwsh -File scripts/send-test-runs.ps1 -Batch -Project demo-batch   # не трогать default workspace
```

Скрипт завершается с кодом `1`, если хотя бы один положительный кейс не принят или отрицательный
кейс не вернул `400`. Режим `-Batch` дополнительно проверяет пачку: полный приём 12 запусков,
частичный приём (2 валидных + 1 невалидный → `rejected = 1`) и `400`, когда невалиден весь массив.
`-Project` задаёт `projectName` для всех запусков (удобно для одноразового demo-workspace).

> Замечание: комментарий в скрипте утверждает, что более поздний `broken` «должен победить»
> ранний `passed`. Фактическая логика отчёта (`ReportsService.findResults`) предпочитает успешный
> запуск. Ожидайте `passed` в отчёте, если в окне есть успешный прогон.

### Пакетная отправка: `POST /api/results/batch`

Пачка — это JSON-массив объектов с теми же полями и нормализацией, что у одиночного запуска
(см. таблицу выше); формат `application/x-www-form-urlencoded` для неё не поддерживается.

- максимум **1000** запусков в запросе (тело — до 10 МБ);
- валидация индивидуальная: валидные запуски сохраняются, невалидные попадают в `errors`
  с индексом; HTTP `201`;
- если невалиден весь массив — `400`, ничего не сохраняется;
- проект (`projectName`) ищется/создаётся один раз на каждое уникальное имя в пачке;
- rate limit тот же, что у одиночного запуска: 50/сек и 5000/мин (батч — один запрос).

```json
[
  {
    "projectName": "myapp",
    "path": "com.acme.shop.auth.LoginValidCredentialsTest",
    "status": "passed",
    "startDate": "2026-10-17T09:00:00Z",
    "endDate": "2026-10-17T09:00:03Z",
    "suiteName": "Auth",
    "tags": ["auth", "smoke"]
  },
  {
    "projectName": "myapp",
    "path": "com.acme.shop.payments.RefundPermissionTest",
    "status": "failed",
    "startDate": "2026-10-17T09:00:05Z",
    "message": "expected: <403> but was: <500>"
  }
]
```

Ответ `201` — квитанция по каждому принятому запуску и список отклонённых:

```json
{
  "received": 2,
  "rejected": 0,
  "results": [
    { "index": 0, "id": 101, "path": "com.acme.shop.auth.LoginValidCredentialsTest", "status": "passed", "workspaceId": 2, "projectName": "myapp" },
    { "index": 1, "id": 102, "path": "com.acme.shop.payments.RefundPermissionTest", "status": "failed", "workspaceId": 2, "projectName": "myapp" }
  ],
  "errors": []
}
```

При частичном приёме `received`/`rejected` показывают, сколько сохранено и отклонено, а `errors`
содержит `{ "index": 1, "message": "..." }` для каждой невалидной записи. `index` — позиция в
исходном массиве.

Документация клиента — [12-client-integration.md](12-client-integration.md): свойство `reporter.batch`
заставляет Java-клиент копить запуски и присылать их пачкой, хвост отправляется в конце прогона.

## 2. Импорт `allure-results`

Самый полный способ передать результат: адаптеры Allure (`allure-junit5`, `allure-pytest`,
`allure-playwright`, …) уже пишут `allure-results` — папку с `*-result.json` и файлами вложений.
CI упаковывает её в zip и отправляет одним запросом на один прогон.

```bash
cd target/allure-results && zip -r ../allure-results.zip . && cd ../..

curl -X POST "http://localhost:3001/api/allure/import?workspaceId=1&environment=dso" \
  -H "Content-Type: application/zip" \
  --data-binary @target/allure-results.zip
```

```powershell
Compress-Archive -Path target\allure-results\* -DestinationPath target\allure-results.zip
Invoke-RestMethod -Method Post `
  -Uri 'http://localhost:3001/api/allure/import?workspaceId=1&environment=dso' `
  -ContentType 'application/zip' -InFile target\allure-results.zip
```

Что импортируется:

| Allure | Куда |
| --- | --- |
| `uuid` | `TestResult.externalId` (идемпотентность) |
| `labels.testClass` + `labels.testMethod` | `path` как `Class#method`; иначе `fullName` |
| `labels.feature` (иначе `suite` / `parentSuite`) | `suiteName` |
| `labels.story` / `name` | `caseName` |
| `displayName` (если есть) или `name`, если это не сгенерированный заголовок `method()`/`[n] ...` | `displayName` — `@DisplayName` метода |
| `labels.suite`, если не совпадает с именем тест-класса | `classDisplayName` — заголовок тест-класса (`@DisplayName` класса) |
| `labels.epic` | `epic` (фильтр на странице отчёта) |
| `labels.owner` | `owner` |
| `labels.host` / `labels.thread` | `host` / `thread` — воркер для таймлайна (Allure Timeline) |
| `labels.tag` | `tags` |
| `status` (`skipped`, `unknown` или нет поля → `skipped`) | `status` |
| `statusDetails.message` | `TestResultDetail.message` |
| `statusDetails` (`trace`, `known`, `muted`, `flaky`) | `TestResultDetail.statusDetails` |
| `start` / `stop` (мс) | `startDate` / `endDate` |
| `steps` (вложенные, с `attachments`) | `TestResultDetail.steps` JSONB; файлы — в хранилище |
| `*-container.json` `befores` / `afters` (контейнер связан с запуском через `children`; также принимаются `beforeStages` / `afterStages`) | `TestResultDetail.beforeSteps` / `afterSteps` JSONB: шаги и вложения фикстур, отдельно от шагов тела теста |
| `parameters` | `TestResultDetail.parameters` |
| `links` (`@TmsLink`, `@Issue`/`@Issues`, `@Link`) | `TestResultDetail.links` JSONB: `{ name, url, type }`; ссылка без `url` показывается в карточке как текст (для `issue` — `allure.link.issue.pattern`, для `tms` — `allure.link.tms.pattern`) |
| `attachments` | `TestResultDetail.attachments` + файлы на диске |

Правила и ограничения:

- **Совместно с `ResultWriter`.** Если запуск уже отправлен формой, импорт **дополняет** его
  шагами, вложениями и параметрами (совпадение `path` + `circuit` + время старта ±10 с) и
  увеличивает `enriched`, а не создаёт вторую строку. Статус, время и окружение остаются от формы,
  поэтому отчёт и метрики ретраев не меняются. Если статусы расходятся, в `warnings` попадает
  предупреждение. Так основной канал остаётся быстрым (локальный запуск сразу виден в отчёте), а
  архив нужен только для детального разбора.
- **Один архив — один прогон.** Повторная загрузка того же архива не создаёт дублей
  (уникальный `(workspaceId, externalId)`), в ответе `imported = 0`, `duplicates = N`.
  Отсутствующие `displayName`/`classDisplayName` у существующей строки при этом дозаполняются
  из новой копии архива; статус, время и уже сохранённые заголовки не перезаписываются.
- **Таймлайн как в Allure.** `labels.host` + `labels.thread` пишутся в `TestResult.host/thread`;
  страница прогона группирует попытки по этой паре, как оригинальный Allure Timeline. Если адаптер
  меток не пишет (или архив старый), `host/thread` остаются `NULL` и дорожки восстанавливаются по
  интервалам. Повторная загрузка уже импортированного архива **не обновляет** существующие строки
  (`onConflictDoNothing`): для бэкфилла старых прогонов нужен отдельный upsert/скрипт, обычный
  повторный импорт вернёт `imported = 0`.
- **Ретраи — это отдельные результаты.** Allure пишет отдельный `*-result.json` на каждую попытку,
  и импорт сохраняет все попытки (у каждой свой `uuid` → `externalId`). В отчёте прогона они
  сворачиваются в одну строку теста: статус и время берутся из последней попытки, вся цепочка
  отдаётся в `attempts` и видна на вкладке «Повторы»; `counts`/`total` прогона считают уникальные
  тесты, а `totalResults` — попытки. В отчёте периода для одного `path` и так выбирается один запуск,
  поэтому дублей там нет.
- **Пропущенные тесты — это `skipped`, а не `broken`.** Allure пишет `skipped` для
  `@Disabled`/`@Ignore` и упавших assumption, а для тестов, выключенных аннотацией
  (`enabled = false` в TestNG), статус не пишет вовсе. Результат без статуса и со статусом
  `unknown` импортируется как `skipped`: игнорируемый тест не считается падением и не портит
  failure-аналитику, но остаётся видимым в отчёте. `broken` ставится только тогда, когда Allure
  сам его записал.
- **Каталог регистрируется автоматически** для отсутствующих путей с членством в окружении
  (`source = 'allure'`). Без этого импортированные запуски не попали бы в отчёт.
- **`environment` обязателен** и должен совпадать с окружением периода, иначе запуски не видны в его
  отчётах (сравнение по `circuit`, регистр не важен).
- **Zip — это папка `allure-results`, а не её родитель**: файлы должны лежать в корне архива,
  хотя вложенные каталоги тоже находятся (поиск по имени файла).
- Битый `*-result.json` пропускается с предупреждением, отсутствующее вложение не ломает импорт
  (в `warnings` попадает запись, вложение помечается как отсутствующее).
- Контейнеры (`*-container.json`) читаются первыми: контейнер ссылается на запуски своим `children`
  (дополнительно принимаются `beforeStages`/`afterStages` результата). Шаги его фикстур
  (`befores`/`afters`) сохраняются в `beforeSteps`/`afterSteps` и показываются в карточке запуска
  секциями «Подготовка (before)» и «Завершение (after)», не смешиваясь с шагами тела теста.
  Несколько контейнеров одного запуска упорядочиваются по `start`. Если контейнер битый или
  отсутствует, теряются только его фикстуры, а результат импортируется (битый JSON попадает в
  `warnings`).
- **Встроенные фикстуры Allure 3.** Часть адаптеров пишет `before`/`after` не в контейнер, а прямо
  в `steps` результата шагами с именем `Before: …`/`After: …`. Импорт сохраняет их как есть (они
  остаются в `steps` в БД), а `GET /results/:resultId/details` при чтении переносит их в
  `beforeSteps`/`afterSteps` и убирает маркер из имени. Так работают и старые импортированные
  строки — повторная загрузка архива не нужна.
- Лимит архива — 512 МиБ (`ALLURE_IMPORT_MAX_BYTES`), rate limit 2/10 сек и 30/мин.
- Вложения хранятся в `ATTACHMENTS_DIR` (по умолчанию `api/storage/attachments`) под именем
  `sha256` — одинаковые файлы не дублируются; отдаются через `GET /api/attachments/:key`.
- Импорт файлы не удаляет, но API чистит их сам: `AttachmentStorageService` удаляет файлы старше
  `ATTACHMENT_TTL_HOURS` (по умолчанию 48 ч) при старте и далее раз в час (`@nestjs/schedule`),
  причём **независимо от ссылок в БД** — строки запусков остаются, картинки в старых отчётах
  пропадают. Имя файла — `sha256` содержимого, поэтому один файл общий для всех запусков с тем же
  скриншотом, а повторный импорт продлевает ему срок (mtime обновляется). Ручной прогон и отчёт без
  удаления — `npm --prefix api run attachments:gc:dry-run`
  (см. [10-deployment.md](10-deployment.md#очистка-вложений-жёсткий-ttl)).

Подробности контракта — [05-api.md](05-api.md#post-allureimport).

### Производительность импорта

Измерено на локальной БД (PostgreSQL 18) и сгенерированном архиве: 2000 тестов, у каждого
3 шага + вложенный шаг, у каждого 7-го — скриншот 20 КБ (286 файлов, 5.6 МБ вложений, zip 7 МБ).

| Операция | Время |
| --- | --- |
| Импорт нового прогона (2000 строк + 286 вложений) | ≈ 1.5 с |
| Импорт с дополнением 2000 уже отправленных `ResultWriter` запусков | ≈ 3.3 с |
| Повторный импорт того же архива (`duplicates`) | ≈ 1.3 с |
| Отчёт на 2000 строк | ≈ 0.4 с, ответ 1.6 МБ |
| Аналитика периода на 2000 запусков | ≈ 0.5 с |

Как это обеспечено:

- списки запусков (отчёт, аналитика, автосбор каталога) выбирают только сводные колонки и **не тянут**
  `steps`/`beforeSteps`/`afterSteps`/`attachments`/`parameters`/`statusDetails` — иначе на 2000
  запусков по 100 шагов запрос приносил бы 27 МБ вместо 1 МБ (~1.2 с вместо ~50 мс на уровень ORM);
- вставка идёт батчами по 500 строк (лимит параметров PostgreSQL — 65 535);
- дополнение уже отправленных запусков — отдельный `UPDATE` на строку, поэтому время растёт
  линейно (2000 строк ≈ 3 с); при переходе на 10 000+ тестов это первое, что стоит
  оптимизировать (один `UPDATE ... FROM (VALUES ...)`);
- память процесса при импорте ≈ 2–3 объёма архива: zip читается и распаковывается целиком, так что
  для сервера с 1–2 ГБ RAM архив лучше держать в пределах ~100 МБ;
- каталог регистрируется в одной транзакции на 2000 путей.

Что остаётся узким местом при росте (не связано с импортом): аналитика периода загружает **все**
запуски за период и агрегирует их в памяти — при 2000 тестах × 30 дней это десятки тысяч
строк и единицы секунд; для этого случая понадобится серверная агрегация или лимит периода.

## 3. Автосбор каталога из запусков

`POST /api/tests/harvest` регистрирует в каталоге пути, которые уже встречались в запусках.
Веб-интерфейс вызывает его **автоматически** при открытии «Каталога тестов» периода и передаёт окно
этого периода, поэтому отдельный выбор дат в UI не нужен. Ручной вызов API по-прежнему доступен для
произвольного окна.

Сам список каталога тоже ограничен окном периода: `GET /api/tests` с теми же `startDate`/`endDate`
возвращает только тесты, у которых есть запуск окружения в этом окне. Тесты без запусков в периоде
в каталог периода не попадают.

Query-параметры:

| Параметр | Обязателен | Смысл |
| --- | --- | --- |
| `workspaceId` | да | проект |
| `startDate`, `endDate` | пара (обе или ни одной) | окно пересечения запусков; `YYYY-MM-DD` (целые сутки) или `YYYY-MM-DDTHH:mm` (`APP_TIME_ZONE`) |
| `environment` | фактически да | окружение; фильтр по `circuit` и назначаемое членство |

Алгоритм (`TestsService.harvestFromResults`):

1. Валидирует параметры: обе границы или ни одной; `environment` не пустой; `workspaceId` передан.
2. Окно: `rangeStart(start.date, start.time)` … `rangeEnd(end.date, end.time)` — начало/конец суток в
   `APP_TIME_ZONE` для границы без времени и точная минута для `YYYY-MM-DDTHH:mm`; без границ —
   `1970-01-01 … 9999-12-31`.
3. `groupBy(path)` по запускам, интервал `startDate…endDate` которых **пересекается** с окном
   (`circuit = lower(environment)`, если задан). То же правило дат, что у отчёта.
4. Для каждого пути берёт самый поздний запуск за тот же период.
5. Формирует записи каталога: `defaultCaseName = displayName || caseName || path`, `defaultSuiteName`,
   `defaultOwner`, `tags` — из последнего запуска.
6. В одной транзакции: `createMany(skipDuplicates)` новых записей + `createMany(skipDuplicates)`
   членств `AutomatedTestEnvironment` для **всех** найденных путей.
7. Возвращает `{ created, skipped, paths }`.

Особенности:

- существующие записи каталога **не перезаписываются**, но получают членство в окружении;
- `source = 'harvested'`;
- запуски без каталога в отчётах не видны — автосбор как раз делает их видимыми;
- **Harvest без `environment` приводит к `500`**: пустая строка нарушает CHECK
  `environment <> ''`. Всегда передавайте окружение (фронтенд передаёт `period.environment`);
- rate limit: 1 запрос / 10 секунд, 10 / минуту. Повторное открытие каталога раньше этого окна
  получает `429`, UI его игнорирует и показывает уже загруженный каталог.

## 4. Ручное создание теста каталога

### `POST /api/tests` (single upsert)

Ключ — `(workspaceId, resultPath)`. Если запись есть, обновляются:

- `fullResponsibility`, `defaultSuiteName`, `defaultCaseName`, `defaultOwner`, `tags`;
- `visible` — только если поле передано (иначе сохраняется текущее значение).

`source` устанавливается в `manual` только при создании. Ответ: `{ test, created }`.

Важно: **окружение не назначается**. Такой тест будет виден в отчётах только после автосбора
каталога для нужного окружения. Это же поведение использует UI при переключении видимости
(`toDtoPayload` + `createAutomatedTest`), но для существующих записей членства сохраняются.

### Видимость

`POST /api/tests/visibility` с `{ workspaceId, resultPaths, visible }` обновляет флаг массово
(до 2000 путей). Скрытые тесты не попадают в отчёт и в сводку по отчётам, даже если у них есть
запуски. UI поддерживает переключение по одному, по набору и по выбранным строкам.

## 5. Legacy-импорт

Предназначен для разового переноса данных из старой localStorage-версии.

### Включение

```dotenv
ENABLE_LEGACY_IMPORT=true
```

Перезапустите API. По умолчанию импорт выключен. Запрос должен содержать заголовок
`X-Import-Confirmation: yes`. Эндпоинт не имеет аутентификации и ограничен
`1 запрос / минуту` и `3 / час`; включайте его только на время миграции в доверенном контуре.

### Тело запроса

```json
{
  "periods": [
    { "id": "p1", "name": "Release 2.3.0", "environment": "Stage", "startedAt": "2025-03-01", "endedAt": "2025-03-05" }
  ],
  "reports": [
    { "id": "r1", "periodId": "p1", "name": "Smoke", "author": "QA", "createdAt": "2025-03-05T10:00:00Z" }
  ],
  "results": [
    { "reportId": "r1", "automatedTestId": "com.acme.shop.LoginTest", "name": "loginWorks", "status": "passed", "lastRunAt": "2025-03-05T10:05:00Z", "errorMessage": null }
  ]
}
```

> Ключи снимка переименованы вместе с сущностью. Экспорт, сделанный до переименования (ключи `phases`
> и `phaseId`), нужно преобразовать в `periods` и `periodId` перед отправкой: импорт проверяет
> структуру и отклонит старые имена с `400`.

### Правила отображения

| Legacy | Куда попадает |
| --- | --- |
| `periods[].name/environment/startedAt/endedAt` | `Period` в workspace `default` (ищется без учёта регистра); `environment` → нижний регистр |
| `periods[].id` | сопоставляется с новым `Period.id` в памяти |
| `reports[].name/author/createdAt` | `Report`; окно отчёта = дата `createdAt` в `APP_TIME_ZONE` (в `startDate` и `endDate`, `startTime`/`endTime` = `NULL`) |
| `reports[].id` | сопоставляется с новым `Report.id` |
| `results[].automatedTestId` | `TestResult.path` (обрезается до 300) |
| `results[].name` | `TestResult.caseName` |
| `results[].status` | `passed/failed/broken/skipped`; `running` и неизвестные → строка пропускается |
| `results[].lastRunAt` | `startDate = endDate`; если нет — `createdAt` отчёта |
| `results[].errorMessage` | `TestResultDetail.message` |

Дополнительно:

- всё выполняется в одной транзакции — при любой ошибке откатываются все изменения;
- периоды дедуплицируются по `(name, startedAt, workspaceId)`, отчёты — по `(periodId, name)`;
- запуски дедуплицируются по `(workspaceId, path, startDate)`;
- записи без `automatedTestId`, без известного статуса или без валидной даты попадают в
  `skippedResults`;
- каталог (`AutomatedTest`) **не импортируется** — после переноса откройте «Каталог тестов» периода (автосбор);
- `projectName` у импортированных запусков = `default`;
- старые localStorage-данные не удаляются;
- ответ: `{ imported, periods, reports, results, skippedResults }`.

Ошибки `400`: импорт выключен, нет заголовка, отсутствует один из массивов, невалидный период
(нет имени/окружения/дат), отчёт ссылается на неизвестный период.

## Идемпотентность: сводка

| Операция | Повторный вызов |
| --- | --- |
| `POST /results` | создаёт новый запуск (дубликаты допустимы) |
| `POST /allure/import` | пропускает уже импортированные результаты (`externalId`) |
| `POST /tests` (single) | upsert по `(workspaceId, resultPath)` |
| `POST /tests/harvest` | создаёт только отсутствующие записи, повторно добавляет членства (`skipDuplicates`) |
| `POST /tests/visibility` | идемпотентно выставляет флаг |
| `POST /import` | пропускает уже существующие периоды/отчёты/запуски |

Демо-данных и seed-скрипта нет: база после миграций пустая. Наполнение — через API/UI,
`scripts/send-test-runs.ps1` и автосбор каталога.

## Связанные документы

- HTTP-справочник — [05-api.md](05-api.md)
- Схема БД и ограничения — [06-data-model.md](06-data-model.md)
- Настройка окружения — [08-development.md](08-development.md)
