# 12. Подключение тестового проекта: JUnit 4, JUnit 5, TestNG

Инструкция для владельцев Java-проектов с автотестами: как настроить отправку результатов в
**Reporter for autotests**, чтобы запуски появлялись в отчёте сразу, а шаги, скриншоты и стектрейсы —
после прогона. Серверная сторона описана в [05-api.md](05-api.md) и
[07-ingestion-and-import.md](07-ingestion-and-import.md); здесь — только клиент.

Есть два способа подключения:

- **вручную** — скопировать общий `ReporterClient` (HTTP + zip) и тонкий адаптер под свой
  фреймворк; этому посвящены разделы 2–10;
- **через плагин ReporterSdk** — добавить готовую Maven-зависимость адаптера; см. раздел 11.

Способы взаимоисключающие: не используйте ручной клиент и плагин одновременно.

## 1. Два канала отправки

| Канал | Эндпоинт | Когда вызывается | Что даёт |
| --- | --- | --- | --- |
| **Форма** | `POST /api/results` (один тест), `POST /api/results/batch` (пачка) | сразу после теста или пачкой при `reporter.batch` > 1 | строка запуска в отчёте: путь, статус, владелец, время, теги, сообщение |
| **Архив** | `POST /api/allure/import` | один раз за JVM — на выходе, после плана / класса / suite и ретраев | шаги, вложения (скриншоты), параметры, ссылки, `statusDetails` (стектрейс) |

Каналы независимы:

- только форма — быстрые статусы, но без детализации;
- только архив — полная карточка, но строки появляются после конца прогона;
- оба — статус приходит мгновенно формой, детализация доливается архивом.

**Архив можно отключить.** `-Dreporter.allure=false` — клиент не планирует и не отправляет
`POST /api/allure/import`; работает только канал «форма». В отчёте будут путь, статус, владелец,
время, теги и сообщение об ошибке, но без шагов, вложений и параметров.

**Пакетная отправка.** По умолчанию форма уходит на каждый тест. Если задать
`-Dreporter.batch=25`, `ReporterClient` копит запуски и отправляет их одним JSON-запросом на
`POST /api/results/batch`, когда набралось 25; остаток уходит в конце плана/класса/suite и в
shutdown hook — до импорта архива. Статусы в отчёте появляются с задержкой до отправки пачки;
моментальный статус каждого теста требует `reporter.batch=1`.

**Как они склеиваются.** Импорт архива не создаёт вторую строку, если запуск уже отправлен формой:
совпадение `path` + `circuit` + `startDate` ±10 с (это одно и то же выполнение теста) — импорт
дополняет существующую строку (`enriched`), а статус, время и окружение остаются от формы. Поэтому
основной канал — форма, архив — «обогащение». Повторная загрузка того же архива идемпотентна по
`externalId`.

**Каталог.** Отчёт строится по каталогу тестов (`AutomatedTest`): запуск невидимого пути в отчёт не
попадёт, даже если он есть в БД. В каталог и отчёт попадают только запускавшиеся тесты: без запуска
в окне периода тест не появится в каталоге, без запуска в окне отчёта — в отчёте. Импорт архива
регистрирует пути автоматически (`source = 'allure'`). Если используете только форму, каталог периода
соберётся сам при открытии «Каталога тестов»: запуск должен попадать в окно дат периода и идти с тем
же `Circuit`. Ручной вариант — `POST /api/tests`.

## 2. Общие требования

| Компонент | Что нужно |
| --- | --- |
| Java | 11+ (код использует `Files`, `Instant`, `isBlank`) |
| HTTP-клиент | REST Assured 5.4+ (scope `test`); в коде — `given()` и `SSLConfig.sslConfig().relaxedHTTPSValidation()`, чтобы самоподписанные сертификаты HTTPS стендов не ломали отправку |
| Allure | адаптер своего фреймворка: `allure-junit5` / `allure-junit4` / `allure-testng` |
| JUnit 5 | `junit-jupiter` + `junit-platform-launcher` (для `TestExecutionListener`, scope `test`) |

**HTTPS стендов.** `ReporterClient` настраивает REST Assured с `relaxedHTTPSValidation()` — цепочка
сертификата и hostname не проверяются, поэтому самоподписанный сертификат тестового стенда не
ломает отправку. Это допустимо только для тестовых контуров: для API с валидным сертификатом
конфиг можно убрать, оставив обычную проверку HTTPS.

Java-пакеты в примерах: только один общий (`com.example.reporting`), плюс `junit4`, `junit5`, `testng`
под пакетом `com.example.reporting.*`. Скопируйте классы в `src/test/java`, имена пакетов можно
поменять.

### 2.1. Настройки (system properties)

| Property | По умолчанию | Смысл |
| --- | --- | --- |
| `reporter.api` | `http://localhost:3001` | адрес API (без `/api` на конце) |
| `reporter.project` | `cwi` | `projectName` / workspace; то же значение, что в существующем `ResultWriter` |
| `reporter.environment` | `DSO` | окружение: уходит в `circuit` формы и в `environment` импорта; сравнивается с `Period.environment` без учёта регистра |
| `reporter.launch` | случайный UUID на JVM | `launchId` прогона: передавайте номер CI-сборки, чтобы один прогон группировался в один `launchId` |
| `reporter.batch` | `1` | размер пачки для формы: `1` — запрос на каждый тест, `N > 1` — один `POST /api/results/batch` на N запусков (хвост уходит на выходе JVM) |
| `reporter.allure` | `true` | отправлять ли ZIP `allure-results` в `POST /api/allure/import`; `false` — только статусы формы, без шагов и вложений |
| `reporter.origin` | `ci` при `CI`, иначе `local` | источник прогона в «Истории запусков» (`ci`/`local`); в CI задайте `ci` явно |
| `reporter.timezone` | `Europe/Moscow` | только для форматирования дат в форме (с offset, см. ниже) |

Это значения по умолчанию ручного клиента: они вписаны в `ReporterClient`, поэтому «зелёная
стрелка» работает без настройки. В плагине ReporterSdk `reporter.project` и
`reporter.environment` обязательны, а дополнительные свойства (`reporter.enabled`,
`reporter.insecureTls`, `reporter.tags`, таймауты) описаны в разделе 11.5.

Для другого сервера/окружения задайте свойства:

- IntelliJ IDEA: Run / Debug Configuration → **VM options** → `-Dreporter.api=http://10.0.0.5:3001 -Dreporter.environment=stage`;
- Maven: `-DargLine="-Dreporter.api=... -Dreporter.environment=stage"` либо `<systemPropertyVariables>`;
- Gradle: `test { systemProperty 'reporter.api', '...' }`.

### 2.2. Даты: обязательно с offset

`startDate`/`endDate` формы должны содержать offset (`2026-11-01T16:02:49+03:00`). Сервер
трактует строку без offset как **UTC** (а не как локальное время сервера), но с offset надёжнее:
он сохраняет абсолютный момент независимо от машины API. Если клиент отправит «наивное» локальное
время без offset, запуск сдвинется на величину смещения — импорт архива может не найти строку
в окне ±10 с и создать дубль вместо `enriched`. В коде ниже формат
`yyyy-MM-dd'T'HH:mm:ssXXX` — с offset, `Instant` хранится как абсолютная точка времени.
Календарные дни отчётов считаются в `APP_TIME_ZONE` (по умолчанию `Europe/Moscow`); границы окна
отчёта можно сузить временем `Report.startTime`/`endTime`, которое тоже читается как настенное
время этого пояса.

### 2.3. Где лежит `allure-results`

`ReporterClient` ищет папку так: system property `allure.results.directory` → `target/allure-results`
(Maven) → `build/allure-results` (Gradle). Плагин ReporterSdk дополнительно проверяет
`allure-results` в корне проекта — стандартный каталог Allure. Это же значение использует
Allure-адаптер. Если у вас другой каталог, задайте `-Dallure.results.directory=...` для
**всех** (Allure и клиент).

## 3. Общий клиент `ReporterClient`

