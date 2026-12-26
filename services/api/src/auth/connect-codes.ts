import { randomBytes } from 'node:crypto'
import type { Db } from '@apk-analyzer/db'
import { audit, NO_REQUEST } from '../audit.ts'
import { hashPassword } from './passwords.ts'
import { hashToken } from './sessions.ts'
import { createUser, type UserRow } from './users.ts'

export const CONNECT_MINUTES = 10
const OWNER = { email: 'owner@apk-analyzer.internal', displayName: 'Owner', role: 'admin' } as const

/** Picks the account to connect: the given one, the only one, or a new administrator if there are none. */
export async function findConnectUser(tx: Db, email?: string): Promise<{ id: string; email: string }> {
  const { rows } = await tx.query<Pick<UserRow, 'id' | 'email'>>(
    `SELECT id, email FROM users WHERE disabled_at IS NULL AND ($1::text IS NULL OR lower(email) = lower($1))
     ORDER BY created_at`,
    [email ?? null],
  )
  if (rows.length === 1) return rows[0]!
  if (rows.length > 1) {
    throw new Error(`Say which account to connect: npm run connect -- <email>\n${rows.map((row) => row.email).join('\n')}`)
  }
  if (email) throw new Error(`There is no active account for ${email}`)
  const { user } = await createUser(tx, NO_REQUEST, null, OWNER)
  return user
}

/**
 * Replaces earlier codes, so only the newest QR code works. A temporary password is made useless as well: whoever scans
 * the code never needs it, and it may have been seen by others.
 */
export async function createConnectCode(tx: Db, userId: string): Promise<string> {
  const code = randomBytes(24).toString('base64url')
  await tx.query('DELETE FROM connect_codes WHERE user_id = $1 OR expires_at < now()', [userId])
  await tx.query(
    `INSERT INTO connect_codes (code_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [hashToken(code), userId, CONNECT_MINUTES],
  )
  await tx.query(
    `UPDATE users SET password_hash = $2, must_change_password = false, updated_at = now()
     WHERE id = $1 AND must_change_password`,
    [userId, await hashPassword(randomBytes(32).toString('base64url'))],
  )
  await audit(tx, NO_REQUEST, {
    action: 'auth.connect_code_created',
    actorId: null,
    target: { type: 'user', id: userId },
  })
  return code
}

/** Uses up the code. Returns the user it belongs to, or null. */
export async function redeemConnectCode(tx: Db, code: string): Promise<string | null> {
  const { rows } = await tx.query<{ user_id: string; valid: boolean }>(
    'DELETE FROM connect_codes WHERE code_hash = $1 RETURNING user_id, expires_at > now() AS valid',
    [hashToken(code)],
  )
  return rows[0]?.valid ? rows[0].user_id : null
}
