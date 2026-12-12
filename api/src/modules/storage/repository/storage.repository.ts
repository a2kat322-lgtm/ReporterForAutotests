import { Injectable } from '@nestjs/common'
import { sql } from 'drizzle-orm'
import { DatabaseService } from '../../../common/database/database.service'
import { COMPACTION_TABLES, StorageDatabaseUsage, StorageDetailUsage, StorageRunUsage } from '../dto/storage-usage'

/**
 * Rows are rewritten/deleted in batches so one huge workspace does not hold a
 * single long transaction (and does not lock the table for imports).
 */
const PURGE_BATCH = 2000

/** A detail row still carries the Allure payload and is worth rewriting. */
const PAYLOAD_PRESENT = sql`(
  d."steps" <> '[]'::jsonb
  OR d."beforeSteps" <> '[]'::jsonb
  OR d."afterSteps" <> '[]'::jsonb
  OR d."attachments" <> '[]'::jsonb
  OR d."parameters" <> '[]'::jsonb
  OR d."links" <> '[]'::jsonb
  OR d."statusDetails" IS NOT NULL
)`

const PAYLOAD_BYTES = sql`(
  COALESCE(pg_column_size(d."steps"), 0)
  + COALESCE(pg_column_size(d."beforeSteps"), 0)
  + COALESCE(pg_column_size(d."afterSteps"), 0)
  + COALESCE(pg_column_size(d."attachments"), 0)
  + COALESCE(pg_column_size(d."parameters"), 0)
  + COALESCE(pg_column_size(d."links"), 0)
  + COALESCE(pg_column_size(d."statusDetails"), 0)
)`

interface RunUsageRow {
  count: bigint
  bytes: bigint
  olderCount: bigint
  olderBytes: bigint
  oldestStart: Date | null
  newestStart: Date | null
}

interface DetailUsageRow {
  count: bigint
  payloadCount: bigint
  withSteps: bigint
  messageBytes: bigint
  payloadBytes: bigint
  stepsBytes: bigint
  attachmentsBytes: bigint
  parametersBytes: bigint
  linksBytes: bigint
  statusDetailsBytes: bigint
  olderCount: bigint
  olderPayloadCount: bigint
  olderMessageBytes: bigint
  olderPayloadBytes: bigint
}

interface PurgeIdRow {
  id: bigint
}

interface DatabaseUsageRow {
  name: string
  bytes: bigint
  runsTableBytes: bigint
  detailsTableBytes: bigint
  launchesTableBytes: bigint
}

/**
 * Storage accounting and cleanup for one workspace.
 *
 * PostgreSQL has no per-workspace relation size, so the figures are sums of
 * `pg_column_size` over the workspace's rows: an estimate of the stored values
 * without table pages and indexes. The split is the one the purge uses: run
 * rows and failure text stay, the Allure payload is what `details` frees.
 */
@Injectable()
export class StorageRepository {
  constructor(private readonly database: DatabaseService) {}

  async usage(workspaceId: bigint, before: Date | null): Promise<{ runs: StorageRunUsage; details: StorageDetailUsage }> {
    const [runRows, detailRows] = await Promise.all([
      this.runUsage(workspaceId, before),
      this.detailUsage(workspaceId, before),
    ])
    return {
      runs: this.toRunUsage(runRows, Boolean(before)),
      details: this.toDetailUsage(detailRows, Boolean(before)),
    }
  }

  /**
   * Physical size of the database and of the three result tables, indexes and
   * TOAST included. These figures are global and stay flat after a purge until
   * `storage:compact` (`VACUUM FULL`) rewrites the tables.
   */
  async databaseUsage(): Promise<StorageDatabaseUsage> {
    const rows = await this.database.rows<DatabaseUsageRow>(sql`
      SELECT current_database() AS "name",
             pg_database_size(current_database())::bigint AS "bytes",
             COALESCE(pg_total_relation_size(to_regclass('"TestResult"')), 0)::bigint AS "runsTableBytes",
             COALESCE(pg_total_relation_size(to_regclass('"TestResultDetail"')), 0)::bigint AS "detailsTableBytes",
             COALESCE(pg_total_relation_size(to_regclass('"AllureLaunch"')), 0)::bigint AS "launchesTableBytes"
    `)
    const row = rows[0]
    return {
      name: row?.name ?? '',
      bytes: Number(row?.bytes ?? 0),
      runsTableBytes: Number(row?.runsTableBytes ?? 0),
      detailsTableBytes: Number(row?.detailsTableBytes ?? 0),
      launchesTableBytes: Number(row?.launchesTableBytes ?? 0),
    }
  }