Один класс на все фреймворки: форма на тест или пачкой (`reporter.batch`), zip и импорт на прогон,
повторная отправка уже ушедших файлов отсекается (`UPLOADED`), отправка сериализована (`PENDING`
для формы, `LOCK` для архива) — безопасно при параллельных тестах и нескольких suite в одном JVM.
При `reporter.batch > 1` запуски копятся в `PENDING`, хвост отправляет `flushRuns()` — его вызывают
адаптеры в конце плана/класса и shutdown hook. Архив планируется один раз за JVM
(`scheduleAllureArchive`) и уходит в тот же shutdown hook — после ретраев Surefire и записи всех
файлов Allure, поэтому один прогон даёт один `POST /api/allure/import`; пачка формы отправляется
перед архивом. При `reporter.allure=false` архив не планируется — остаётся только форма.

```java
package com.example.reporting;

import io.restassured.RestAssured;
import io.restassured.config.RestAssuredConfig;
import io.restassured.config.SSLConfig;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Клиент Reporter API: POST /api/results (один тест), POST /api/results/batch
 * (пачка при reporter.batch > 1) и POST /api/allure/import (один zip архива
 * allure-results на прогон).
 */
public final class ReporterClient {

    private static final String API_URL = trimSlash(System.getProperty("reporter.api", "http://localhost:3001"));
    private static final String PROJECT_NAME = System.getProperty("reporter.project", "cwi");
    private static final String ENVIRONMENT = System.getProperty("reporter.environment", "DSO");
    /** ci или local: источник прогона на странице «История запусков». */
    private static final String ORIGIN = resolveOrigin();
    private static final String LAUNCH_ID =
            limit(System.getProperty("reporter.launch", UUID.randomUUID().toString()), 128);
    private static final ZoneId ZONE = ZoneId.of(System.getProperty("reporter.timezone", "Europe/Moscow"));

    /** ISO 8601 с offset — сервер хранит TIMESTAMPTZ, импорт матчится по точному времени. */
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssXXX");

    private static final Pattern REJECTED = Pattern.compile("\"rejected\"\\s*:\\s*(\\d+)");

    /**
     * Стенды часто отдают самоподписанный сертификат. relaxedHTTPSValidation
     * отключает проверку цепочки и hostname для HTTPS; для продакшена конфиг
     * нужно убрать.
     */
    private static final RestAssuredConfig CONFIG = RestAssuredConfig.newConfig()
            .sslConfig(SSLConfig.sslConfig().relaxedHTTPSValidation());

    /** -Dreporter.allure=false — не отправлять архив allure-results, только статусы формы. */
    private static final boolean ALLURE_ENABLED =
            Boolean.parseBoolean(System.getProperty("reporter.allure", "true"));

    /**
     * -Dreporter.batch=N: накопить N запусков и отправить их одним
     * POST /api/results/batch. 1 (по умолчанию) — запрос на каждый тест.
     */
    private static final int BATCH_SIZE = batchSize();

    private static final Set<String> UPLOADED = ConcurrentHashMap.newKeySet();
    private static final AtomicBoolean UPLOAD_SCHEDULED = new AtomicBoolean();
    private static final AtomicBoolean SHUTDOWN_HOOK = new AtomicBoolean();
    private static final Object LOCK = new Object();
    /** Запуски, ожидающие пакетной отправки; доступ — под PENDING. */
    private static final List<RunData> PENDING = new ArrayList<>();
    /** Старт прогона для архива; читается shutdown hook после UPLOAD_SCHEDULED. */
    private static volatile long archiveSinceMillis;

    static {
        if (!ALLURE_ENABLED) {
            System.out.println("[reporter] allure-архив отключён (reporter.allure=false)");
        }
    }

    private ReporterClient() {
    }

    /** Один завершённый запуск → одна строка в отчёте (или в пачке при reporter.batch > 1). */
    public static boolean postRun(RunData run) {
        if (BATCH_SIZE <= 1) {
            return postSingle(run);
        }
        ensureShutdownHook();
        synchronized (PENDING) {
            PENDING.add(run);
            if (PENDING.size() < BATCH_SIZE) {
                return true;
            }
            return postBatch(drainPending());
        }
    }

    /**
     * Отправляет накопленные запуски. Вызывается в конце плана/suite и из
     * shutdown hook — до импорта архива, чтобы тот дополнил уже отправленные
     * строки, а не создал дубли.
     */
    public static boolean flushRuns() {
        synchronized (PENDING) {
            if (PENDING.isEmpty()) {
                return true;
            }
            return postBatch(drainPending());
        }
    }

    private static RequestSpecification request() {
        return RestAssured.given().config(CONFIG);
    }

    private static boolean isSuccessful(Response response) {
        int status = response.statusCode();
        return status >= 200 && status < 300;
    }

    /** Тело формы; повторяющийся ключ «tag» сохраняется. */
    private static String form(RunData run) {
        StringBuilder form = new StringBuilder()
                .append("projectName=").append(encode(PROJECT_NAME))
                .append("&path=").append(encode(run.path))
                .append("&suiteName=").append(encode(orEmpty(run.suiteName)))
                .append("&caseName=").append(encode(orEmpty(run.caseName)))
                .append("&status=").append(encode(run.status))
                .append("&owner=").append(encode(orEmpty(run.owner)))
                .append("&circuit=").append(encode(ENVIRONMENT))
                .append("&message=").append(encode(orEmpty(run.message)))
                .append("&startDate=").append(encode(format(run.start)))
                .append("&endDate=").append(encode(format(run.end != null ? run.end : run.start)));

        for (String tag : run.tags) {
            form.append("&tag=").append(encode(tag));
        }
        return form.toString();
    }

    /** Форма контракта «один тест» (reporter.batch=1). */
    private static boolean postSingle(RunData run) {
        try {
            Response response = request()
                    .contentType("application/x-www-form-urlencoded")
                    .body(form(run))
                    .post(API_URL + "/api/results");

            boolean ok = isSuccessful(response);
            if (!ok) {
                System.err.println("[reporter] POST /api/results failed: HTTP "
                        + response.statusCode() + " " + response.asString());
            }
            return ok;
        } catch (RuntimeException e) {
            System.err.println("[reporter] POST /api/results failed: " + e);
            return false;
        }
    }

    /** Один POST /api/results/batch на всю пачку. */
    private static boolean postBatch(List<RunData> runs) {
        try {
            Response response = request()
                    .contentType("application/json")
                    .body(json(runs))
                    .post(API_URL + "/api/results/batch");

            String body = response.asString();
            if (!isSuccessful(response)) {
                System.err.println("[reporter] POST /api/results/batch failed: HTTP "
                        + response.statusCode() + " " + body);
                return false;
            }
            int rejected = rejectedCount(body);
            if (rejected > 0) {
                int errorsAt = body.indexOf("\"errors\"");
                String details = errorsAt >= 0 ? body.substring(errorsAt) : body;
                System.err.println("[reporter] POST /api/results/batch: rejected "
                        + rejected + " of " + runs.size() + " runs: " + details);
            }
            return true;
        } catch (RuntimeException e) {
            System.err.println("[reporter] POST /api/results/batch failed: " + e);
            return false;
        }
    }

    private static int rejectedCount(String body) {
        Matcher matcher = REJECTED.matcher(body);
        return matcher.find() ? Integer.parseInt(matcher.group(1)) : 0;
    }

    /** JSON пишется вручную: в клиенте нет Jackson, а поля контракта плоские. */
    private static String json(List<RunData> runs) {
        StringBuilder out = new StringBuilder("[");
        for (int i = 0; i < runs.size(); i++) {
            RunData run = runs.get(i);
            if (i > 0) {
                out.append(',');
            }
            out.append("{\"projectName\":\"").append(esc(PROJECT_NAME)).append('"')
                    .append(",\"path\":\"").append(esc(run.path)).append('"')
                    .append(",\"suiteName\":\"").append(esc(orEmpty(run.suiteName))).append('"')
                    .append(",\"caseName\":\"").append(esc(orEmpty(run.caseName))).append('"')
                    .append(",\"status\":\"").append(esc(run.status)).append('"')
                    .append(",\"owner\":\"").append(esc(orEmpty(run.owner))).append('"')
                    .append(",\"circuit\":\"").append(esc(ENVIRONMENT)).append('"')
                    .append(",\"message\":\"").append(esc(orEmpty(run.message))).append('"')
                    .append(",\"startDate\":\"").append(format(run.start)).append('"')
                    .append(",\"endDate\":\"").append(format(run.end != null ? run.end : run.start)).append('"')
                    .append(",\"tags\":[");
            int tagIndex = 0;
            for (String tag : run.tags) {
                if (tagIndex++ > 0) {
                    out.append(',');
                }
                out.append('"').append(esc(tag)).append('"');
            }
            out.append("]}");
        }
        return out.append(']').toString();
    }

    private static String esc(String value) {
        StringBuilder out = new StringBuilder(value.length() + 8);
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"':
                    out.append("\\\"");
                    break;
                case '\\':
                    out.append("\\\\");
                    break;
                case '\n':
                    out.append("\\n");
                    break;
                case '\r':
                    out.append("\\r");
                    break;
                case '\t':
                    out.append("\\t");
                    break;
                default:
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
            }
        }
        return out.toString();
    }

    /**
     * Один ZIP за JVM → POST /api/allure/import, в shutdown hook.
     * Surefire с rerunFailingTestsCount завершает план несколько раз, а @AfterClass
     * срабатывает в каждом классе: без флага архив ушёл бы повторно.
     * Пока JVM жива, Allure дописывает файлы — они тоже попадут в этот архив.
     *
     * В режиме reporter.batch > 1 тот же хук сначала отправляет остаток пачки
     * формы, затем архив: импорт ищет уже созданные строки по path + circuit +
     * время, и обратный порядок дал бы дубли.
     */
    public static void scheduleAllureArchive(long sinceMillis) {
        if (!ALLURE_ENABLED) {
            return;
        }
        if (UPLOAD_SCHEDULED.compareAndSet(false, true)) {
            archiveSinceMillis = sinceMillis;
            ensureShutdownHook();
        }
    }

    /** Один хук на JVM — форма и архив не могут выполняться параллельно. */
    private static void ensureShutdownHook() {
        if (!SHUTDOWN_HOOK.compareAndSet(false, true)) {
            return;
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            flushRuns();
            if (UPLOAD_SCHEDULED.get()) {
                uploadAllureArchive(archiveSinceMillis);
            }
        }, "reporter-shutdown"));
    }

    /** Должен вызываться под PENDING. */
    private static List<RunData> drainPending() {
        List<RunData> batch = new ArrayList<>(PENDING);
        PENDING.clear();
        return batch;
    }

    private static int batchSize() {
        String configured = System.getProperty("reporter.batch");
        if (configured == null || configured.isBlank()) {
            return 1;
        }
        try {
            return Math.max(1, Integer.parseInt(configured.trim()));
        } catch (NumberFormatException e) {
            return 1;
        }
    }

    /**
     * ZIP папки allure-results → POST /api/allure/import.
     * sinceMillis — начало прогона: файлы прошлых прогонов в переиспользуемой папке игнорируются.
     */
    public static boolean uploadAllureArchive(long sinceMillis) {
        if (!ALLURE_ENABLED) {
            return false;
        }
        Path dir = resolveResultsDir();
        if (!Files.isDirectory(dir)) {
            System.err.println("[reporter] allure-results не найдены: " + dir);
            return false;
        }

        synchronized (LOCK) {
            try {
                List<Path> files = newFiles(dir, sinceMillis);
                if (files.isEmpty()) {
                    System.out.println("[reporter] новых allure-файлов нет — импорт пропущен");
                    return false;
                }

                byte[] archive = zip(dir, files);
                String url = API_URL + "/api/allure/import"
                        + "?environment=" + encode(ENVIRONMENT)
                        + "&projectName=" + encode(PROJECT_NAME)
                        + "&launchId=" + encode(LAUNCH_ID)
                        + "&origin=" + encode(ORIGIN);

                Response response = request()
                        .contentType("application/zip")
                        .body(archive)
                        .post(url);

                String body = response.asString();
                if (!isSuccessful(response)) {
                    System.err.println("[reporter] POST /api/allure/import failed: HTTP "
                            + response.statusCode() + " " + body);
                    return false;
                }
                files.forEach(file -> UPLOADED.add(file.toAbsolutePath().toString()));
                System.out.println("[reporter] POST /api/allure/import: " + body);
                return true;
            } catch (IOException e) {
                System.err.println("[reporter] POST /api/allure/import failed: " + e);
                return false;
            } catch (RuntimeException e) {
                System.err.println("[reporter] POST /api/allure/import failed: " + e);
                return false;
            }
        }
    }

    private static List<Path> newFiles(Path dir, long sinceMillis) throws IOException {
        long threshold = (sinceMillis > 0 ? sinceMillis : System.currentTimeMillis()) - 5_000L;
        List<Path> files = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.filter(Files::isRegularFile)
                    .filter(file -> lastModified(file) >= threshold)
                    .filter(file -> !UPLOADED.contains(file.toAbsolutePath().toString()))
                    .sorted(Comparator.comparing(Path::toString))
                    .forEach(files::add);
        }
        return files;
    }

    private static byte[] zip(Path dir, List<Path> files) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(buffer)) {
            for (Path file : files) {
                // Файлы кладём в корень архива: сервер ждёт содержимое allure-results, не родителя.
                String name = dir.relativize(file).toString().replace('\\', '/');
                zip.putNextEntry(new ZipEntry(name));
                Files.copy(file, zip);
                zip.closeEntry();
            }
        }
        return buffer.toByteArray();
    }

    private static long lastModified(Path file) {
        try {
            return Files.getLastModifiedTime(file).toMillis();
        } catch (IOException e) {
            return 0L;
        }
    }

    private static Path resolveResultsDir() {
        String configured = System.getProperty("allure.results.directory");
        if (configured != null && !configured.isBlank()) {
            return Paths.get(configured);
        }
        Path maven = Paths.get("target", "allure-results");
        if (Files.isDirectory(maven)) {
            return maven;
        }
        Path gradle = Paths.get("build", "allure-results");
        return Files.isDirectory(gradle) ? gradle : maven;
    }

    /** -Dreporter.origin переопределяет автодетект; иначе CI-окружение даёт ci, машина разработчика — local. */
    private static String resolveOrigin() {
        String configured = System.getProperty("reporter.origin");
        if (configured != null && !configured.isBlank()) {
            return configured.trim().toLowerCase();
        }
        return System.getenv("CI") != null ? "ci" : "local";
    }

    private static String format(Instant instant) {
        return DATE_TIME.format(instant.atZone(ZONE));
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static String trimSlash(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    private static String limit(String value, int max) {
        return value.length() > max ? value.substring(0, max) : value;
    }

    private static String orEmpty(String value) {
        return value == null ? "" : value;
    }

    /** Данные одного запуска — одинаковые для всех фреймворков. */
    public static final class RunData {
        public String path;
        public String suiteName = "";
        public String caseName = "";
        public String status = "SKIPPED";
        public String owner = "";
        public String message = " ";
        public Instant start;
        public Instant end;
        public Set<String> tags = new LinkedHashSet<>();
    }
}
```

