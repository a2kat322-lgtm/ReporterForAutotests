// Сгенерировано из docs/12-client-integration.md скриптом scripts/generate-help-code.mjs.
// Правьте документ и перегенерируйте: node scripts/generate-help-code.mjs

export const REPORTER_CLIENT = String.raw`package com.example.reporting;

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
}`

export const JUNIT5_RESULT_WRITER = String.raw`package com.example.reporting.junit5;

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
}`

export const JUNIT5_UPLOADER = String.raw`package com.example.reporting.junit5;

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
}`

export const JUNIT4_RESULT_WRITER = String.raw`package com.example.reporting.junit4;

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
}`

export const JUNIT4_RUNNER = String.raw`package com.example.reporting.junit4;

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
}`

export const JUNIT4_RULE = String.raw`package com.example.reporting.junit4;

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
}`

export const TESTNG_RESULT_WRITER = String.raw`package com.example.reporting.testng;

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
}`

export const TESTNG_UPLOADER = String.raw`package com.example.reporting.testng;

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
}`

