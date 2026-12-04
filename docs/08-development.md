# 08. Разработка и эксплуатация

## Требования

- Node.js 20+ (сборка проверена на Node 24.21.0, npm 11.19.0).
- Docker Desktop (для PostgreSQL 16) либо собственный PostgreSQL 16.
- PowerShell 7 (`pwsh`) — для `scripts/send-test-runs.ps1`.
- npm (единственный сценарий; lock-файл — `package-lock.json`).

## Первичная установка

```powershell
npm install                     # зависимости фронтенда
npm run api:install             # зависимости API (npm --prefix api install)
Copy-Item api/.env.example api/.env
npm run db:up                   # docker compose up -d postgres
npm --prefix api run db:migrate
```

База после миграций пустая: seed-скрипта и демо-данных нет. Создайте workspace в интерфейсе или
отправьте запуск с `projectName` — workspace появится автоматически.

`api/.env`:

```dotenv
DATABASE_URL="postgresql://test_insights:test_insights_dev@localhost:5432/test_insights?schema=public"
API_PORT=3001
API_HOST=
CORS_ORIGIN="http://localhost:5173"
ENABLE_LEGACY_IMPORT=false
TRUST_PROXY=false
REPORT_SCHEDULES_ENABLED=true
```

## Запуск

Два терминала:

```powershell
npm run api:dev     # Nest watch, http://localhost:3001/api
npm run dev         # Vite,     http://localhost:5173
```

- API доступен по префиксу `/api`; корень `/` отдаст `404`.
- Фронтенд обращается к `VITE_API_URL` (по умолчанию `http://localhost:3001`). Если API на другом
  хосте:

  ```powershell
  $env:VITE_API_URL = 'https://api.example.com'
  npm run dev
  ```

  Переменная встраивается на этапе сборки/старта Vite, поэтому после изменения нужен перезапуск.
- CORS разрешает только `CORS_ORIGIN` (по умолчанию `http://localhost:5173`); при другом порте
  фронтенда обновите `.env` API.

## Скрипты

### Корень

| Скрипт | Что делает |
| --- | --- |
| `npm run dev` | Vite dev-сервер |
| `npm run build` | production-сборка в `dist/` |
| `npm run preview` | предпросмотр собранного фронтенда |
| `npm run api:install` | `npm --prefix api install` |
| `npm run api:dev` | Nest в watch-режиме |
| `npm run api:build` | сборка API в `api/dist/` |
| `npm run storage:compact` | dry-run: размеры таблиц результатов и план `VACUUM FULL` |
| `npm run storage:compact:apply` | вернуть место после очистки: `VACUUM (FULL, ANALYZE) "TestResultDetail"` и `"TestResult"` |
| `npm run db:up` / `db:down` | PostgreSQL в Docker |

### API (`api/package.json`)

| Скрипт | Что делает |
| --- | --- |
| `build` | `nest build` (tsc) |
| `start` | `node dist/main.js` |
| `start:dev` | `nest start --watch` |
| `test` | `jest --runInBand` (тестов в репозитории нет) |
| `test:e2e` | `jest --config ./test/jest-e2e.json` (конфига и каталога нет) |
| `db:migrate` | применить SQL-миграции из `api/db/migrations/` |
| `db:verify` | инварианты схемы, которые не выражает `schema.ts` (GiST, CHECK, каскад) |
| `attachments:gc` / `:dry-run` | уборка файлов вложений по TTL |
| `storage:compact` / `:apply` | `VACUUM FULL` таблиц результатов после очистки хранилища |

## Проверки состояния

На момент составления документации (17.10.2026) проверено:

| Проверка | Результат |
| --- | --- |
| `npm --prefix api run db:verify` | инварианты схемы на месте |
| `npm run api:build` | успешно |
| `npm run build` | успешно, если `TEMP`/`TMP` указывают на локальный каталог (см. troubleshooting) |
| `npm run build` с системным `TEMP` | падение `[vite:esbuild-transpile] remove ... Access is denied` — проблема окружения, не кода |

