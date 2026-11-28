-- Automatic report creation: at most one schedule per test period.
-- The in-process runner (ReportScheduleRunner) selects due rows and creates a
-- report for the window that ends at the scheduled occurrence, then moves
-- `nextRunAt` forward. `lastRunAt`/`lastReportId`/`lastError` feed the UI state.
CREATE TABLE IF NOT EXISTS "ReportSchedule" (
  "id" BIGSERIAL PRIMARY KEY,
  "periodId" BIGINT NOT NULL UNIQUE REFERENCES "Period"("id") ON DELETE CASCADE,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  -- daily | weekly | monthly (validated again in the API DTO).
  "frequency" TEXT NOT NULL,
  -- Wall clock in APP_TIME_ZONE, the same zone the period windows use.
  "timeOfDay" TIME NOT NULL,
  -- ISO weekday 1 = Monday ... 7 = Sunday; only for the weekly frequency.
  "weekday" SMALLINT,
  -- 1..31; months without the day are skipped; only for the monthly frequency.
  "dayOfMonth" SMALLINT,
  -- Length of the report window in hours: the report covers the previous N hours.
  "windowHours" INTEGER NOT NULL,
  -- Report name template with {date}, {time} and {period} placeholders.
  "nameTemplate" VARCHAR(200) NOT NULL,
  "nextRunAt" TIMESTAMPTZ(3) NOT NULL,
  "lastRunAt" TIMESTAMPTZ(3),
  "lastReportId" BIGINT REFERENCES "Report"("id") ON DELETE SET NULL,
  "lastError" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "ReportSchedule_frequency_check" CHECK ("frequency" IN ('daily', 'weekly', 'monthly')),
  CONSTRAINT "ReportSchedule_weekday_check" CHECK (("frequency" = 'weekly') = ("weekday" IS NOT NULL)),
  CONSTRAINT "ReportSchedule_day_of_month_check"
    CHECK (("frequency" = 'monthly') = ("dayOfMonth" IS NOT NULL)),
  CONSTRAINT "ReportSchedule_weekday_range_check"
    CHECK ("weekday" IS NULL OR "weekday" BETWEEN 1 AND 7),
  CONSTRAINT "ReportSchedule_day_of_month_range_check"
    CHECK ("dayOfMonth" IS NULL OR "dayOfMonth" BETWEEN 1 AND 31),
  CONSTRAINT "ReportSchedule_window_hours_check" CHECK ("windowHours" BETWEEN 1 AND 720)
);

CREATE INDEX IF NOT EXISTS "ReportSchedule_nextRunAt_idx"
  ON "ReportSchedule" ("enabled", "nextRunAt");