## 4. JUnit 5

### 4.1. Зависимости

```xml
<dependency>
    <groupId>org.junit.jupiter</groupId>
    <artifactId>junit-jupiter</artifactId>
    <version>5.10.2</version>
    <scope>test</scope>
</dependency>
<!-- обязателен для TestExecutionListener (канал «архив») -->
<dependency>
    <groupId>org.junit.platform</groupId>
    <artifactId>junit-platform-launcher</artifactId>
    <version>1.10.2</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.qameta.allure</groupId>
    <artifactId>allure-junit5</artifactId>
    <version>2.25.0</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.rest-assured</groupId>
    <artifactId>rest-assured</artifactId>
    <version>5.4.0</version>
    <scope>test</scope>
</dependency>
```

Allure JUnit 5 подключается сам через ServiceLoader. Если в вашей версии `allure-results` пуст —
добавьте `@ExtendWith(AllureJunit5.class)` на базовый класс.

### 4.2. Канал «форма»: `ResultWriter`

```java
package com.example.reporting.junit5;

import com.example.reporting.ReporterClient;
import com.example.reporting.ReporterClient.RunData;
import io.qameta.allure.Feature;
import io.qameta.allure.Owner;
import io.qameta.allure.Story;
import org.junit.jupiter.api.extension.BeforeTestExecutionCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.TestWatcher;

import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Function;

public class ResultWriter implements BeforeTestExecutionCallback, TestWatcher {

    private static final String PROJECT_TAG = "DSO";
    private final ConcurrentMap<String, RunData> started = new ConcurrentHashMap<>();

    @Override
    public void beforeTestExecution(ExtensionContext context) {
        RunData run = createRun(context);
        run.start = Instant.now();
        started.put(context.getUniqueId(), run);
    }

    @Override
    public void testSuccessful(ExtensionContext context) {
        finish(context, "PASSED", " ");
    }

    @Override
    public void testFailed(ExtensionContext context, Throwable cause) {
        finish(context, cause instanceof AssertionError ? "FAILED" : "BROKEN", message(cause));
    }

    @Override
    public void testAborted(ExtensionContext context, Throwable cause) {
        // Упавший assumption — это skipped, а не failed.
        finish(context, "SKIPPED", message(cause));
    }

    @Override
    public void testDisabled(ExtensionContext context, Optional<String> reason) {
        // @Disabled: beforeTestExecution не вызывается.
        RunData run = createRun(context);
        run.start = Instant.now();
        run.status = "SKIPPED";
        run.message = reason.orElse(" ");
        run.end = Instant.now();
        ReporterClient.postRun(run);
    }

    private void finish(ExtensionContext context, String status, String message) {
        RunData run = started.remove(context.getUniqueId());
        if (run == null) {
            // Тест упал в @BeforeEach и не дошёл до beforeTestExecution.
            run = createRun(context);
            run.start = Instant.now();
        }
        run.status = status;
        run.message = message;
        run.end = Instant.now();
        ReporterClient.postRun(run);
    }

    private RunData createRun(ExtensionContext context) {
        Class<?> testClass = context.getRequiredTestClass();
        Method method = context.getRequiredTestMethod();

        RunData run = new RunData();
        run.path = testClass.getName() + "#" + method.getName();
        run.suiteName = annotationValue(testClass, method, Feature.class, Feature::value);
        run.caseName = annotationValue(testClass, method, Story.class, Story::value);
        run.owner = annotationValue(testClass, method, Owner.class, Owner::value);
        run.tags.add(PROJECT_TAG);
        return run;
    }

    private static <A extends Annotation> String annotationValue(
            Class<?> testClass, Method method, Class<A> type, Function<A, String> getter) {
        A annotation = method.getAnnotation(type);
        if (annotation == null) {
            annotation = testClass.getAnnotation(type);
        }
        return annotation != null ? getter.apply(annotation) : "";
    }

    private static String message(Throwable cause) {
        return cause != null && cause.getMessage() != null ? cause.getMessage() : " ";
    }
}
```

