import { normalizeMessage } from '../text/error-signature'

const FAILURE_STATUSES = new Set(['failed', 'broken'])

/** Fields the carry-over rule needs; a raw run and a report row both satisfy it. */
export interface FeedbackRun {
  path: string
  startDate: Date
  status: string
  failureReason: string | null
  failureComment: string | null
  message?: string | null
}

export interface FeedbackValues {
  failureReason: string | null
  failureComment: string | null
}

export function isFailureRun(run: Pick<FeedbackRun, 'status'>): boolean {
  return FAILURE_STATUSES.has(run.status)
}

/** The filled pair of a run, or `null` when it carries no reaction at all. */
export function feedbackOf(run: Pick<FeedbackRun, 'failureReason' | 'failureComment'>): FeedbackValues | null {
  const failureReason = run.failureReason?.trim() || null
  const failureComment = run.failureComment?.trim() || null
  return failureReason || failureComment ? { failureReason, failureComment } : null
}

/**
 * Analyzed failures indexed by test path and normalized error. The latest run
 * wins, so a report carries the nearest earlier analysis of the same error.
 * Only runs that already have feedback can be a source. An empty run inherits
 * the nearest earlier analysis; there is no separate "cleared" marker, so
 * clearing both fields makes the carried-over value visible again on the next
 * read.
 */
export class FeedbackInheritanceIndex {
  private readonly bySignature = new Map<string, { startDate: number; feedback: FeedbackValues }>()

  add(run: FeedbackRun): void {
    if (!isFailureRun(run)) return
    const message = run.message?.trim()
    if (!message) return
    const feedback = feedbackOf(run)
    if (!feedback) return
    const key = signatureKey(run.path, message)
    const current = this.bySignature.get(key)
    if (!current || run.startDate.valueOf() > current.startDate) {
      this.bySignature.set(key, { startDate: run.startDate.valueOf(), feedback })
    }
  }

  lookup(run: Omit<FeedbackRun, 'startDate'>): FeedbackValues | null {
    if (!isFailureRun(run) || feedbackOf(run)) return null
    const message = run.message?.trim()
    if (!message) return null
    return this.bySignature.get(signatureKey(run.path, message))?.feedback ?? null
  }
}

function signatureKey(path: string, message: string): string {
  return `${path}\u0000${normalizeMessage(message)}`
}
