-- `@DisplayName` is optional: it can be put on a test method (the test title)
-- or on the test class (the title of the class node in the Allure tree).
-- Keep both on the hot run row so report/launch queries need no extra join.
ALTER TABLE "TestResult"
    ADD COLUMN IF NOT EXISTS "displayName" VARCHAR(300),
    ADD COLUMN IF NOT EXISTS "classDisplayName" VARCHAR(200);