Регистрация — самой аннотацией на базовом классе (наследники получают её автоматически):

```java
@ExtendWith(ResultWriter.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}
```

Либо глобально, без изменения тестов: `src/test/resources/junit-platform.properties` с
`junit.jupiter.extensions.autodetection.enabled=true` и файл
`META-INF/services/org.junit.jupiter.api.extension.Extension` с FQCN `ResultWriter`.

### 4.3. Канал «архив»: `AllureResultsUploader`

```java
package com.example.reporting.junit5;

import com.example.reporting.ReporterClient;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestPlan;

/**
 * Один ZIP папки allure-results → POST /api/allure/import.
 * Отправляется один раз за JVM — после всех ретраев Surefire, чтобы не грузить
 * на сервер одни и те же результаты повторно. Дополняет запуски, которые
 * ResultWriter уже отправил формой.
 */
public class AllureResultsUploader implements TestExecutionListener {

    /** Класс загружается до запуска тестов: всё свежее — файлы текущего прогона. */
    private static final long RUN_STARTED_AT = System.currentTimeMillis();

    @Override
    public void testPlanExecutionFinished(TestPlan testPlan) {
        // При reporter.batch > 1 пачка формы уходит до импорта архива.
        ReporterClient.flushRuns();
        ReporterClient.scheduleAllureArchive(RUN_STARTED_AT);
    }
}
```

`testPlanExecutionFinished` не отправляет архив сам, а только отправляет остаток пачки формы и
планирует импорт: Surefire с `rerunFailingTestsCount` завершает план несколько раз, и прямой вызов
дал бы несколько импортов одного прогона. `scheduleAllureArchive` ставит один shutdown hook на
JVM — он и делает единственный `POST` после последнего плана и последнего ретрая.

Регистрация — только ServiceLoader (аннотации для `TestExecutionListener` нет):

`src/test/resources/META-INF/services/org.junit.platform.launcher.TestExecutionListener`:

```text
com.example.reporting.junit5.AllureResultsUploader
```

### 4.4. Когда срабатывает при «зелёной стрелке»

- один метод — JVM завершается сразу после теста, и архив уходит в этот момент;
- класс — одна отправка после последнего метода класса;
- пакет/конфигурация — одна отправка при завершении JVM: после всех тестов и всех ретраев
  Surefire, а не после первого плана;
- если JVM убили (`SIGKILL`), хук не отработает: при `reporter.batch > 1` потеряется неотправленный
  хвост пачки, а вместе с ним — детализация архива; при `reporter.batch=1` статусы уже отправлены.

## 5. JUnit 4

JUnit 4 не даёт хука «конец прогона»: подключаем `RunListener` через собственный runner, а архив
планируем в его `testRunFinished` — сам ZIP уходит на выходе JVM, один раз за прогон.

### 5.1. Зависимости

```xml
<dependency>
    <groupId>junit</groupId>
    <artifactId>junit</artifactId>
    <version>4.13.2</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.qameta.allure</groupId>
    <artifactId>allure-junit4</artifactId>
    <version>2.25.0</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.rest-assured</groupId>
    <artifactId>rest-assured</artifactId>
    <version>5.4.0</version>
    <scope>test</scope>
</dependency>
```

### 5.2. `ResultWriter` — форма (на тест или пачкой) + архив в конце

```java
package com.example.reporting.junit4;

import com.example.reporting.ReporterClient;
import com.example.reporting.ReporterClient.RunData;
import io.qameta.allure.Feature;
import io.qameta.allure.Owner;
import io.qameta.allure.Story;
import org.junit.experimental.categories.Category;
import org.junit.runner.Description;
import org.junit.runner.Result;
import org.junit.runner.notification.Failure;
import org.junit.runner.notification.RunListener;

import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.Function;

public class ResultWriter extends RunListener {

    private static final String PROJECT_TAG = "DSO";

    private static final class State {
        Instant start;
        String status = "SKIPPED";
        String message = " ";
    }

    private final ConcurrentMap<String, State> states = new ConcurrentHashMap<>();
    /** Слушатель создаётся перед прогоном класса — хороший якорь для отбора свежих файлов. */
    private final long startedAt = System.currentTimeMillis();

    @Override
    public void testStarted(Description description) {
        State state = new State();
        state.start = Instant.now();
        states.put(key(description), state);
    }

    @Override
    public void testFailure(Failure failure) {
        State state = state(failure.getDescription());
        state.status = failure.getException() instanceof AssertionError ? "FAILED" : "BROKEN";
        state.message = message(failure.getException());
    }

    @Override
    public void testAssumptionFailure(Failure failure) {
        State state = state(failure.getDescription());
        state.status = "SKIPPED";
        state.message = message(failure.getException());
    }

    @Override
    public void testFinished(Description description) {
        State state = states.remove(key(description));
        if (state == null) {
            return;
        }
        RunData run = build(description, state);
        run.end = Instant.now();
        ReporterClient.postRun(run);
    }

    @Override
    public void testIgnored(Description description) {
        State state = new State();
        state.start = Instant.now();
        RunData run = build(description, state);
        run.end = Instant.now();
        ReporterClient.postRun(run);
    }

    @Override
    public void testRunFinished(Result result) {
        // Все *-result.json уже на диске: архив уйдёт на выходе JVM, один раз за прогон.
        ReporterClient.flushRuns();
        ReporterClient.scheduleAllureArchive(startedAt);
    }

    private State state(Description description) {
        return states.computeIfAbsent(key(description), ignored -> {
            State state = new State();
            state.start = Instant.now();
            return state;
        });
    }

    private RunData build(Description description, State state) {
        Class<?> testClass = description.getTestClass();
        Method method = methodOf(description);

        RunData run = new RunData();
        run.path = description.getClassName()
                + (description.getMethodName() != null ? "#" + description.getMethodName() : "");
        run.status = state.status;
        run.message = state.message;
        run.start = state.start != null ? state.start : Instant.now();
        run.suiteName = annotationValue(testClass, method, Feature.class, Feature::value);
        run.caseName = annotationValue(testClass, method, Story.class, Story::value);
        run.owner = annotationValue(testClass, method, Owner.class, Owner::value);
        run.tags.add(PROJECT_TAG);
        run.tags.addAll(categories(testClass, method));
        return run;
    }

    private static String key(Description description) {
        return description.getDisplayName();
    }

    private static Method methodOf(Description description) {
        Class<?> testClass = description.getTestClass();
        String name = description.getMethodName();
        if (testClass == null || name == null) {
            return null;
        }
        try {
            return testClass.getMethod(name);
        } catch (NoSuchMethodException e) {
            return null; // параметризованные тесты: имя содержит "[0]"
        }
    }

    private static Set<String> categories(Class<?> testClass, Method method) {
        Set<String> tags = new LinkedHashSet<>();
        Category category = method != null ? method.getAnnotation(Category.class) : null;
        if (category == null && testClass != null) {
            category = testClass.getAnnotation(Category.class);
        }
        if (category != null) {
            for (Class<?> type : category.value()) {
                tags.add(type.getSimpleName());
            }
        }
        return tags;
    }

    private static <A extends Annotation> String annotationValue(
            Class<?> testClass, Method method, Class<A> type, Function<A, String> getter) {
        A annotation = method != null ? method.getAnnotation(type) : null;
        if (annotation == null && testClass != null) {
            annotation = testClass.getAnnotation(type);
        }
        return annotation != null ? getter.apply(annotation) : "";
    }

    private static String message(Throwable cause) {
        return cause != null && cause.getMessage() != null ? cause.getMessage() : " ";
    }
}
```

