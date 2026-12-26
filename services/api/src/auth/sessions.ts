import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { type Db, inTransaction } from '@apk-analyzer/db'
import type { Session, User } from '@apk-analyzer/shared'
import { jwtVerify, SignJWT } from 'jose'
import type { Pool } from 'pg'
import { audit, type RequestInfo } from '../audit.ts'
import { HttpProblem } from '../http/problem.ts'
import { toUser, USER_COLUMNS, type UserRow } from './users.ts'

const ACCESS_SECONDS = 15 * 60
const REFRESH_DAYS = 30
const ISSUER = 'apk-security-analyzer'

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export type Sessions = ReturnType<typeof createSessions>

/**
 * A session is a "family" of refresh tokens. Each refresh replaces the token. If a replaced token is used again,
 * someone has a copy, so the whole family is revoked.
 */
export function createSessions(pool: Pool, secret: string) {
  const key = new TextEncoder().encode(secret)

  async function issue(tx: Db, user: User, familyId: string = randomUUID()): Promise<Session> {
    const refreshToken = randomBytes(32).toString('base64url')
    await tx.query(
      `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
      [user.id, familyId, hashToken(refreshToken), REFRESH_DAYS],
    )
    const accessToken = await new SignJWT({ sid: familyId })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ISSUER)
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_SECONDS}s`)
      .sign(key)
    return { accessToken, accessExpiresInSeconds: ACCESS_SECONDS, refreshToken, user }
  }

  /**
   * Checks the token, then the database, so signing out, disabling an account and changing a role take effect
   * immediately and not when the token expires.
   */
  async function authenticate(accessToken: string): Promise<{ user: User; sessionId: string }> {
    const payload = await jwtVerify(accessToken, key, { issuer: ISSUER, algorithms: ['HS256'] }).then(
      (result) => result.payload,
      () => {
        throw new HttpProblem('signed_out')
      },
    )
    const { rows } = await pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users
       WHERE id = $1 AND disabled_at IS NULL AND EXISTS (
         SELECT 1 FROM refresh_tokens
         WHERE family_id = $2 AND user_id = users.id AND revoked_at IS NULL AND expires_at > now())`,
      [payload.sub, payload.sid],
    )
    if (!rows[0]) throw new HttpProblem('signed_out')
    return { user: toUser(rows[0]), sessionId: payload.sid as string }
  }

  async function refresh(refreshToken: string, info: RequestInfo): Promise<Session> {
    // The reuse case must commit its revocation, so the error is thrown after the transaction.
    const session = await inTransaction(pool, async (tx) => {
      const { rows } = await tx.query<{ id: string; user_id: string; family_id: string; revoked: boolean; expired: boolean }>(
        `SELECT id, user_id, family_id, revoked_at IS NOT NULL AS revoked, expires_at <= now() AS expired
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
        [hashToken(refreshToken)],
      )
      const token = rows[0]
      if (!token || token.expired) return null
      if (token.revoked) {
        const revoked = await revoke(tx, 'family_id', token.family_id)
        // Zero when the user had simply signed out.
        if (revoked) await audit(tx, info, { action: 'auth.refresh_reused', actorId: token.user_id })
        return null
      }
      const user = await tx.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND disabled_at IS NULL`,
        [token.user_id],
      )
      if (!user.rows[0]) return null
      await tx.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [token.id])
      return issue(tx, toUser(user.rows[0]), token.family_id)
    })
    if (!session) throw new HttpProblem('signed_out')
    return session
  }

  return { issue, authenticate, refresh }
}

/** Ends one session (`family_id`) or all sessions of a user (`user_id`). Returns how many tokens were live. */
export async function revoke(tx: Db, column: 'family_id' | 'user_id', id: string): Promise<number> {
  const { rowCount } = await tx.query(
    `UPDATE refresh_tokens SET revoked_at = now() WHERE ${column} = $1 AND revoked_at IS NULL`,
    [id],
  )
  return rowCount ?? 0
}
