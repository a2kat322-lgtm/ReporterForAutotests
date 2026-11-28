-- Period and Report windows may now carry a time of day.
-- The columns are nullable: NULL keeps the whole-day meaning of a boundary, so
-- existing rows and date-only clients are understood exactly as before.
ALTER TABLE "Period"
  ADD COLUMN IF NOT EXISTS "startedAtTime" TIME,
  ADD COLUMN IF NOT EXISTS "endedAtTime" TIME;

ALTER TABLE "Report"
  ADD COLUMN IF NOT EXISTS "startTime" TIME,
  ADD COLUMN IF NOT EXISTS "endTime" TIME;
