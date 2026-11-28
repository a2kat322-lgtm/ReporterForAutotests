/*
 * Guards the parts of the schema that the TypeScript schema does not express.
 *
 * The GiST index on tstzrange("startDate","endDate") is created by a raw SQL
 * migration; an index on an expression cannot be declared in `schema.ts`, so a
 * future migration can drop it without any TypeScript change being visible.
 * Without that index a 7-day report window falls back to a sequential scan —
 * ~45x slower on a 1.5M-row table.
 *
 * Run after applying migrations:  npm --prefix api run db:verify
 */
const fs = require('node:fs')
const path = require('node:path')
const {
  collectReferencedKeys,
  createPool,
  isManagedKey,
  listStoredFiles,
  resolveRetentionHours,
  resolveStorageDir,
} = require('./lib/attachments.cjs')

const GIST_INDEX = 'TestResult_period_overlap_gist_idx'
const MIGRATIONS_DIR = path.join(__dirname, '..', 'db', 'migrations')

const failures = []
const warnings = []
const checks = []

function check(name, passed, detail) {
  checks.push({ name, passed, detail })
  if (!passed) failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
}

function warn(name, detail) {
  warnings.push(`${name}${detail ? ` — ${detail}` : ''}`)
}

/** Static guard: no migration may drop the interval index. */
function checkMigrations() {
  const drops = []
  for (const file of fs.readdirSync(MIGRATIONS_DIR)) {
    if (!file.endsWith('.sql')) continue
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8')
    if (new RegExp(`DROP\\s+INDEX[^;]*${GIST_INDEX}`, 'i').test(sql)) drops.push(file)
  }
  check('миграции не удаляют GiST-индекс', drops.length === 0, drops.join(', ') || undefined)
}

