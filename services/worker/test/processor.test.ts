import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startTestDatabase } from '@apk-analyzer/db/testing'
import type { AnalysisJob } from '@apk-analyzer/shared'
import { UnrecoverableError } from 'bullmq'
import { pino } from 'pino'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { processAnalysisJob, type ProcessorDeps } from '../src/processor.ts'
import { type AnalyzerRunner, createLocalRunner } from '../src/runner.ts'

const content = 'placeholder bytes, not an APK'
const sha256 = createHash('sha256').update(content).digest('hex')
const enqueue = vi.fn<ProcessorDeps['enqueue']>()

let database: Awaited<ReturnType<typeof startTestDatabase>>
let storageDir: string
beforeAll(async () => {
  database = await startTestDatabase()
  storageDir = await mkdtemp(join(tmpdir(), 'apk-storage-'))
}, 60_000)
afterAll(async () => {
  await database.stop()
  await rm(storageDir, { recursive: true })
})
beforeEach(() => enqueue.mockReset())

const realAnalyzer = createLocalRunner({
  command: loadConfig({ REDIS_URL: 'redis://localhost', DATABASE_URL: 'postgres://localhost/db' }).ANALYZER_PYTHON,
  timeoutMs: 30_000,
})
const process = (job: unknown, run: AnalyzerRunner = realAnalyzer) =>
  processAnalysisJob(job, { pool: database.pool, run, storageDir, enqueue, logger: pino({ level: 'silent' }) })

async function createScan({ dynamic = false, recordedHash = sha256 } = {}) {
  const { pool } = database
  const storageKey = randomUUID()
  await writeFile(join(storageDir, storageKey), content)
  const { rows } = await pool.query<{ id: string; authorization_id: string }>(
    `WITH person AS (
       INSERT INTO users (email, display_name, password_hash, role)
       VALUES ($1 || '@example.test', 'Test', 'unused', 'analyst') RETURNING id
     ), apk AS (
       INSERT INTO apks (owner_id, storage_key, original_filename, size_bytes, sha256, expires_at)
       SELECT id, $1::uuid, 'test.apk', 1, $2, now() + interval '1 day' FROM person RETURNING id, owner_id
     ), auth AS (
       INSERT INTO apk_authorizations (apk_id, declared_by, basis, statement_version, dynamic_allowed)
       SELECT id, owner_id, 'owner', '1', $3 FROM apk RETURNING id, apk_id, declared_by
     )
     INSERT INTO scans (apk_id, authorization_id, requested_by)
     SELECT apk_id, id, declared_by FROM auth RETURNING id, authorization_id`,
    [storageKey, recordedHash, dynamic],
  )
  const { id, authorization_id: authorizationId } = rows[0]!
  await pool.query(
    `INSERT INTO scan_stages (scan_id, stage, status, reason) VALUES ($1, 'intake', 'succeeded', NULL),
       ($1, 'static', 'pending', NULL), ($1, 'dynamic', $2, 'Not requested.'), ($1, 'report', 'pending', NULL)`,
    [id, dynamic ? 'pending' : 'skipped'],
  )
  const job: AnalysisJob = { contractVersion: 1, scanId: id, stage: 'static', storageKey, sha256: recordedHash }
  return { id, authorizationId, job }
}

async function readScan(id: string) {
  const scan = await database.pool.query<{ status: string; failure_reason: string | null }>(
    'SELECT status, failure_reason FROM scans WHERE id = $1',
    [id],
  )
  const stages = await database.pool.query<{ stage: string; status: string }>(
    'SELECT stage, status FROM scan_stages WHERE scan_id = $1',
    [id],
  )
  return { ...scan.rows[0]!, stages: Object.fromEntries(stages.rows.map((row) => [row.stage, row.status])) }
}

describe('with the real Python analyzer', () => {
  it('ends an unbuilt scan as failed and says why', async () => {
    const { id, job } = await createScan()
    await process(job)
    expect(await readScan(id)).toEqual({
      status: 'failed',
      failure_reason: expect.stringContaining('planned for Phase 4') as string,
      stages: { intake: 'succeeded', static: 'not_implemented', dynamic: 'skipped', report: 'not_implemented' },
    })
    expect(enqueue).not.toHaveBeenCalled()
  }, 40_000)

  it('fails when the stored file differs from the recorded hash', async () => {
    const { id, job } = await createScan({ recordedHash: '0'.repeat(64) })
    await process(job)
    expect(await readScan(id)).toMatchObject({ status: 'failed', stages: { static: 'failed' } })
  }, 40_000)
})

const notBuilt: AnalyzerRunner = ({ scanId, stage }) =>
  Promise.resolve({ contractVersion: 1, scanId, stage, outcome: 'not_implemented', message: 'Not built' })

it('runs the dynamic stage after the static one', async () => {
  const { id, job } = await createScan({ dynamic: true })
  await process(job, notBuilt)
  expect(await readScan(id)).toMatchObject({ status: 'running', stages: { dynamic: 'pending' } })
  expect(enqueue).toHaveBeenCalledWith({ ...job, stage: 'dynamic' })
  await process({ ...job, stage: 'dynamic' }, notBuilt)
  expect(await readScan(id)).toMatchObject({ status: 'failed', stages: { dynamic: 'not_implemented' } })
})

it('continues where a crashed attempt stopped, without analyzing again', async () => {
  const { id, job } = await createScan({ dynamic: true })
  enqueue.mockRejectedValueOnce(new Error('Redis is down'))
  await expect(process(job, notBuilt)).rejects.toThrow('Redis is down')
  const run = vi.fn(notBuilt)
  await process(job, run)
  expect(run).not.toHaveBeenCalled()
  expect(enqueue).toHaveBeenCalledTimes(2)
  expect(await readScan(id)).toMatchObject({ status: 'running' })
})

it('does not analyze when the permission was revoked after submission', async () => {
  const { id, authorizationId, job } = await createScan()
  await database.pool.query('UPDATE apk_authorizations SET revoked_at = now() WHERE id = $1', [authorizationId])
  const run = vi.fn(notBuilt)
  await process(job, run)
  expect(run).not.toHaveBeenCalled()
  expect(await readScan(id)).toMatchObject({
    status: 'failed',
    failure_reason: 'The permission to test this app is no longer valid.',
  })
})

it('hides internal details of a crash from the user', async () => {
  const { id, job } = await createScan()
  await process(job, () => Promise.reject(new Error('secret path /srv/x')))
  expect(await readScan(id)).toMatchObject({
    status: 'failed',
    failure_reason: 'The analysis tool stopped unexpectedly.',
  })
})

it('ignores jobs for finished or unknown scans', async () => {
  const { job } = await createScan()
  await process(job, notBuilt)
  const run = vi.fn(notBuilt)
  await process(job, run)
  await process({ ...job, scanId: randomUUID() }, run)
  expect(run).not.toHaveBeenCalled()
})

it('rejects a bad payload before running anything', async () => {
  const { job } = await createScan()
  await expect(process({ ...job, storageKey: '../secret' })).rejects.toThrow(UnrecoverableError)
})
