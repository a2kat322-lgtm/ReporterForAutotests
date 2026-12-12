-- Two additions to the run card, merged into one migration.
--
-- 1. Allure containers (`*-container.json`) describe the `before`/`after`
--    fixtures of a test: `setUp`/`tearDown`, `@BeforeEach`/`@AfterEach` and
--    their nested steps. Until now the importer kept only the case steps, so
--    setup and teardown were invisible in the report card. The fixture trees
--    are stored next to `steps` (the test body) and not merged into it, so the
--    detail card can render them as separate sections. Existing rows keep
--    empty arrays: re-importing an archive fills them in.
--
-- 2. Allure Timeline groups executions by the `host` and `thread` labels of
--    every result. Store both on the hot run row: the launch page reads them
--    for all attempts of one launch in a single query. They stay nullable:
--    form-posted runs and older imports have no worker metadata, and the UI
--    falls back to interval packing for those.
--
-- `IF NOT EXISTS` keeps the migration applicable on a database where these
-- columns were already added by the two separate development migrations.

ALTER TABLE "TestResultDetail"
    ADD COLUMN IF NOT EXISTS "beforeSteps" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN IF NOT EXISTS "afterSteps" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "TestResult"
    ADD COLUMN IF NOT EXISTS "host" VARCHAR(200),
    ADD COLUMN IF NOT EXISTS "thread" VARCHAR(200);