  /**
   * Rewrites the two result tables (heap, TOAST and indexes) to return the
   * space freed by a purge to the operating system. `VACUUM FULL` cannot run
   * inside a transaction, so it is one statement per table; it takes an
   * `ACCESS EXCLUSIVE` lock for the whole rewrite.
   */
  async compactTables(): Promise<void> {
    for (const table of COMPACTION_TABLES) {
      await this.database.run(sql.raw(`VACUUM (FULL, ANALYZE) "${table}"`))
    }
  }

  /**
   * Strips the cold payload of detail rows whose run is older than `before`.
   * The failure `message` is intentionally kept: report tables show it, and
   * the payload (steps, screenshots metadata, parameters, links, trace) is
   * what takes the space.
   */
  async clearDetails(workspaceId: bigint, before: Date | null): Promise<number> {
    let lastId = 0n
    let cleared = 0

    for (;;) {
      const rows = await this.database.rows<PurgeIdRow>(sql`
        WITH batch AS (
          SELECT d."resultId" AS id
          FROM "TestResultDetail" d
          JOIN "TestResult" r ON r."id" = d."resultId"
          WHERE r."workspaceId" = ${workspaceId}
            ${before ? sql`AND r."startDate" < ${before}` : sql``}
            AND d."resultId" > ${lastId}
            AND ${PAYLOAD_PRESENT}
          ORDER BY d."resultId"
          LIMIT ${PURGE_BATCH}
        )
        UPDATE "TestResultDetail" d
        SET "steps" = '[]'::jsonb,
            "beforeSteps" = '[]'::jsonb,
            "afterSteps" = '[]'::jsonb,
            "attachments" = '[]'::jsonb,
            "parameters" = '[]'::jsonb,
            "links" = '[]'::jsonb,
            "statusDetails" = NULL
        FROM batch
        WHERE d."resultId" = batch.id
        RETURNING d."resultId" AS id
      `)
      if (!rows.length) break
      cleared += rows.length
      lastId = maxId(rows, lastId)
      if (rows.length < PURGE_BATCH) break
    }

    return cleared
  }

  /**
   * Deletes run rows (detail rows cascade) and, afterwards, launch-history rows
   * that no longer have a single run. A launch that still owns a run is kept so
   * the history page does not show dead links.
   */
  async deleteRuns(workspaceId: bigint, before: Date | null): Promise<{ runs: number; launches: number }> {
    let lastId = 0n
    let deleted = 0

    for (;;) {
      const rows = await this.database.rows<PurgeIdRow>(sql`
        WITH batch AS (
          SELECT r."id" AS id
          FROM "TestResult" r
          WHERE r."workspaceId" = ${workspaceId}
            ${before ? sql`AND r."startDate" < ${before}` : sql``}
            AND r."id" > ${lastId}
          ORDER BY r."id"
          LIMIT ${PURGE_BATCH}
        )
        DELETE FROM "TestResult" r
        USING batch
        WHERE r."id" = batch.id
        RETURNING r."id" AS id
      `)
      if (!rows.length) break
      deleted += rows.length
      lastId = maxId(rows, lastId)
      if (rows.length < PURGE_BATCH) break
    }

    const launches = await this.database.run(sql`
      DELETE FROM "AllureLaunch" l
      WHERE l."workspaceId" = ${workspaceId}
        ${before ? sql`AND l."startedAt" < ${before}` : sql``}
        AND NOT EXISTS (
          SELECT 1
          FROM "TestResult" r
          WHERE r."launchId" = l."id"
            AND r."workspaceId" = l."workspaceId"
        )
    `)

    return { runs: deleted, launches }
  }

  private async runUsage(workspaceId: bigint, before: Date | null) {
    const rows = await this.database.rows<RunUsageRow>(sql`
      SELECT count(*)::bigint AS "count",
             COALESCE(sum(pg_column_size(r.*)), 0)::bigint AS "bytes",
             count(*) FILTER (WHERE r."startDate" < ${before}::timestamptz)::bigint AS "olderCount",
             COALESCE(sum(pg_column_size(r.*)) FILTER (WHERE r."startDate" < ${before}::timestamptz), 0)::bigint AS "olderBytes",
             min(r."startDate") AS "oldestStart",
             max(r."startDate") AS "newestStart"
      FROM "TestResult" r
      WHERE r."workspaceId" = ${workspaceId}
    `)
    return rows[0]
  }