Сборка фронтенда выдаёт предупреждения:

- `Circular chunk: dayjs -> antd -> dayjs` — следствие `manualChunks` в `vite.config.js`;
- чанк `antd` ~1 МБ (> 500 КБ) — можно уменьшить ленивой загрузкой или ручным разбиением.

Интеграционные тесты с БД не запускались: Docker на машине не был доступен.

### Инструменты качества

- ESLint настроен: flat-конфиг `eslint.config.js` (js/recommended, react, react-hooks, react-refresh),
  запуск — `npm run lint`. Prettier не настроен, стиль поддерживается вручную.
- Юнит/e2e-тестов нет: `api/package.json` содержит скрипты `test`/`test:e2e`, но ни тестов, ни
  `api/test/jest-e2e.json` нет.
- Минимальный набор проверок: `npm run lint`, `db:verify`, `api:build`, `build`,
  `send-test-runs.ps1 -DryRun` и ручной сценарий
  из раздела «Проверка перед коммитом».

## Git и состояние репозитория

- Основная ветка — `master`, рабочее дерево должно быть чистым.
- Функциональность workspace и документация уже закоммичены; новые изменения делайте отдельными
  коммитами с осмысленным сообщением.
- Миграции не редактируются после применения: изменения схемы оформляются новым каталогом в
  `api/db/migrations/`.
- `api/.env` в репозиторий не попадает.
- `.gitignore`: `node_modules/`, `dist/`, `.dsh-code-index/`, `.env`, `.env.*` (кроме
  `.env.example`), `node-compile-cache/`.
- Правило `dist/` действует на любом уровне вложенности, поэтому и корневой `dist/`, и `api/dist/`
  не попадают в git.
- `api/.env` содержит локальные dev-креденшелы, в репозиторий не попадает.

## Troubleshooting

### «Backend is unavailable. Start PostgreSQL and the NestJS API…»

Так `dataService.js` сообщает о сетевой ошибке `fetch`. Проверьте:

1. запущен ли API (`npm run api:dev`, порт 3001);
2. запущен ли PostgreSQL (`npm run db:up`, `docker compose ps`);
3. совпадает ли `VITE_API_URL` с адресом API;
4. не блокирует ли запрос CORS (ошибка в консоли браузера будет иной).

### Ошибки CORS

`main.ts` разрешает ровно один origin из `CORS_ORIGIN`. Если Vite поднялся на другом порту,
поправьте `api/.env` и перезапустите API.

### Порт занят

`EADDRINUSE` — измените `API_PORT` (API) или запустите Vite с `--port`. Не забудьте синхронизировать
`VITE_API_URL` и `CORS_ORIGIN`.

### Docker не запущен

Наблюдаемая ошибка:

```text
failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine
```

Запустите Docker Desktop и повторите `npm run db:up`. Альтернатива — локальный PostgreSQL с
параметрами из `DATABASE_URL`.

### Схема изменилась

Схема описана в `api/src/common/database/schema.ts` (Drizzle). После её правки:

```powershell
npm --prefix api run db:migrate   # новый SQL-файл в api/db/migrations/
npm run api:build                 # проверка типов
```

Иначе TypeScript не увидит новые поля/модели, а БД — новую колонку.

### Сборка фронтенда падает на `esbuild ... Access is denied`

Симптом:

```text
[vite:esbuild-transpile] remove C:\Users\...\Temp\esbuild-...: Access is denied.
```

Это ошибка удаления временного файла (антивирус/политика Windows), а не ошибка кода. Обход:

```powershell
New-Item -ItemType Directory -Force .tmp-build | Out-Null
$env:TEMP = (Resolve-Path .tmp-build); $env:TMP = $env:TEMP
npm run build
```

Либо добавьте каталог `%TEMP%` в исключения антивируса. Не коммитьте `.tmp-build`.

