# 10. Запуск на удалённом сервере

Инструкция для развёртывания проекта на одном Linux-сервере (VPS) с доступом по домену и HTTPS.
Проверена логика миграций и запуск API на чистой PostgreSQL; конфигурации Nginx/systemd
приведены как рабочий шаблон для Ubuntu 24.04 LTS.

## Схема размещения

```text
Интернет
   │  80/443
   ▼
┌──────────────────────────────────────────────┐
│ Ubuntu 24.04 (VPS)                           │
│                                              │
│  Nginx :443                                  │
│   ├── /            → /var/www/reporter (SPA) │
│   └── /api/        → 127.0.0.1:3001          │
│                                              │
│  reporter-api (systemd, Node.js) :3001       │
│        │                                     │
│  PostgreSQL 16 :5432 (только 127.0.0.1)      │
└──────────────────────────────────────────────┘
```

Компоненты:

| Компонент | Где живёт | Как запускается |
| --- | --- | --- |
| SPA (статика) | `/var/www/reporter` | Nginx |
| API | `/srv/reporter/api` | systemd, `node dist/main.js` |
| PostgreSQL | Docker-контейнер или управляемая БД | Docker / облако |

Требования к серверу: 2 vCPU, 2 ГБ RAM, 20 ГБ SSD, Ubuntu 22.04/24.04, домен с A-записью на IP.
Для сборки фронтенда нужно ~1 ГБ RAM; при 1 ГБ добавьте swap (см. шаг 2).

