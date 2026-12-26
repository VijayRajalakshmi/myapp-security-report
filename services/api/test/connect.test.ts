import { SessionSchema } from '@apk-analyzer/shared'
import { inTransaction } from '@apk-analyzer/db'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { NO_REQUEST } from '../src/audit.ts'
import { createConnectCode, findConnectUser } from '../src/auth/connect-codes.ts'
import { createUser } from '../src/auth/users.ts'
import { drawQr } from '../src/qr.ts'
import { bearer, login, PASSWORD, signUp, startTestApi, type TestApi } from './helpers.ts'

let api: TestApi
beforeAll(async () => {
  api = await startTestApi()
}, 60_000)
afterAll(() => api.stop())
beforeEach(() => api.freshLimits())

const codeFor = (userId: string) => inTransaction(api.pool, (tx) => createConnectCode(tx, userId))
const connect = (code: string) => request(api.app).post('/v1/auth/connect').send({ code })

it('makes an administrator when there is no account, and asks which one when there are several', async () => {
  const find = (email?: string) => inTransaction(api.pool, (tx) => findConnectUser(tx, email))
  const owner = await find()
  expect(owner.email).toBe('owner@apk-analyzer.internal')
  expect(await find()).toMatchObject({ id: owner.id })
  const { user } = await signUp(api, 'viewer')
  await expect(find()).rejects.toThrow(user.email)
  expect(await find(user.email.toUpperCase())).toMatchObject({ id: user.id })
  await expect(find('nobody@example.test')).rejects.toThrow('no active account')
})

it('signs in once, and stores only a hash', async () => {
  const { user } = await signUp(api, 'analyst')
  const code = await codeFor(user.id)
  expect(JSON.stringify((await api.pool.query('SELECT * FROM connect_codes')).rows)).not.toContain(code)
  const session = SessionSchema.parse((await connect(code).expect(200)).body)
  expect(session.user.id).toBe(user.id)
  await request(api.app)
    .get('/v1/scans')
    .set(...bearer(session))
    .expect(200)
  expect((await connect(code).expect(401)).body).toMatchObject({ code: 'invalid_credentials' })
})

it('lets only one of two simultaneous phones in', async () => {
  const { user } = await signUp(api, 'viewer')
  const code = await codeFor(user.id)
  const answers = await Promise.all([connect(code), connect(code)])
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 401])
})

it('refuses expired, replaced and made-up codes, and disabled accounts', async () => {
  const { user } = await signUp(api, 'viewer')
  const replaced = await codeFor(user.id)
  const expired = await codeFor(user.id)
  await connect(replaced).expect(401)
  await api.pool.query(`UPDATE connect_codes SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [user.id])
  await connect(expired).expect(401)
  await connect('x'.repeat(32)).expect(401)
  await connect('short').expect(400)
  const disabled = await codeFor(user.id)
  await api.pool.query('UPDATE users SET disabled_at = now() WHERE id = $1', [user.id])
  await connect(disabled).expect(401)
})

it('makes a temporary password useless, but keeps one the user chose', async () => {
  const created = await inTransaction(api.pool, (tx) =>
    createUser(tx, NO_REQUEST, null, { email: 'temp@example.test', displayName: 'T', role: 'viewer' }),
  )
  const session = SessionSchema.parse((await connect(await codeFor(created.user.id)).expect(200)).body)
  expect(session.user.mustChangePassword).toBe(false)
  await login(api, 'temp@example.test', created.temporaryPassword).expect(401)

  const { user } = await signUp(api, 'viewer')
  await codeFor(user.id)
  await login(api, user.email, PASSWORD).expect(200)
})

it('limits guessing', async () => {
  const statuses = []
  for (let i = 0; i < 31; i++) statuses.push((await connect('x'.repeat(32))).status)
  expect(statuses.at(-1)).toBe(429)
})

it('serves a page that works over http and allows only its own script', async () => {
  const { text, headers } = await request(api.app).get('/connect').expect(200)
  expect(text).toContain('apkanalyzer://connect?server=')
  expect(headers['content-security-policy']).toMatch(/default-src 'none'.*script-src 'sha256-/)
  expect(headers['content-security-policy']).not.toContain('upgrade-insecure-requests')
})

it('draws a square QR code with a light border', () => {
  const lines = drawQr('http://192.168.100.100:4000/connect#0123456789abcdef0123456789abcdef').split('\n')
  const width = lines[0]!.split('▀').length - 1
  expect(Math.ceil(width / 2)).toBe(lines.length)
  expect(lines[0]).not.toContain('8;5;16;')
})