### Миграции падают на существующей БД

`npm --prefix api run db:migrate` применяет `api/db/migrations/*.sql` по порядку и пишет имена в
`_migrations`. На БД, развёрнутой прежним инструментом, уже применённые имена переносятся из
`_prisma_migrations` автоматически (baseline), поэтому повторно ничего не выполняется.

Если миграция упала, она откатывается транзакцией; имя в `_migrations` не попадает. Исправьте SQL
(или данные) и запустите команду снова.

### `429 Too Many Requests`

Сработал throttle. Значения: глобально 10/сек и 300/мин; для `/results` — 50/сек и 5000/мин;
harvest — 1/10 сек; import — 1/мин. Для массовых прогонов используйте `/results` (самый высокий
лимит) и не дергайте harvest в цикле.

### `400` при создании периода/отчёта/теста

- не выбран workspace → `workspaceId` = `null`;
- даты не в формате `YYYY-MM-DD`;
- окно отчёта выходит за период;
- неизвестное поле в теле (глобальный `forbidNonWhitelisted`) — это часто случается при
  копировании объекта из ответа API: отправляйте только поля DTO.

### Дубликат имени отчёта

`UNIQUE(periodId, name)` в БД; сервис ловит SQLSTATE `23505` (Drizzle оборачивает ошибку драйвера,
код читается из `cause`) и отвечает `409 Conflict`. При автоматическом создании отчёта расписание
само подбирает ` (2)`, ` (3)`… и не падает на повторе.

### Автосбор каталога возвращает `500`

Проверьте, что передан `environment`. Без него сервис пишет пустую строку в
`AutomatedTestEnvironment`, что запрещено CHECK-ограничением.

### Тест есть в каталоге, но отсутствует в отчёте

Причины по частоте:

1. У теста нет членства в окружении периода (создан вручную/импортом, каталог периода не открывался — автосбор не выполнялся).
2. Окружение запуска (`circuit`) не совпадает с `period.environment`.
3. Запуск вне окна отчёта: строк с `no_run` в отчёте больше нет, тест без запуска в окне не показывается.
4. У теста `visible = false`.

### Время в отчёте «съезжает» на часы

Календарные даты и время (`Report.startDate/endDate` + `startTime/endTime`,
`Period.startedAt/endedAt` + `startedAtTime/endedAtTime`, окно автосбора) считаются
в часовом поясе `APP_TIME_ZONE` (по умолчанию `Europe/Moscow`), а браузер отображает моменты
запусков в локальном времени. Если отчёт за день пуст, а запуски в этот день есть:

1. Сверьте `APP_TIME_ZONE` в `api/.env` и `VITE_APP_TIME_ZONE` во фронтенде — они должны совпадать.
2. Проверьте `startDate`/`endDate` запусков в UTC: запуск в `00:30 MSK` хранится как
   `21:30Z` предыдущего дня и попадает в отчёт за календарный день в `APP_TIME_ZONE`.
3. Проверьте время границ окна: `Report.startTime`/`endTime` (и `Period.startedAtTime/endedAtTime`)
   сужают окно до минуты; `null` — сутки целиком.
3. Очистка хранилища (`beforeDate`) — отдельное исключение: она по-прежнему режет по UTC.

### Расписание периода не создаёт отчёты

1. API запущен и `REPORT_SCHEDULES_ENABLED` не `false`: раннер тикает раз в минуту, отчёт появляется
   в течение минуты после времени запуска.
2. `GET /periods/:periodId/schedule`: `enabled = true`, `nextRunAt` в прошлом. Расписание выключается
   само, когда его точка выходит за окно периода: после конца периода, после сокращения дат периода
   или если сохранение сразу дало `enabled: false` (ближайший запуск вне окна). Это нормальное
   состояние, а не ошибка; после продления периода включите расписание снова.
