import { type Db, inTransaction } from '@apk-analyzer/db'
import {
  CONTRACT_VERSION,
  CreateScanSchema,
  FindingListSchema,
  ReportListSchema,
  type ScanDetail,
  ScanDetailSchema,
  ScanPageSchema,
  SEVERITIES,
  type User,
} from '@apk-analyzer/shared'
import { Router } from 'express'
import type { Logger } from 'pino'
import type { Pool } from 'pg'
import { z } from 'zod'
import { audit, requestInfo } from '../audit.ts'
import { currentUser, type Guards } from '../auth/guards.ts'
import { HttpProblem } from '../http/problem.ts'
import { parse, parseId } from '../http/validate.ts'
import type { JobQueue } from '../queue.ts'

const PAGE_SIZE = 20
const ListQuerySchema = z.object({ cursor: z.uuid().optional() })

/** Administrators and viewers see every scan, analysts only their own. $1 is the user ID and $2 the role. */
const VISIBLE = `(scans.requested_by = $1 OR $2 IN ('admin', 'viewer'))`

const ANALYSIS_SUCCEEDED = `EXISTS (SELECT 1 FROM scan_stages
  WHERE scan_id = scans.id AND stage IN ('static', 'dynamic') AND status = 'succeeded')`

/** Counts stay null until an analysis succeeded, so a failed scan never reads as "nothing found". */
const SUMMARY = `scans.id, apks.original_filename AS filename, apks.package_name AS "packageName",
  apks.version_name AS "versionName", scans.status, scans.created_at AS "createdAt",
  scans.finished_at AS "finishedAt",
  CASE WHEN ${ANALYSIS_SUCCEEDED} THEN (
    SELECT jsonb_build_object(${SEVERITIES.map((s) => `'${s}', count(*) FILTER (WHERE severity = '${s}')`).join(', ')})
    FROM findings WHERE scan_id = scans.id) END AS "severityCounts"`

/** PostgreSQL gives Date objects; the contract uses ISO text. */
const toJson = (row: object): unknown => JSON.parse(JSON.stringify(row))

async function readScan(db: Db, user: User, id: string): Promise<ScanDetail> {
  const scan = await db.query<object>(
    `SELECT ${SUMMARY}, apks.sha256, apks.size_bytes::float8 AS "sizeBytes",
       apk_authorizations.basis AS "authorizationBasis", scans.failure_reason AS "failureReason"
     FROM scans JOIN apks ON apks.id = scans.apk_id
     JOIN apk_authorizations ON apk_authorizations.id = scans.authorization_id
     WHERE scans.id = $3 AND ${VISIBLE}`,
    [user.id, user.role, id],
  )
  // The same answer whether it does not exist or belongs to someone else.
  if (!scan.rows[0]) throw new HttpProblem('not_found')
  const stages = await db.query<object>(
    `SELECT stage, status, reason, limitations, started_at AS "startedAt", finished_at AS "finishedAt"
     FROM scan_stages WHERE scan_id = $1`,
    [id],
  )
  return ScanDetailSchema.parse(toJson({ ...scan.rows[0], stages: stages.rows }))
}

