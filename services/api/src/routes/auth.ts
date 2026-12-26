import { inTransaction } from '@apk-analyzer/db'
import { ChangePasswordSchema, ConnectSchema, LoginSchema, RefreshSchema, type Session } from '@apk-analyzer/shared'
import { Router } from 'express'
import type { Pool } from 'pg'
import { audit, requestInfo } from '../audit.ts'
import { redeemConnectCode } from '../auth/connect-codes.ts'
import { currentUser, type Guards } from '../auth/guards.ts'
import { hashPassword, verifyNothing, verifyPassword } from '../auth/passwords.ts'
import { revoke, type Sessions } from '../auth/sessions.ts'
import { toUser, USER_COLUMNS, type UserRow } from '../auth/users.ts'
import { HttpProblem } from '../http/problem.ts'
import { parse } from '../http/validate.ts'
import { consume, type RateLimits } from '../rate-limits.ts'

export function authRoutes(deps: { pool: Pool; sessions: Sessions; guards: Guards; limits: RateLimits }): Router {
  const { pool, sessions, guards, limits } = deps
  const router = Router()

  router.post('/login', async (req, res) => {
    const { email, password } = parse(LoginSchema, req.body)
    const info = requestInfo(req, res)
    const accountKey = `${email}|${req.ip}`
    await consume(limits.loginAddress, req.ip ?? 'unknown')
    // Counted before the check, so parallel guesses cannot slip through. A correct password clears them.
    await consume(limits.loginAccount, accountKey)
    await consume(limits.loginAccountGlobal, email)

    const { rows } = await pool.query<UserRow & { password_hash: string }>(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE lower(email) = $1`,
      [email],
    )
    const row = rows[0]
    const matches = row ? await verifyPassword(password, row.password_hash) : await verifyNothing(password)
    if (!row || !matches || row.disabled_at) {
      // The typed email is not recorded: people sometimes type their password there.
      await audit(pool, info, {
        action: 'auth.login_failed',
        actorId: null,
        ...(row && { target: { type: 'user' as const, id: row.id } }),
      })
      throw new HttpProblem('invalid_credentials')
    }

    await Promise.all([limits.loginAccount.delete(accountKey), limits.loginAccountGlobal.delete(email)])
    const session = await inTransaction(pool, async (tx) => {
      await audit(tx, info, { action: 'auth.login', actorId: row.id })
      return sessions.issue(tx, toUser(row))
    })
    res.json(session satisfies Session)
  })

  /** Signs in with the one-time code from `npm run connect`. */
  router.post('/connect', async (req, res) => {
    const { code } = parse(ConnectSchema, req.body)
    await consume(limits.loginAddress, req.ip ?? 'unknown')
    const session = await inTransaction(pool, async (tx) => {
      const userId = await redeemConnectCode(tx, code)
      if (!userId) return null
      const { rows } = await tx.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 AND disabled_at IS NULL`,
        [userId],
      )
      if (!rows[0]) return null
      await audit(tx, requestInfo(req, res), {
        action: 'auth.login',
        actorId: userId,
        details: { method: 'connect_code' },
      })
      return sessions.issue(tx, toUser(rows[0]))
    })
    if (!session) throw new HttpProblem('invalid_credentials', 'The code has expired or was already used')
    res.json(session satisfies Session)
  })

  router.post('/refresh', async (req, res) => {
    const { refreshToken } = parse(RefreshSchema, req.body)
    res.json((await sessions.refresh(refreshToken, requestInfo(req, res))) satisfies Session)
  })

  router.post('/logout', guards.signedIn, async (req, res) => {
    await inTransaction(pool, async (tx) => {
      await revoke(tx, 'family_id', res.locals.sessionId as string)
      await audit(tx, requestInfo(req, res), { action: 'auth.logout', actorId: currentUser(res).id })
    })
    res.status(204).end()
  })

  /** Ends every session, including this one, and answers with a new one. */
  router.post('/change-password', guards.signedIn, async (req, res) => {
    const { currentPassword, newPassword } = parse(ChangePasswordSchema, req.body)
    const user = currentUser(res)
    await consume(limits.loginAccount, `change|${user.id}`)

    const { rows } = await pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
      user.id,
    ])
    const oldHash = rows[0]!.password_hash
    if (!(await verifyPassword(currentPassword, oldHash))) {
      throw new HttpProblem('invalid_request', 'The current password is wrong')
    }
    if (currentPassword === newPassword) {
      throw new HttpProblem('invalid_request', 'The new password must be different')
    }
    const newHash = await hashPassword(newPassword)

    const session = await inTransaction(pool, async (tx) => {
      const updated = await tx.query<UserRow>(
        `UPDATE users SET password_hash = $2, must_change_password = false, updated_at = now()
         WHERE id = $1 AND password_hash = $3 AND disabled_at IS NULL RETURNING ${USER_COLUMNS}`,
        [user.id, newHash, oldHash],
      )
      if (!updated.rows[0]) throw new HttpProblem('conflict', 'The password was changed at the same time elsewhere')
      await revoke(tx, 'user_id', user.id)
      await audit(tx, requestInfo(req, res), { action: 'auth.password_changed', actorId: user.id })
      return sessions.issue(tx, toUser(updated.rows[0]))
    })
    await limits.loginAccount.delete(`change|${user.id}`)
    res.json(session satisfies Session)
  })

  return router
}