### 5.3. `ReportingRunner` и регистрация

```java
package com.example.reporting.junit4;

import io.qameta.allure.junit4.AllureJunit4;
import org.junit.runner.notification.RunNotifier;
import org.junit.runners.BlockJUnit4ClassRunner;
import org.junit.runners.model.InitializationError;

/**
 * Обычный BlockJUnit4ClassRunner + два RunListener:
 * Allure (пишет allure-results) и ResultWriter (форма, flush пачки и планирование
 * архива в testRunFinished).
 */
public class ReportingRunner extends BlockJUnit4ClassRunner {

    public ReportingRunner(Class<?> testClass) throws InitializationError {
        super(testClass);
    }

    @Override
    public void run(RunNotifier notifier) {
        notifier.addListener(new AllureJunit4());
        notifier.addListener(new ResultWriter());
        super.run(notifier);
    }
}
```

Регистрация — аннотацией на базовом классе (`@RunWith` наследуется подклассами):

```java
@RunWith(ReportingRunner.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}
```

Важно:

- если Allure уже подключён через Surefire (`<listener>io.qameta.allure.junit4.AllureJunit4</listener>`
  или `-Dlistener=...`), **уберите** строку `new AllureJunit4()` из раннера, иначе каждый тест
  запишется дважды;
- если ваша версия `allure-junit4` не даёт публичный конструктор без аргументов — тоже оставьте
  Allure в конфигурации Surefire, а в раннере только `ResultWriter`;
- сбой уровня `@BeforeClass` приходит как событие без `testStarted`/`testFinished` и в форму не
  попадёт; его подхватит канал «архив», если Allure успел записать результат.

### 5.4. Если у классов уже есть свой `@RunWith`

Параметризованные тесты, `Suite`, `MockitoJUnitRunner` и т. п. конфликтуют с `@RunWith(ReportingRunner.class)`.
Тогда используйте `TestRule` в базовом классе — правило оборачивает каждый тест и работает с любым
runner-ом, а отправку архива планируем из `@AfterClass` (ZIP уходит на выходе JVM):

```java
package com.example.reporting.junit4;

import com.example.reporting.ReporterClient;
import com.example.reporting.ReporterClient.RunData;
import io.qameta.allure.Feature;
import io.qameta.allure.Owner;
import io.qameta.allure.Story;
import org.junit.AssumptionViolatedException;
import org.junit.rules.TestRule;
import org.junit.runner.Description;
import org.junit.runners.model.Statement;

import java.time.Instant;

public class ReporterRule implements TestRule {

    private static final String PROJECT_TAG = "DSO";

    @Override
    public Statement apply(Statement base, Description description) {
        return new Statement() {
            @Override
            public void evaluate() throws Throwable {
                RunData run = createRun(description);
                run.start = Instant.now();
                Throwable failure = null;
                try {
                    base.evaluate();
                } catch (Throwable t) {
                    failure = t;
                    throw t;
                } finally {
                    run.end = Instant.now();
                    if (failure == null) {
                        run.status = "PASSED";
                    } else if (failure instanceof AssumptionViolatedException) {
                        run.status = "SKIPPED";
                        run.message = message(failure);
                    } else if (failure instanceof AssertionError) {
                        run.status = "FAILED";
                        run.message = message(failure);
                    } else {
                        run.status = "BROKEN";
                        run.message = message(failure);
                    }
                    ReporterClient.postRun(run);
                }
            }
        };
    }

    private RunData createRun(Description description) {
        RunData run = new RunData();
        run.path = description.getClassName()
                + (description.getMethodName() != null ? "#" + description.getMethodName() : "");
        Class<?> testClass = description.getTestClass();
        try {
            java.lang.reflect.Method method = testClass != null && description.getMethodName() != null
                    ? testClass.getMethod(description.getMethodName())
                    : null;
            run.suiteName = annotationValue(testClass, method, Feature.class, Feature::value);
            run.caseName = annotationValue(testClass, method, Story.class, Story::value);
            run.owner = annotationValue(testClass, method, Owner.class, Owner::value);
        } catch (NoSuchMethodException ignored) {
            // параметризованные тесты: аннотации берём только с класса
        }
        run.tags.add(PROJECT_TAG);
        return run;
    }

    private static <A extends java.lang.annotation.Annotation> String annotationValue(
            Class<?> testClass, java.lang.reflect.Method method,
            Class<A> type, java.util.function.Function<A, String> getter) {
        A annotation = method != null ? method.getAnnotation(type) : null;
        if (annotation == null && testClass != null) {
            annotation = testClass.getAnnotation(type);
        }
        return annotation != null ? getter.apply(annotation) : "";
    }

    private static String message(Throwable cause) {
        return cause != null && cause.getMessage() != null ? cause.getMessage() : " ";
    }
}
```

База:

```java
public abstract class BaseTest {

    private static long classStartedAt;

    @BeforeClass
    public static void reporterClassStarted() {
        classStartedAt = System.currentTimeMillis();
    }

    @AfterClass
    public static void reporterClassFinished() {
        ReporterClient.flushRuns();
        ReporterClient.scheduleAllureArchive(classStartedAt);
    }

    @Rule
    public final ReporterRule reporterRule = new ReporterRule();
}
```

`@Ignore`-тесты в форме не появятся (правило для них не выполняется) — это нормально: без запуска
они не попадут ни в каталог периода, ни в отчёт, а импорт архива для них результата и не создаёт.
`@AfterClass` срабатывает в каждом классе, но `scheduleAllureArchive` пропускает все вызовы после
первого: архив всё равно один, зато в него попадут файлы всех классов JVM. Параллельные классы
JUnit 4 при такой схеме требуют аккуратности: `classStartedAt` общий на JVM — используйте вариант
с `ReportingRunner`.

## 6. TestNG

### 6.1. Зависимости

```xml
<dependency>
    <groupId>org.testng</groupId>
    <artifactId>testng</artifactId>
    <version>7.10.2</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.qameta.allure</groupId>
    <artifactId>allure-testng</artifactId>
    <version>2.25.0</version>
    <scope>test</scope>
</dependency>
<dependency>
    <groupId>io.rest-assured</groupId>
    <artifactId>rest-assured</artifactId>
    <version>5.4.0</version>
    <scope>test</scope>
</dependency>
```

