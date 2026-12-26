/** Creates an account from the command line. This is how the first administrator is made. */
import { inTransaction } from '@apk-analyzer/db'
import { CreateUserSchema } from '@apk-analyzer/shared'
import { Pool } from 'pg'
import { z } from 'zod'
import { NO_REQUEST } from './audit.ts'
import { createUser } from './auth/users.ts'
import { HttpProblem } from './http/problem.ts'

const [email, role, displayName] = process.argv.slice(2)
const input = CreateUserSchema.safeParse({ email, role, displayName })
if (!input.success) {
  console.error('Usage: npm run user:create -- <email> <admin|analyst|viewer> "<name>"')
  console.error(z.prettifyError(input.error))
  process.exit(1)
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Run: npm run env:init')
  process.exit(1)
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
try {
  const { user, temporaryPassword } = await inTransaction(pool, (tx) =>
    createUser(tx, NO_REQUEST, null, input.data),
  )
  console.log(`Created ${user.role} ${user.email}`)
  console.log(`Temporary password, shown only now and changed at first sign-in: ${temporaryPassword}`)
} catch (error) {
  if (!(error instanceof HttpProblem)) throw error
  console.error(error.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
