import { Redis } from 'ioredis'
import { Pool } from 'pg'
import { pino } from 'pino'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { runMaintenance } from './maintenance.ts'
import { createJobQueue } from './queue.ts'
import { createRedisLimits } from './rate-limits.ts'
import { openStorage } from './storage/files.ts'

const MAINTENANCE_MS = 5 * 60_000
/** Long enough for the largest APK on a slow connection. */
const REQUEST_TIMEOUT_MS = 10 * 60_000

const config = loadConfig(process.env)
const logger = pino({ name: 'api', level: config.LOG_LEVEL })

const pool = new Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 2_000 })
pool.on('error', (error) => logger.warn({ err: error }, 'Database connection lost'))

const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 2_000 })
redis.on('error', (error: Error) => logger.warn({ err: error }, 'Redis connection problem'))

const queue = createJobQueue(config.REDIS_URL, logger)
const storage = await openStorage(config.STORAGE_DIR)

const app = createApp({
  logger,
  pool,
  queue,
  storage,
  limits: createRedisLimits(redis),
  jwtSecret: config.JWT_SECRET,
  retentionDays: config.APK_RETENTION_DAYS,
  maxActiveScans: config.MAX_ACTIVE_SCANS_PER_USER,
  trustedProxies: config.TRUSTED_PROXIES,
  checks: { database: () => pool.query('SELECT 1'), redis: () => redis.ping() },
})
const server = app.listen(config.API_PORT, config.API_HOST, (error) => {
  if (error) throw error
  logger.info({ host: config.API_HOST, port: config.API_PORT }, 'API listening')
})
server.requestTimeout = REQUEST_TIMEOUT_MS

let maintenance = Promise.resolve()
const timer = setInterval(() => {
  maintenance = maintenance.then(() => runMaintenance({ pool, queue, storage, logger }))
}, MAINTENANCE_MS)

function shutdown() {
  clearInterval(timer)
  server.close(() => {
    void maintenance.then(async () => {
      await queue.close()
      redis.disconnect()
      await pool.end()
    })
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
