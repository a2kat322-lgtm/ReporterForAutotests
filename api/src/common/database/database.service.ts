import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import { SQL } from 'drizzle-orm'
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres'
import { PgDialect } from 'drizzle-orm/pg-core'
import { Pool, types } from 'pg'
import * as schema from './schema'

/**
 * `DATE` columns are calendar days (`Period.startedAt`, `Report.startDate`).
 * `pg` parses them as midnight in the *process* time zone, while
 * `dayStart`/`dayEnd` read the UTC parts to recover the calendar day: on a host
 * east of UTC every report window would silently shift one day back. Parse them
 * as UTC midnight so analytics does not depend on the server zone.
 */
types.setTypeParser(types.builtins.DATE, (value) => new Date(`${value}T00:00:00.000Z`))

/**
 * One PostgreSQL pool and one Drizzle client for the whole API.
 *
 * Replaces the previous `PrismaService`: no generated client, no engine
 * binary, no external downloads — `pg` connects straight to the database from
 * `DATABASE_URL`.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name)
  readonly pool: Pool
  readonly db: NodePgDatabase<typeof schema>

  constructor() {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set: the API needs a PostgreSQL connection string')
    }
    this.pool = new Pool({ connectionString })
    this.db = drizzle(this.pool, { schema })
    this.pool.on('error', (error) => this.logger.error(`Idle PostgreSQL client error: ${error.message}`))
  }

  async onModuleDestroy() {
    await this.pool.end()
  }

  /**
   * Raw SQL query. It is executed through `pg` directly (not `db.execute`), so
   * timestamps come back as `Date` — Drizzle's raw `execute` returns driver
   * strings for them.
   */
  async rows<T>(query: SQL): Promise<T[]> {
    const { sql: text, params } = new PgDialect().sqlToQuery(query)
    const result = await this.pool.query({ text, values: params })
    return result.rows as unknown as T[]
  }

  /** Raw SQL statement: returns the affected row count. */
  async run(query: SQL): Promise<number> {
    const { sql: text, params } = new PgDialect().sqlToQuery(query)
    const result = await this.pool.query({ text, values: params })
    return result.rowCount ?? 0
  }
}