export function scanRoutes(deps: {
  pool: Pool
  guards: Guards
  queue: JobQueue
  logger: Logger
  maxActiveScans: number
}): Router {
  const { pool, guards, queue, logger, maxActiveScans } = deps
  const router = Router()

  router.post('/', guards.allow('admin', 'analyst'), async (req, res) => {
    const input = parse(CreateScanSchema, req.body)
    const user = currentUser(res)

    const { scan, job } = await inTransaction(pool, async (tx) => {
      // Locking the user makes simultaneous requests count each other's scans.
      await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [user.id])
      const active = await tx.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM scans WHERE requested_by = $1 AND status IN ('queued', 'running')`,
        [user.id],
      )
      if (active.rows[0]!.count >= maxActiveScans) {
        throw new HttpProblem('too_many_scans', `You can have ${maxActiveScans} scans in progress at a time`)
      }

      // Locking the APK stops cleanup from deleting the file at the same moment.
      const found = await tx.query<{ storage_key: string; sha256: string; valid: boolean; dynamic_allowed: boolean }>(
        `SELECT apks.storage_key, apks.sha256, auth.dynamic_allowed,
           auth.revoked_at IS NULL AND (auth.valid_until IS NULL OR auth.valid_until > now()) AS valid
         FROM apks JOIN apk_authorizations auth ON auth.apk_id = apks.id
         WHERE apks.id = $1 AND auth.id = $2 AND apks.owner_id = $3 AND auth.declared_by = $3
           AND apks.file_deleted_at IS NULL FOR SHARE OF apks`,
        [input.apkId, input.authorizationId, user.id],
      )
      const apk = found.rows[0]
      if (!apk) throw new HttpProblem('not_found', 'Upload the APK again to scan it')
      if (!apk.valid) throw new HttpProblem('authorization_not_valid')
      if (input.dynamic && !apk.dynamic_allowed) {
        throw new HttpProblem('authorization_not_valid', 'The permission does not cover running the app')
      }

      const created = await tx.query<{ id: string }>(
        'INSERT INTO scans (apk_id, authorization_id, requested_by) VALUES ($1, $2, $3) RETURNING id',
        [input.apkId, input.authorizationId, user.id],
      )
      const id = created.rows[0]!.id
      await tx.query(
        `INSERT INTO scan_stages (scan_id, stage, status, reason, finished_at) VALUES
           ($1, 'intake', 'succeeded', NULL, now()),
           ($1, 'static', 'pending', NULL, NULL),
           ($1, 'dynamic', $2, $3, NULL),
           ($1, 'report', 'pending', NULL, NULL)`,
        [id, input.dynamic ? 'pending' : 'skipped', input.dynamic ? null : 'Not requested.'],
      )
      await audit(tx, requestInfo(req, res), {
        action: 'scan.created',
        actorId: user.id,
        target: { type: 'scan', id },
        details: { apkId: input.apkId, authorizationId: input.authorizationId, dynamic: input.dynamic },
      })
      return { scan: await readScan(tx, user, id), job: { scanId: id, storageKey: apk.storage_key, sha256: apk.sha256 } }
    })

    try {
      await queue.enqueue({ contractVersion: CONTRACT_VERSION, stage: 'static', ...job })
    } catch (error) {
      // The scan is saved as queued. Maintenance adds the job again once Redis is back.
      logger.warn({ err: error, scanId: scan.id }, 'Could not enqueue the scan yet')
    }
    res.status(201).json(scan)
  })

  router.get('/', guards.allow(), async (req, res) => {
    const { cursor } = parse(ListQuerySchema, req.query)
    const user = currentUser(res)
    const { rows } = await pool.query<{ id: string }>(
      `SELECT ${SUMMARY} FROM scans JOIN apks ON apks.id = scans.apk_id
       WHERE ${VISIBLE} AND ($3::uuid IS NULL
         OR (scans.created_at, scans.id) < (SELECT created_at, id FROM scans WHERE id = $3))
       ORDER BY scans.created_at DESC, scans.id DESC LIMIT $4`,
      [user.id, user.role, cursor ?? null, PAGE_SIZE + 1],
    )
    const items = rows.slice(0, PAGE_SIZE)
    const nextCursor = rows.length > PAGE_SIZE ? items.at(-1)!.id : null
    res.json(ScanPageSchema.parse(toJson({ items, nextCursor })))
  })

  router.get('/:id', guards.allow(), async (req, res) => {
    res.json(await readScan(pool, currentUser(res), parseId(req.params.id)))
  })

  router.get('/:id/findings', guards.allow(), async (req, res) => {
    const scan = await readScan(pool, currentUser(res), parseId(req.params.id))
    // An empty list would look like a clean result.
    if (!scan.severityCounts) throw new HttpProblem('conflict', 'No analysis has finished, so there are no results')
    const { rows } = await pool.query<{ cwe: string | null }>(
      `SELECT id, stage, category, severity, confidence, title, description, evidence, remediation, limitations, cwe,
         jsonb_build_object('tool', source_tool, 'version', source_version, 'ruleId', source_rule) AS source
       FROM findings WHERE scan_id = $1 ORDER BY created_at, id`,
      [scan.id],
    )
    res.json(FindingListSchema.parse({ items: rows.map(({ cwe, ...row }) => ({ ...row, ...(cwe && { cwe }) })) }))
  })

  router.get('/:id/reports', guards.allow(), async (req, res) => {
    const scan = await readScan(pool, currentUser(res), parseId(req.params.id))
    const { rows } = await pool.query<object>(
      `SELECT id, format, size_bytes::float8 AS "sizeBytes", sha256, created_at AS "createdAt"
       FROM reports WHERE scan_id = $1 ORDER BY format DESC`,
      [scan.id],
    )
    res.json(ReportListSchema.parse(toJson({ items: rows })))
  })

  return router
}
