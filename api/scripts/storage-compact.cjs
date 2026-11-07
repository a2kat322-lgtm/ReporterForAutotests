/*
 * Reclaims disk space after a storage purge.
 *
 * The «Хранилище» card (POST /storage/purge) frees logical space, but
 * PostgreSQL keeps the table files: DELETE/UPDATE only mark row versions dead,
 * and VACUUM reuses their pages without returning them to the OS. VACUUM FULL
 * rewrites the table, its TOAST and all indexes into new files and drops the
 * old ones, which is the only built-in way to shrink the database.
 *
 * Consequences:
 *   - ACCESS EXCLUSIVE lock for the whole rewrite: API queries touching these
 *     tables wait, imports may fail on the lock timeout; run it in a maintenance
 *     window (or stop the API) and prefer a quiet period;
 *   - free disk space ≈ the size of the rewritten tables is required, because
 *     the new files are written before the old ones are removed;
 *   - on a multi-GB table the command can take minutes; progress is not
 *     incremental, `VACUUM FULL` is one statement;
 *   - only `TestResultDetail` and `TestResult` are rewritten. The catalog,
 *     phases, reports and the tiny `AllureLaunch` table are left alone;
 *   - `pg_repack` is an online alternative; it needs the extension installed on
 *     the server and is intentionally not part of this script.
 *
 * Usage:
 *   npm --prefix api run storage:compact          # dry run: sizes and plan
 *   npm --prefix api run storage:compact:apply    # execute VACUUM FULL
 *   node api/scripts/storage-compact.cjs --yes
 */
const { createPrismaClient, formatBytes } = require('./lib/attachments.cjs')

const TABLES = [
  { name: 'TestResultDetail', label: 'детализация запусков' },
  { name: 'TestResult', label: 'строки запусков' },
]

function parseArgs(argv) {
  const options = { apply: false, dryRun: false, help: false }
  for (const arg of argv) {
    if (arg === '--yes' || arg === '-y') options.apply = true
    else if (arg === '--dry-run' || arg === '-n') options.dryRun = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  if (options.apply && options.dryRun) throw new Error('--yes and --dry-run are mutually exclusive')
  return options
}

function printHelp() {
  console.log(`Usage: node scripts/storage-compact.cjs [options]

  --yes, -y            Actually run VACUUM (FULL, ANALYZE); without it the script is a dry run
  --dry-run, -n        Only print sizes and the plan (default)
  --help, -h           Show this help

Rewrites "TestResultDetail" and "TestResult" (heap, TOAST, indexes) to return
the space freed by a storage purge to the operating system. Takes ACCESS
EXCLUSIVE locks and needs free disk space roughly equal to the table sizes.`)
}

async function databaseSize(prisma) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT current_database() AS name,
           pg_database_size(current_database())::bigint AS bytes
  `)
  return { name: rows[0]?.name ?? '', bytes: Number(rows[0]?.bytes ?? 0) }
}

async function relationSizes(prisma, table) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT pg_total_relation_size($1::regclass)::bigint AS total,
            pg_table_size($1::regclass)::bigint AS heap,
            pg_indexes_size($1::regclass)::bigint AS indexes`,
    `"${table}"`,
  )
  const row = rows[0] ?? {}
  return {
    total: Number(row.total ?? 0),
    heap: Number(row.heap ?? 0),
    indexes: Number(row.indexes ?? 0),
  }
}

async function deadTuples(prisma) {
  const names = TABLES.map((table) => `'${table.name}'`).join(', ')
  const rows = await prisma.$queryRawUnsafe(`
    SELECT relname, n_live_tup::bigint AS live, n_dead_tup::bigint AS dead,
           last_vacuum, last_autovacuum
    FROM pg_stat_user_tables
    WHERE relname IN (${names})
  `)
  return new Map(rows.map((row) => [row.relname, {
    live: Number(row.live ?? 0),
    dead: Number(row.dead ?? 0),
    lastVacuum: row.last_vacuum,
    lastAutovacuum: row.last_autovacuum,
  }]))
}

function pad(value, width) {
  return String(value).padEnd(width)
}

function formatTime(value) {
  if (!value) return '—'
  return new Date(value).toISOString().slice(0, 16).replace('T', ' ')
}

