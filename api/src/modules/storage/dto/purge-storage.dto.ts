import { IsIn, IsInt, IsOptional, Matches, Min } from 'class-validator'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** What a purge removes: the Allure detail payload or whole run rows. */
export const PURGE_SCOPES = ['details', 'runs'] as const
export type PurgeScope = (typeof PURGE_SCOPES)[number]

export class PurgeStorageDto {
  @IsInt()
  @Min(1)
  workspaceId: number

  /**
   * `details` strips the cold payload (steps, attachments metadata,
   * parameters, links, status details) and keeps the run row and its failure
   * text. `runs` deletes the run rows themselves (the detail row cascades).
   */
  @IsIn(PURGE_SCOPES)
  scope: PurgeScope

  /**
   * Delete only runs whose `startDate` is earlier than 00:00 UTC of this date.
   * Omitted — the whole workspace history is affected.
   */
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'beforeDate must be a YYYY-MM-DD date' })
  beforeDate?: string
}
