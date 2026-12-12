import type { TestStatus } from '../database/enums'

const SELECTION_RANK: Record<TestStatus, number> = {
  passed: 3,
  failed: 2,
  broken: 2,
  skipped: 1,
}

export function preferRun<T extends { status: TestStatus }>(current: T | undefined, candidate: T): T {
  if (!current) return candidate
  return SELECTION_RANK[candidate.status] > SELECTION_RANK[current.status] ? candidate : current
}

export function latestExecutedRun<T extends { status: TestStatus }>(runs: T[]): T | null {
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    if (runs[index].status !== 'skipped') return runs[index]
  }
  return runs[runs.length - 1] ?? null
}