Свежие версии `allure-testng` регистрируют `AllureTestNg` сами (ServiceLoader). Если `allure-results`
пуст — добавьте слушатель вручную (см. регистрацию ниже).

### 6.2. Канал «форма»: `ResultWriter`

```java
package com.example.reporting.testng;

import com.example.reporting.ReporterClient;
import com.example.reporting.ReporterClient.RunData;
import io.qameta.allure.Feature;
import io.qameta.allure.Owner;
import io.qameta.allure.Story;
import org.testng.ITestListener;
import org.testng.ITestResult;

import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.function.Function;

public class ResultWriter implements ITestListener {

    private static final String PROJECT_TAG = "DSO";

    @Override
    public void onTestSuccess(ITestResult result) {
        write(result, "PASSED", " ");
    }

    @Override
    public void onTestFailure(ITestResult result) {
        Throwable cause = result.getThrowable();
        write(result, cause instanceof AssertionError ? "FAILED" : "BROKEN", message(cause));
    }

    @Override
    public void onTestSkipped(ITestResult result) {
        write(result, "SKIPPED", message(result.getThrowable()));
    }

    @Override
    public void onTestFailedButWithinSuccessPercentage(ITestResult result) {
        write(result, "FAILED", message(result.getThrowable()));
    }

    private void write(ITestResult result, String status, String message) {
        Class<?> testClass = result.getTestClass().getRealClass();
        Method method = result.getMethod().getConstructorOrMethod().getMethod();

        RunData run = new RunData();
        run.path = testClass.getName() + "#" + result.getMethod().getMethodName();
        run.status = status;
        run.message = message;
        run.start = Instant.ofEpochMilli(result.getStartMillis() > 0
                ? result.getStartMillis()
                : System.currentTimeMillis());
        run.end = Instant.ofEpochMilli(result.getEndMillis() > 0
                ? result.getEndMillis()
                : System.currentTimeMillis());
        run.suiteName = annotationValue(testClass, method, Feature.class, Feature::value);
        run.caseName = annotationValue(testClass, method, Story.class, Story::value);
        run.owner = annotationValue(testClass, method, Owner.class, Owner::value);
        run.tags.add(PROJECT_TAG);
        run.tags.addAll(groups(result));

        ReporterClient.postRun(run);
    }

    private static Set<String> groups(ITestResult result) {
        Set<String> tags = new LinkedHashSet<>();
        String[] groups = result.getMethod().getGroups();
        if (groups != null) {
            for (String group : groups) {
                if (group != null && !group.isBlank()) {
                    tags.add(group);
                }
            }
        }
        return tags;
    }

    private static <A extends Annotation> String annotationValue(
            Class<?> testClass, Method method, Class<A> type, Function<A, String> getter) {
        A annotation = method != null ? method.getAnnotation(type) : null;
        if (annotation == null && testClass != null) {
            annotation = testClass.getAnnotation(type);
        }
        return annotation != null ? getter.apply(annotation) : "";
    }

    private static String message(Throwable cause) {
        return cause != null && cause.getMessage() != null ? cause.getMessage() : " ";
    }
}
```

### 6.3. Канал «архив»: `AllureResultsUploader`

```java
package com.example.reporting.testng;

import com.example.reporting.ReporterClient;
import org.testng.ISuite;
import org.testng.ISuiteListener;
import org.testng.ISuiteResult;
import org.testng.ITestContext;

import java.util.Date;

/**
 * Один ZIP папки allure-results → POST /api/allure/import.
 * Отправляется один раз за JVM — после всех suite и ретраев, чтобы не грузить
 * на сервер одни и те же результаты повторно.
 */
public class AllureResultsUploader implements ISuiteListener {

    private static final long CLASS_LOADED_AT = System.currentTimeMillis();

    @Override
    public void onStart(ISuite suite) {
        // архив планируется только в onFinish
    }

    @Override
    public void onFinish(ISuite suite) {
        ReporterClient.flushRuns();
        ReporterClient.scheduleAllureArchive(suiteStartedAt(suite));
    }

    /** Самая ранняя дата старта среди <test> этого suite (слушатель может быть создан позже). */
    private static long suiteStartedAt(ISuite suite) {
        long earliest = Long.MAX_VALUE;
        for (ISuiteResult result : suite.getResults().values()) {
            ITestContext context = result.getTestContext();
            Date started = context != null ? context.getStartDate() : null;
            if (started != null) {
                earliest = Math.min(earliest, started.getTime());
            }
        }
        return earliest == Long.MAX_VALUE ? CLASS_LOADED_AT : earliest;
    }
}
```

`onFinish` отправляет остаток пачки формы и планирует импорт: при нескольких `<suite>` в XML хук
всё равно один, и на сервер уходит один архив со всеми свежими файлами.

### 6.4. Регистрация

Все три способа работают; выбирайте один, чтобы не плодить двойные экземпляры слушателей.

1. `testng.xml`:

```xml
<suite name="DSO">
    <listeners>
        <listener class-name="com.example.reporting.testng.ResultWriter"/>
        <listener class-name="com.example.reporting.testng.AllureResultsUploader"/>
    </listeners>

    <test name="...">
        <!-- ... -->
    </test>
</suite>
```

2. ServiceLoader (аналог JUnit-варианта): `src/test/resources/META-INF/services/org.testng.ITestNGListener`:

```text
com.example.reporting.testng.ResultWriter
com.example.reporting.testng.AllureResultsUploader
```

3. Аннотацией на базовом классе:

```java
@Listeners({ResultWriter.class, AllureResultsUploader.class})
public abstract class BaseTest {
    // ...
}
```

Если `allure-results` остаётся пустым, добавьте в список явно
`io.qameta.allure.testng.AllureTestNg` (в старых версиях автоматической регистрации нет) — и
проверьте, что класс не зарегистрирован дважды.

### 6.5. Когда срабатывает при «зелёной стрелке»

IDE создаёт один синтетический suite: `onFinish(ISuite)` планирует отправку, а сам архив уходит на
выходе JVM — после прогона (класса, метода или выбранного набора). Если у вас несколько `<suite>`
в XML, хук всё равно один: на сервер уйдёт один архив со всеми свежими файлами, `launchId` общий
(из `reporter.launch`).

## 7. Сводная таблица

| Фреймворк | Форма (на тест или пачкой) | Архив (на прогон) | Регистрация |
| --- | --- | --- | --- |
| JUnit 5 | `ResultWriter` (extension) | `AllureResultsUploader` (`TestExecutionListener`) → `scheduleAllureArchive` | `@ExtendWith` / autodetection + `META-INF/services` |
| JUnit 4 | `ResultWriter` (`RunListener`) | там же: `testRunFinished` → `scheduleAllureArchive` | `@RunWith(ReportingRunner.class)` |
| JUnit 4 (если `@RunWith` занят) | `ReporterRule` (`TestRule`) | `@AfterClass` в базовом классе → `scheduleAllureArchive` | `@Rule` + `@AfterClass` |
| TestNG | `ResultWriter` (`ITestListener`) | `AllureResultsUploader` (`ISuiteListener`) → `scheduleAllureArchive` | `testng.xml` / `@Listeners` / ServiceLoader |

Во всех вариантах архив можно отключить (`-Dreporter.allure=false`): форма продолжит работать,
а строки `POST /api/allure/import` в логе не будет.

Ручное подключение описано в разделах 4–6; вариант без копирования кода — в разделе 11.

## 8. Настройка CI

Maven Surefire:

```xml
<properties>
    <reporter.api>http://reporter.internal:3001</reporter.api>
    <reporter.environment>dso</reporter.environment>
    <reporter.project>cwi</reporter.project>
    <reporter.batch>25</reporter.batch>
    <reporter.allure>true</reporter.allure>
</properties>

<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-surefire-plugin</artifactId>
    <configuration>
        <systemPropertyVariables>
            <reporter.api>${reporter.api}</reporter.api>
            <reporter.environment>${reporter.environment}</reporter.environment>
            <reporter.project>${reporter.project}</reporter.project>
            <reporter.launch>${env.BUILD_NUMBER}</reporter.launch>
            <reporter.batch>${reporter.batch}</reporter.batch>
            <reporter.allure>${reporter.allure}</reporter.allure>
            <reporter.origin>ci</reporter.origin>
        </systemPropertyVariables>
    </configuration>
</plugin>
```

