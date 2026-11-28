-- The schedule cadence is narrowed to "daily" and "weekdays" (Mon–Fri).
-- Weekly/monthly values are collapsed to daily before the CHECK changes, so the
-- migration stays safe for a database that already used those values; the
-- cadence detail columns have no meaning anymore and are dropped.
UPDATE "ReportSchedule"
SET "frequency" = 'daily'
WHERE "frequency" NOT IN ('daily', 'weekdays');

ALTER TABLE "ReportSchedule"
  DROP CONSTRAINT IF EXISTS "ReportSchedule_weekday_check",
  DROP CONSTRAINT IF EXISTS "ReportSchedule_day_of_month_check",
  DROP CONSTRAINT IF EXISTS "ReportSchedule_weekday_range_check",
  DROP CONSTRAINT IF EXISTS "ReportSchedule_day_of_month_range_check",
  DROP CONSTRAINT IF EXISTS "ReportSchedule_frequency_check",
  DROP COLUMN IF EXISTS "weekday",
  DROP COLUMN IF EXISTS "dayOfMonth",
  ADD CONSTRAINT "ReportSchedule_frequency_check" CHECK ("frequency" IN ('daily', 'weekdays'));
