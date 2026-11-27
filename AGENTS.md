# AGENTS.md

Правила работы в этом репозитории для AI-агентов (DSH/Claude/Cursor и т.п.).
Файл описывает **порядок работы**, а не архитектуру: архитектура — в `docs/`.

## Что это за проект

Reporter for autotests — приём результатов автотестов (JUnit 4/5, TestNG, Allure-архивы),
отчёты по периодам/прогонам и аналитика.

| Область | Стек |
| --- | --- |
| `src/` — фронтенд | React 19, Vite 6, antd 5, dayjs, собственные SVG-чарты |
| `api/` — бэкенд | NestJS 10, Drizzle ORM 0.45 (`pg`), PostgreSQL 16, Jest (тестов нет) |
| `docs/` — документация | 12 документов, точка входа `docs/README.md` |

## Источник истины

| Вопрос | Где смотреть |
| --- | --- |
| Потоки и слои | `docs/02-architecture.md` |
| Backend, модули, зависимости | `docs/04-backend.md`, `docs/09-code-index.md` |
| Маршруты и поля API | `docs/05-api.md` |
| Схема БД, миграции | `docs/06-data-model.md`, `api/src/common/database/schema.ts`, `api/db/migrations/` |
| Нормализация запусков, импорт | `docs/07-ingestion-and-import.md` |
| Скрипты, troubleshooting, чек-лист | `docs/08-development.md` |
| Каталог метрик аналитики | `docs/11-analytics.md` |
| Клиенты (JUnit/TestNG) | `docs/12-client-integration.md` |

`docs/09-code-index.md` — снимок карты файлов и может отставать от кода
(например, каталога `src/components/report-experimental/` в нём ещё нет).
**При расхождении доверяйте коду и CodeGraph, а документ обновите.**

## Порядок работы

1. **Сначала индекс, потом чтение.** В репозитории есть `.codegraph/` — обращайтесь к
   `codegraph_explore` (MCP) или `codegraph explore "<символы>"` вместо grep/read:
   один запрос отдаёт исходник с номерами строк, цепочку вызовов и blast radius.
   - Не запускайте `codegraph init` — индексация решение владельца репозитория.
   - Если в ответе баннер «edited since last index sync» — перечитайте указанные файлы обычным read.
   - Индексируйте только исходники; `node_modules/`, `dist/`, `.dsh-code-index/` — шум.
2. **Загрузите профильные скиллы** (таблица ниже) до правки, а не после.
3. **Правьте минимально** в существующем стиле файла; не переформатируйте чужие блоки.
4. **Проверьте** командами из раздела «Проверки» и прогоните сценарий, затронутый правкой.
5. **Обновите документацию**, если изменился контракт API, схема БД или карта файлов.

## Скиллы

Подключаются через `skill` только при совпадении задачи — не «на всякий случай».

