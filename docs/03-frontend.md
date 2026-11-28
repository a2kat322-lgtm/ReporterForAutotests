# 03. Frontend

Приложение — одностраничное React 19-приложение на Vite 6 с Ant Design 5. Сборка не использует
TypeScript: только `.jsx`/`.js`. Роутинг, тема и загрузка данных реализованы вручную.

## Точки входа

| Файл | Роль |
| --- | --- |
| `index.html` | контейнер `#root`, `lang="ru"`, подключение `/src/main.jsx` |
| `src/main.jsx` | `createRoot(...).render(<StrictMode><App /></StrictMode>)` |
| `src/App.jsx` | провайдеры antd, тема, состояние workspace, ручной роутинг |
| `src/pages/Dashboard.jsx` | загрузка данных по маршруту, состояния загрузки/ошибки, выбор страницы |
| `src/services/dataService.js` | HTTP-клиент и все вызовы API |

## Маршруты

Роутер — регулярное выражение в `App.jsx`:

```js
/^\/runs\/([^/]+)\/analytics\/?$/
/^\/runs\/([^/]+)\/?$/
/^\/period\/(\d+)(?:\/analytics|\/report\/(\d+)(?:\/analytics)?)?\/?$/
```

| URL | `route.page` | Компонент | Данные |
| --- | --- | --- | --- |
| `/` (любой другой путь) | `periods` | `PeriodsPage` | `GET /periods?workspaceId=` |
| `/runs` | `runs` | `RunsHistoryPage` (ленивый чанк) | `GET /launches?workspaceId=` |
| `/runs/:launchId` | `launch` | `LaunchReportPage` (ленивый чанк) | `GET /launches/:launchId` |
| `/runs/:launchId/analytics` | `launchAnalytics` | `LaunchAnalytics` (ленивый чанк) | `GET /launches/:launchId` (аналитика считается на клиенте) |
| `/settings` | `settings` | `SettingsPage` (ленивый чанк) | `GET /workspaces` (из `Dashboard`), `GET /storage/usage?workspaceId=` |
| `/period/:periodId` | `reports` | `ReportsPage` | `GET /periods/:id`, `GET /periods/:id/reports`, `GET /periods/:id/reports/results-summary` |
| `/period/:periodId/analytics` | `periodAnalytics` | `PeriodAnalytics` (ленивый чанк) | `GET /periods/:id/analytics`, `GET /periods/:id/reports` |
| `/period/:periodId/report/:reportId` | `report` | `ReportPage` | `GET /reports/:id`, `GET /reports/:id/results` |
| `/period/:periodId/report/:reportId/analytics` | `analytics` | `ReportDashboard` | те же, что для `report` (аналитика считается на клиенте) |

Особенности:

- `navigate(route)` собирает путь через `getPath()` и вызывает `history.pushState`; состояние
  React обновляется сразу, без перезагрузки.
- При `popstate` маршрут пересчитывается из `location.pathname`.
- ID периода и отчёта в URL — числовые (`\d+`), потому что в БД ключи BigInt. `launchId` — строка
  (UUID или номер CI-сборки), поэтому `/runs/:launchId[/analytics]` принимает любые символы, кроме
  `/`.
- Если период не найден, показывается предупреждение с кнопкой «Назад к периодам»; если не найден
  прогон — предупреждение с кнопкой «К истории запусков».
- Параметр `route.period` / `route.report` передаётся объектом для мгновенного отображения заголовков
  без ожидания API.

## Состояние приложения

| Состояние | Где | Персистентность |
| --- | --- | --- |
| `route` | `App.jsx` | URL |
| `colorMode` (`dark`/`light`) | `App.jsx` | `localStorage["reporter-for-autotests-theme"]`, по умолчанию `dark` |
| `workspaceId` | `App.jsx` | `localStorage["reporter-for-autotests-workspace"]` |
| `settings` (`experimentalTables`) | `SettingsProvider` (`src/settings/SettingsContext.jsx`) | `localStorage["reporter-for-autotests-settings"]`, по умолчанию `true` |
| `data`, `error`, `loadToken` | `Dashboard.jsx` | — (перезагрузка по кнопке/маршруту) |
| `workspaces`, `workspacesToken` | `Dashboard.jsx` | — (перезагрузка после create/delete) |
| Состояние модальных окон, выбора, поиска | соответствующие страницы/компоненты | — |