> **Важно:** в приложении нет аутентификации. Не публикуйте его в открытый интернет без
> дополнительной защиты (VPN, allowlist, basic auth) — см. раздел [Безопасность](#14-безопасность).

## Краткий порядок действий

1. Подготовить сервер: пользователь, обновления, firewall, swap.
2. Установить Node.js 22, Nginx, certbot, Docker (если БД в контейнере).
3. Склонировать репозиторий в `/srv/reporter` от пользователя `reporter`.
4. Поднять PostgreSQL, создать БД и пароль.
5. Заполнить `/srv/reporter/api/.env`.
6. Выполнить `npm --prefix api run db:migrate` (база останется пустой).
7. Собрать API и фронтенд (`VITE_API_URL=https://<домен>`).
8. Запустить API через systemd, раздать статику через Nginx, выпустить TLS.
9. Проверить API, UI и приём запусков.
10. Настроить бэкапы и порядок обновлений.

---

## 1. Подготовка сервера

Подключитесь по SSH и выполните от пользователя с `sudo`:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ufw ca-certificates gnupg unzip

# Часовой пояс сервера: приложение хранит моменты в UTC и считает календарные дни
# в APP_TIME_ZONE из .env, поэтому сервер удобнее держать в UTC.
sudo timedatectl set-timezone UTC

# Swap на 2 ГБ (страховка для сборки на сервере с 1–2 ГБ RAM).
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Отдельный пользователь приложения.
sudo adduser --disabled-password --gecos "" reporter
sudo mkdir -p /srv/reporter
sudo chown reporter:reporter /srv/reporter
```

Firewall (порт SSH может быть не 22 — проверьте `ss -tlnp`):

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Не открывайте наружу `3001` (API) и `5432` (PostgreSQL): они должны быть доступны только локально.
Docker публикует порты в обход UFW, поэтому в примере ниже PostgreSQL явно биндится на `127.0.0.1`.

Рекомендуется также отключить вход по паролю для SSH и включить `fail2ban`:

```bash
sudo apt install -y fail2ban
sudo systemctl enable --now fail2ban
```

## 2. Установка зависимостей

### Node.js 22 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v    # v22.x
npm -v
```

Проект собирался и проверялся на Node 24.21 — 24 LTS тоже подходит (`setup_24.x`). Главное —
Node.js 20+ и системная установка (не через nvm), чтобы systemd мог найти бинарник.

### Nginx и certbot

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo systemctl enable --now nginx
```

### Docker (вариант с PostgreSQL в контейнере)

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker reporter
```

После `usermod` перелогиньтесь под `reporter` (или выполняйте docker-команды через `sudo`).
Проверка: `docker run --rm hello-world`.

### Вариант без Docker: PostgreSQL из пакетов

```bash
sudo apt install -y postgresql-16 postgresql-client-16
sudo systemctl enable --now postgresql

sudo -u postgres psql <<'SQL'
CREATE ROLE reporter LOGIN PASSWORD 'ЗАМЕНИТЕ_НА_СИЛЬНЫЙ_ПАРОЛЬ';
CREATE DATABASE reporter OWNER reporter;
SQL
```

Убедитесь, что PostgreSQL слушает только localhost (`listen_addresses = 'localhost'` в
`/etc/postgresql/16/main/postgresql.conf`) и использует `scram-sha-256` в `pg_hba.conf`.
Перезапуск: `sudo systemctl restart postgresql`.

## 3. Код приложения

```bash
sudo -iu reporter
cd /srv/reporter
npm --prefix api run db:migrate
git clone <URL_РЕПОЗИТОРИЯ> .
# или, если каталог не пустой:
# git clone <URL_РЕПОЗИТОРИЯ> app && mv app/* app/.[!.]* . && rmdir app

npm ci
npm --prefix api ci
npm --prefix api run db:migrate
```

Оба `package-lock.json` (корневой и `api/package-lock.json`) есть в репозитории, поэтому `npm ci`
воспроизводим. Если lock-файл рассинхронизирован, используйте `npm install` и закоммитьте
обновлённый lock.

Каталоги, которые не должны попадать в git (`.env`, `node_modules`, `dist`), уже в `.gitignore`.

## 4. База данных

### Вариант A: PostgreSQL в Docker (рекомендуется для одного сервера)

Создайте каталог и файлы:

```bash
sudo mkdir -p /srv/reporter/deploy /etc/reporter /var/backups/reporter
sudo chown -R reporter:reporter /srv/reporter/deploy
sudo chown root:root /etc/reporter
sudo chmod 700 /etc/reporter
sudo chown root:root /var/backups/reporter
sudo chmod 700 /var/backups/reporter
```

`/srv/reporter/deploy/postgres-compose.yml`:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: reporter-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    ports:
      - "127.0.0.1:5432:5432"   # только локально, не наружу
    volumes:
      - reporter_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5

volumes:
  reporter_pgdata:
```

`/etc/reporter/postgres.env` (пароль сгенерируйте, например, `openssl rand -base64 24`):

```dotenv
POSTGRES_USER=reporter
POSTGRES_PASSWORD=ЗАМЕНИТЕ_НА_СИЛЬНЫЙ_ПАРОЛЬ
POSTGRES_DB=reporter
```

```bash
sudo chmod 600 /etc/reporter/postgres.env
sudo docker compose --env-file /etc/reporter/postgres.env \
  -f /srv/reporter/deploy/postgres-compose.yml up -d
sudo docker compose --env-file /etc/reporter/postgres.env \
  -f /srv/reporter/deploy/postgres-compose.yml ps
```

Проверка готовности:

```bash
sudo docker exec reporter-postgres pg_isready -U reporter -d reporter
```

> Не используйте корневой `docker-compose.yml` как есть: он предназначен для разработки, публикует
> `5432` на все интерфейсы и содержит dev-пароль `test_insights_dev`.

Пароль в `DATABASE_URL` должен быть URL-encoded, если содержит символы `@ : / ? # %`.
Надёжнее сгенерировать пароль из букв и цифр.

### Вариант B: управляемая БД (облако)

1. Создайте инстанс PostgreSQL 16, БД `reporter` и пользователя.
2. Разрешите подключения только с IP сервера (security group / firewall).
3. Используйте строку вида
   `postgresql://reporter:PASSWORD@db-host:5432/reporter?schema=public&sslmode=require`.
4. Бэкапы и обновления — на стороне провайдера; проверьте retention.

## 5. Конфигурация API

Создайте `/srv/reporter/api/.env` (файл не хранится в git):

```dotenv
DATABASE_URL="postgresql://reporter:ПАРОЛЬ@127.0.0.1:5432/reporter?schema=public"
API_PORT=3001
API_HOST=127.0.0.1
CORS_ORIGIN="https://reporter.example.com"
APP_TIME_ZONE="Europe/Moscow"
ENABLE_LEGACY_IMPORT=false
TRUST_PROXY=true
ATTACHMENTS_DIR=/srv/reporter/storage/attachments
REPORT_SCHEDULES_ENABLED=true
```

| Переменная | Значение в продакшене | Зачем |
| --- | --- | --- |
| `DATABASE_URL` | строка подключения | PostgreSQL (Drizzle/`pg`); при локальной БД — `127.0.0.1`, не `localhost` |
| `API_PORT` | `3001` | порт API |
| `API_HOST` | `127.0.0.1` | API доступен только через Nginx |
| `CORS_ORIGIN` | `https://<домен>` | точный origin фронтенда, без слэша на конце |
| `APP_TIME_ZONE` | `Europe/Moscow` | IANA-пояс календарных дней отчётов/аналитики/автосбора каталога; на сервере можно оставить `TZ=UTC` |
| `ENABLE_LEGACY_IMPORT` | `false` | legacy-импорт не нужен в проде |
| `TRUST_PROXY` | `true` | реальный IP клиента из `X-Forwarded-For` для throttle |
| `ATTACHMENTS_DIR` | `/srv/reporter/storage/attachments` | скриншоты и логи из `allure-results`; каталог бэкапится отдельно от БД |
| `ATTACHMENT_TTL_HOURS` | `48` | срок хранения файлов вложений; уборка — внутри API раз в час |
| `ATTACHMENT_GC_ENABLED` | `true` | `false` — если уборку делает внешний cron, а не сам API |
| `ALLURE_IMPORT_MAX_BYTES` | `536870912` | предел одного архива (512 МиБ); согласуйте с `client_max_body_size` |
| `REPORT_SCHEDULES_ENABLED` | `true` | ежеминутный тик расписаний отчётов; при нескольких экземплярах API его можно не выключать — точку «занимает» условный `UPDATE nextRunAt`, дубль не создаётся |

```bash
sudo -iu reporter
chmod 600 /srv/reporter/api/.env
mkdir -p /srv/reporter/storage/attachments
```

Почему `127.0.0.1`, а не `localhost`: `localhost` может разрешиться в IPv6 (`::1`), а PostgreSQL
в контейнере опубликован на IPv4 `127.0.0.1`. Явный адрес исключает ошибку `P1001`.

`TRUST_PROXY=true` включайте только при работе за прокси: иначе клиенты смогут подделывать
`X-Forwarded-For`. Без этого флага за Nginx все запросы выглядят как `127.0.0.1`, и общий лимит
10 запросов/сек применяется ко всем пользователям сразу.

## 6. Миграции

От пользователя `reporter`:

```bash
sudo -iu reporter
cd /srv/reporter
```

Ожидаемый результат: `Применено миграций: N` (на уже развёрнутой БД — `Новых миграций нет`). На чистой БД применяется
одна baseline-миграция `20261018000000_baseline`, создающая финальную схему (таблицы, индексы,
CHECK-ограничения, GiST).

Проверка таблиц и пустоты базы:

```bash
sudo docker exec -it reporter-postgres psql -U reporter -d reporter -c '\dt'
sudo docker exec -it reporter-postgres psql -U reporter -d reporter -c 'SELECT count(*) FROM "Workspace";'
# 0
```

**База после установки пустая:** seed-скрипта и демо-данных нет. Baseline сразу сбрасывает
последовательность `Workspace`, поэтому первый workspace, созданный в UI, получает `id = 1`;
служебный `default` на чистой установке не создаётся.

Дальше workspace появляется при создании в интерфейсе или автоматически при `POST /api/results`
(или `/api/results/batch`) с `projectName`. Запуск без `projectName` (и legacy-импорт) создаёт
`default` по требованию.

### Если миграции уже применялись старой версией

Ничего делать не нужно: `scripts/migrate.cjs` при первом запуске переносит применённые имена из
`_prisma_migrations` в `_migrations` (baseline), поэтому уже существующие таблицы повторно не
создаются. Старые записи в `_migrations` не мешают.

Baseline-файл рассчитан на **чистую** БД. Если схема существующей БД расходится с `schema.ts`
(например, таблицы меняли вручную), сверьтесь с миграциями и при необходимости восстановите БД из
бэкапа — автоматического сравнения схем здесь нет.

## 7. Сборка

```bash
sudo -iu reporter
cd /srv/reporter

# API
npm run api:build

# Фронтенд: URL и часовой пояс встраиваются в бандл на этапе сборки!
VITE_API_URL=https://reporter.example.com VITE_APP_TIME_ZONE=Europe/Moscow npm run build
```

Особенности:

- `VITE_API_URL` должен быть **полным origin без слэша на конце** (`https://reporter.example.com`).
  Если переменную не задать, фронтенд будет обращаться к `http://localhost:3001` и сломается у
  пользователей. Пустая строка тоже не подойдёт — сработает fallback на localhost.
- `VITE_APP_TIME_ZONE` должен совпадать с `APP_TIME_ZONE` API — иначе подписи «время в …» в интерфейсе
  разойдутся с фактическим окном отчёта. По умолчанию оба — `Europe/Moscow`.
- После изменения домена, `VITE_API_URL` или `VITE_APP_TIME_ZONE` фронтенд нужно пересобрать.
- Результат: `dist/` (хэшированные `assets/*`, `index.html`).

Публикация статики:

```bash
sudo mkdir -p /var/www/reporter
sudo rsync -a --delete /srv/reporter/dist/ /var/www/reporter/
sudo chown -R www-data:www-data /var/www/reporter
```

## 8. systemd: API как сервис

Создайте `/etc/systemd/system/reporter-api.service`:

```ini
[Unit]
Description=Reporter for autotests API
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
User=reporter
Group=reporter
WorkingDirectory=/srv/reporter/api
EnvironmentFile=/srv/reporter/api/.env
Environment=NODE_ENV=production
# Сервер в UTC; календарные дни отчётов берутся из APP_TIME_ZONE в .env.
Environment=TZ=UTC
ExecStart=/usr/bin/node dist/main.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/srv/reporter/api
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now reporter-api
sudo systemctl status reporter-api --no-pager
```

Логи:

```bash
sudo journalctl -u reporter-api -n 100 --no-pager
sudo journalctl -u reporter-api -f
```

Проверка, что API слушает только localhost:

```bash
ss -ltnp | grep 3001
# 127.0.0.1:3001 ...
curl -fsS http://127.0.0.1:3001/api/workspaces
```

Если сервис падает при старте с ошибкой подключения к БД, убедитесь, что PostgreSQL запущен,
а `DATABASE_URL` указывает на `127.0.0.1`. `Restart=always` будет повторять запуск каждые 3 секунды.

## 9. Nginx и HTTPS

### 9.1. HTTP-конфигурация

`/etc/nginx/sites-available/reporter`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name reporter.example.com;

    root /var/www/reporter;
    index index.html;

    # API: запуски до 10 МБ, архивы allure-results — до 512 МБ.
    client_max_body_size 512m;

    # API: префикс /api сохраняется (у NestJS global prefix).
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Импорт большого архива: разбор zip и запись вложений на диск.
        proxy_send_timeout 300s;
        proxy_read_timeout 300s;
    }

    # Хэшированные ассеты можно кэшировать надолго.
    location /assets/ {
        expires 30d;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # SPA: любой неизвестный путь отдаёт index.html.
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/reporter /etc/nginx/sites-enabled/reporter
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

Проверка до TLS: `curl -I http://reporter.example.com`.

### 9.2. TLS

```bash
sudo certbot --nginx -d reporter.example.com --redirect \
  --agree-tos -m admin@example.com --no-eff-email
sudo nginx -t && sudo systemctl reload nginx
systemctl list-timers | grep certbot   # автопродление
```

Certbot добавит `listen 443 ssl`, сертификаты и редирект с HTTP. Если сертификат не выпускается,
проверьте A-запись домена и доступность порта 80.

Итоговая проверка:

```bash
curl -I https://reporter.example.com
curl -fsS https://reporter.example.com/api/workspaces
```

### 9.3. Ограничение доступа (настоятельно рекомендуется)

В приложении нет логина. Варианты:

**VPN / allowlist** — вставить в `server`-блок до `location`:

```nginx
allow 203.0.113.0/24;   # ваш офис/VPN
deny all;
```

**Basic auth**:

```bash
sudo apt install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd qa
```

```nginx
auth_basic "Reporter";
auth_basic_user_file /etc/nginx/.htpasswd;
```

После правок: `sudo nginx -t && sudo systemctl reload nginx`.

## 10. Проверка после развёртывания

1. **API напрямую:**

   ```bash
   curl -fsS http://127.0.0.1:3001/api/workspaces
   # на чистой установке: []
   ```

2. **API через Nginx:**

   ```bash
   curl -fsS https://reporter.example.com/api/workspaces
   ```

3. **UI:** откройте `https://reporter.example.com` — должен загрузиться интерфейс, список workspace
   слева. Если пусто, создайте workspace.

4. **Приём запуска** (проверяет запись в БД и создание workspace):

   ```bash
   curl -fsS -X POST https://reporter.example.com/api/results \
     -H 'Content-Type: application/x-www-form-urlencoded' \
     --data-urlencode 'projectName=prod-smoke' \
     --data-urlencode 'path=com.example.DeploySmokeTest' \
     --data-urlencode 'status=passed' \
     --data-urlencode 'startDate=2026-10-17T10:00:00Z' \
     --data-urlencode 'endDate=2026-10-17T10:00:02Z' \
     --data-urlencode 'circuit=stage'
   # {"received":true,"id":...,"workspaceId":...,"projectName":"prod-smoke"}
   ```

5. **Логи:**

   ```bash
   sudo journalctl -u reporter-api -n 50 --no-pager
   sudo tail -n 50 /var/log/nginx/error.log
   ```

6. **Перезагрузка сервера** (проверка автозапуска): `sudo reboot`, затем повторите проверки.
   API должен подняться сам, PostgreSQL-контейнер — благодаря `restart: unless-stopped`.

7. **Мобильная версия и светлая тема** — быстрый smoke-тест UI.

## 11. Обновление версии

Перед обновлением сделайте бэкап БД (раздел 12). Затем:

```bash
sudo -iu reporter
cd /srv/reporter

git pull --ff-only

npm ci
npm --prefix api ci


npm run api:build
VITE_API_URL=https://reporter.example.com npm run build
```

```bash
# Сохранить предыдущую статику для быстрого отката.
sudo rm -rf /var/www/reporter.prev
sudo cp -a /var/www/reporter /var/www/reporter.prev
sudo rsync -a --delete /srv/reporter/dist/ /var/www/reporter/
sudo chown -R www-data:www-data /var/www/reporter

sudo systemctl restart reporter-api
sudo nginx -t && sudo systemctl reload nginx
```

Порядок и простои:

- API перезапускается за 1–2 секунды; brief 502 возможен, если запрос попал в момент рестарта.
- Миграции применяются до перезапуска API. Они должны быть обратно совместимы с предыдущей версией
  кода — иначе откат кода без отката БД сломается.
- Фронтенд и API раздаются с одного домена, поэтому обновление статики можно делать сразу после
  перезапуска API.
- Полноценного blue-green/zero-downtime в проекте нет.

## 12. Резервное копирование и восстановление

### Бэкап (Docker)

```bash
sudo docker exec reporter-postgres \
  pg_dump -U reporter -d reporter -Fc \
  > /var/backups/reporter/reporter-$(date +%F-%H%M).dump
```

Cron `/etc/cron.d/reporter-backup` (обратите внимание на экранирование `%`):

```cron
15 2 * * * root docker exec reporter-postgres pg_dump -U reporter -d reporter -Fc > /var/backups/reporter/reporter-$(date +\%F).dump
30 2 * * * root find /var/backups/reporter -name '*.dump' -mtime +14 -delete
```

Вложения из `allure-results` лежат не в БД, а в `ATTACHMENTS_DIR` — их нужно бэкапить отдельно,
иначе после восстановления БД карточки запусков останутся со ссылками на отсутствующие файлы:

```cron
45 2 * * * root tar -czf /var/backups/reporter/attachments-$(date +\%F).tar.gz -C /srv/reporter/storage attachments
```

```bash
sudo chmod 644 /etc/cron.d/reporter-backup
```

Для управляемой БД используйте `pg_dump "postgresql://..." -Fc` (нужен `postgresql-client-16`).

### Очистка вложений (жёсткий TTL)

Файлы вложений API не удаляет по ссылкам: удаление workspace уносит строки каскадом, а байты на
диске остаются; упавший импорт тоже может оставить файлы. На сервере с ограниченным диском нужен
жёсткий срок хранения: **файл удаляется по возрасту, независимо от того, ссылается ли на него
БД** (по умолчанию 48 ч).

Уборка встроена в API: `AttachmentStorageService` проходит каталог при старте и далее раз в час
(`@nestjs/schedule`, `0 * * * *`), поэтому отдельный cron не нужен. Настраивается двумя
переменными:

| Переменная | По умолчанию | Зачем |
| --- | --- | --- |
| `ATTACHMENT_TTL_HOURS` | `48` | возраст файла, после которого он удаляется; значение ≤ 0 игнорируется, чтобы случайный ноль не стёр каталог |
| `ATTACHMENT_GC_ENABLED` | `true` | `false` выключает встроенную уборку — когда её делает внешний cron |

Скрипт остаётся для ops-задач: отчёт без удаления, разовая уборка с другим TTL, ручной прогон при
`ATTACHMENT_GC_ENABLED=false`.

```bash
cd /srv/reporter/api
npm run attachments:gc:dry-run   # только отчёт: что было бы удалено и сколько места освободится
npm run attachments:gc           # удалить всё старше 48 ч
npm run attachments:gc -- --ttl-hours=6
```

Скрипт берёт `ATTACHMENTS_DIR` и `ATTACHMENT_TTL_HOURS` из окружения и из `api/.env` — те же
значения, что видит API, а не жёстко зашитый путь.

Внешний cron нужен только при `ATTACHMENT_GC_ENABLED=false`; запускайте **раз в час** (при суточном
запуске файлы живут до 48 ч + 24 ч):

```cron
0 * * * * reporter cd /srv/reporter/api && /usr/bin/npm run attachments:gc >> /var/log/reporter/gc.log 2>&1
```

Что важно понимать:

- запуски старше срока хранения **остаются в БД** вместе со статусами и шагами, но без картинок;
  в деталях запуска вместо скриншота показывается «файл удалён по сроку хранения»;
- имя файла — `sha256` содержимого, поэтому один файл принадлежит всем запускам с тем же
  скриншотом: удаление убирает картинку сразу у всех;
- повторный импорт того же содержимого перезаписывает файл и обновляет его mtime — срок хранения
  отсчитывается от последней записи;
- файлы, чьё имя не в формате `<sha256><ext>`, не удаляются никогда;
- `--dry-run` безопасен и показывает объём к освобождению;
- размер хранилища выходит на плато: примерно «сутки импорта × 2» (при 2000 запусков в день и
  20% со скриншотом по 150 КБ это 60–200 МБ постоянного объёма вместо неограниченного роста).

Проверить, что свежие запуски не потеряли файлы, можно через `npm run db:verify`: он предупреждает,
если на диске нет вложений, на которые ссылаются запуски **за последние 48 ч** (настраивается
`ATTACHMENT_TTL_HOURS`).

### Автоматические отчёты (расписания периодов)

Расписание периода обрабатывает сам API: `ReportScheduleRunner` раз в минуту (`@nestjs/schedule`,
`* * * * *`) вызывает `generateDue()`, поэтому отдельный cron не нужен, но служба API должна
работать постоянно. Пропущенные за время простоя точки отрабатывают по очереди (до 25 за тик):
отчёты появятся с задержкой, но не потеряются. Точку «занимает» один экземпляр условным
`UPDATE "nextRunAt"`, поэтому несколько API-процессов не создают дубли.

- `REPORT_SCHEDULES_ENABLED=false` останавливает тик, не удаляя расписания (например, на время
  миграции или когда отчёты готовит внешний планировщик).
- Расписание выключается само, если его ближайший запуск выходит за окно периода: сохранённое вне
  окна расписание сразу создаётся выключенным, а после сокращения дат периода — выключается на
  ближайшем тике. Если период продлили, расписание нужно включить снова в интерфейсе.
- Время запуска (`timeOfDay`) — `APP_TIME_ZONE`; переход на летнее/зимнее время учитывается
  (`rangeStart`/`dateInZone`).

### Сжатие таблиц результатов (VACUUM FULL)

Карточка «Хранилище» в «Настройках» освобождает **логическое** место, но файлы PostgreSQL не
уменьшает: `DELETE`/`UPDATE` оставляют мёртвые версии строк, а обычный `VACUUM` лишь помечает их
страницы свободными. Новые импорты переиспользуют это место, однако диск не возвращается.
Сжать можно двумя способами.

**В интерфейсе.** Кнопка «Сжать» в строке «База целиком на диске» или переключатель «Сжать таблицы
после очистки» запускают `POST /storage/compact`: API выполняет `VACUUM FULL` в фоне, карточка
опрашивает `GET /storage/compact` и показывает статус/освобождённый объём. Страницу можно закрыть.
Пока идёт перезапись, запросы к таблицам ждут — приём результатов и интерфейс могут не отвечать.
Перезапуск API прерывает сжатие (PostgreSQL откатывает его).

**Скриптом** — когда API можно остановить или фоновую задачу внутри API держать не хочется:

```bash
cd /srv/reporter
npm run storage:compact          # отчёт: размеры таблиц, мёртвые строки, план (ничего не меняет)
npm run storage:compact:apply    # VACUUM (FULL, ANALYZE) "TestResultDetail" и "TestResult"
```

Скрипт берёт `DATABASE_URL` из `api/.env` и печатает размеры до и после. Переписываются две
таблицы результатов (heap, TOAST и индексы); каталог, периоды, отчёты и маленькая `AllureLaunch`
не затрагиваются.

Что важно знать:

- **ACCESS EXCLUSIVE.** На всё время перезаписи запросы к этим таблицам ждут, импорты могут
  упасть по таймауту блокировки. Запускайте в окно обслуживания; скриптом — при остановленном API.
- **Свободное место ≈ размер таблиц.** Новые файлы пишутся до удаления старых: для 5 ГБ таблиц
  нужно ~5 ГБ запаса на диске.
- На больших таблицах операция занимает минуты; `VACUUM FULL` — один оператор, промежуточного
  прогресса нет.
- Состояние UI-задачи хранится в памяти процесса API и сбрасывается при рестарте; второй экземпляр
  API о ней не знает. Не запускайте сжатие одновременно из интерфейса и скриптом.
- Нужны права владельца таблиц — обычно это пользователь из `DATABASE_URL`.

Если простой недопустим, используйте `pg_repack`: расширение ставится на сервер PostgreSQL и
перепаковывает таблицы онлайн (ценой дополнительного места и нагрузки на диск). `TRUNCATE` —
только для полной очистки обеих таблиц **всех** пространств: он мгновенно возвращает файлы, но
удаляет и причины падений, которые очистка детализации сохраняет.

### Восстановление

```bash
sudo systemctl stop reporter-api
sudo docker exec -i reporter-postgres \
  pg_restore -U reporter -d reporter --clean --if-exists \
  < /var/backups/reporter/reporter-2026-10-17.dump
sudo systemctl start reporter-api
```

Обязательно проверяйте восстановление на отдельной БД хотя бы раз в квартал. Храните копии вне
сервера (S3/другой хост) и шифруйте, если в данных есть чувствительная информация.

## 13. Откат

**Код:**

```bash
cd /srv/reporter
git log --oneline -10
git switch --detach <предыдущий_коммит>
npm ci && npm --prefix api ci
npm run api:build
VITE_API_URL=https://reporter.example.com npm run build
sudo rsync -a --delete /srv/reporter/dist/ /var/www/reporter/
sudo systemctl restart reporter-api
```

После проверки вернитесь на ветку: `git switch master` (или `main`). Не делайте `git pull` в
состоянии detached HEAD.

Если фронтенд уже обновлён, можно вернуть предыдущую статику:

```bash
sudo rm -rf /var/www/reporter
sudo mv /var/www/reporter.prev /var/www/reporter
```

**БД:** миграции применяются только вперёд. Если новая версия схемы несовместима со старым кодом,
восстановите дамп (раздел 12) — это откатит и данные, появившиеся после бэкапа.

## 14. Безопасность

- **Нет аутентификации.** Ограничьте доступ на уровне Nginx (VPN, allowlist, basic auth) или
  размещайте сервис во внутренней сети.
- **Не открывайте наружу 3001 и 5432.** `API_HOST=127.0.0.1` и привязка PostgreSQL к `127.0.0.1`
  обязательны; UFW — вторая линия защиты.
- **TLS** — только HTTPS; HSTS можно добавить после проверки:
  `add_header Strict-Transport-Security "max-age=31536000" always;`.
- **Секреты** — `.env` и `postgres.env` с правами `600`, не в git; при утечке смените пароль БД.
- **`ENABLE_LEGACY_IMPORT=false`** — импорт legacy-данных в проде не нужен.
- **`TRUST_PROXY=true`** — только если API недоступен напрямую. Иначе `X-Forwarded-For` можно
  подделать и обойти throttle.
- **Пароль БД** — длинный случайный, уникальный; не используйте dev-креденшелы из
  `docker-compose.yml`.
- **Обновления** — регулярно `apt upgrade`, `npm audit` для зависимостей, следите за версиями
  Node.js/PostgreSQL.
- **Лимиты** — глобально 10 запросов/сек на IP; для массовой отправки результатов используйте
  `/api/results` (50/сек, 5000/мин) или `/api/results/batch` — пачка одним запросом, лимит тот же.
- **Логи** — не логируйте тела запросов с персональными данными; Nginx access log уже содержит IP.
- **Резервные копии** — шифруйте и храните вне сервера.
- **Дополнительно** — `fail2ban`, запрет паролей SSH, отдельный пользователь БД для приложения
  (DDL-миграции можно выполнять отдельной ролью).

## 15. Troubleshooting

| Симптом | Причина и решение |
| --- | --- |
| `502 Bad Gateway` | API не слушает `127.0.0.1:3001`. Проверьте `systemctl status reporter-api`, `ss -ltnp \| grep 3001`, `API_HOST`, `API_PORT`. |
| API не стартует: `ECONNREFUSED …:5432` | Неверный `DATABASE_URL`, БД не запущена, порт закрыт. Проверьте `docker compose ps`, `pg_isready`, используйте `127.0.0.1` вместо `localhost`. |
| `password authentication failed` | Неверный пароль или спецсимволы не URL-encoded в `DATABASE_URL`. |
| `404` при обновлении страницы `/period/1` | Нет SPA-fallback: `try_files $uri $uri/ /index.html;` в `location /`. |
| Пустая страница / запросы на `localhost:3001` | Фронтенд собран без `VITE_API_URL`. Пересоберите: `VITE_API_URL=https://<домен> npm run build`. |
| CORS-ошибка в консоли | `CORS_ORIGIN` не совпадает с origin (схема, домен, порт). Для same-origin через Nginx CORS не нужен, но значение должно быть корректным. |
| `429 Too Many Requests` у всех пользователей | Включён ли `TRUST_PROXY=true`? Проверьте заголовок `X-Forwarded-For` в Nginx. |
| Миграция упала | `db:migrate` откатывает файл транзакцией и печатает `Migration <name> failed`. Исправьте SQL/данные и повторите `npm --prefix api run db:migrate`. |
| `_migrations` содержит лишние имена | На БД прежнего инструмента перенесены записи `_prisma_migrations`; удалите неактуальные строки, если они мешают. |
| `pg` падает на подключении | Проверьте `DATABASE_URL`, доступность 5432 и версию PostgreSQL; бинарных движков у Drizzle нет. |
| `EADDRINUSE` | Порт 3001 занят: `ss -ltnp \| grep 3001`, остановите старый процесс или измените `API_PORT`. |
| Nginx `403 Forbidden` | Права на `/var/www/reporter` (владелец `www-data`, каталоги 755) или SELinux/AppArmor. |
| Сборка падает по памяти | Добавьте swap, соберите фронтенд локально и загрузите `dist/`, либо увеличьте RAM. |
| `npm ci` падает | Lock-файл рассинхронизирован; используйте `npm install` и закоммитьте `package-lock.json`. |
| Время в отчёте не совпадает | Окно отчёта считается по UTC; сервер держите в UTC, а браузер показывает локальное время. |
| TLS не выпускается | DNS не указывает на сервер, порт 80 закрыт, домен не подтверждён. Проверьте `dig +short <домен>`, `ufw status`. |
| После reboot API не поднялся | `systemctl is-enabled reporter-api`, `sudo journalctl -u reporter-api -b`, проверьте, что контейнер БД стартует (`restart: unless-stopped`). |

## 16. Чек-лист первого запуска

- [ ] Домен указывает на IP сервера, порты 80/443 открыты.
- [ ] Node.js 20+ установлен системно, `node -v` работает.
- [ ] PostgreSQL 16 запущен, БД и пользователь созданы, порт доступен только локально.
- [ ] `api/.env` заполнен, права `600`, `TRUST_PROXY=true`, `API_HOST=127.0.0.1`.
- [ ] `npm --prefix api run db:migrate` прошёл, таблицы созданы.
- [ ] `npm --prefix api run db:verify` подтвердил инварианты схемы (GiST-индекс, уникальность `(workspaceId, externalId)`, составной индекс `(workspaceId, circuit, startDate)`, перенос холодных колонок в `TestResultDetail`).
- [ ] База пустая (0 workspace), демо-данных нет; первый workspace создаётся в UI.
- [ ] API собран (`npm run api:build`), systemd-сервис активен.
- [ ] `curl http://127.0.0.1:3001/api/workspaces` отвечает `[]` на чистой установке.
- [ ] Фронтенд собран с `VITE_API_URL=https://<домен>` и `VITE_APP_TIME_ZONE` (совпадает с API), статика в `/var/www/reporter`.
- [ ] Nginx проксирует `/api/`, SPA-fallback работает, `nginx -t` успешен.
- [ ] TLS выпущен, HTTP редиректит на HTTPS.
- [ ] Доступ ограничен (VPN/allowlist/basic auth), 3001 и 5432 закрыты снаружи.
- [ ] Приём запуска через `POST /api/results` работает, workspace создаётся.
- [ ] Настроен ежедневный бэкап и проверено восстановление.
- [ ] После `reboot` сервис и UI поднимаются автоматически.

## Связанные документы

- [08-development.md](08-development.md) — локальная разработка и проверки
- [04-backend.md](04-backend.md) — конфигурация, throttle, ошибки
- [05-api.md](05-api.md) — эндпоинты и примеры
- [06-data-model.md](06-data-model.md) — миграции и ограничения
- [07-ingestion-and-import.md](07-ingestion-and-import.md) — контракт запусков
