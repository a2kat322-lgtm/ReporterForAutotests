/**
 * Database errors of the Drizzle/pg layer.
 *
 * The API used to translate Prisma codes (`P2002`, `P2025`); with `pg` the
 * equivalent signals are SQLSTATE codes and empty `RETURNING` results. The
 * repositories raise `RecordNotFoundError` for an update/delete that matched no
 * row, and services translate it to a 404.
 */

export class RecordNotFoundError extends Error {
  constructor(message = 'Record not found') {
    super(message)
    this.name = 'RecordNotFoundError'
  }
}

interface DatabaseError {
  code?: string
  constraint?: string
}

/**
 * Drizzle wraps driver errors in `DrizzleQueryError` (`Failed query: …`) and
 * keeps the `pg` error on `cause`; the SQLSTATE and the constraint name are
 * there, not on the wrapper. The walk is bounded so an error graph that points
 * back at itself cannot loop.
 */
function readError(error: unknown, depth = 0): DatabaseError | null {
  if (depth > 4 || typeof error !== 'object' || error === null) return null
  const candidate = error as DatabaseError & { cause?: unknown }
  if (candidate.code || candidate.constraint) return candidate
  return readError(candidate.cause, depth + 1)
}

/** `23505 unique_violation`. */
export function isUniqueViolation(error: unknown): boolean {
  return readError(error)?.code === '23505'
}

/** `23503 foreign_key_violation`. */
export function isForeignKeyViolation(error: unknown): boolean {
  return readError(error)?.code === '23503'
}

/** Constraint name of a `pg` error, e.g. `Report_periodId_name_key`. */
export function violatedConstraint(error: unknown): string | undefined {
  return readError(error)?.constraint
}
