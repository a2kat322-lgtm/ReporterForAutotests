-- Rename the Phase entity to Period across the schema.
-- Only names change: rows, relations and defaults are preserved.
ALTER TABLE "Phase" RENAME TO "Period";
ALTER TABLE "Report" RENAME COLUMN "phaseId" TO "periodId";

ALTER TABLE "Period" RENAME CONSTRAINT "Phase_pkey" TO "Period_pkey";
ALTER TABLE "Period" RENAME CONSTRAINT "Phase_workspaceId_fkey" TO "Period_workspaceId_fkey";
ALTER TABLE "Period" RENAME CONSTRAINT "Phase_environment_lowercase_check" TO "Period_environment_lowercase_check";
ALTER TABLE "Report" RENAME CONSTRAINT "Report_phaseId_fkey" TO "Report_periodId_fkey";

ALTER INDEX "Phase_createdAt_idx" RENAME TO "Period_createdAt_idx";
ALTER INDEX "Phase_workspaceId_idx" RENAME TO "Period_workspaceId_idx";
ALTER INDEX "Report_phaseId_name_key" RENAME TO "Report_periodId_name_key";
ALTER INDEX "Report_phaseId_createdAt_idx" RENAME TO "Report_periodId_createdAt_idx";
ALTER INDEX "Report_phaseId_startDate_endDate_idx" RENAME TO "Report_periodId_startDate_endDate_idx";

ALTER SEQUENCE "Phase_id_seq" RENAME TO "Period_id_seq";