async function checkDatabase() {
  const pool = createPool()
  const query = async (text, params) => (await pool.query(text, params)).rows
  try {
    const indexes = await query(`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'TestResult'
    `)
    const byName = new Map(indexes.map((row) => [row.indexname, row.indexdef]))

    const gist = byName.get(GIST_INDEX)
    check(
      `GiST-индекс ${GIST_INDEX} существует`,
      Boolean(gist) && /USING gist/i.test(gist) && /tstzrange/i.test(gist),
      gist ? undefined : 'индекс не найден: запрос окна отчёта упадёт в seq scan',
    )

    check(
      'уникальный индекс (workspaceId, externalId)',
      byName.has('TestResult_workspaceId_externalId_key'),
      'без него повторный импорт архива создаёт дубли',
    )

    check(
      'индекс (workspaceId, circuit, startDate)',
      byName.has('TestResult_workspaceId_circuit_startDate_idx'),
      'без него фильтр по контуру не может ограничить диапазон датой',
    )

    check(
      'устаревший индекс (workspaceId, circuit) удалён',
      !byName.has('TestResult_workspaceId_circuit_idx'),
      'он дублирует префикс составного индекса',
    )

    const constraints = await query(`
      SELECT conname, pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conrelid = ('"' || current_schema() || '"."TestResult"')::regclass
    `)
    check(
      'CHECK: канонические path и circuit',
      constraints.some((row) => row.conname === 'TestResult_circuit_lowercase_check')
        && constraints.some((row) => row.conname === 'TestResult_path_trimmed_check'),
    )

    const detailTable = await query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name = 'TestResultDetail'
    `)
    check('таблица TestResultDetail существует', detailTable.length === 1)

    const cascade = await query(`
      SELECT confdeltype FROM pg_constraint
      WHERE conname = 'TestResultDetail_resultId_fkey'
    `)
    check(
      'FK TestResultDetail → TestResult с ON DELETE CASCADE',
      cascade.length === 1 && cascade[0].confdeltype === 'c',
      cascade.length ? `confdeltype=${cascade[0].confdeltype}` : 'ограничение не найдено',
    )

    // The schedule is 1:1 with a period and the minute tick reads the queue by
    // (enabled, nextRunAt): without the unique index a period can get a second
    // schedule, without the composite one every tick scans the table.
    const scheduleIndexes = await query(`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'ReportSchedule'
    `)
    const scheduleIndexNames = new Set(scheduleIndexes.map((row) => row.indexname))
    check(
      'расписание отчётов: UNIQUE(periodId) и индекс очереди (enabled, nextRunAt)',
      scheduleIndexNames.has('ReportSchedule_periodId_key')
        && scheduleIndexNames.has('ReportSchedule_nextRunAt_idx'),
      [...scheduleIndexNames].join(', ') || 'таблица ReportSchedule не найдена',
    )

    const scheduleChecks = await query(`
      SELECT conname FROM pg_constraint
      WHERE conrelid = ('"' || current_schema() || '"."ReportSchedule"')::regclass
        AND contype = 'c'
    `)
    const scheduleCheckNames = new Set(scheduleChecks.map((row) => row.conname))
    check(
      'расписание отчётов: CHECK периодичности и окна',
      ['ReportSchedule_frequency_check', 'ReportSchedule_window_hours_check']
        .every((name) => scheduleCheckNames.has(name)),
      'без CHECK-ограничений в БД можно записать неизвестную периодичность или окно вне 1–720 ч',
    )

    // Workspace deletion is one `DELETE` in the application; PostgreSQL must
    // cascade every child table, otherwise results would outlive the project.
    const workspaceCascades = await query(`
      SELECT conrelid::regclass::text AS child, confdeltype
      FROM pg_constraint
      WHERE contype = 'f' AND confrelid = '"Workspace"'::regclass
    `)
    const cascadedTables = new Set(
      workspaceCascades
        .filter((row) => row.confdeltype === 'c')
        .map((row) => row.child.replace(/"/g, '')),
    )
    const workspaceChildren = ['Period', 'AutomatedTest', 'TestResult', 'AllureLaunch']
    const missingWorkspaceCascades = workspaceChildren.filter((table) => !cascadedTables.has(table))
    check(
      'каскад Workspace → периоды, каталог, запуски, история загрузок',
      missingWorkspaceCascades.length === 0,
      missingWorkspaceCascades.join(', ') || undefined,
    )

    const childCascades = await query(`
      SELECT conname, confdeltype FROM pg_constraint
      WHERE contype = 'f' AND conname IN (
        'Report_periodId_fkey',
        'AutomatedTestEnvironment_automatedTestId_fkey'
      )
    `)
    const childCascadeByName = new Map(childCascades.map((row) => [row.conname, row.confdeltype]))
    check(
      'каскад Report → Period и AutomatedTestEnvironment → AutomatedTest',
      childCascadeByName.get('Report_periodId_fkey') === 'c'
        && childCascadeByName.get('AutomatedTestEnvironment_automatedTestId_fkey') === 'c',
    )

    const coldColumns = await query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'TestResult'
        AND column_name IN ('message', 'steps', 'attachments', 'parameters', 'links', 'statusDetails')
    `)
    check(
      'холодные колонки перенесены из TestResult',
      coldColumns.length === 0,
      coldColumns.map((row) => row.column_name).join(', ') || undefined,
    )

    // Files are not part of the schema, so this is a warning, not a failure.
    // Only runs inside the retention window are checked: with the hard TTL,
    // references of older runs are expected to point at deleted files.
    const retentionHours = resolveRetentionHours()
    const since = new Date(Date.now() - retentionHours * 3600_000)
    const referenced = await collectReferencedKeys(pool, since)
    if (referenced.size) {
      const directory = resolveStorageDir()
      const stored = new Set(listStoredFiles(directory).filter((file) => isManagedKey(file.name)).map((file) => file.name))
      const missing = [...referenced].filter((key) => !stored.has(key))
      if (missing.length) {
        warn(
          `файлов в ${directory}: ${stored.size}, ссылок за последние ${retentionHours} ч без файла: ${missing.length}`,
          'скриншоты свежих запусков должны быть на диске; проверьте ATTACHMENTS_DIR и что сборщик мусора не удаляет лишнее',
        )
      }
    }
  } finally {
    await pool.end()
  }
}

;(async () => {
  checkMigrations()
  await checkDatabase()

  for (const item of checks) {
    console.log(`${item.passed ? 'ok  ' : 'FAIL'} ${item.name}${!item.passed && item.detail ? ` — ${item.detail}` : ''}`)
  }
  for (const item of warnings) console.log(`warn ${item}`)
  if (failures.length) {
    console.error(`\nНарушено инвариантов: ${failures.length}. Исправьте миграцию или БД перед выкладкой.`)
    process.exit(1)
  }
  console.log('\nВсе инварианты схемы на месте.')
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