  private async detailUsage(workspaceId: bigint, before: Date | null) {
    const rows = await this.database.rows<DetailUsageRow>(sql`
      SELECT count(*)::bigint AS "count",
             count(*) FILTER (WHERE ${PAYLOAD_PRESENT})::bigint AS "payloadCount",
             count(*) FILTER (WHERE d."steps" <> '[]'::jsonb)::bigint AS "withSteps",
             COALESCE(sum(COALESCE(pg_column_size(d."message"), 0)), 0)::bigint AS "messageBytes",
             COALESCE(sum(${PAYLOAD_BYTES}) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "payloadBytes",
             COALESCE(sum(
               COALESCE(pg_column_size(d."steps"), 0)
               + COALESCE(pg_column_size(d."beforeSteps"), 0)
               + COALESCE(pg_column_size(d."afterSteps"), 0)
             ) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "stepsBytes",
             COALESCE(sum(COALESCE(pg_column_size(d."attachments"), 0)) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "attachmentsBytes",
             COALESCE(sum(COALESCE(pg_column_size(d."parameters"), 0)) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "parametersBytes",
             COALESCE(sum(COALESCE(pg_column_size(d."links"), 0)) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "linksBytes",
             COALESCE(sum(COALESCE(pg_column_size(d."statusDetails"), 0)) FILTER (WHERE ${PAYLOAD_PRESENT}), 0)::bigint AS "statusDetailsBytes",
             count(*) FILTER (WHERE r."startDate" < ${before}::timestamptz)::bigint AS "olderCount",
             count(*) FILTER (WHERE r."startDate" < ${before}::timestamptz AND ${PAYLOAD_PRESENT})::bigint AS "olderPayloadCount",
             COALESCE(sum(COALESCE(pg_column_size(d."message"), 0)) FILTER (WHERE r."startDate" < ${before}::timestamptz), 0)::bigint AS "olderMessageBytes",
             COALESCE(sum(${PAYLOAD_BYTES}) FILTER (WHERE r."startDate" < ${before}::timestamptz AND ${PAYLOAD_PRESENT}), 0)::bigint AS "olderPayloadBytes"
      FROM "TestResultDetail" d
      JOIN "TestResult" r ON r."id" = d."resultId"
      WHERE r."workspaceId" = ${workspaceId}
    `)
    return rows[0]
  }

  private toRunUsage(row: RunUsageRow | undefined, withCutoff: boolean): StorageRunUsage {
    const count = Number(row?.count ?? 0)
    const bytes = Number(row?.bytes ?? 0)
    return {
      count,
      bytes,
      oldestStart: row?.oldestStart ?? null,
      newestStart: row?.newestStart ?? null,
      older: withCutoff ? { count: Number(row?.olderCount ?? 0), bytes: Number(row?.olderBytes ?? 0) } : null,
    }
  }

  private toDetailUsage(row: DetailUsageRow | undefined, withCutoff: boolean): StorageDetailUsage {
    const messageBytes = Number(row?.messageBytes ?? 0)
    const payloadBytes = Number(row?.payloadBytes ?? 0)
    const olderMessageBytes = Number(row?.olderMessageBytes ?? 0)
    const olderPayloadBytes = Number(row?.olderPayloadBytes ?? 0)
    return {
      count: Number(row?.count ?? 0),
      bytes: messageBytes + payloadBytes,
      payloadCount: Number(row?.payloadCount ?? 0),
      withSteps: Number(row?.withSteps ?? 0),
      messageBytes,
      payloadBytes,
      breakdown: {
        stepsBytes: Number(row?.stepsBytes ?? 0),
        attachmentsBytes: Number(row?.attachmentsBytes ?? 0),
        parametersBytes: Number(row?.parametersBytes ?? 0),
        linksBytes: Number(row?.linksBytes ?? 0),
        statusDetailsBytes: Number(row?.statusDetailsBytes ?? 0),
      },
      older: withCutoff
        ? {
          count: Number(row?.olderCount ?? 0),
          bytes: olderMessageBytes + olderPayloadBytes,
          payloadCount: Number(row?.olderPayloadCount ?? 0),
          payloadBytes: olderPayloadBytes,
        }
        : null,
    }
  }
}

function maxId(rows: PurgeIdRow[], fallback: bigint): bigint {
  return rows.reduce((max, row) => (row.id > max ? row.id : max), fallback)
}
