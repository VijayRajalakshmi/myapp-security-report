import type { Db } from './transaction.ts'

/**
 * Sets the final scan status once no analysis stage is waiting or running. The caller must hold a lock on the scan
 * row. Returns true if the scan is now finished.
 */
export async function finishScanIfDone(tx: Db, scanId: string): Promise<boolean> {
  const { rows } = await tx.query<{ stage: string; status: string; reason: string | null }>(
    `SELECT stage, status, reason FROM scan_stages WHERE scan_id = $1 AND stage IN ('static', 'dynamic')
     ORDER BY CASE stage WHEN 'static' THEN 1 ELSE 2 END`,
    [scanId],
  )
  if (rows.some(({ status }) => status === 'pending' || status === 'running')) return false

  const requested = rows.filter(({ status }) => status !== 'skipped')
  const succeeded = requested.filter(({ status }) => status === 'succeeded')
  const status = !succeeded.length ? 'failed' : succeeded.length === requested.length ? 'completed' : 'partial'
  const reason = status === 'failed' ? (requested[0]?.reason ?? 'No analysis was run.') : null

  await tx.query(
    `UPDATE scan_stages SET status = 'not_implemented', reason = 'Reports are planned for Phase 6.'
     WHERE scan_id = $1 AND stage = 'report' AND status = 'pending'`,
    [scanId],
  )
  await tx.query(
    `UPDATE scans SET status = $2, failure_reason = $3, finished_at = now()
     WHERE id = $1 AND status IN ('queued', 'running')`,
    [scanId, status, reason],
  )
  return true
}