`selectWorkspace(id)` сохраняет выбор и принудительно возвращает на список периодов. Смена workspace
сбрасывает `data` и перезагружает список workspace (чтобы появились только что созданные при
приёме запусков проекты).

## Загрузка данных

`Dashboard` использует два эффекта:

1. **Список workspace** — при монтировании, смене `workspaceId` и по `workspacesToken`.
2. **Данные маршрута** — при изменении `page/periodId/reportId/launchId/workspaceId` и по
   `loadToken`.

При смене маршрута `data` сбрасывается в `null` (показывается индикатор загрузки), а при ручном
обновлении старые данные остаются видимыми до прихода новых. Ошибка загрузки показывается
`Alert`-ом с кнопкой «Повторить»; текст ошибки берётся из ответа API или из сообщения сети.

`getData(route)` в `dataService.js`:

| Страница | Запросы (параллельно) |
| --- | --- |
| `periods` | `GET /periods[?workspaceId=]` |
| `runs` | `GET /launches[?workspaceId=]` |
| `launch`, `launchAnalytics` | `GET /launches/:launchId` |
| `reports` | `GET /periods/:id`, `GET /periods/:id/reports`, `GET /periods/:id/reports/results-summary` |
| `periodAnalytics` | `GET /periods/:id/analytics`, `GET /periods/:id/reports` |
| `report`, `analytics` | `GET /reports/:id` (включает `period`), `GET /reports/:id/results` |

## Страницы

### `PeriodsPage` — список периодов

- Таблица: имя и `#id`, окружение (`Tag`), окно дат, подсказка о результатах, действия.
- Переключатель **«Активен сегодня»** включён по умолчанию: фильтрует периоды, в окно которых
  попадает текущая дата в `APP_TIME_ZONE` (`todayInZone` / `dateOnly`).
- Календарные даты (`Period.startedAt`, `Report.startDate`) форматируются `formatDateOnly` без
  пересчёта в локальную зону; моменты запусков — `formatDate` (локальное время браузера).
- `VITE_APP_TIME_ZONE` в подписях должен совпадать с `APP_TIME_ZONE` API.
- Клик по строке → `reports`; кнопки: изменить (карандаш), удалить (Popconfirm) и открыть.
- Создание и редактирование через `PeriodModal`: пустой `period` — режим создания, заполненный — режим
  редактирования (`PATCH /periods/:id`); `workspaceId` подставляется из пропсов только при создании.
- После создания/изменения/удаления вызывается `reload()` (перезагрузка данных маршрута).

### `ReportsPage` — отчёты периода

- Заголовок периода: имя, окружение и окно дат, кнопки «Каталог тестов» и «Новый отчёт».
- `ReportsSummaryChart` — сводка по отчётам (стековые полосы по статусам).
- Таблица отчётов: имя, окно, дата создания, автор, действия (изменить/удалить/открыть).
- `TestCatalogModal` получает `environment` и `workspaceId` периода — каталог и Harvest ограничены
  окружением периода.
- Создание и редактирование через `ReportModal`: пустой `report` — режим создания, заполненный —
  режим редактирования (`PATCH /reports/:id`); даты проверяются на «конец не раньше начала» на клиенте.
- Кнопка «Аналитика периода» → `periodAnalytics`.

### `PeriodAnalytics` — аналитика периода

Ленивый чанк (`React.lazy` + `Suspense`), данные — один серверный агрегат
`GET /periods/:id/analytics`:

- KPI: отчёты, каталог, покрытие, прошли хотя бы раз, никогда не проходили, флаки;
- SVG-графики из `components/charts` (barrel `components/charts/index.js`): stacked bars «Статусы по отчётам», `LineChart` pass rate + coverage,
  `DonutChart` lifecycle (stable green / recovered / regressed / stable red / never run / other),
  `ColumnChart` «Возраст текущих падений» с MTTR;
- таблица сравнения отчётов: счётчики, pass rate, coverage, p90, флаки, регрессы, fixed, анализ;
- матрица «тест × отчёт» на CSS Grid: коды `p/f/b/s/n`, группировка по наборам, фильтры
  по набору/тексту, сворачивание наборов, sticky-заголовки и первый столбец; Select и поле
  поиска в тулбаре имеют отдельные стили для светлой темы;
