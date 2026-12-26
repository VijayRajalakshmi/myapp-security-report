import { AuditPageSchema } from '@apk-analyzer/shared'
import { Router } from 'express'
import type { Pool } from 'pg'
import { z } from 'zod'
import type { Guards } from '../auth/guards.ts'
import { parse } from '../http/validate.ts'

const PAGE_SIZE = 50
const QuerySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
})

export function auditLogRoutes({ pool, guards }: { pool: Pool; guards: Guards }): Router {
  const router = Router()
  router.get('/', guards.allow('admin'), async (req, res) => {
    const { cursor } = parse(QuerySchema, req.query)
    const { rows } = await pool.query<{ id: string; occurred_at: Date }>(
      `SELECT id, occurred_at, actor_id AS "actorId", action, target_type AS "targetType", target_id AS "targetId",
         request_id AS "requestId", host(ip_address) AS "ipAddress", details
       FROM audit_logs WHERE $1::bigint IS NULL OR id < $1 ORDER BY id DESC LIMIT $2`,
      [cursor ?? null, PAGE_SIZE + 1],
    )
    const items = rows
      .slice(0, PAGE_SIZE)
      .map(({ occurred_at, ...row }) => ({ ...row, occurredAt: occurred_at.toISOString() }))
    res.json(AuditPageSchema.parse({ items, nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null }))
  })
  return router
}
