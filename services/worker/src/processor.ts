import { join } from 'node:path'
import { type AnalysisJob, AnalysisJobSchema, type AnalyzerResult } from '@apk-analyzer/shared'
import { UnrecoverableError } from 'bullmq'
import type { Pool } from 'pg'
import type { Logger } from 'pino'
import { advanceScan, claimStage, recordStage } from './progress.ts'
import type { AnalyzerRunner } from './runner.ts'

export type ProcessorDeps = {
  pool: Pool
  run: AnalyzerRunner
  storageDir: string
  enqueue: (job: AnalysisJob) => Promise<void>
  logger: Logger
}

/**
 * Handles one queue message. The job itself only says whether the message was processed: what happened to the scan is
 * in the database. Errors thrown from here are infrastructure problems, which BullMQ retries.
 */
export async function processAnalysisJob(data: unknown, deps: ProcessorDeps): Promise<void> {
  const parsed = AnalysisJobSchema.safeParse(data)
  if (!parsed.success) throw new UnrecoverableError('Invalid job payload')
  const job = parsed.data

  const claim = await claimStage(deps.pool, job.scanId, job.stage)
  if (claim === 'stop') return
  // 'already_done' means an earlier attempt stopped between saving the result and moving on.
  if (claim === 'run') await runStage(job, deps)

  const moreToDo = await advanceScan(deps.pool, job.scanId)
  if (moreToDo && job.stage === 'static') await deps.enqueue({ ...job, stage: 'dynamic' })
}

async function runStage(job: AnalysisJob, { pool, run, storageDir, logger }: ProcessorDeps): Promise<void> {
  const { storageKey, ...request } = job
  let result: AnalyzerResult
  try {
    // storageKey is a validated UUID, so it cannot point outside storageDir.
    result = await run({ ...request, apkPath: join(storageDir, storageKey) })
  } catch (error) {
    // Details may include file contents, so they go to the log and not to the user.
    logger.error({ err: error, scanId: job.scanId, stage: job.stage }, 'Analyzer failed')
    return recordStage(pool, job.scanId, job.stage, 'failed', 'The analysis tool stopped unexpectedly.')
  }

  switch (result.outcome) {
    case 'not_implemented':
      return recordStage(pool, job.scanId, job.stage, 'not_implemented', result.message)
    case 'failed':
      return recordStage(pool, job.scanId, job.stage, 'failed', result.message)
    case 'completed':
      // Never reported as success while the findings are not being saved.
      return recordStage(pool, job.scanId, job.stage, 'not_implemented', 'Saving results is planned for Phase 4.')
  }
}