- топ подписей ошибок и распределение `failureReason`;
- владельцы и наборы — по последнему отчёту;
- гигиена данных: запуски вне каталога, дубли, чужой `circuit`, пересечение окон, пропуски
  владельца/сообщения, объём приёма по дням.

Тяжёлые агрегаты считает сервер; клиент только фильтрует и сортирует. Клик по строке сравнения
открывает существующую аналитику отчёта. Чарты получают `theme` из `colorMode` (`dark`/`light`),
а библиотека грузится вместе с ленивым чанком страницы.

### `ReportPage` — результаты отчёта

Донат, фильтры и таблица наборов вынесены в общий `ResultsExplorer`, который используется и на
странице прогона:

- `buildReportView(results, filters)` (в `src/utils/reportView.js`):
  - фильтры по статусу, `epic`, владельцу и тегам (мультивыбор в тулбаре);
  - чекбокс «Требуют анализа» (`analysisOnly`) — через `needsAnalysis(row)`: `failed`/`broken`
    без заполненного `failureReason`;
  - при открытии страницы выбран фильтр статусов `failed` + `broken`, чтобы сразу показывать
    проблемные кейсы;
  - `epic` приходит из Allure `labels.epic` и доступен в фильтре рядом со статусом;
  - подсчёт статусов `passed/failed/broken/skipped/no_run`;
  - группировка по `suiteName` (fallback «Без набора»), сортировка наборов и кейсов.
- `buildResultsSummary(results)` (там же) — сводка **всего** отчёта для доната и блока причин
  падения: счётчики статусов, `failureTotal` (`failed + broken`) и `reasons` (`failureReason`,
  пустое значение — `(null)`, сортировка по количеству). Фильтры страницы в неё не передаются:
  кольцо и причины падения описывают отчёт целиком, поэтому включённые фильтры их не меняют.
- `ResultsChart` — SVG-донат с процентом прохождения и легендой; блок «Причины падения»
  (причина и количество) прижат к правому верхнему углу карточки.
- `SuiteTable` (из `ReportTables.jsx`) — раскрывающиеся наборы; внутри `CaseTable`:
  - название кейса, метка «не зарегистрирован» при `inCatalog === false`;
  - статус, владелец, длительность;
  - inline-поля обратной связи по падению (только для `failed`/`broken`) и чекбокс
    «Ко всем с такой же ошибкой» — причина и комментарий сразу сохраняются всем кейсам отчёта
    с той же нормализованной ошибкой (`groupFailuresBySignature` → `PATCH /reports/results/feedback`);
  - кнопка «Детали» (`resultId != null`) открывает `ResultDetailsDrawer`: дерево шагов с
    длительностями и статусами, скриншоты/файлы вложений, параметры, стектрейс и ссылки из
    `GET /results/:resultId/details`; `@TmsLink` выводится отдельным блоком «TMS» (без `url` —
    текстом, а не мёртвой ссылкой);
  - раскрытие строки — `RunDetails` (путь, circuit, ответственность, окно, теги, сообщение,
    обратная связь) или текст «нет запусков» для `no_run`.
- Кнопки: «Импорт allure-results» (модалка `AllureUploadModal` → `POST /allure/import`; в форме
  задаются окружение и источник прогона), «Открыть аналитику», «Обновить результаты».

