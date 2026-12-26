import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { inTransaction } from '@apk-analyzer/db'
import { MAX_APK_BYTES, UploadAuthorizationSchema, type UploadedApk } from '@apk-analyzer/shared'
import { Router } from 'express'
import type { Pool } from 'pg'
import { audit, requestInfo } from '../audit.ts'
import { currentUser, type Guards } from '../auth/guards.ts'
import { HttpProblem } from '../http/problem.ts'
import { parse } from '../http/validate.ts'
import { consume, type RateLimits } from '../rate-limits.ts'
import type { Storage } from '../storage/files.ts'
import { inspectApk } from '../storage/inspect.ts'
import { receiveUpload } from '../storage/receive.ts'

function parseAuthorization(text: string | undefined) {
  if (text === undefined) throw new HttpProblem('invalid_request', 'The form has no "authorization" field')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new HttpProblem('invalid_request', 'The "authorization" field is not JSON')
  }
  return parse(UploadAuthorizationSchema, value)
}

export function apkRoutes(deps: {
  pool: Pool
  guards: Guards
  limits: RateLimits
  storage: Storage
  retentionDays: number
  maxApkBytes?: number
}): Router {
  const { pool, guards, limits, storage, retentionDays, maxApkBytes = MAX_APK_BYTES } = deps
  const router = Router()

  router.post('/', guards.allow('admin', 'analyst'), async (req, res) => {
    const user = currentUser(res)
    await consume(limits.upload, user.id)
    const upload = await receiveUpload(req, storage.incoming, maxApkBytes)
    try {
      const authorization = parseAuthorization(upload.authorization)
      await inspectApk(upload.path, upload.sizeBytes)

      const saved = await inTransaction(pool, async (tx) => {
        // Uploading the same file again extends its retention and records a new authorization.
        const apk = await tx.query<{ id: string; storage_key: string }>(
          `INSERT INTO apks (owner_id, storage_key, original_filename, size_bytes, sha256, expires_at)
           VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))
           ON CONFLICT (owner_id, sha256) DO UPDATE
             SET expires_at = excluded.expires_at, file_deleted_at = NULL,
                 original_filename = excluded.original_filename
           RETURNING id, storage_key`,
          [user.id, randomUUID(), upload.filename, upload.sizeBytes, upload.sha256, retentionDays],
        )
        const { id, storage_key: storageKey } = apk.rows[0]!
        const declared = await tx.query<{ id: string }>(
          `INSERT INTO apk_authorizations
             (apk_id, declared_by, basis, reference, statement_version, dynamic_allowed, allowed_network_hosts)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [
            id,
            user.id,
            authorization.basis,
            authorization.reference ?? null,
            authorization.statementVersion,
            authorization.dynamicAllowed,
            authorization.allowedNetworkHosts,
          ],
        )
        const authorizationId = declared.rows[0]!.id
        await audit(tx, requestInfo(req, res), {
          action: 'apk.uploaded',
          actorId: user.id,
          target: { type: 'apk', id },
          details: { sha256: upload.sha256, authorizationId, basis: authorization.basis },
        })
        return { id, storageKey, authorizationId }
      })
      await storage.accept(upload.path, saved.storageKey)

      res.status(201).json({
        id: saved.id,
        authorizationId: saved.authorizationId,
        filename: upload.filename,
        sizeBytes: upload.sizeBytes,
        sha256: upload.sha256,
      } satisfies UploadedApk)
    } finally {
      await rm(upload.path, { force: true })
    }
  })

  return router
}
