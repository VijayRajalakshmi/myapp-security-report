import { MetaSchema } from '@apk-analyzer/shared'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { signUp, startTestApi, type TestApi } from './helpers.ts'

let api: TestApi
beforeAll(async () => {
  api = await startTestApi()
}, 60_000)
afterAll(() => api.stop())

const up = () => Promise.resolve()
const down = () => Promise.reject(new Error('connect failed for postgres://user:hunter2@db'))

describe('health', () => {
  it('is not ready when a dependency is down, does not leak why, and stays live', async () => {
    const broken = createApp({ ...api.deps, checks: { database: down, redis: up } })
    const response = await request(broken).get('/health/ready').expect(503)
    expect(response.body).toEqual({
      status: 'unavailable',
      dependencies: { database: 'unavailable', redis: 'ok' },
    })
    await request(broken).get('/health/live').expect(200)
  })

  it('is ready when every dependency answers', () => request(api.app).get('/health/ready').expect(200))
})

it('lists analysis and reports as not implemented', async () => {
  const response = await request(api.app).get('/v1/meta').expect(200)
  const { features } = MetaSchema.parse(response.body)
  expect(features.filter(({ status }) => status === 'not_implemented').map(({ id }) => id)).toEqual([
    'static_analysis',
    'dynamic_analysis',
    'reports',
  ])
})

it('answers 501 for report files', async () => {
  const { auth } = await signUp(api, 'analyst')
  const response = await request(api.app)
    .get('/v1/reports/123/file')
    .set(...auth)
    .expect(501)
  expect(response.body).toMatchObject({ code: 'not_implemented', phase: 6 })
})

it.each([
  ['get', '/v1/users/me'],
  ['get', '/v1/users'],
  ['post', '/v1/users'],
  ['post', '/v1/apks'],
  ['post', '/v1/scans'],
  ['get', '/v1/scans'],
  ['get', '/v1/scans/00000000-0000-4000-8000-000000000001'],
  ['get', '/v1/audit-logs'],
  ['get', '/v1/reports/1/file'],
  ['post', '/v1/auth/logout'],
  ['post', '/v1/auth/change-password'],
] as const)('%s %s needs a signed-in user', async (method, path) => {
  const response = await request(api.app)[method](path).expect(401)
  expect(response.type).toBe('application/problem+json')
  expect(response.body).toMatchObject({ code: 'signed_out' })
})

it('sets security headers, forbids caching and hides the framework', async () => {
  const response = await request(api.app).get('/v1/missing').expect(404)
  expect(response.headers).toHaveProperty('content-security-policy')
  expect(response.headers).toHaveProperty('x-request-id')
  expect(response.headers['cache-control']).toBe('no-store')
  expect(response.headers).not.toHaveProperty('x-powered-by')
})

it('answers 400, not 500, to malformed JSON', () =>
  request(api.app).post('/v1/auth/login').type('json').send('{"email":').expect(400))

describe('configuration', () => {
  const valid = {
    DATABASE_URL: 'postgres://u:p@localhost/db',
    REDIS_URL: 'redis://localhost',
    JWT_SECRET: 'x'.repeat(32),
  }

  it('applies safe defaults', () => {
    expect(loadConfig(valid)).toMatchObject({ API_HOST: '127.0.0.1', TRUSTED_PROXIES: 0 })
  })

  it.each([
    ['DATABASE_URL', 'postgres://u:CHANGE_ME_PRIVATE@localhost/db'],
    ['JWT_SECRET', 'CHANGE_ME_PRIVATE'.repeat(3)],
    ['JWT_SECRET', 'PRIVATE'],
  ])('rejects a weak or placeholder %s without printing it', (name, value) => {
    const load = () => loadConfig({ ...valid, [name]: value })
    expect(load).toThrow(name)
    expect(load).not.toThrow('PRIVATE')
  })
})