Если в «Настройках» не выключен **«Allure style таблицы»** (`settings.experimentalTables`, включён
по умолчанию),
`ResultsExplorer` вместо доната и раскрывающейся таблицы рендерит `report-experimental/ExperimentalReportView`:
слева — дерево наборов с поиском, сортировкой по порядку/имени/длительности/статусу и чипами
статусов; справа — карточка выбранного кейса с вкладками «Обзор» (метаданные, шаги из
`GET /results/:resultId/details`, вложения, стектрейс и форма причины падения), «История» и «Повторы».
Дерево открывается с активными чипами `failed` + `broken`
(остальные статусы включаются кликом по чипу), а в поповере фильтров (воронка) — эпик, владелец,
метки и чекбокс «Требуют анализа» (упавшие/сломанные кейсы без причины падения).
Открытый кейс остаётся в дереве, даже если перестаёт проходить фильтр статусов или «Требуют
анализа»: после сохранения причины падения он не исчезает из-под курсора и уходит из списка,
когда выбран другой кейс.
В «Обзоре» шаги рендерит общий `StepNode` (из `ResultDetailsDrawer.jsx`) со свойством
`collapsePassed`: ветка, которая целиком прошла (шаг `passed` и все вложенные тоже `passed`),
по умолчанию свёрнута; любая не-зелёная вложенность раскрывает её, клик по строке переключает
состояние. В drawer «Детали» тот же узел по-прежнему раскрыт полностью.
В шапке дерева между «Поиск кейса» и кнопкой фильтров есть кнопка копирования путей: она кладёт
в буфер обмена `path` всех кейсов текущего отфильтрованного списка через запятую
(`com.example.ScreenshotTest#screenshotOfAllureHomePage, …`), без дублей, в порядке дерева.
У строки прогона рядом с длительностью выводится счётчик ретраев `×N`, а вкладка «Повторы»
показывает все попытки теста из `attempts` с датами и длительностями; в отчёте периода «Повторы» —
агрегаты по окну отчёта (`runCount`), полный список попыток там не строится.
Кольцо результатов над деревом считается по всему отчёту через `buildResultsSummary`: поиск,
чипы статусов и фильтры эпика/владельца/меток сужают только дерево и детали, но не кольцо.
В «Обзоре» ссылки TMS (`details.links` с `type = "tms"`) выводятся строкой метаданных после тегов:
с URL — как ссылка, без URL — как статичный чип с идентификатором. Ширина правой панели меняется перетаскиванием разделителя
(процент от ширины блока, хранится в `localStorage["reporter-for-autotests-report-split"]`);
двойной клик по разделителю сбрасывает её, стрелки ←/→ двигают разделитель с клавиатуры.
Настройка хранится в браузере и относится и к отчёту периода, и к отчёту прогона.

### `SettingsPage` — настройки и хранилище

Две карточки:

- **Отчёт** — тумблер `settings.experimentalTables` для Allure-style таблицы (по умолчанию включён).
- **Хранилище** (`StorageCard`) — выбор рабочего пространства (локальный для карточки и не
  переключающий sidebar), размеры `GET /storage/usage`, форма очистки `POST /storage/purge`.

Карточка показывает полосу «результаты / детализация» и строки: строки запусков и причины падений,
детализация (шаги, вложения, параметры, стектрейсы), итог по оценке `pg_column_size`, файлы
вложений на диске (`ATTACHMENTS_DIR`, общий каталог всех проектов) и физический размер базы
(`pg_database_size`, все проекты; очистка его не уменьшает — для возврата места служит сжатие).
Очистка настраивается двумя
осями: `scope` (`details` — оставить статусы и сообщения, `runs` — удалить запуски целиком) и
период (`всё время` или `старше даты`, граница — 00:00 UTC). Перед удалением показывается
предпросмотр `older` из того же ответа, а в модалке нужно ввести имя пространства. После успеха
размеры перезапрашиваются, сообщение показывает количество удалённых строк и оценку освобождённого
объёма.

Сжатие (`VACUUM FULL`) доступно двумя путями: кнопка «Сжать» в строке физического размера и
переключатель «Сжать таблицы после очистки». `POST /storage/compact` отвечает сразу, а карточка
опрашивает `GET /storage/compact` каждые 3 с, пока состояние `running`; по завершении размеры
перезапрашиваются, алерт показывает «до → после» и освобождённый объём. На время job выбор
workspace, «Обновить» и очистка отключены — таблицы заблокированы. Перезапуск API прерывает job
и сбрасывает состояние.

### `RunsHistoryPage` — история запусков

Список загруженных архивов `allure-results` рабочего пространства (`GET /launches`).

- колонки: файл архива (или первые 8 символов `launchId`), окружение, источник прогона
  (`CI/CD`, `Локальный`, `Неизвестно`), `launchId`, предупреждения импорта; начало прогона,
  длительность; бейджи `passed/failed/broken/skipped` и общее число уникальных тестов (ретраи
  не считаются отдельными результатами); время загрузки и счётчики `imported/enriched/duplicates`;
- фильтры на клиенте: поиск по имени файла, `launchId` и проекту, фильтр по окружению и
  мультивыбор по источнику (`ci`/`local`/`unknown`, по умолчанию показаны все);
