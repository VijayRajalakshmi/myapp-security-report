import { ANALYSIS_QUEUES, type AnalysisJob, jobIdFor } from '@apk-analyzer/shared'
import { Queue, Worker } from 'bullmq'
import { Pool } from 'pg'
import { pino } from 'pino'
import { loadConfig } from './config.ts'
import { processAnalysisJob } from './processor.ts'
import { createLocalRunner } from './runner.ts'

const config = loadConfig(process.env)
const logger = pino({ name: 'worker', level: config.LOG_LEVEL })
const connection = { url: config.REDIS_URL }

const pool = new Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 5_000 })
pool.on('error', (error) => logger.warn({ err: error }, 'Database connection lost'))

const dynamicQueue = new Queue(ANALYSIS_QUEUES.dynamic, {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { age: 24 * 3600 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
})
dynamicQueue.on('error', (error) => logger.warn({ err: error }, 'Queue connection problem'))

const deps = {
  pool,
  logger,
  storageDir: config.STORAGE_DIR,
  run: createLocalRunner({
    command: config.ANALYZER_PYTHON,
    timeoutMs: config.ANALYZER_TIMEOUT_SECONDS * 1000,
  }),
  enqueue: async (job: AnalysisJob) => {
    await dynamicQueue.add('analyze', job, { jobId: jobIdFor(job.scanId, 'dynamic') })
  },
}
logger.warn('Using the local analyzer runner, which has no isolation. Development only.')

const workers = Object.values(ANALYSIS_QUEUES).map((queue) => {
  const worker = new Worker(queue, (job) => processAnalysisJob(job.data, deps), { connection, concurrency: 1 })
  worker.on('ready', () => logger.info({ queue }, 'Worker ready'))
  worker.on('completed', (job) => logger.info({ queue, jobId: job.id }, 'Job processed'))
  worker.on('failed', (job, error) => logger.warn({ queue, jobId: job?.id, reason: error.message }, 'Job failed'))
  worker.on('error', (error) => logger.error({ queue, err: error }, 'Worker connection problem'))
  return worker
})

function shutdown() {
  // close() waits for running jobs, which still need the database.
  void Promise.all(workers.map((worker) => worker.close())).then(async () => {
    await dynamicQueue.close()
    await pool.end()
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
