import type { User, UserRole } from '@apk-analyzer/shared'
import type { Request, RequestHandler, Response } from 'express'
import { HttpProblem } from '../http/problem.ts'
import { consume, type RateLimits } from '../rate-limits.ts'
import type { Sessions } from './sessions.ts'

export function createGuards(sessions: Sessions, limits: RateLimits) {
  async function authenticate(req: Request, res: Response) {
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1]
    if (!token) throw new HttpProblem('signed_out')
    const { user, sessionId } = await sessions.authenticate(token)
    res.locals.user = user
    res.locals.sessionId = sessionId
    await consume(limits.user, user.id)
    return user
  }

  /** For the few routes that must work before a temporary password has been changed. */
  const signedIn: RequestHandler = async (req, res, next) => {
    await authenticate(req, res)
    next()
  }

  /** Requires a finished account, and one of the roles if any are given. */
  const allow =
    (...roles: UserRole[]): RequestHandler =>
    async (req, res, next) => {
      const user = await authenticate(req, res)
      if (user.mustChangePassword) throw new HttpProblem('password_change_required')
      if (roles.length && !roles.includes(user.role)) throw new HttpProblem('forbidden')
      next()
    }

  return { signedIn, allow }
}
export type Guards = ReturnType<typeof createGuards>

/** Only valid behind one of the guards. */
export const currentUser = (res: Response) => res.locals.user as User