- кнопка «Загрузить allure-отчёт» открывает ту же `AllureUploadModal`, что и страница отчёта
  (`POST /allure/import`): файл, окружение (подсказки — окружения уже загруженных прогонов,
  по умолчанию подставляется активный фильтр по окружению) и источник прогона. Загрузка
  привязана к выбранному рабочему пространству: прогон импортируется в него, а без выбора
  кнопка неактивна с подсказкой. После успешного импорта список прогонов перезагружается;
  в пустом состоянии таблицы кнопка загрузки дублируется;
- клик по строке (или стрелка) открывает `/runs/:launchId`; кнопка-график в строке открывает
  `/runs/:launchId/analytics`.

### `LaunchReportPage` — отчёт прогона

`GET /launches/:launchId` возвращает `{ launch, results }`: одна строка на уникальный тест архива,
без слияния с каталогом и без строк `no_run`. Allure пишет отдельный `*-result.json` на каждую
попытку ретрая, поэтому сервер сворачивает попытки одного `path` в одну строку: её поля — последняя
попытка, а `attempts` хранит всю цепочку (старые первыми). Поэтому удалённые или скрытые в каталоге
тесты в отчёте прогона всё равно видны. Заголовок показывает файл, окружение, проект, `launchId`,
длительность, процент прохождения и счётчики импорта; предупреждения импорта выводятся `Alert`-ом.
Ниже — общий `ResultsExplorer` (донат, фильтры, наборы, «Детали» → `ResultDetailsDrawer`). Если
архив состоял только из дублей, показывается пояснение, что новых запусков нет. Кнопка
«Открыть аналитику» ведёт на `/runs/:launchId/analytics`.

### `LaunchAnalytics` — аналитика прогона

Ленивый чанк, данные — тот же `GET /launches/:launchId`; метрики считаются на клиенте из
`data.results` функцией `buildLaunchMetrics` (`pages/launch-analytics/metrics.js`), которая
переиспользует `buildReportMetrics` и добавляет специфику одного запуска:

- плитки: запуски (число попыток) и уникальные тесты, процент прохождения по уникальным тестам,
  эффективный pass rate, упавшие/сломанные, wall-clock и параллелизм (`Σ duration / wall-clock`),
  p90, повторы и доля пропусков;
- порядок блоков повторяет «Аналитику отчёта»: блок анализа падений (общий `AnalysisSection`),
  подписи ошибок (Парето), обзор статусов без `no_run`, длительности (p50/p90/p95/p99 + гистограмма),
  владельцы, наборы (на всю ширину, как в отчёте), суммарная длительность по наборам, самые
  медленные тесты;
- «Повторы внутри прогона» — тесты, у которых в строке больше одной попытки (`attempts`): ход
  статусов, первый и последний статус, «исправлен повтором» / «регресс»; если повторов нет,
  раздел показывает пустое состояние; идёт последним блоком, ниже самых медленных тестов;
- в шапке — окружение, источник прогона, проект, время и явное пояснение, что история других
  прогонов не учитывается. Кнопки «Показать результаты» и «Обновить».

`no_run`, флаки и stale green в аналитике прогона не показываются: это свойства отчёта или окна,
а не одного архива.

### `ReportDashboard` — аналитика отчёта

Все метрики считаются из `data.results` в `useMemo`:

- плитки: всего кейсов, процент прохождения, эффективный pass rate, покрытие, упавшие/сломанные,
  p90 времени, флаки, stale green;
- «Результаты анализа» — покрытие `failureReason` и распределение причин;
- «Требует анализа» — упавшие без `failureReason`, в разрезе владельца;
- «Обратная связь по падениям» — пары `failureReason` + `failureComment`;
- три блока анализа (`AnalysisSection`, общий с аналитикой прогона) стоят в сетке
  `.analysis-grid` `3.5fr 1.5fr 4fr` (от 992 px): «Результаты анализа» и «Обратная связь
  по падениям» — по 3.5/9 и 4/9 строки, средний «Требует анализа» — 1.5/9 (≈1/6 строки,
  вдвое уже прежней 1/3), его таблица узкая: `tableLayout="fixed"`, владелец обрезается
  с многоточием, тег переносится; ниже 992 px блоки складываются в колонку;
- «Подписи ошибок» — SVG-Парето (частота + накопленная доля) в половину ширины плитки и таблица
  подписей: видно 6 строк, остальные открываются кнопкой «Показать все сообщения»; клик по строке
  или по столбцу диаграммы раскрывает упавшие с этой подписью тесты (имя, путь, статус, владелец),
  подпись вне первых шести при этом предварительно показывается целиком; идёт сразу под блоком
  анализа, выше «Обзора результатов» и «Длительности»;
