import type { Db } from '@apk-analyzer/db'
import type { User, UserRole } from '@apk-analyzer/shared'
import { audit, type RequestInfo } from '../audit.ts'
import { HttpProblem } from '../http/problem.ts'
import { createTemporaryPassword, hashPassword } from './passwords.ts'

export const USER_COLUMNS = 'id, email, display_name, role, must_change_password, disabled_at, created_at'
export type UserRow = {
  id: string
  email: string
  display_name: string
  role: UserRole
  must_change_password: boolean
  disabled_at: Date | null
  created_at: Date
}

export const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  displayName: row.display_name,
  role: row.role,
  mustChangePassword: row.must_change_password,
  disabled: row.disabled_at !== null,
  createdAt: row.created_at.toISOString(),
})

/** Creates an account with a temporary password, which is returned once and must be changed at first sign-in. */
export async function createUser(
  tx: Db,
  info: RequestInfo,
  actorId: string | null,
  input: { email: string; displayName: string; role: UserRole },
): Promise<{ user: User; temporaryPassword: string }> {
  const temporaryPassword = createTemporaryPassword()
  const { rows } = await tx.query<UserRow>(
    `INSERT INTO users (email, display_name, role, password_hash, must_change_password)
     VALUES ($1, $2, $3, $4, true) ON CONFLICT (lower(email)) DO NOTHING RETURNING ${USER_COLUMNS}`,
    [input.email, input.displayName, input.role, await hashPassword(temporaryPassword)],
  )
  if (!rows[0]) throw new HttpProblem('conflict', 'An account with this email already exists')
  const user = toUser(rows[0])
  await audit(tx, info, {
    action: 'user.created',
    actorId,
    target: { type: 'user', id: user.id },
    details: { role: user.role },
  })
  return { user, temporaryPassword }
}