async function printReport(database, sizes, stats) {
  console.log(`База: ${database.name} — ${formatBytes(database.bytes)} (все таблицы, индексы и TOAST)`)
  console.log('')
  console.log(`${pad('Таблица', 20)}${pad('всего', 12)}${pad('данные+TOAST', 15)}${pad('индексы', 12)}живых/мёртвых`)
  for (const table of TABLES) {
    const size = sizes.get(table.name)
    const stat = stats.get(table.name)
    console.log(
      `${pad(table.name, 20)}${pad(formatBytes(size.total), 12)}${pad(formatBytes(size.heap), 15)}${pad(formatBytes(size.indexes), 12)}`
        + `${stat ? `${stat.live} / ${stat.dead}` : '—'}`,
    )
  }
  console.log('')
  const last = TABLES.map((table) => stats.get(table.name))
    .filter(Boolean)
    .map((stat) => Math.max(
      stat.lastVacuum ? new Date(stat.lastVacuum).getTime() : 0,
      stat.lastAutovacuum ? new Date(stat.lastAutovacuum).getTime() : 0,
    ))
    .filter((value) => value > 0)
  console.log('Живые/мёртвые строки — оценка из pg_stat_user_tables.')
  if (last.length) console.log(`Последний VACUUM/autovacuum: ${formatTime(new Date(Math.max(...last)))}`)
  console.log('')
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) return printHelp()

  const prisma = createPrismaClient()
  try {
    const [database, sizes, stats] = await Promise.all([
      databaseSize(prisma),
      Promise.all(TABLES.map(async (table) => [table.name, await relationSizes(prisma, table.name)])),
      deadTuples(prisma),
    ])
    const sizeMap = new Map(sizes)
    await printReport(database, sizeMap, stats)

    const rewriteBytes = TABLES.reduce((total, table) => total + (sizeMap.get(table.name)?.total ?? 0), 0)

    if (!options.apply) {
      console.log('Dry run: ничего не изменено.')
      console.log(`План: ${TABLES.map((table) => `VACUUM (FULL, ANALYZE) "${table.name}"`).join(' → ')}`)
      console.log('')
      console.log('VACUUM FULL заблокирует эти таблицы (ACCESS EXCLUSIVE) на всё время перезаписи:')
      console.log('запросы API к ним будут ждать, импорты могут упасть по таймауту блокировки.')
      console.log(`Нужно свободное место на диске ≈ ${formatBytes(rewriteBytes)} (новые файлы пишутся до удаления старых).`)
      console.log('Запускайте в окно обслуживания или при остановленном API.')
      console.log('')
      console.log('Применить: npm --prefix api run storage:compact:apply')
      return
    }

    console.log(`ВНИМАНИЕ: VACUUM FULL блокирует таблицы и требует ≈ ${formatBytes(rewriteBytes)} свободно на диске.`)
    console.log('Начинаю перезапись; прерывать процесс не нужно, дождитесь завершения.')
    console.log('')

    for (const table of TABLES) {
      const started = Date.now()
      process.stdout.write(`VACUUM (FULL, ANALYZE) "${table.name}" ... `)
      await prisma.$executeRawUnsafe(`VACUUM (FULL, ANALYZE) "${table.name}"`)
      console.log(`готово за ${((Date.now() - started) / 1000).toFixed(1)} с`)
    }

    const afterDb = await databaseSize(prisma)
    const afterSizes = new Map(await Promise.all(
      TABLES.map(async (table) => [table.name, await relationSizes(prisma, table.name)]),
    ))
    console.log('')
    console.log(`База: ${formatBytes(database.bytes)} → ${formatBytes(afterDb.bytes)} (освобождено ${formatBytes(Math.max(0, database.bytes - afterDb.bytes))})`)
    for (const table of TABLES) {
      const before = sizeMap.get(table.name)?.total ?? 0
      const after = afterSizes.get(table.name)?.total ?? 0
      console.log(`${pad(table.name, 20)}${pad(formatBytes(before), 12)}→ ${pad(formatBytes(after), 12)} (освобождено ${formatBytes(Math.max(0, before - after))})`)
    }
    console.log('')
    console.log('Готово. Свободное место возвращено операционной системе; API продолжает работать.')
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error.message || error)
  process.exit(1)
})
