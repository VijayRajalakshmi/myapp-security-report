import { inTransaction } from '@apk-analyzer/db'
import { CreateUserSchema, UpdateUserSchema } from '@apk-analyzer/shared'
import { Router } from 'express'
import type { Pool } from 'pg'
import { audit, requestInfo } from '../audit.ts'
import { currentUser, type Guards } from '../auth/guards.ts'
import { createTemporaryPassword, hashPassword } from '../auth/passwords.ts'
import { revoke } from '../auth/sessions.ts'
import { createUser, toUser, USER_COLUMNS, type UserRow } from '../auth/users.ts'
import { HttpProblem } from '../http/problem.ts'
import { parse, parseId } from '../http/validate.ts'

export function userRoutes({ pool, guards }: { pool: Pool; guards: Guards }): Router {
  const router = Router()

  router.get('/me', guards.signedIn, (_req, res) => {
    res.json(currentUser(res))
  })

  router.get('/', guards.allow('admin'), async (_req, res) => {
    const { rows } = await pool.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users ORDER BY lower(email)`)
    res.json({ items: rows.map(toUser) })
  })

  router.post('/', guards.allow('admin'), async (req, res) => {
    const input = parse(CreateUserSchema, req.body)
    const created = await inTransaction(pool, (tx) =>
      createUser(tx, requestInfo(req, res), currentUser(res).id, input),
    )
    res.status(201).json(created)
  })

  router.patch('/:id', guards.allow('admin'), async (req, res) => {
    const id = parseId(req.params.id)
    const change = parse(UpdateUserSchema, req.body)
    // Guarantees that an administrator always remains, and prevents locking yourself out by mistake.
    if (id === currentUser(res).id) throw new HttpProblem('conflict', 'You cannot change your own role or access')

    const user = await inTransaction(pool, async (tx) => {
      const { rows } = await tx.query<UserRow>(
        `UPDATE users SET role = coalesce($2, role), updated_at = now(),
           disabled_at = CASE $3::boolean WHEN true THEN coalesce(disabled_at, now()) WHEN false THEN NULL
             ELSE disabled_at END
         WHERE id = $1 RETURNING ${USER_COLUMNS}`,
        [id, change.role ?? null, change.disabled ?? null],
      )
      if (!rows[0]) throw new HttpProblem('not_found')
      if (change.disabled) await revoke(tx, 'user_id', id)
      await audit(tx, requestInfo(req, res), {
        action: 'user.updated',
        actorId: currentUser(res).id,
        target: { type: 'user', id },
        details: change,
      })
      return toUser(rows[0])
    })
    res.json(user)
  })

  router.post('/:id/reset-password', guards.allow('admin'), async (req, res) => {
    const id = parseId(req.params.id)
    const temporaryPassword = createTemporaryPassword()
    const hash = await hashPassword(temporaryPassword)
    await inTransaction(pool, async (tx) => {
      const { rowCount } = await tx.query(
        'UPDATE users SET password_hash = $2, must_change_password = true, updated_at = now() WHERE id = $1',
        [id, hash],
      )
      if (!rowCount) throw new HttpProblem('not_found')
      await revoke(tx, 'user_id', id)
      await audit(tx, requestInfo(req, res), {
        action: 'user.password_reset',
        actorId: currentUser(res).id,
        target: { type: 'user', id },
      })
    })
    res.json({ temporaryPassword })
  })

  return router
}