- «Обзор результатов» — прогресс-бары по статусам;
- «Длительность» — p50/p90/p95/p99 и stacked SVG-бар по бакетам с разбивкой по статусам;
- «Тесты по владельцам» — таблица passed / fail+broken / skipped / no run, всего, p90 и флаки;
  диаграммы над таблицей нет, доли статусов видны по процентам в тегах;
- «Наборы» — всего, pass rate, success (число `passed`), fail+broken, no run, p90; таблица
  занимает всю ширину плитки; идёт выше «Суммарной длительности по наборам»;
- «Суммарная длительность по наборам» — горизонтальные бары: длина = сумма длительностей
  тестов набора, справа общее время и число тестов с временем; видно не больше 5 наборов,
  остальные раскрываются кнопкой «Все N» в шапке карточки;
- «Самые длительные тест-кейсы» — топ-8 по `durationMs`, одновременно видно 5 строк, остальные —
  прокруткой внутри таблицы. Идёт под «Суммарной длительностью по наборам», во всю ширину.

Run-агрегаты (`runCount`, `latestStatus`, `staleGreen`, `flaky`, `recentStatuses`, …) приходят
в строке `GET /reports/:id/results`; для старых ответов UI использует безопасные fallback-значения.
Маршрут `analytics` ленивый, поэтому SVG-графики не попадают в стартовый бандл.

## Компоненты

| Компонент | Назначение | Ключевые детали |
| --- | --- | --- |
| `Shell.jsx` | каркас приложения | `Layout` + `Sider` + `Header`; верхняя панель прокручивается вместе со страницей, сайдбар фиксирован по высоте экрана и сворачивается кнопкой на своей кромке в рейл 72 px — выбор проекта, «Тестовые периоды», «История запусков» и «Настройки» остаются доступны (состояние в `localStorage["reporter-for-autotests-sidebar-collapsed"]`), «Настройки» закреплены в нижнем левом углу и видны при прокрутке; бренд-логотип по теме, workspace dropdown (выбор/создание/удаление с подтверждением и счётчиками удалённых запусков/детализаций), переключатель темы, навигация «Тестовые периоды» / «История запусков» / «Настройки», заглушка «Тестовые наборы» |
| `PageHeading.jsx` | заголовок страницы | `eyebrow`, `title`, `description`, слот `action` |
| `StatusTag.jsx` | статус теста | `passed/failed/broken/skipped/no_run` → цвет и иконка |
| `ResultsExplorer.jsx` | результаты отчёта/прогона | общий блок: `ResultsChart`, четыре фильтра, счётчик «Показано …», `SuiteTable`; при включённой настройке — `ExperimentalReportView`; фильтры локальны для страницы и не влияют на кольцо и причины падения |
| `report-experimental/` | Allure-style вид отчёта | `ExperimentalReportView` (фильтры, сортировка, выбор кейса), `SuiteTree` (дерево наборов, кнопка копирования путей отфильтрованных кейсов), `TestDetailsPane` (вкладки, шаги с успешными ветками свёрнутыми, форма падения с чекбоксом «Ко всем с такой же ошибкой»), `meta.jsx` (статусы и длительности) |
| `SettingsPage.jsx` | настройки | тумблер «Allure style таблицы» через `useSettings()`; `StorageCard` для размеров и очистки данных |
| `StorageCard.jsx` | управление хранилищем | `Select` workspace, `GET /storage/usage` (с `beforeDate` для предпросмотра), полоса и таблица размеров, `POST /storage/purge` с подтверждением по имени пространства; сжатие `POST /storage/compact` + опрос `GET /storage/compact` |
| `ReportTables.jsx` | таблицы отчёта | `SuiteTable`, `CaseTable`, бейджи статусов набора, fallback `getDurationMs` |
| `RunDetails.jsx` | форма обратной связи по падению | `FailureFeedbackFields` — `Select` причин + комментарий (сохранение по `onChange`/`onBlur`) и чекбокс «Ко всем с такой же ошибкой»: групповая запись по сигнатуре ошибки |
| `ResultsChart.jsx` | донат результатов | чистая SVG, `stroke-dasharray` на `pathLength="100"`, без библиотеки графиков; в правом верхнем углу карточки — причины падения с количеством |
| `ReportsSummaryChart.jsx` | сводка по отчётам | CSS-полосы, нормализация по максимальному `total` |
| `pages/report-dashboard/` | аналитика отчёта | `ReportDashboard` (композиция), `metrics.js` (`buildReportMetrics`), секции `OwnerSection` / `AnalysisSection` / `SlowTests` и таблицы/графики в `components/*` |
| `pages/launch-analytics/` | аналитика прогона | `LaunchAnalytics` (композиция), `metrics.js` (`buildLaunchMetrics`: wall-clock, параллелизм, уникальные тесты, повторы), `RetriesTable`; переиспользует компоненты `report-dashboard` |
| `pages/period-analytics/` | аналитика периода | KPI, SVG-тренд, сравнение, CSS-Grid-матрица, ошибки, владельцы, наборы, гигиена; компоненты в `components/*` |
| `components/charts/` | SVG-графики аналитики | `index.js` — barrel; `StackedBarChart`, `ColumnChart`, `LineChart`, `DonutChart`, `BoxPlot`, `DurationProfile`, `ParetoChart` в отдельных файлах; без внешней chart-библиотеки |
| `CatalogTableParts.jsx` | колонки каталога | `toDtoPayload()` — только DTO-поля; `getCaseColumns`, `getSuiteColumns` |
| `TestCatalogModal.jsx` | каталог тестов периода | импорт JSON, Harvest, видимость (индивидуальная, по набору, по выбранным), удаление, группировка по наборам |
| `HarvestModal.jsx` | сбор из запусков | `RangePicker`, пояснение про окружение, форма в родителе |
| `PeriodModal.jsx` | создание и редактирование периода | имя, окружение, окно дат; валидация «конец ≥ начало» |
| `ReportModal.jsx` | создание и редактирование отчёта | имя, окно; подсказка о пересечении запусков |

