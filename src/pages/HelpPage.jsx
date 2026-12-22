import { useCallback, useState } from 'react'
import { Alert, App, Button, Card, Tabs, Table, Typography } from 'antd'
import { ArrowLeftOutlined, CopyOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import PageHeading from '../components/PageHeading'
import { copyText } from '../utils/clipboard'
import {
  JUNIT4_RESULT_WRITER,
  JUNIT4_RULE,
  JUNIT4_RUNNER,
  JUNIT5_RESULT_WRITER,
  JUNIT5_UPLOADER,
  REPORTER_CLIENT,
  TESTNG_RESULT_WRITER,
  TESTNG_UPLOADER,
} from './helpCode'

const { Paragraph, Text, Title } = Typography

const JUNIT5_DEPS = String.raw`<dependencies>
    <dependency>
        <groupId>io.qameta.allure</groupId>
        <artifactId>allure-junit5</artifactId>
        <version>2.25.0</version>
        <scope>test</scope>
    </dependency>
    <dependency>
        <groupId>org.junit.platform</groupId>
        <artifactId>junit-platform-launcher</artifactId>
        <version>1.10.2</version>
        <scope>test</scope>
    </dependency>
    <dependency>
        <groupId>io.rest-assured</groupId>
        <artifactId>rest-assured</artifactId>
        <version>5.4.0</version>
        <scope>test</scope>
    </dependency>
</dependencies>`

const JUNIT4_DEPS = String.raw`<dependencies>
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
</dependencies>`

const TESTNG_DEPS = String.raw`<dependencies>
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
</dependencies>`

const PLUGIN_JUNIT5_DEPS = String.raw`<dependencies>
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
</dependencies>`

const PLUGIN_JUNIT4_DEPS = String.raw`<dependencies>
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
</dependencies>`

const PLUGIN_TESTNG_DEPS = String.raw`<dependencies>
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
</dependencies>`

const PLUGIN_SETTINGS = String.raw`<systemPropertyVariables>
    <reporter.enabled>true</reporter.enabled>
    <reporter.api>http://reporter.internal:3001</reporter.api>
    <reporter.project>cwi</reporter.project>
    <reporter.environment>dso</reporter.environment>
</systemPropertyVariables>`

const PLUGIN_JUNIT4_BASE = String.raw`import com.example.reporter.junit4.ReportingRunner;
import org.junit.runner.RunWith;

@RunWith(ReportingRunner.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}`

const PLUGIN_JUNIT4_RULE_BASE = String.raw`import com.example.reporter.junit4.ReporterRule;
import org.junit.Rule;

public class LoginTest {
    @Rule
    public final ReporterRule reporter = new ReporterRule();
}`

const PLUGIN_JUNIT5_ALLURE_PROPERTIES = 'junit.jupiter.extensions.autodetection.enabled=true'

const JUNIT5_SERVICE = 'com.example.reporting.junit5.AllureResultsUploader'

const TESTNG_SERVICE = String.raw`com.example.reporting.testng.ResultWriter
com.example.reporting.testng.AllureResultsUploader`

const JUNIT5_BASE = String.raw`import com.example.reporting.junit5.ResultWriter;
import org.junit.jupiter.api.extension.ExtendWith;

@ExtendWith(ResultWriter.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}`

const JUNIT4_BASE = String.raw`import com.example.reporting.junit4.ReportingRunner;
import org.junit.runner.RunWith;

@RunWith(ReportingRunner.class)
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}`

const TESTNG_LISTENERS = String.raw`import com.example.reporting.testng.AllureResultsUploader;
import com.example.reporting.testng.ResultWriter;
import org.testng.annotations.Listeners;

@Listeners({ResultWriter.class, AllureResultsUploader.class})
public abstract class BaseTest {
    // все тесты проекта наследуются от этого класса
}`

const JUNIT4_RULE_BASE = String.raw`import com.example.reporting.ReporterClient;
import com.example.reporting.junit4.ReporterRule;
import org.junit.AfterClass;
import org.junit.BeforeClass;
import org.junit.Rule;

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
}`

const TESTNG_XML = String.raw`<listeners>
    <listener class-name="com.example.reporting.testng.ResultWriter"/>
    <listener class-name="com.example.reporting.testng.AllureResultsUploader"/>
</listeners>`

const CHECK_CURL = String.raw`# в CI используйте origin=ci
cd target/allure-results && zip -r ../allure-results.zip . && cd ../..
curl -X POST "http://localhost:3001/api/allure/import?environment=dso&projectName=cwi&origin=local&fileName=allure-results.zip" \
  -H "Content-Type: application/zip" \
  --data-binary @target/allure-results.zip`

const CI_SETTINGS = `<systemPropertyVariables>
    <reporter.api>http://reporter.internal:3001</reporter.api>
    <reporter.environment>dso</reporter.environment>
    <reporter.project>cwi</reporter.project>
    <reporter.launch>\${env.BUILD_NUMBER}</reporter.launch>
    <reporter.batch>25</reporter.batch>
    <reporter.allure>true</reporter.allure>
    <reporter.origin>ci</reporter.origin>
</systemPropertyVariables>`

const JUNIT5_BUNDLE = [
  { file: 'pom.xml — добавьте зависимости (scope test)', code: JUNIT5_DEPS },
  { file: 'src/test/java/com/example/reporting/ReporterClient.java', code: REPORTER_CLIENT },
  { file: 'src/test/java/com/example/reporting/junit5/ResultWriter.java', code: JUNIT5_RESULT_WRITER },
  { file: 'src/test/java/com/example/reporting/junit5/AllureResultsUploader.java', code: JUNIT5_UPLOADER },
  { file: 'src/test/resources/META-INF/services/org.junit.platform.launcher.TestExecutionListener', code: JUNIT5_SERVICE },
  { file: 'BaseTest.java — пример регистрации', code: JUNIT5_BASE },
]

const JUNIT4_BUNDLE = [
  { file: 'pom.xml — добавьте зависимости (scope test)', code: JUNIT4_DEPS },
  { file: 'src/test/java/com/example/reporting/ReporterClient.java', code: REPORTER_CLIENT },
  { file: 'src/test/java/com/example/reporting/junit4/ResultWriter.java', code: JUNIT4_RESULT_WRITER },
  { file: 'src/test/java/com/example/reporting/junit4/ReportingRunner.java', code: JUNIT4_RUNNER },
  { file: 'BaseTest.java — пример регистрации', code: JUNIT4_BASE },
]

const TESTNG_BUNDLE = [
  { file: 'pom.xml — добавьте зависимости (scope test)', code: TESTNG_DEPS },
  { file: 'src/test/java/com/example/reporting/ReporterClient.java', code: REPORTER_CLIENT },
  { file: 'src/test/java/com/example/reporting/testng/ResultWriter.java', code: TESTNG_RESULT_WRITER },
  { file: 'src/test/java/com/example/reporting/testng/AllureResultsUploader.java', code: TESTNG_UPLOADER },
  { file: 'src/test/resources/META-INF/services/org.testng.ITestNGListener', code: TESTNG_SERVICE },
]


const properties = [
  { key: 'reporter.api', value: 'http://localhost:3001', meaning: 'Адрес API без /api на конце.' },
  { key: 'reporter.project', value: 'cwi (ручной) / обязателен в плагине', meaning: 'Имя проекта (workspace), в который пишутся запуски.' },
  { key: 'reporter.environment', value: 'DSO (ручной) / обязателен в плагине', meaning: 'Окружение: circuit формы и environment импорта; должно совпадать с окружением периода.' },
  { key: 'reporter.launch', value: 'случайный UUID на JVM', meaning: 'Идентификатор прогона; в CI передавайте номер сборки, чтобы один прогон имел один launchId.' },
  { key: 'reporter.batch', value: '1', meaning: 'Размер пачки формы: 1 — запрос на каждый тест, N > 1 — один POST /api/results/batch на N запусков; хвост уходит на выходе JVM.' },
  { key: 'reporter.allure', value: 'true', meaning: 'Отправлять ли ZIP allure-results в POST /api/allure/import; false — только статусы формы, без шагов и вложений.' },
  { key: 'reporter.origin', value: 'ci / local (по env CI)', meaning: 'Источник прогона для «Истории запусков»; в CI задайте ci явно, локально можно не задавать.' },
  { key: 'reporter.enabled', value: 'true (только плагин)', meaning: 'Полностью выключить отправку плагином при false.' },
  { key: 'reporter.insecureTls', value: 'false (только плагин)', meaning: 'Отключить проверку TLS и разрешить HTTP-fallback, если TLS на стенде недоступен. Только для тестовых контуров.' },
  { key: 'reporter.tags', value: 'пусто (только плагин)', meaning: 'Дополнительные теги через запятую добавляются к каждому запуску.' },
  { key: 'allure.results.directory', value: 'target/allure-results', meaning: 'Каталог результатов Allure, если он нестандартный (например, build/allure-results). Плагин также проверяет build/allure-results и allure-results.' },
]

const propertyColumns = [
  { title: 'Свойство', dataIndex: 'key', width: 230, render: (value) => <Text code>{value}</Text> },
  { title: 'По умолчанию', dataIndex: 'value', width: 210, render: (value) => <Text type="secondary">{value}</Text> },
  { title: 'Назначение', dataIndex: 'meaning' },
]

function bundleText(entries) {
  return entries.map((entry) => `===== ${entry.file} =====\n${entry.code.trim()}\n`).join('\n')
}

const COLLAPSE_LINE_THRESHOLD = 12

function CodeBlock({ title, code }) {
  const { message } = App.useApp()
  const [expanded, setExpanded] = useState(false)
  const lineCount = code.split('\n').length
  const collapsible = lineCount > COLLAPSE_LINE_THRESHOLD

  const handleCopy = useCallback(async () => {
    const copied = await copyText(code)
    if (copied) message.success('Код скопирован')
    else message.error('Не удалось скопировать — выделите код вручную')
  }, [code, message])

  return (
    <div className="code-block">
      <div className="code-block-head">
        <span className="code-block-title">{title}</span>
        <Button type="text" size="small" icon={<CopyOutlined />} onClick={handleCopy} aria-label={`Скопировать ${title}`}>
          Скопировать
        </Button>
      </div>
      <div className="code-block-body">
        <pre className={collapsible ? (expanded ? 'code-block-pre-expanded' : 'code-block-pre-collapsed') : undefined}>
          <code>{code}</code>
        </pre>
        {collapsible && !expanded ? <div className="code-block-fade" aria-hidden="true" /> : null}
      </div>
      {collapsible ? (
        <div className="code-block-footer">
          <Text type="secondary" className="code-block-lines">{lineCount} строк</Text>
          <Button
            type="text"
            size="small"
            icon={expanded ? <UpOutlined /> : <DownOutlined />}
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
          >
            {expanded ? 'Свернуть' : 'Развернуть'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function CopyAllButton({ entries }) {
  const { message } = App.useApp()
  const handleCopy = useCallback(async () => {
    const copied = await copyText(bundleText(entries))
    if (copied) message.success(`Скопировано файлов: ${entries.length}`)
    else message.error('Не удалось скопировать — выделите код вручную')
  }, [entries, message])

  return (
    <Button type="primary" icon={<CopyOutlined />} onClick={handleCopy}>
      {`Скопировать весь код (${entries.length})`}
    </Button>
  )
}

function IntegrationTab({ title, description, entries, extra }) {
  return (
    <>
      <Title level={4}>{title}</Title>
      <Paragraph type="secondary">{description}</Paragraph>
      <div className="help-bundle-actions">
        <Paragraph type="secondary">
          Кнопка копирует все файлы вкладки одним текстом: каждый блок начинается с пути, по
          которому его нужно сохранить.
        </Paragraph>
        <CopyAllButton entries={entries} />
      </div>
      {entries.map((entry) => <CodeBlock key={entry.file} title={entry.file} code={entry.code} />)}
      {extra}
    </>
  )
}

function IntegrationMethods({ manual, plugin }) {
  return (
    <Tabs
      className="help-method-tabs"
      size="small"
      defaultActiveKey="manual"
      items={[
        { key: 'manual', label: 'Ручное подключение', children: manual },
        { key: 'plugin', label: 'Через плагин', children: plugin },
      ]}
    />
  )
}

function PluginTab({ title, description, dependency, registration, archive }) {
  return (
    <>
      <Title level={4}>{title}</Title>
      <Paragraph type="secondary">{description}</Paragraph>
      <Alert
        className="help-plugin-alert"
        type="warning"
        showIcon
        message="Не используйте плагин и ручной клиент одновременно"
        description="Удалите из проекта скопированные ReporterClient, ResultWriter, uploader и их регистрацию — иначе каждый тест уйдёт в Reporter дважды."
      />
      <Title level={5}>Maven-зависимость</Title>
      <Paragraph type="secondary">
        Ниже — адаптер ReporterSdk и опциональный Allure-адаптер для архива. Артефакты должны быть
        опубликованы в Maven-репозитории компании; координаты ниже — пример для текущей версии SDK.
        Зависимости JUnit/TestNG у проекта остаются своими.
      </Paragraph>
      <CodeBlock title="pom.xml — адаптер ReporterSdk и Allure (опционально)" code={dependency} />
      {registration}
      <Title level={5}>Настройки Reporter</Title>
      <Paragraph type="secondary">
        В плагине <Text code>reporter.project</Text> и <Text code>reporter.environment</Text>{' '}
        обязательны: без них отправка отключена. Свойства должны попасть в forked JVM тестов.
      </Paragraph>
      <CodeBlock title="pom.xml — минимальные systemPropertyVariables" code={PLUGIN_SETTINGS} />
      {archive}
    </>
  )
}

function JUnit5Extra() {
  return (
    <details className="help-details">
      <summary>Можно включить ResultWriter без @ExtendWith — глобально</summary>
      <Paragraph type="secondary">
        В <Text code>src/test/resources/junit-platform.properties</Text> добавьте{' '}
        <Text code>junit.jupiter.extensions.autodetection.enabled=true</Text>, а в{' '}
        <Text code>META-INF/services/org.junit.jupiter.api.extension.Extension</Text> — строку{' '}
        <Text code>com.example.reporting.junit5.ResultWriter</Text>.
      </Paragraph>
    </details>
  )
}

function JUnit4Extra() {
  return (
    <details className="help-details">
      <summary>Если у классов уже есть свой @RunWith (Parameterized, Suite, Mockito)</summary>
      <Paragraph type="secondary">
        Раннер занят другим фреймворком — используйте <Text code>TestRule</Text>: правило оборачивает
        каждый тест, а отправка архива планируется из <Text code>@AfterClass</Text> и выполняется
        на выходе JVM.
      </Paragraph>
      <CodeBlock title="src/test/java/com/example/reporting/junit4/ReporterRule.java" code={JUNIT4_RULE} />
      <CodeBlock title="BaseTest.java — регистрация через @Rule и @AfterClass" code={JUNIT4_RULE_BASE} />
    </details>
  )
}

function TestNgExtra() {
  return (
    <details className="help-details">
      <summary>Регистрация через @Listeners или testng.xml</summary>
      <Paragraph type="secondary">
        Вместо файла ServiceLoader можно явно перечислить слушатели в базовом классе или в{' '}
        <Text code>testng.xml</Text>.
      </Paragraph>
      <CodeBlock title="BaseTest.java — регистрация слушателей" code={TESTNG_LISTENERS} />
      <CodeBlock title="testng.xml — блок listeners" code={TESTNG_XML} />
    </details>
  )
}


export default function HelpPage({ navigate }) {
  return (
    <>
      <PageHeading
        eyebrow="ДОКУМЕНТАЦИЯ"
        title="Как подключить отчёт"
        description="Отправка результатов из тестового проекта: JUnit 5, JUnit 4 и TestNG. Выберите фреймворк и способ — вручную или через готовый плагин ReporterSdk."
        action={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate({ page: 'periods' })}>К периодам</Button>}
      />

      <Alert
        className="help-alert"
        type="info"
        showIcon
        message="JUnit 5, JUnit 4 и TestNG: ручное подключение или плагин ReporterSdk"
        description="В каждом фреймворке — две вкладки. Ручной режим: скопируйте код и файлы в проект. Плагин: добавьте Maven-зависимость адаптера и настройте свойства Reporter. Одновременно оба способа не используйте. Для ручного клиента Java по умолчанию: http://localhost:3001, проект cwi, окружение DSO; в плагине reporter.project и reporter.environment обязательны."
      />

      <Card className="help-card">
        <Title level={4}>Два канала отправки</Title>
        <div className="help-two-channels">
          <div className="help-channel">
            <h4>Статусы: <code>POST /api/results</code></h4>
            <p>
              Форма на каждый тест или пачкой: путь, статус, владелец, время, теги и сообщение об ошибке.
              Строка запуска появляется в отчёте сразу после теста, а при <Text code>reporter.batch</Text> —
              после отправки пачки.
            </p>
          </div>
          <div className="help-channel">
            <h4>Детализация: <code>POST /api/allure/import</code></h4>
            <p>
              Один ZIP папки allure-results на JVM, в конце прогона: шаги, скриншоты, параметры и стектрейс.
              Сервер склеивает архив с уже отправленной строкой по пути, окружению и времени старта ±10 с.
            </p>
          </div>
        </div>
        <Paragraph type="secondary" className="help-note">
          Нужен только канал «форма»? Задайте <Text code>-Dreporter.allure=false</Text> — ZIP не
          собирается и не отправляется, строки запусков и статусы приходят как обычно.
        </Paragraph>
        <Paragraph type="secondary" className="help-note">
          Отправку архива планирует <Text code>ReporterClient.scheduleAllureArchive</Text> — один
          shutdown hook на JVM. Поэтому один прогон даёт один <Text code>POST /api/allure/import</Text>,
          даже если Surefire перезапускал упавшие тесты или в XML несколько suite. Если включена
          пачка формы, тот же хук сначала отправляет её остаток, а затем архив — иначе импорт не нашёл
          бы уже созданные строки.
        </Paragraph>
        <Paragraph type="secondary" className="help-note">
          Импорт архива сам регистрирует тест в каталоге. Если проект отправляет только статусы,
          каталог периода соберёт путь автоматически при открытии «Каталога тестов» — достаточно,
          чтобы запуск попадал в окно дат периода и шёл с тем же <Text code>Circuit</Text>.
        </Paragraph>
        <Paragraph type="secondary" className="help-note">
          Источник прогона: архивы из CI отправляйте с <Text code>origin=ci</Text>, локальные — с{' '}
          <Text code>origin=local</Text>. В «Истории запусков» источник отображается и фильтруется;
          при загрузке архива через веб-интерфейс его можно выбрать в форме.
        </Paragraph>
        <Paragraph type="secondary" className="help-note">
          В ручном клиенте HTTPS стенда с самоподписанным сертификатом работает без настройки:
          клиент создаёт REST Assured с <Text code>relaxedHTTPSValidation()</Text>. В плагине
          проверка TLS включена по умолчанию: для самоподписанного сертификата задайте{' '}
          <Text code>reporter.insecureTls=true</Text>. Этот же режим разрешает fallback на HTTP,
          если TLS на стенде недоступен; HTTPS без сертификата на сервере невозможен.
        </Paragraph>
      </Card>

      <Card className="help-card">
        <Tabs
          defaultActiveKey="junit5"
          items={[
            {
              key: 'junit5',
              label: 'JUnit 5',
              children: (
                <IntegrationMethods
                  manual={(
                    <IntegrationTab
                      title="JUnit 5"
                      description="ResultWriter отправляет статус на каждый тест или пачкой (reporter.batch); AllureResultsUploader — один архив при завершении JVM, после всех ретраев Surefire."
                      entries={JUNIT5_BUNDLE}
                      extra={<JUnit5Extra />}
                    />
                  )}
                  plugin={(
                    <PluginTab
                      title="JUnit 5"
                      description="Готовый адаптер ReporterSdk: listener загружается JUnit Platform автоматически, код тестов менять не нужно. Нужны Maven-зависимость и настройки Reporter."
                      dependency={PLUGIN_JUNIT5_DEPS}
                      registration={(
                        <>
                          <Title level={5}>Регистрация</Title>
                          <Paragraph type="secondary">
                            Дополнительная регистрация не нужна:{' '}
                            <Text code>reporter-junit5</Text> содержит ServiceLoader-провайдер{' '}
                            <Text code>TestExecutionListener</Text>. Старые{' '}
                            <Text code>@ExtendWith</Text> и <Text code>META-INF/services</Text> для
                            ручного <Text code>ResultWriter</Text>/uploader удалите.
                          </Paragraph>
                        </>
                      )}
                      archive={(
                        <>
                          <Title level={5}>Allure</Title>
                          <Paragraph type="secondary">
                            Для архива и шагов добавьте <Text code>allure-junit5</Text> (в примере
                            выше) и включите автодетект extension:
                          </Paragraph>
                          <CodeBlock
                            title="src/test/resources/junit-platform.properties"
                            code={PLUGIN_JUNIT5_ALLURE_PROPERTIES}
                          />
                          <Paragraph type="secondary">
                            Либо добавьте <Text code>@ExtendWith(AllureJunit5.class)</Text> на
                            базовый класс. Это относится к Allure; listener Reporter загружается
                            независимо.
                          </Paragraph>
                        </>
                      )}
                    />
                  )}
                />
              ),
            },
            {
              key: 'junit4',
              label: 'JUnit 4',
              children: (
                <IntegrationMethods
                  manual={(
                    <IntegrationTab
                      title="JUnit 4"
                      description="ReportingRunner регистрирует RunListener и планирует архив в testRunFinished, а ZIP уходит на выходе JVM. Один класс-раннер — и оба канала работают."
                      entries={JUNIT4_BUNDLE}
                      extra={<JUnit4Extra />}
                    />
                  )}
                  plugin={(
                    <PluginTab
                      title="JUnit 4"
                      description="Готовый адаптер ReporterSdk: одна регистрация на базовом классе (ReportingRunner) или ReporterRule для классов со своим @RunWith. Остальное — Maven-зависимость и настройки."
                      dependency={PLUGIN_JUNIT4_DEPS}
                      registration={(
                        <>
                          <Title level={5}>Регистрация</Title>
                          <Paragraph type="secondary">
                            У JUnit 4 нет ServiceLoader для RunListener. Добавьте одну регистрацию
                            на базовом классе:
                          </Paragraph>
                          <CodeBlock title="BaseTest.java — ReportingRunner" code={PLUGIN_JUNIT4_BASE} />
                          <details className="help-details">
                            <summary>Если у классов уже есть свой @RunWith (Parameterized, Suite, Mockito)</summary>
                            <Paragraph type="secondary">
                              Используйте <Text code>ReporterRule</Text> — правило оборачивает
                              каждый тест:
                            </Paragraph>
                            <CodeBlock
                              title="LoginTest.java — ReporterRule"
                              code={PLUGIN_JUNIT4_RULE_BASE}
                            />
                          </details>
                        </>
                      )}
                      archive={(
                        <>
                          <Title level={5}>Allure</Title>
                          <Paragraph type="secondary">
                            Плагин не регистрирует Allure. Оставьте существующую регистрацию{' '}
                            <Text code>AllureJunit4</Text> (Surefire listener или собственный
                            runner). Если раньше её добавлял ручной{' '}
                            <Text code>ReportingRunner</Text>, перенесите регистрацию Allure
                            отдельно.
                          </Paragraph>
                        </>
                      )}
                    />
                  )}
                />
              ),
            },
            {
              key: 'testng',
              label: 'TestNG',
              children: (
                <IntegrationMethods
                  manual={(
                    <IntegrationTab
                      title="TestNG"
                      description="ResultWriter (ITestListener) отправляет статусы (на каждый тест или пачкой), AllureResultsUploader (ISuiteListener) планирует архив в конце suite; ZIP уходит один раз на JVM. Слушатели подхватываются автоматически."
                      entries={TESTNG_BUNDLE}
                      extra={<TestNgExtra />}
                    />
                  )}
                  plugin={(
                    <PluginTab
                      title="TestNG"
                      description="Готовый адаптер ReporterSdk: TestNG сам загружает listener через ServiceLoader; testng.xml, @Listeners и META-INF/services добавлять не нужно."
                      dependency={PLUGIN_TESTNG_DEPS}
                      registration={(
                        <>
                          <Title level={5}>Регистрация</Title>
                          <Paragraph type="secondary">
                            Дополнительная регистрация не нужна:{' '}
                            <Text code>reporter-testng</Text> подключается как{' '}
                            <Text code>ITestNGListener</Text> через ServiceLoader. Старые слушатели
                            из <Text code>testng.xml</Text>, <Text code>@Listeners</Text> и{' '}
                            <Text code>META-INF/services</Text> удалите.
                          </Paragraph>
                        </>
                      )}
                      archive={(
                        <>
                          <Title level={5}>Allure</Title>
                          <Paragraph type="secondary">
                            Для архива добавьте <Text code>allure-testng</Text>. Свежие версии сами
                            регистрируют <Text code>AllureTestNg</Text> через ServiceLoader; если{' '}
                            <Text code>allure-results</Text> пуст, зарегистрируйте его вручную как
                            раньше.
                          </Paragraph>
                        </>
                      )}
                    />
                  )}
                />
              ),
            },
          ]}
        />
      </Card>

      <Card className="help-card" title="Настройки (system properties)">
        <Table rowKey="key" columns={propertyColumns} dataSource={properties} pagination={false} size="small" />
        <Paragraph type="secondary" className="help-note">
          Значения <Text code>cwi</Text>/<Text code>DSO</Text> относятся к ручному клиенту. В
          плагине <Text code>reporter.project</Text> и <Text code>reporter.environment</Text>{' '}
          обязательны; свойства с пометкой «только плагин» ручной клиент не читает.
        </Paragraph>
        <Paragraph type="secondary" className="help-note">
          В IDE задайте их в VM options конфигурации запуска, в CI — через{' '}
          <Text code>systemPropertyVariables</Text> Surefire или <Text code>systemProperty</Text> Gradle:
        </Paragraph>
        <CodeBlock title="pom.xml — surefire systemPropertyVariables" code={CI_SETTINGS} />
      </Card>

      <Card className="help-card" title="Проверка подключения">
        <Paragraph>
          После прогона в консоли появится строка{' '}
          <Text code>[reporter] POST /api/allure/import: {'{'}...{'}'}</Text> с полями{' '}
          <Text code>imported</Text>, <Text code>enriched</Text> и <Text code>warnings</Text>.
          При <Text code>reporter.batch</Text> &gt; 1 отклонённая часть пачки печатается строкой{' '}
          <Text code>[reporter] POST /api/results/batch: rejected N of M runs</Text> (валидные
          запуски при этом сохранены). Архив можно проверить и вручную:
        </Paragraph>
        <CodeBlock title="bash — проверка архива вручную" code={CHECK_CURL} />
        <Paragraph type="secondary" className="help-note">
          Каждый загруженный архив появляется в «Истории запусков» и открывается как отчёт своего
          прогона. Запуски не видны в отчёте периода — почти всегда не совпадает{' '}
          <Text code>environment</Text> (должен совпадать с окружением периода) или путь не в каталоге.
          Остальные ошибки — 429 (чаще 2 импортов в 10 секунд), 400 на zip и лимит 512 МиБ.
        </Paragraph>
      </Card>
    </>
  )
}
