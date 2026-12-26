import { finishScanIfDone, inTransaction } from '@apk-analyzer/db'
import { CONTRACT_VERSION } from '@apk-analyzer/shared'
import type { Logger } from 'pino'
import type { Pool } from 'pg'
import { audit, NO_REQUEST } from './audit.ts'
import type { JobQueue } from './queue.ts'
import type { Storage } from './storage/files.ts'

type Deps = { pool: Pool; queue: JobQueue; storage: Storage; logger: Logger }
const ABANDONED_UPLOAD_MS = 60 * 60_000
const BATCH = 100

/** Deletes APK files past their retention date. Scan records and findings are kept. */
export async function expireApks({ pool, storage }: Pick<Deps, 'pool' | 'storage'>): Promise<number> {
  const due = `file_deleted_at IS NULL AND expires_at <= now() AND NOT EXISTS (
    SELECT 1 FROM scans WHERE apk_id = apks.id AND status IN ('queued', 'running'))`
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM apks WHERE ${due} LIMIT ${BATCH}`)
  let removed = 0
  for (const { id } of rows) {
    await inTransaction(pool, async (tx) => {
      // Checked again under a lock: the user may have uploaded or scanned it in the meantime.
      const locked = await tx.query<{ storage_key: string }>(
        `SELECT storage_key FROM apks WHERE id = $1 AND ${due} FOR UPDATE`,
        [id],
      )
      if (!locked.rows[0]) return
      await storage.remove(locked.rows[0].storage_key)
      await tx.query('UPDATE apks SET file_deleted_at = now() WHERE id = $1', [id])
      await audit(tx, NO_REQUEST, { action: 'apk.expired', actorId: null, target: { type: 'apk', id } })
      removed += 1
    })
  }
  return removed
}

/** Repairs scans whose job was lost: waiting ones are queued again, interrupted ones end as failed. */
export async function repairScans({ pool, queue }: Pick<Deps, 'pool' | 'queue'>, minAgeSeconds = 120): Promise<number> {
  const { rows } = await pool.query<{ id: string; storage_key: string; sha256: string }>(
    `SELECT scans.id, apks.storage_key, apks.sha256 FROM scans JOIN apks ON apks.id = scans.apk_id
     WHERE status IN ('queued', 'running')
       AND coalesce(started_at, scans.created_at) <= now() - make_interval(secs => $1)
     ORDER BY scans.created_at LIMIT ${BATCH}`,
    [minAgeSeconds],
  )
  let repaired = 0
  for (const { id, storage_key: storageKey, sha256 } of rows) {
    if (await queue.hasLiveJob(id)) continue
    const status = await inTransaction(pool, async (tx) => {
      const scan = await tx.query<{ status: string }>('SELECT status FROM scans WHERE id = $1 FOR UPDATE', [id])
      if (scan.rows[0]?.status === 'running') {
        await tx.query(
          `UPDATE scan_stages SET status = 'failed', reason = 'The scan was interrupted. Start it again.',
             finished_at = now()
           WHERE scan_id = $1 AND stage IN ('static', 'dynamic') AND status IN ('pending', 'running')`,
          [id],
        )
        await finishScanIfDone(tx, id)
      }
      return scan.rows[0]?.status
    })
    if (status === 'queued') {
      await queue.enqueue({ contractVersion: CONTRACT_VERSION, scanId: id, stage: 'static', storageKey, sha256 })
    }
    if (status === 'queued' || status === 'running') repaired += 1
  }
  return repaired
}

/** Each step is safe to repeat and to run in several API processes at once. One failing does not stop the others. */
export async function runMaintenance(deps: Deps): Promise<void> {
  const steps: Record<string, () => Promise<number>> = {
    expiredApks: () => expireApks(deps),
    abandonedUploads: () => deps.storage.clearAbandoned(ABANDONED_UPLOAD_MS),
    repairedScans: () => repairScans(deps),
    expiredConnectCodes: async () =>
      (await deps.pool.query('DELETE FROM connect_codes WHERE expires_at < now()')).rowCount ?? 0,
    expiredTokens: async () =>
      (await deps.pool.query('DELETE FROM refresh_tokens WHERE expires_at < now()')).rowCount ?? 0,
  }
  for (const [name, step] of Object.entries(steps)) {
    try {
      const count = await step()
      if (count) deps.logger.info({ [name]: count }, 'Maintenance')
    } catch (error) {
      deps.logger.error({ err: error, step: name }, 'Maintenance step failed')
    }
  }
}