## Работа с API (`src/services/dataService.js`)

Базовый URL: `${VITE_API_URL || 'http://localhost:3001'}/api`.

`request(path, options)`:

- по умолчанию ставит `Content-Type: application/json`;
- сетевую ошибку превращает в русское сообщение «Backend is unavailable…»;
- пытается разобрать JSON, при ошибке `payload = null`;
- при `!response.ok` бросает `Error(payload?.message || 'Request failed (<status>')` —
  поэтому сообщения `class-validator` из Nest показываются в UI.

Функции:

| Функция | HTTP |
| --- | --- |
| `getData(route)` | набор запросов по странице (см. выше) |
| `getWorkspaces()` | `GET /workspaces` |
| `getLaunches(workspaceId)` | `GET /launches[?workspaceId=]` |
| `getLaunch(launchId)` | `GET /launches/:launchId` |
| `getStorageUsage(workspaceId, beforeDate)` | `GET /storage/usage?workspaceId=[&beforeDate=]` |
| `purgeStorage({ workspaceId, scope, beforeDate })` | `POST /storage/purge` |
| `getStorageCompaction()` | `GET /storage/compact` |
| `startStorageCompaction()` | `POST /storage/compact` (`202`, работа в фоне) |
| `createWorkspace(values)` | `POST /workspaces` |
| `deleteWorkspace(id)` | `DELETE /workspaces/:id` |
| `createPeriod(values)` | `POST /periods` |
| `updatePeriod(id, values)` | `PATCH /periods/:id` |
| `deletePeriod(id)` | `DELETE /periods/:id` |
| `createReport(values)` | `POST /periods/:periodId/reports` |
| `updateReport(id, values)` | `PATCH /reports/:id` |
| `deleteReport(id)` | `DELETE /reports/:id` |
| `getPeriodAnalytics(periodId)` | `GET /periods/:periodId/analytics` |
| `updateResultFeedback(resultId, values)` | `PATCH /reports/results/:resultId/feedback` |
| `getAutomatedTests(environment, workspaceId)` | `GET /tests?environment=&workspaceId=` |
| `createAutomatedTest(values)` | `POST /tests` |
| `createAutomatedTestsBulk(tests)` | `POST /tests/bulk` |
| `updateAutomatedTestsVisibility(paths, visible, workspaceId)` | `POST /tests/visibility` |
| `deleteAutomatedTest(id)` | `DELETE /tests/:id` |
| `harvestAutomatedTests(start, end, environment, workspaceId)` | `POST /tests/harvest?...` |
| `importAllureResults({ file, environment, workspaceId, projectName, launchId, fileName, origin })` | `POST /allure/import?…` (сырой ZIP) |
| `importLegacyData(data)` | `POST /import` (с `X-Import-Confirmation: yes`) |

