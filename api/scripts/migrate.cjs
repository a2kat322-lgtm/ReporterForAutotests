/*
 * Applies the SQL migrations in `api/db/migrations` in name order and records
 * them in the `_migrations` table.
 *
 * The migrations are plain SQL files, one file per change, named
 * `<timestamp>_<name>.sql`; the previous Prisma migration folders were migrated
 * to this layout without touching their SQL. A database that still has the old
 * `_prisma_migrations` table is baselined automatically: already-finished
 * migrations are copied into `_migrations`, so nothing is applied twice.
 *
 * Usage: npm --prefix api run db:migrate
 */
const fs = require('node:fs')
const path = require('node:path')
const { createPool } = require('./lib/attachments.cjs')

const MIGRATIONS_DIR = path.join(__dirname, '..', 'db', 'migrations')
// Arbitrary constant: serialises concurrent runs (e.g. two deploy jobs).
const ADVISORY_LOCK = 727_201

async function main() {
  const pool = createPool()
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK])
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_migrations" (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    // Baseline: a database migrated by the previous tool already has the schema.
    const legacy = await client.query(`SELECT to_regclass('_prisma_migrations') AS "table"`)
    if (legacy.rows[0]?.table) {
      const copied = await client.query(`
        INSERT INTO "_migrations" (name)
        SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
        ON CONFLICT (name) DO NOTHING
      `)
      if (copied.rowCount) console.log(`Учтено уже применённых миграций (baseline): ${copied.rowCount}`)
    }

    const applied = new Set((await client.query('SELECT name FROM "_migrations"')).rows.map((row) => row.name))
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort()

    let count = 0
    for (const file of files) {
      const name = path.basename(file, '.sql')
      if (applied.has(name)) continue
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO "_migrations" (name) VALUES ($1)', [name])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        error.message = `Migration ${name} failed: ${error.message}`
        throw error
      }
      count += 1
      console.log(`applied ${file}`)
    }

    console.log(count ? `Применено миграций: ${count}` : 'Новых миграций нет')
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK]).catch(() => undefined)
    client.release()
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error.message || error)
  process.exit(1)
})
