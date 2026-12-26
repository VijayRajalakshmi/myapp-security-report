import { type Session, SessionSchema } from '@apk-analyzer/shared'
import { SignJWT } from 'jose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../src/auth/passwords.ts'
import { bearer, login, PASSWORD, refresh, signUp, startTestApi, type TestApi } from './helpers.ts'

let api: TestApi
beforeAll(async () => {
  api = await startTestApi()
}, 60_000)
afterAll(() => api.stop())
beforeEach(() => api.freshLimits())

const me = (session: { accessToken: string }) =>
  request(api.app)
    .get('/v1/users/me')
    .set(...bearer(session))
const sessionOf = (response: { body: unknown }): Session => SessionSchema.parse(response.body)
const auditActions = async (actorId: string) => {
  const { rows } = await api.pool.query<{ action: string }>(
    'SELECT action FROM audit_logs WHERE actor_id = $1 OR target_id = $1 ORDER BY id',
    [actorId],
  )
  return rows.map(({ action }) => action)
}

describe('passwords', () => {
  it('are stored as salted Argon2id', async () => {
    const [first, second] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)])
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect(first).not.toBe(second)
    expect(await verifyPassword(PASSWORD, first)).toBe(true)
    expect(await verifyPassword(`${PASSWORD} `, first)).toBe(false)
  })
})

describe('signing in', () => {
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { user } = await signUp(api, 'viewer')
    const wrong = await login(api, user.email, 'wrong').expect(401)
    const unknown = await login(api, 'nobody@example.test', 'wrong').expect(401)
    expect({ ...wrong.body, requestId: '' }).toEqual({ ...unknown.body, requestId: '' })
    expect(await auditActions(user.id)).toContain('auth.login_failed')
  })

  it('stops guessing after five wrong passwords, even with the right one', async () => {
    const { user } = await signUp(api, 'viewer')
    for (let i = 0; i < 5; i++) await login(api, user.email, 'wrong').expect(401)
    const response = await login(api, user.email.toUpperCase(), PASSWORD).expect(429)
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('does not count successful sign-ins against the account', async () => {
    const { user } = await signUp(api, 'viewer')
    for (let i = 0; i < 7; i++) await login(api, user.email, PASSWORD).expect(200)
  })
})

