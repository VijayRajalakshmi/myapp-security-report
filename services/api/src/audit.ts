import type { Db } from '@apk-analyzer/db'
import type { Request, Response } from 'express'

export type AuditAction =
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.connect_code_created'
  | 'auth.logout'
  | 'auth.password_changed'
  | 'auth.refresh_reused'
  | 'user.created'
  | 'user.updated'
  | 'user.password_reset'
  | 'apk.uploaded'
  | 'apk.expired'
  | 'scan.created'

export type RequestInfo = { requestId: string | null; ip: string | null }
export const requestInfo = (req: Request, res: Response): RequestInfo => ({
  requestId: res.locals.requestId as string,
  ip: req.ip ?? null,
})
/** For actions the system takes by itself. */
export const NO_REQUEST: RequestInfo = { requestId: null, ip: null }

/** Call inside the transaction that makes the change, so neither is saved without the other. */
export async function audit(
  tx: Db,
  { requestId, ip }: RequestInfo,
  entry: {
    action: AuditAction
    actorId: string | null
    target?: { type: 'user' | 'apk' | 'scan'; id: string }
    details?: Record<string, unknown>
  },
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_logs (actor_id, action, target_type, target_id, request_id, ip_address, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.actorId,
      entry.action,
      entry.target?.type ?? null,
      entry.target?.id ?? null,
      requestId,
      ip,
      JSON.stringify(entry.details ?? {}),
    ],
  )
}