3. `lastError` — безопасный текст последней неудачи (конфликт имени, окно вне периода и т.п.);
   причина без SQL-текста.
4. Время суток в расписании — `APP_TIME_ZONE`, а не зона браузера; сверьте `VITE_APP_TIME_ZONE`.
5. После долгого простоя API просроченные точки отрабатывают по одной (не более 25 за тик), поэтому
   серия отчётов может появиться за несколько минут.

### Потеря точности ID

`BigInt.prototype.toJSON` отдаёт `Number`. ID больше `2^53` потеряют точность. На практике
недостижимо; при необходимости меняйте сериализацию на строки.

## Как добавить новую функциональность

### Backend

1. Создайте модуль `api/src/modules/<feature>/` с подкаталогами `controller`, `service`,
   `repository`, `dto` и файлом `<feature>.module.ts`.
2. Опишите DTO с `class-validator` (помните про `forbidNonWhitelisted`).
3. Контроллер — только HTTP + `ParseBigIntPipe` для path-параметров.
4. Сервис — бизнес-правила, преобразование ошибок БД (`RecordNotFoundError` → `404`, `23505` → `409`).
5. Репозиторий — запросы Drizzle (`DatabaseService.db`); при необходимости `db.transaction`.
6. Зарегистрируйте модуль в `app.module.ts`; если сервис нужен другим модулям — `exports`.
7. При изменении схемы: SQL-миграция + правка `schema.ts` (демо-данные в репозиторий не добавляются).

### Frontend

1. Добавьте функцию в `src/services/dataService.js` (не вызывайте `fetch` из компонентов).
2. Для нового экрана: компонент в `src/pages/`, маршрут в `getRoute`/`getPath`, загрузка данных
   в `getData` и рендер в `Dashboard`.
3. Используйте существующие `PageHeading`, `StatusTag`, `ReportTables`, `formatDate`,
   `formatDuration`.
4. Тёмная тема — по умолчанию; проверяйте светлую (`data-theme="light"`) и мобильные
   брейкпоинты 600/800 px.
5. Новые CSS-переменные добавляйте в оба блока `:root` в `src/styles.css`.

### Проверка перед коммитом

```powershell
npm run lint
npm --prefix api run db:verify
npm run api:build
npm run build
pwsh -File scripts/send-test-runs.ps1 -DryRun
```

Если менялся приём запусков и API поднят, прогоните и боевую проверку пачки (создаст одноразовый
workspace `demo-batch`, который можно удалить в интерфейсе):

```powershell
pwsh -File scripts/send-test-runs.ps1 -Batch -Project demo-batch
```

Плюс ручной сценарий: создать workspace → период → отчёт → отправить запуски →
открыть «Каталог тестов» (автосбор) → открыть отчёт и аналитику. Для расписания: открыть период,
нажать «Настроить» в колонке «Расписание отчётов», сохранить (например, ежедневно в ближайшее
время), нажать «Создать отчёт сейчас» и убедиться, что отчёт появился с автором `Расписание`.
Для «Настроек» → «Хранилище»:
выбрать тестовый workspace, сверить размеры с `GET /storage/usage`, проверить предпросмотр
«старше даты» и очистку детализации (статусы и причины падений должны остаться).

## Документация

- Документы лежат в `docs/`, точка входа — [`docs/README.md`](README.md).
- При изменении контрактов обновляйте:
  - `docs/05-api.md` — маршруты и поля;
  - `docs/06-data-model.md` — схему и миграции;
  - `docs/07-ingestion-and-import.md` — правила нормализации;
  - `docs/09-code-index.md` — карту файлов.
- Даты в документации указаны в формате ДД.ММ.ГГГГ, примеры — для локального контура.

## Связанные документы

- Архитектура — [02-architecture.md](02-architecture.md)
- API — [05-api.md](05-api.md)
- Модель данных — [06-data-model.md](06-data-model.md)
- Развёртывание на сервере — [10-deployment.md](10-deployment.md)