describe('sessions', () => {
  it('replace the refresh token each time', async () => {
    const first = await signUp(api, 'viewer')
    const second = sessionOf(await refresh(api, first.refreshToken).expect(200))
    expect(second.refreshToken).not.toBe(first.refreshToken)
    await me(second).expect(200)
  })

  it('end completely when an old refresh token is used again', async () => {
    const first = await signUp(api, 'viewer')
    const second = sessionOf(await refresh(api, first.refreshToken).expect(200))
    await refresh(api, first.refreshToken).expect(401)
    await refresh(api, second.refreshToken).expect(401)
    await me(second).expect(401)
    expect(await auditActions(first.user.id)).toContain('auth.refresh_reused')
  })

  it('end immediately on sign-out, without touching other devices', async () => {
    const phone = await signUp(api, 'viewer')
    const tablet = sessionOf(await login(api, phone.user.email, PASSWORD))
    await request(api.app)
      .post('/v1/auth/logout')
      .set(...phone.auth)
      .expect(204)
    await me(phone).expect(401)
    await refresh(api, phone.refreshToken).expect(401)
    await me(tablet).expect(200)
  })

  it('reject forged, expired and unsigned tokens', async () => {
    const { user, accessToken } = await signUp(api, 'viewer')
    const sid = (JSON.parse(Buffer.from(accessToken.split('.')[1]!, 'base64url').toString()) as { sid: string }).sid
    const build = (secret: string, expires: string) =>
      new SignJWT({ sid })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer('apk-security-analyzer')
        .setSubject(user.id)
        .setExpirationTime(expires)
        .sign(new TextEncoder().encode(secret))
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${accessToken.split('.')[1]}.`
    await me({ accessToken: await build(api.deps.jwtSecret, '1m') }).expect(200)
    await me({ accessToken: await build('another-secret-another-secret-xx', '1m') }).expect(401)
    await me({ accessToken: await build(api.deps.jwtSecret, '-1m') }).expect(401)
    await me({ accessToken: unsigned }).expect(401)
  })

  it('store only a hash of the refresh token', async () => {
    const { refreshToken } = await signUp(api, 'viewer')
    const { rows } = await api.pool.query('SELECT * FROM refresh_tokens')
    expect(JSON.stringify(rows)).not.toContain(refreshToken)
  })
})

describe('changing a password', () => {
  const change = (auth: [string, string], currentPassword: string, newPassword: string) =>
    request(api.app)
      .post('/v1/auth/change-password')
      .set(...auth)
      .send({ currentPassword, newPassword })

  it('signs out other devices', async () => {
    const phone = await signUp(api, 'viewer')
    const tablet = sessionOf(await login(api, phone.user.email, PASSWORD))
    await change(phone.auth, PASSWORD, 'another long password').expect(200)
    await me(tablet).expect(401)
    await login(api, phone.user.email, PASSWORD).expect(401)
  })

  it('needs the current password and a long, different new one', async () => {
    const { auth } = await signUp(api, 'viewer')
    await change(auth, 'wrong', 'another long password').expect(400)
    await change(auth, PASSWORD, 'short').expect(400)
    await change(auth, PASSWORD, PASSWORD).expect(400)
  })
})

describe('administration', () => {
  const asAdmin = async () => {
    const admin = await signUp(api, 'admin')
    const send = (method: 'post' | 'patch' | 'get', path: string, body?: object) =>
      request(api.app)[method](path).set(...admin.auth).send(body)
    return { admin, send }
  }

  it.each(['analyst', 'viewer'] as const)('is refused to a %s', async (role) => {
    const { auth, user } = await signUp(api, role)
    for (const [method, path] of [
      ['get', '/v1/users'],
      ['post', '/v1/users'],
      ['patch', `/v1/users/${user.id}`],
      ['post', `/v1/users/${user.id}/reset-password`],
      ['get', '/v1/audit-logs'],
    ] as const) {
      await request(api.app)[method](path).set(...auth).send({ role: 'admin' }).expect(403)
    }
  })

  it('creates accounts that must replace their temporary password first', async () => {
    const { send } = await asAdmin()
    const input = { email: 'New.Person@Example.test', displayName: 'New', role: 'analyst' }
    const created = (await send('post', '/v1/users', input).expect(201)).body as { temporaryPassword: string }
    await send('post', '/v1/users', { ...input, email: 'new.person@example.test' }).expect(409)

    const session = sessionOf(await login(api, 'new.person@example.test', created.temporaryPassword).expect(200))
    await me(session).expect(200)
    const blocked = await request(api.app)
      .get('/v1/scans')
      .set(...bearer(session))
      .expect(403)
    expect(blocked.body).toMatchObject({ code: 'password_change_required' })
  })

  it('applies a role change and a disabled account immediately', async () => {
    const { send } = await asAdmin()
    const person = await signUp(api, 'admin')
    await send('patch', `/v1/users/${person.user.id}`, { role: 'viewer' }).expect(200)
    await request(api.app)
      .get('/v1/users')
      .set(...person.auth)
      .expect(403)
    await send('patch', `/v1/users/${person.user.id}`, { disabled: true }).expect(200)
    await me(person).expect(401)
    await refresh(api, person.refreshToken).expect(401)
    await login(api, person.user.email, PASSWORD).expect(401)
  })

  it('cannot remove your own access', async () => {
    const { admin, send } = await asAdmin()
    await send('patch', `/v1/users/${admin.user.id}`, { role: 'viewer' }).expect(409)
  })

  it('shows the audit log in pages', async () => {
    const { admin, send } = await asAdmin()
    await api.pool.query(`INSERT INTO audit_logs (action) SELECT 'test' FROM generate_series(1, 60)`)
    const first = (await send('get', '/v1/audit-logs').expect(200)).body as { items: { id: string }[]; nextCursor: string }
    expect(first.items).toHaveLength(50)
    const second = (await send('get', `/v1/audit-logs?cursor=${first.nextCursor}`).expect(200)).body as typeof first
    expect(Number(second.items[0]!.id)).toBeLessThan(Number(first.items.at(-1)!.id))
    expect(await auditActions(admin.user.id)).toContain('auth.login')
  })
})
