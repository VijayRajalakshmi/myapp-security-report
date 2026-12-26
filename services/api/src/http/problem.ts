import type { Problem, ProblemCode } from '@apk-analyzer/shared'
import type { Response } from 'express'

const DEFAULTS: Record<ProblemCode, [status: number, title: string]> = {
  invalid_request: [400, 'The request is not valid'],
  invalid_credentials: [401, 'Email or password is wrong'],
  signed_out: [401, 'Sign in to continue'],
  password_change_required: [403, 'Change your password to continue'],
  forbidden: [403, 'You do not have access to this'],
  not_found: [404, 'Not found'],
  conflict: [409, 'This conflicts with the current state'],
  file_too_large: [413, 'The file is too large'],
  invalid_apk: [422, 'The file is not a valid APK'],
  authorization_not_valid: [403, 'The permission to test this app is not valid'],
  too_many_requests: [429, 'Too many requests'],
  too_many_scans: [429, 'Too many scans are in progress'],
  not_implemented: [501, 'Not implemented'],
  unavailable: [503, 'Temporarily unavailable'],
  internal: [500, 'Internal server error'],
}

/** An expected error whose detail is safe to show to the client. */
export class HttpProblem extends Error {
  readonly code: ProblemCode
  readonly detail: string | undefined
  readonly headers: Record<string, string>
  readonly phase: number | undefined

  constructor(
    code: ProblemCode,
    detail?: string,
    { headers = {}, phase }: { headers?: Record<string, string>; phase?: number } = {},
  ) {
    super(detail ?? DEFAULTS[code][1])
    this.code = code
    this.detail = detail
    this.headers = headers
    this.phase = phase
  }
}

/** Errors use the RFC 9457 "problem details" format. */
export function sendProblem(res: Response, problem: HttpProblem) {
  const [status, title] = DEFAULTS[problem.code]
  const body: Problem = {
    title,
    status,
    code: problem.code,
    ...(problem.detail && { detail: problem.detail }),
    ...(problem.phase && { phase: problem.phase }),
    requestId: res.locals.requestId as string,
  }
  res.status(status).set(problem.headers).type('application/problem+json').send(JSON.stringify(body))
}
