import { randomUUID } from 'node:crypto'
import { FEATURES, type Meta } from '@apk-analyzer/shared'
import express, { type ErrorRequestHandler, type Express } from 'express'
import helmet from 'helmet'
import type { Pool } from 'pg'
import type { Logger } from 'pino'
import { createGuards } from './auth/guards.ts'
import { createSessions } from './auth/sessions.ts'
import { HttpProblem, sendProblem } from './http/problem.ts'
import type { JobQueue } from './queue.ts'
import { consume, type RateLimits } from './rate-limits.ts'
import { apkRoutes } from './routes/apks.ts'
import { auditLogRoutes } from './routes/audit-logs.ts'
import { authRoutes } from './routes/auth.ts'
import { connectPage } from './routes/connect-page.ts'
import { scanRoutes } from './routes/scans.ts'
import { userRoutes } from './routes/users.ts'
import type { Storage } from './storage/files.ts'

export type ReadinessChecks = Record<string, () => Promise<unknown>>

export type AppDeps = {
  checks: ReadinessChecks
  logger: Logger
  pool: Pool
  queue: JobQueue
  limits: RateLimits
  storage: Storage
  jwtSecret: string
  retentionDays: number
  maxActiveScans: number
  trustedProxies: number
  maxApkBytes?: number
}

/** Express puts a client-error status on problems with the request itself, such as malformed JSON. */
const isBadRequest = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' && status >= 400 && status < 500
}

export function createApp(deps: AppDeps): Express {
  const { checks, logger, pool, limits } = deps
  const sessions = createSessions(pool, deps.jwtSecret)
  const guards = createGuards(sessions, limits)

  const app = express()
  app.set('trust proxy', deps.trustedProxies)
  app.use(helmet())
  app.use((req, res, next) => {
    const started = performance.now()
    res.locals.requestId = randomUUID()
    res.set('X-Request-Id', res.locals.requestId as string)
    // The path has IDs but no query, body or headers, which could hold private values.
    const { method, path } = req
    res.on('finish', () => {
      const ms = Math.round(performance.now() - started)
      logger.info({ requestId: res.locals.requestId as string, method, path, status: res.statusCode, ms }, 'Request')
    })
    next()
  })

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.get('/health/ready', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await check()
          return [name, 'ok'] as const
        } catch (error) {
          logger.warn({ err: error, dependency: name }, 'Readiness check failed')
          return [name, 'unavailable'] as const
        }
      }),
    )
    const ready = entries.every(([, state]) => state === 'ok')
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ok' : 'unavailable', dependencies: Object.fromEntries(entries) })
  })

  app.get('/connect', connectPage)

  app.get('/v1/meta', (_req, res) => {
    res.json({ version: '0.1.0', features: [...FEATURES] } satisfies Meta)
  })

  app.use('/v1', async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    await consume(limits.address, req.ip ?? 'unknown')
    next()
  })
  app.use(express.json({ limit: '16kb' }))
  app.use('/v1/auth', authRoutes({ pool, sessions, guards, limits }))
  app.use('/v1/users', userRoutes({ pool, guards }))
  app.use('/v1/audit-logs', auditLogRoutes({ pool, guards }))
  app.use('/v1/apks', apkRoutes({ ...deps, guards }))
  app.use('/v1/scans', scanRoutes({ ...deps, guards }))
  app.use('/v1/reports', guards.allow(), () => {
    throw new HttpProblem('not_implemented', 'This is planned for Phase 6.', { phase: 6 })
  })

  app.use(() => {
    throw new HttpProblem('not_found')
  })

  const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof HttpProblem) return sendProblem(res, error)
    if (isBadRequest(error)) return sendProblem(res, new HttpProblem('invalid_request'))
    logger.error({ err: error, requestId: res.locals.requestId as string }, 'Request failed')
    sendProblem(res, new HttpProblem('internal'))
  }
  app.use(onError)
  return app
}