| Триггер | Скилл |
| --- | --- |
| Правка в `api/src/**` (модули, DI, guard'ы, валидация, ошибки) | `nestjs-best-practices` |
| Запросы Drizzle, фильтры, транзакции, репозитории | `nestjs-best-practices` |
| Изменение `src/**`: ре-рендеры, мемоизация, бандл, ленивые маршруты | `vercel-react-best-practices` |
| Рефакторинг компонентов с разросшимися пропсами, compound-компоненты | `vercel-composition-patterns` |
| Аудит UI/UX экрана или проверка по гайдлайнам доступности | `web-design-guidelines`, `design-review` |
| Анимации переходов между страницами/отчётами | `vercel-react-view-transitions` |
| Развёртывание на Vercel | `deploy-to-vercel` (только по явной просьбе) |

## Проверки

Минимальный набор перед тем, как считать задачу готовой:

```powershell
npm run lint
npm --prefix api run db:verify
npm run api:build
npm run build
pwsh -File scripts/send-test-runs.ps1 -DryRun   # если менялся приём запусков
```

- Автотестов нет: `api/package.json` содержит `test`/`test:e2e`, но ни тестов, ни `api/test/` нет.
  Регрессию ловят сборка, lint, smoke и ручной сценарий
  (`docs/08-development.md` → «Проверка перед коммитом»).
- `npm run build` может упасть на `[vite:esbuild-transpile] ... Access is denied` — это окружение,
  а не код. Обход:

  ```powershell
  New-Item -ItemType Directory -Force .tmp-build | Out-Null
  $env:TEMP = (Resolve-Path .tmp-build); $env:TMP = $env:TEMP
  npm run build
  ```

## Правила бэкенда

- Модуль = `api/src/modules/<feature>/`: `controller`, `service`, `repository`, `dto`, `<feature>.module.ts`.
  Новый модуль регистрируется в `api/src/app.module.ts`; экспорт — только если сервис нужен другим модулям.
- Контроллер — HTTP и `ParseBigIntPipe` для числовых path-параметров; бизнес-правила — в сервисе;
  запросы Drizzle (`DatabaseService.db`) — только в репозитории.
- DTO описываются через `class-validator`. Глобальный pipe работает с
  `whitelist + forbidNonWhitelisted`, поэтому **лишнее поле в теле — это `400`**, а не «проигнорируется».
- Ошибки БД транслируются в HTTP: `RecordNotFoundError` → `404`, SQLSTATE `23505` → `409`; не отдавайте наружу текст ошибки БД.
- Схема меняется новой SQL-миграцией в `api/db/migrations/` + правкой `api/src/common/database/schema.ts`;
  применённые миграции не редактируются, применение — `npm --prefix api run db:migrate`.
  Демо-данные и seed-скрипты в репозиторий не добавляются.
- Лимиты `@nestjs/throttler` глобальные (10/с, 300/мин); массовые прогоны идут через `POST /results`.

## Правила фронтенда

- HTTP — только через `src/services/dataService.js`; `fetch` из компонентов не вызывается.
- Маршрутизация ручная: новый экран = ветка в `getRoute`/`getPath` (`src/App.jsx`), загрузка данных
  в `Dashboard.getData`, рендер в `Dashboard`. Тяжёлые страницы подключаются лениво через barrel-файлы
  (`pages/ReportDashboard.jsx` → `pages/report-dashboard/`).
- Переиспользуйте `PageHeading`, `StatusTag`, `ReportTables`, `formatDate`, `formatDateOnly`, `formatDuration`.
  `formatDate` — для моментов времени (локальная зона), `formatDateOnly` — для календарных дат отчётов и периодов.
- Графики — собственные SVG-компоненты в `src/components/charts/`. `@ant-design/charts` удалён —
  не возвращайте его в зависимости.
- Тема: тёмная по умолчанию, светлая через `data-theme="light"`. Новые CSS-переменные добавляются
  **в оба** блока в `src/styles.css`. Проверяйте брейкпоинты 600/800 px.
- Тексты интерфейса — на русском.

## Границы

- `api/.env`, `.env` и любые локальные креденшелы не коммитятся.
- Артефакты сборки и служебные каталоги не коммитятся: `dist/`, `api/dist/`, `.tmp-build/`,
  `node_modules/`, `node-compile-cache/`, `.dsh-code-index/`.
- `.dsh-code-index/` — **устаревший** снимок (в нём чужой `root` и удалённые файлы). Источник истины —
  `docs/09-code-index.md` и CodeGraph.
- Ветка и состояние дерева: сверяйтесь с `git status` — рабочее дерево может содержать незакоммиченную
  фичу, не начинайте с `git checkout .`/`git reset`.
- Не меняйте `package-lock.json` вручную и не переключайте менеджер пакетов: проект на npm.

## Частые ошибки, которые уже ловили

| Симптом | Причина |
| --- | --- |
| `400` при создании периода/отчёта/теста | `null` в `workspaceId`, дата не `YYYY-MM-DD`, окно отчёта вне периода, лишнее поле в теле |
| `429 Too Many Requests` | сработал throttle; для массовых прогонов — `POST /results` |
| Harvest отдаёт `500` | не передан `environment` (CHECK-ограничение на пустую строку) |
| `500` на дубликате имени отчёта | `UNIQUE(periodId, name)`, `P2002` не перехвачен — проверяйте имя заранее |
| Тест есть в каталоге, но не в отчёте | нет членства в окружении, чужой `circuit`, запуск вне окна, `visible = false` |
| Время в отчёте «съезжает» | окно считается по `APP_TIME_ZONE` (по умолчанию `Europe/Moscow`), браузер показывает локальное время; сверьте `APP_TIME_ZONE` и `VITE_APP_TIME_ZONE` |
| «Backend is unavailable…» | не запущены API/PostgreSQL, неверный `VITE_API_URL` или CORS `CORS_ORIGIN` |
