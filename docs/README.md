# Документация проекта «Reporter for autotests»

Репозиторий: `reporter-for-autotests` — веб-приложение для просмотра результатов автоматических
тестов: периоды тестирования → отчёты → каталог тестов → запуски → аналитика.

Документация описывает **текущее состояние рабочего дерева** (ветка `master`, рабочая копия
с незакоммиченной функциональностью workspace), а не отдельный релиз.

## Карта документации

| Документ | О чём |
| --- | --- |
| [01-overview.md](01-overview.md) | Назначение, предметная область, глоссарий, сценарии |
| [02-architecture.md](02-architecture.md) | Архитектура, слои, потоки данных, ключевые решения |
| [03-frontend.md](03-frontend.md) | React-приложение: маршруты, страницы, компоненты, темы |
| [04-backend.md](04-backend.md) | NestJS API: модули, конфигурация, валидация, ошибки |
| [05-api.md](05-api.md) | Справочник HTTP-эндпоинтов с примерами |
| [06-data-model.md](06-data-model.md) | Модель данных, ограничения, индексы, миграции |
| [07-ingestion-and-import.md](07-ingestion-and-import.md) | Приём запусков, автосбор каталога, ручное создание теста каталога и legacy-данных |
| [08-development.md](08-development.md) | Запуск, скрипты, проверки, troubleshooting |
| [09-code-index.md](09-code-index.md) | Индекс кода: файлы, символы, эндпоинты, точки входа |
| [10-deployment.md](10-deployment.md) | Развёртывание на удалённом сервере: Nginx, systemd, TLS, бэкапы |
| [11-analytics.md](11-analytics.md) | Аналитика: что уже есть, каталог метрик по периоду и отчёту, ориентир на Allure, API и дорожная карта |
| [12-client-integration.md](12-client-integration.md) | Подключение тестового проекта: JUnit 4/5 и TestNG, ручной клиент и плагин ReporterSdk, оба канала отправки (форма + архив allure-results) |
| [14-design-system.md](14-design-system.md) | Дизайн-система: токены цвета, поверхности, текст, действия, радиусы, тени, состояния |

## Технологический стек

- **Frontend:** React 19, Vite 6, Ant Design 5, `dayjs`, собственные SVG/CSS-графики.
- **Backend:** NestJS 10, TypeScript, Drizzle ORM 0.45 (`pg`), `class-validator`, `@nestjs/throttler`.
- **БД:** PostgreSQL 16 (Docker Compose), SQL-миграции в `api/db/migrations/`.
- **Пакетный менеджер:** `npm` (скрипты в `package.json`, единственный lock-файл — `package-lock.json`).

## Структура репозитория

```text
.
├── src/                    # React-приложение (Vite)
│   ├── App.jsx             # провайдеры, тема, ручной роутинг
│   ├── pages/              # экраны: периоды, отчёты, отчёт, аналитика
│   ├── components/         # UI-компоненты и модальные окна
│   ├── services/           # dataService.js — единственная точка обращения к API
│   ├── theme/              # tokens.js — токены Ant Design (зеркало CSS-переменных)
│   ├── utils/              # форматирование и утилиты представления
│   └── styles.css          # CSS-переменные тем и стили Ant Design
├── api/                    # NestJS API
│   ├── src/
│   │   ├── common/         # DatabaseModule (Drizzle + pg), ParseBigIntPipe
│   │   ├── config/         # app.config.ts (env)
│   │   └── modules/        # periods, reports, results, tests, workspaces, import
│   ├── db/                 # migrations/*.sql
│   └── .env.example
├── scripts/
│   └── send-test-runs.ps1  # генератор реалистичных запусков в API
├── public/                 # логотипы
├── docker-compose.yml      # PostgreSQL 16 для локальной разработки
├── vite.config.js
└── index.html
```

## Быстрый старт

Полная инструкция — в [08-development.md](08-development.md). Кратко:

```powershell
npm install
npm run api:install
Copy-Item api/.env.example api/.env
npm run db:up
npm --prefix api run db:migrate
npm --prefix api run db:verify
npm run api:dev     # http://localhost:3001/api
npm run dev         # http://localhost:5173
```

База после установки пустая: seed-скрипта нет. Создайте workspace в интерфейсе или отправьте запуск
с `projectName` — workspace появится автоматически. Для продакшена (VPS, Nginx, systemd, TLS,
бэкапы) — отдельная инструкция: [10-deployment.md](10-deployment.md).

## Соглашения документации

- Термины кода (`Workspace`, `Period`, `Report`, `AutomatedTest`, `TestResult`) не переводятся.
- Пути к файлам указаны относительно корня репозитория.
- Примеры HTTP-запросов даны для `http://localhost:3001/api`.
- Статусы тестов: `passed`, `failed`, `broken`, `skipped`; в аналитике периода дополнительно
  вычисляется `no_run` (тест каталога окружения не запускался в окне конкретного отчёта).
  В строки отчёта тесты без запуска не попадают.
- Даты в API — `YYYY-MM-DD`; в окнах периодов и отчётов можно указать время
  (`YYYY-MM-DDTHH:mm`, хранится отдельным `TIME`-полем). Календарные дни считаются в
  `APP_TIME_ZONE` (по умолчанию `Europe/Moscow`). Даты-время — ISO 8601 UTC.
