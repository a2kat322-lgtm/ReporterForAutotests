import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common'
import { parseDateOnly } from '../../../common/dates/day-range'
import { AttachmentStorageService } from '../../allure/service/attachment-storage.service'
import { WorkspacesService } from '../../workspaces/service/workspaces.service'
import { PurgeStorageDto } from '../dto/purge-storage.dto'
import { COMPACTION_TABLES, PurgeStorageResult, StorageCompactionStatus, StorageUsage } from '../dto/storage-usage'
import { StorageRepository } from '../repository/storage.repository'

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name)

  /**
   * Compaction is an in-process background job: the HTTP request only starts
   * it, the UI polls `getCompactionStatus`. A restart cancels the rewrite
   * (PostgreSQL rolls it back) and resets the state to `idle`.
   */
  private compaction: StorageCompactionStatus = {
    state: 'idle',
    startedAt: null,
    finishedAt: null,
    beforeBytes: null,
    afterBytes: null,
    freedBytes: null,
    error: null,
    tables: [...COMPACTION_TABLES],
  }

  constructor(
    private readonly storageRepository: StorageRepository,
    private readonly workspacesService: WorkspacesService,
    private readonly attachmentStorage: AttachmentStorageService,
  ) {}

  /**
   * Usage of one workspace. `beforeDate` adds the «older than the date»
   * counters the cleanup dialog uses to preview what a purge would touch.
   */
  async usage(workspaceId: bigint | undefined, beforeDate?: string): Promise<StorageUsage> {
    if (workspaceId == null) throw new BadRequestException('workspaceId is required')
    const before = this.parseCutoff(beforeDate)
    // 404 for a workspace that was deleted while the settings page was open.
    const workspace = await this.workspacesService.findById(workspaceId)

    const [usage, attachments, database] = await Promise.all([
      this.storageRepository.usage(workspaceId, before),
      this.attachmentStorage.usage(),
      this.storageRepository.databaseUsage(),
    ])

    return {
      workspace: { id: workspace.id, name: workspace.name },
      runs: usage.runs,
      details: usage.details,
      attachments: { ...attachments, shared: true },
      database,
      beforeDate: beforeDate ?? null,
      measuredAt: new Date().toISOString(),
    }
  }

  /**
   * Destructive cleanup. The UI confirms it against the same numbers
   * `usage(beforeDate)` returns, but the API itself only validates the scope.
   */
  async purge(dto: PurgeStorageDto): Promise<PurgeStorageResult> {
    if (this.compaction.state === 'running') {
      throw new ConflictException('Cannot purge while the table compaction is running')
    }
    const workspaceId = BigInt(dto.workspaceId)
    const before = this.parseCutoff(dto.beforeDate)
    await this.workspacesService.findById(workspaceId)

    if (dto.scope === 'details') {
      const clearedDetails = await this.storageRepository.clearDetails(workspaceId, before)
      return {
        scope: dto.scope,
        beforeDate: dto.beforeDate ?? null,
        clearedDetails,
        deletedRuns: 0,
        deletedLaunches: 0,
      }
    }

    const { runs, launches } = await this.storageRepository.deleteRuns(workspaceId, before)
    return {
      scope: dto.scope,
      beforeDate: dto.beforeDate ?? null,
      clearedDetails: 0,
      deletedRuns: runs,
      deletedLaunches: launches,
    }
  }

  /**
   * Starts `VACUUM FULL` on the result tables in the background. The response
   * is immediate; the UI polls [getCompactionStatus] until `done`/`error`.
   * `ACCESS EXCLUSIVE` locks make the tables unavailable while it runs, which
   * is why this is a maintenance action, not a step of the purge.
   */
  startCompaction(): StorageCompactionStatus {
    if (this.compaction.state === 'running') {
      throw new ConflictException('Table compaction is already running')
    }
    this.compaction = {
      state: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      beforeBytes: null,
      afterBytes: null,
      freedBytes: null,
      error: null,
      tables: [...COMPACTION_TABLES],
    }
    // Fire-and-forget: errors are captured into the status, not into the response.
    void this.runCompaction()
    return this.getCompactionStatus()
  }

  getCompactionStatus(): StorageCompactionStatus {
    return { ...this.compaction, tables: [...this.compaction.tables] }
  }

  private async runCompaction(): Promise<void> {
    try {
      const before = await this.storageRepository.databaseUsage()
      this.compaction = { ...this.compaction, beforeBytes: before.bytes }
      this.logger.log(`Compaction started: database ${before.bytes} bytes`)

      await this.storageRepository.compactTables()

      const after = await this.storageRepository.databaseUsage()
      this.compaction = {
        ...this.compaction,
        state: 'done',
        finishedAt: new Date().toISOString(),
        afterBytes: after.bytes,
        freedBytes: Math.max(0, before.bytes - after.bytes),
      }
      this.logger.log(`Compaction finished: ${before.bytes} -> ${after.bytes} bytes`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.compaction = {
        ...this.compaction,
        state: 'error',
        finishedAt: new Date().toISOString(),
        error: message.slice(0, 500),
      }
      this.logger.error(`Compaction failed: ${message}`)
    }
  }

  /** `YYYY-MM-DD` (UTC midnight) or `null` for «the whole history». */
  private parseCutoff(value?: string): Date | null {
    if (!value) return null
    const date = parseDateOnly(value)
    if (Number.isNaN(date.valueOf())) {
      throw new BadRequestException('beforeDate must be a YYYY-MM-DD date')
    }
    return date
  }
}