## Импорт каталога из JSON

`src/utils/testFileParser.js`:

- принимает массив или объект `{ tests: [...] }`;
- нормализует строки (`trim`, обрезка по лимитам: `resultPath` 300, `fullResponsibility` 200,
  `defaultSuiteName` 200, `defaultCaseName` 300, `defaultOwner` 120);
- теги: массив, JSON-строка или строка с `,`/`;`, максимум 100;
- `defaultCaseName` по умолчанию = `resultPath`;
- `visible` передаётся только если явно `false` (или строка `n/no/false/0`);
- дубликаты `resultPath` (без учёта регистра) и пустые записи отбрасываются, счётчик `skipped`;
- ошибка парсинга → исключение с именем файла.

Дальше `TestCatalogModal` показывает предпросмотр (`parsed.tests.length`, `skipped`) и по кнопке
отправляет `POST /tests/bulk` с добавленным `workspaceId`.

## Темизация и стили

- `App.jsx` задаёт токены antd: акцент `#8b5cf6` (тёмная) / `#7c3aed` (светлая), радиус 10,
  шрифт `Inter`, базовый `fontSize: 16` (на 2 px больше дефолта antd — все размеры в `styles.css`
  тоже увеличены на 2 px относительно antd-сетки).
- `styles.css` определяет CSS-переменные для `:root` (тёмная по умолчанию) и
  `:root[data-theme="light"]`; `App.jsx` выставляет `document.documentElement.dataset.theme`.
- Ant Design рендерит модальные окна в портал, поэтому светлая тема для них задана селекторами
  `:root[data-theme="light"] .ant-modal-root ...`.
- Подключены веб-шрифты Google Fonts (`Manrope`, `DM Mono`) — при отсутствии сети используется
  системный fallback.
- Адаптивность: брейкпоинты 600/800 px, `Sider` сворачивается на `lg`, таблицы получают
  горизонтальный скролл.
- Часть стилей продублирована (два блока `:root` и повторяющиеся правила таблиц) — известный
  техдолг.

## Нюансы

- **Ветка «не зарегистрирован»**. `ReportTables` умеет показывать тег для `inCatalog === false`, но
  `ReportsService.findResults` возвращает строки только для записей каталога, поэтому сейчас тег не
  отображается. Чтобы показать запуски без каталога, нужно менять контракт API.
- **`@ant-design/charts`** больше не импортируется: графики аналитики отчёта и периода перерисованы
  на собственные SVG-компоненты `components/charts`. Зависимость осталась в `package.json` и может быть удалена.
- **Создание сущностей без workspace**. `workspaceId` берётся из `localStorage`; если он не выбран,
  `createPeriod`/`createTest` отправят `null` и API ответит `400` (`workspaceId must be an integer`).
- **Автор отчёта** не передаётся с клиента: `Report.author` имеет дефолт `"You"` в БД.
- **Поиск** в отчёте — регистронезависимая подстрока по `name` и `path`, без дебаунса.
- **Обновление** после сохранения обратной связи вызывает полный `reload()` маршрута.
- **Формат длительностей.** Всё время в интерфейсе проходит через три функции и везде от полного
  часа показывает часы и минуты: `formatDuration` (`src/utils/format.js`) — `2.50s`, `12m 34.00s`,
  `1h 30m`; `formatSeconds` (`components/charts/chartUtils.js`) — подписи осей и тултипов графиков;
  `formatTestDuration` (`components/report-experimental/meta.jsx`) — Allure-вид (`248ms`, `2s 248ms`,
  `1h 30m`). Своё форматирование времени в компонентах не заводите.
- **StrictMode** включён, поэтому эффекты в dev-режиме выполняются дважды — запросы идемпотентны,
  но в Network это видно.

## Связанные документы

- API — [05-api.md](05-api.md)
- Контракт запусков и каталога — [07-ingestion-and-import.md](07-ingestion-and-import.md)
- Индекс файлов фронтенда — [09-code-index.md](09-code-index.md#frontend)