Gradle:

```groovy
test {
    systemProperty 'reporter.api', System.getenv('REPORTER_API') ?: 'http://localhost:3001'
    systemProperty 'reporter.environment', 'dso'
    systemProperty 'reporter.project', 'cwi'
    systemProperty 'reporter.launch', System.getenv('BUILD_NUMBER') ?: System.currentTimeMillis()
    systemProperty 'reporter.batch', System.getenv('REPORTER_BATCH') ?: '25'
    systemProperty 'reporter.allure', System.getenv('REPORTER_ALLURE') ?: 'true'
    systemProperty 'reporter.origin', 'ci'
    // каталог Allure, если он нестандартный:
    systemProperty 'allure.results.directory', "$buildDir/allure-results"
}
```

Запуск из IDEA («зелёная стрелка») работает без настройки: значения по умолчанию указывают на
`http://localhost:3001`, проект `cwi`, окружение `DSO`. Для другого сервера — VM options в
конфигурации запуска. Если архив не нужен, задайте `-Dreporter.allure=false` — отправка статусов
формой от этого не меняется.

Чтобы история запусков отличала CI/CD от локальных прогонов, передавайте при загрузке архива
`origin=ci` (в Maven/Gradle это можно добавить к URL рядом с `launchId`). При загрузке архива из
веб-интерфейса источник выбирается в форме (по умолчанию `local`), а клиенты без параметра
остаются `origin=unknown`.

## 9. Проверка и диагностика

### 9.1. Ручная проверка каналов

```bash
# форма: один запуск
curl -X POST http://localhost:3001/api/results \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data-urlencode "projectName=cwi" \
  --data-urlencode "path=com.example.SmokeTest#login" \
  --data-urlencode "status=passed" \
  --data-urlencode "startDate=2026-11-02T10:00:00+03:00" \
  --data-urlencode "endDate=2026-11-02T10:00:02+03:00" \
  --data-urlencode "circuit=dso"

# форма: пачка запусков
curl -X POST http://localhost:3001/api/results/batch \
  -H "Content-Type: application/json" \
  -d '[{"projectName":"cwi","path":"com.example.SmokeTest#login","status":"passed","startDate":"2026-11-02T10:00:00+03:00","circuit":"dso"},{"projectName":"cwi","path":"com.example.SmokeTest#logout","status":"failed","startDate":"2026-11-02T10:00:03+03:00","circuit":"dso","message":"expected: <200> but was: <500>"}]'

# архив
cd target/allure-results && zip -r ../allure-results.zip . && cd ../..
curl -X POST "http://localhost:3001/api/allure/import?environment=dso&projectName=cwi" \
  -H "Content-Type: application/zip" \
  --data-binary @target/allure-results.zip
```

Ожидаемые логи в консоли прогона:

```text
[reporter] POST /api/allure/import: {"imported":0,"enriched":12,...,"launchId":"...","warnings":[]}
```

### 9.2. Типовые ошибки

| Симптом | Причина / решение |
| --- | --- |
| `400 environment query parameter is required` | не передан `environment` — проверьте `reporter.environment` |
| `400 workspaceId or projectName query parameter is required` | пустой `projectName` |
| `400 No *-result.json files found in the archive` | zip собран из родителя `allure-results`; или все файлы уже отправлены/старше якоря |
| `400 Archive is too large` | больше 512 МиБ (`ALLURE_IMPORT_MAX_BYTES`) |
| `429` на импорте | троттлинг 2 запроса/10 с — не шлите архив на каждый тест |
| `warnings: ["...status differs..."]` | статус формы и Allure расходятся: остаётся статус формы, это нормально |
| `POST /api/results/batch` вернул `rejected > 0` | часть запусков не прошла валидацию и перечислена в `errors`; валидные сохранены. В логе — `[reporter] POST /api/results/batch: rejected N of M runs` |
| Запуски не видны в отчёте периода | `environment` ≠ `Period.environment`; путь не в каталоге (для канала формы — откройте «Каталог тестов», запуск должен попадать в окно периода) |
| Дубли строк вместо `enriched` | `startDate` формы без offset или сдвиг > 10 с; проверьте формат `+03:00` |
| `imported = 0, duplicates > 0` | архив уже импортировался (идемпотентность по `externalId`) — это ожидаемо |
| В логе нет `POST /api/allure/import` | `reporter.allure=false` — архив отключён, это ожидаемо; статусы формы при этом есть |

## 10. Чеклист ручного подключения

- [ ] добавлены зависимости: REST Assured, `junit-platform-launcher` (JUnit 5), а для канала «архив» — адаптер Allure своего фреймворка;
- [ ] скопирован `ReporterClient` (пакет `com.example.reporting`);
- [ ] канал «форма»: слушатель/расширение зарегистрировано (`@ExtendWith`, `@RunWith`, `@Listeners`, `testng.xml` или `META-INF/services`);
- [ ] решено, нужен ли архив: `-Dreporter.allure=false` оставляет только статусы формы;
- [ ] если архив нужен — uploader зарегистрирован (JUnit 5 — `META-INF/services`; JUnit 4 — в раннере/`@AfterClass`; TestNG — вместе с формой) и вызывает `scheduleAllureArchive`, а не `uploadAllureArchive`;
- [ ] `reporter.project` / `reporter.environment` совпадают с проектом и окружением периода;
- [ ] `reporter.batch` выбран осознанно: `1` — статус сразу после теста, `N > 1` — пачка и хвост на выходе JVM;
- [ ] каталог `allure-results` тот же, что у Allure (`-Dallure.results.directory`, если нестандартный);
- [ ] прогон: в консоли есть ответы формы (на каждый тест или одна строка `POST /api/results/batch` на пачку), а при `reporter.allure=true` — ещё одна строка `POST /api/allure/import` на JVM (в том числе после ретраев Surefire);
- [ ] ручная проверка `curl` из п. 9.1 проходит;
- [ ] для проекта только с формой — открыт «Каталог тестов» периода (автосбор) или путь добавлен через `POST /api/tests`;
- [ ] в CI задан `reporter.launch` (номер сборки), чтобы прогон группировался в один `launchId`.

## 11. Подключение через плагин ReporterSdk

ReporterSdk — набор Maven-артефактов: общий `reporter-core` и три адаптера. Потребитель
подключает только адаптер своего фреймворка, остальные фреймворки транзитивно не приходят.
JUnit 5-адаптер сам подтягивает `junit-platform-launcher`; JUnit 4 и TestNG адаптеры ожидают
фреймворк от проекта (scope `provided`).

Координаты в примерах — `com.example.reporter` версии `0.1.0-SNAPSHOT`. Замените groupId и
версию на координаты публикации в Maven-репозитории компании. Артефакты должны быть доступны
Maven: репозиторий настроен в `settings.xml` или в POM потребителя.

Плагин и ручной клиент — взаимоисключающие способы. Перед переходом на плагин удалите
скопированные `ReporterClient`, `ResultWriter`/uploader и их регистрацию, иначе результаты
будут отправляться дважды.

### 11.1. Общие шаги

1. Добавьте в `pom.xml` зависимость адаптера своего фреймворка с scope `test`.
2. Для JUnit 5 и TestNG дополнительная регистрация не нужна. Для JUnit 4 зарегистрируйте
   `ReportingRunner` или `ReporterRule`.
3. Задайте `reporter.project`, `reporter.environment` и `reporter.api` в JVM тестов — без
   `project`/`environment` плагин не отправляет данные.
4. Если нужен архив, добавьте Allure-адаптер и настройте его регистрацию. Сам плагин
   `allure-results` не создаёт.
5. В CI задайте `reporter.launch` номером сборки, чтобы прогон группировался в один `launchId`.

