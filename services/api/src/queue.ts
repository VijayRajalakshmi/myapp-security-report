import { ANALYSIS_QUEUES, ANALYSIS_STAGES, type AnalysisJob, type AnalysisStage, jobIdFor } from '@apk-analyzer/shared'
import { Queue } from 'bullmq'
import type { Logger } from 'pino'

export type JobQueue = {
  enqueue: (job: AnalysisJob) => Promise<void>
  /** True if a job for any stage of this scan is waiting or running. */
  hasLiveJob: (scanId: string) => Promise<boolean>
}

const FINISHED = ['completed', 'failed', 'unknown']

export function createJobQueue(redisUrl: string, logger: Logger): JobQueue & { close: () => Promise<void> } {
  const open = (stage: AnalysisStage) => {
    const queue = new Queue(ANALYSIS_QUEUES[stage], {
      connection: { url: redisUrl, enableOfflineQueue: false },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    })
    queue.on('error', (error) => logger.warn({ err: error, queue: queue.name }, 'Queue connection problem'))
    return queue
  }
  const queues = { static: open('static'), dynamic: open('dynamic') }

  return {
    async enqueue(job) {
      const id = jobIdFor(job.scanId, job.stage)
      const queue = queues[job.stage]
      // A finished job with the same ID would make add() do nothing.
      const existing = await queue.getJob(id)
      if (existing && FINISHED.includes(await existing.getState())) await existing.remove()
      await queue.add('analyze', job, { jobId: id })
    },
    async hasLiveJob(scanId) {
      const states = await Promise.all(
        ANALYSIS_STAGES.map((stage) => queues[stage].getJobState(jobIdFor(scanId, stage))),
      )
      return states.some((state) => !FINISHED.includes(state))
    },
    async close() {
      await Promise.all([queues.static.close(), queues.dynamic.close()])
    },
  }
}
