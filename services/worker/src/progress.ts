import { finishScanIfDone, inTransaction } from '@apk-analyzer/db'
import type { AnalysisStage, StageStatus } from '@apk-analyzer/shared'
import type { Pool } from 'pg'

export type Claim = 'run' | 'already_done' | 'stop'

/**
 * Marks a stage as running, after checking that the scan is still wanted and still authorized. A stage that is
 * already `running` may be claimed again: BullMQ only repeats a job after its worker disappeared.
 */
export function claimStage(pool: Pool, scanId: string, stage: AnalysisStage): Promise<Claim> {
  return inTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ status: string; authorized: boolean }>(
      `SELECT scans.status, auth.revoked_at IS NULL AND (auth.valid_until IS NULL OR auth.valid_until > now())
         AND ($2 <> 'dynamic' OR auth.dynamic_allowed) AS authorized
       FROM scans JOIN apk_authorizations auth ON auth.id = scans.authorization_id
       WHERE scans.id = $1 FOR UPDATE OF scans`,
      [scanId, stage],
    )
    const scan = rows[0]
    if (!scan || (scan.status !== 'queued' && scan.status !== 'running')) return 'stop'

    if (!scan.authorized) {
      await tx.query(
        `UPDATE scan_stages SET status = 'failed', finished_at = now(),
           reason = 'The permission to test this app is no longer valid.'
         WHERE scan_id = $1 AND stage IN ('static', 'dynamic') AND status IN ('pending', 'running')`,
        [scanId],
      )
      await finishScanIfDone(tx, scanId)
      return 'stop'
    }

    const claimed = await tx.query(
      `UPDATE scan_stages SET status = 'running', started_at = now()
       WHERE scan_id = $1 AND stage = $2 AND status IN ('pending', 'running')`,
      [scanId, stage],
    )
    if (!claimed.rowCount) return 'already_done'
    await tx.query(
      `UPDATE scans SET status = 'running', started_at = coalesce(started_at, now()) WHERE id = $1`,
      [scanId],
    )
    return 'run'
  })
}

export async function recordStage(
  pool: Pool,
  scanId: string,
  stage: AnalysisStage,
  status: Extract<StageStatus, 'failed' | 'not_implemented'>,
  reason: string,
): Promise<void> {
  await pool.query(
    `UPDATE scan_stages SET status = $3, reason = $4, finished_at = now()
     WHERE scan_id = $1 AND stage = $2 AND status = 'running'`,
    [scanId, stage, status, reason],
  )
}

/** Returns true if another analysis stage is still waiting. Otherwise it finishes the scan. */
export function advanceScan(pool: Pool, scanId: string): Promise<boolean> {
  return inTransaction(pool, async (tx) => {
    await tx.query('SELECT 1 FROM scans WHERE id = $1 FOR UPDATE', [scanId])
    return !(await finishScanIfDone(tx, scanId))
  })
}