REST Assured плагину не нужен: транспорт реализован на штатном HTTP-клиенте JDK. Allure
необязателен: адаптеры читают `@Feature`/`@Story`/`@Owner`/`@Epic` через reflection и работают
без Allure-библиотек. Каналы формы и архива, склейка на сервере и логи `[reporter]` те же, что и
у ручного клиента.

### 11.2. JUnit 5

```xml
<dependencies>
    <dependency>
        <groupId>com.example.reporter</groupId>
        <artifactId>reporter-junit5</artifactId>
        <version>0.1.0-SNAPSHOT</version>
        <scope>test</scope>
    </dependency>
    <!-- Опционально: архив и шаги Allure -->
    <dependency>
        <groupId>io.qameta.allure</groupId>
        <artifactId>allure-junit5</artifactId>
        <version>2.25.0</version>
        <scope>test</scope>
    </dependency>
</dependencies>
```

`reporter-junit5` содержит
`META-INF/services/org.junit.platform.launcher.TestExecutionListener` и регистрируется
автоматически. `@ExtendWith(ResultWriter.class)` и старые файлы `META-INF/services` удалите.

Для архива Allure добавьте `allure-junit5` и включите автодетект extension в
`src/test/resources/junit-platform.properties`:

```properties
junit.jupiter.extensions.autodetection.enabled=true
```

Либо добавьте `@ExtendWith(AllureJunit5.class)` на базовый класс. Это нужно для Allure:
listener Reporter загружается независимо от автодетекта extension.

### 11.3. JUnit 4

```xml
<dependencies>
    <dependency>
        <groupId>com.example.reporter</groupId>
        <artifactId>reporter-junit4</artifactId>
        <version>0.1.0-SNAPSHOT</version>
        <scope>test</scope>
    </dependency>
    <!-- Опционально: архив и шаги Allure -->
    <dependency>
        <groupId>io.qameta.allure</groupId>
        <artifactId>allure-junit4</artifactId>
        <version>2.25.0</version>
        <scope>test</scope>
    </dependency>
</dependencies>
```

У JUnit 4 нет ServiceLoader для `RunListener`, поэтому нужна одна регистрация на базовом классе:

```java
import com.example.reporter.junit4.ReportingRunner;
import org.junit.runner.RunWith;

@RunWith(ReportingRunner.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}
```

Если у классов уже есть свой `@RunWith`, используйте `ReporterRule`:

```java
import com.example.reporter.junit4.ReporterRule;
import org.junit.Rule;

public class LoginTest {
    @Rule
    public final ReporterRule reporter = new ReporterRule();
}
```

Плагин не регистрирует Allure. Оставьте существующую регистрацию `AllureJunit4` (Surefire
listener или собственный runner). Если раньше её добавлял самописный `ReportingRunner`,
перенесите регистрацию Allure отдельно.

### 11.4. TestNG

```xml
<dependencies>
    <dependency>
        <groupId>com.example.reporter</groupId>
        <artifactId>reporter-testng</artifactId>
        <version>0.1.0-SNAPSHOT</version>
        <scope>test</scope>
    </dependency>
    <!-- Опционально: архив и шаги Allure -->
    <dependency>
        <groupId>io.qameta.allure</groupId>
        <artifactId>allure-testng</artifactId>
        <version>2.25.0</version>
        <scope>test</scope>
    </dependency>
</dependencies>
```

`reporter-testng` регистрируется через
`META-INF/services/org.testng.ITestNGListener` автоматически; `testng.xml`, `@Listeners` и
`META-INF/services` в проекте не нужны. Старые ручные слушатели удалите.

Для архива добавьте `allure-testng`. Свежие версии сами регистрируют `AllureTestNg` через
ServiceLoader; если `allure-results` пуст, зарегистрируйте его вручную как раньше.

### 11.5. Настройки плагина

Минимальный набор для `systemPropertyVariables` Surefire:

```xml
<systemPropertyVariables>
    <reporter.enabled>true</reporter.enabled>
    <reporter.api>http://reporter.internal:3001</reporter.api>
    <reporter.project>cwi</reporter.project>
    <reporter.environment>dso</reporter.environment>
</systemPropertyVariables>
```

`reporter.project` и `reporter.environment` в плагине обязательны. Если любое из них пусто,
отправка отключается и один раз пишется предупреждение; значения должны совпадать с проектом
и окружением периода. Свойства должны попасть в forked JVM тестов: в Maven — через
`systemPropertyVariables`, в Gradle — через `systemProperty` или переменные окружения
`REPORTER_*`.

Общие свойства `reporter.api`, `reporter.launch`, `reporter.batch`, `reporter.allure`,
`reporter.origin` и `reporter.timezone` работают так же, как в разделе 2.1. Дополнительные
свойства плагина:

| Property | По умолчанию | Смысл |
| --- | --- | --- |
| `reporter.enabled` | `true` | `false` полностью отключает отправку |
| `reporter.insecureTls` | `false` | отключить проверку TLS и разрешить fallback на HTTP, если TLS на стенде недоступен |
| `reporter.tags` | пусто | дополнительные теги через запятую добавляются к каждому запуску |
| `reporter.connectTimeoutMs` | `5000` | таймаут соединения |
| `reporter.readTimeoutMs` | `30000` | таймаут чтения |

**HTTPS.** С валидным сертификатом ничего включать не нужно. Для самоподписанного или
недоверенного сертификата задайте `reporter.insecureTls=true`: цепочка доверия и hostname
перестанут проверяться, HTTPS продолжит использоваться. В этом же режиме, если TLS на стенде
недоступен, первый HTTPS-запрос повторяется по HTTP на тот же `host:port`, а выбор
запоминается до конца JVM. Это только для тестовых контуров. Если сервер слушает только HTTPS
и не имеет сертификата, соединение по HTTPS невозможно — нужен HTTP-endpoint или сертификат на
сервере.

Плагин ищет `allure-results` в `allure.results.directory`, затем в `target/allure-results`,
`build/allure-results` и `allure-results`. Архив упаковывается один раз за JVM в shutdown hook;
если JVM убить, архив и хвост пачки формы не уйдут.

### 11.6. Отображаемые имена (`@DisplayName`)

Аннотация необязательна. Если её нет, отчёт показывает прежние имена из `caseName`/`name`/`path`.
Плагин передаёт заголовок теста в поле формы/JSON `displayName`, а заголовок тест-класса — в
`classDisplayName`; эти же поля читает API. Для архива Allure значение уже пишет Allure:
`result.name` (метод) и `labels.suite` (класс, если он не совпадает с FQCN); сервер также
принимает явное поле результата `displayName` и импортирует эти заголовки без изменений. Оба
канала склеиваются как раньше, поэтому `@DisplayName` работает и при
`reporter.allure=true`, и при `reporter.allure=false`.

Пример:

```java
@Epic("epic")
@Feature("feature")
@Story("story")
@DisplayName("name")
public class TestClass {
    @Test
    @DisplayName("name1")
    public void test1() {
    }
}
```

- **JUnit 5** — стандартная `org.junit.jupiter.api.DisplayName` на классе и методе.
- **JUnit 4** — `io.qameta.allure.junit4.DisplayName` из Allure-адаптера.
- **TestNG** — отдельной стандартной `@DisplayName` у Allure 2 нет; плагин читает штатные
  `@Test(testName = "...")` и `description` (как Allure), а также `io.qameta.allure.DisplayName`,
  если такая аннотация есть в classpath.

### 11.7. Проверка плагина

- [ ] добавлена зависимость одного адаптера в scope `test`, при необходимости — Allure-адаптер;
- [ ] удалён старый ручной клиент и его регистрация;
- [ ] `reporter.project` и `reporter.environment` заданы и совпадают с периодом;
- [ ] JUnit 4 зарегистрирован через `ReportingRunner`/`ReporterRule`; JUnit 5 и TestNG не
  требуют ручной регистрации;
- [ ] регистрация Allure сохранена или настроена заново;
- [ ] свойства переданы в forked JVM тестов, в CI задан `reporter.launch`;
- [ ] при наличии `@DisplayName` заголовки тестов и классов видны в дереве отчёта и сохраняются
  после сортировки/смены вида;
- [ ] в логе есть `[reporter] POST /api/results`/`/batch` и, при включённом архиве,
  `[reporter] POST /api/allure/import`.
