import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inTransaction } from '@apk-analyzer/db'
import { startTestDatabase } from '@apk-analyzer/db/testing'
import { type AnalysisJob, AUTHORIZATION_STATEMENT, type Session, SessionSchema, type UserRole } from '@apk-analyzer/shared'
import { pino } from 'pino'
import request from 'supertest'
import { type AppDeps, createApp } from '../src/app.ts'
import { NO_REQUEST } from '../src/audit.ts'
import { createUser } from '../src/auth/users.ts'
import { createMemoryLimits } from '../src/rate-limits.ts'
import { openStorage } from '../src/storage/files.ts'

export const PASSWORD = 'correct horse battery staple'

export async function startTestApi(overrides: Partial<AppDeps> = {}) {
  const database = await startTestDatabase()
  const directory = await mkdtemp(join(tmpdir(), 'apk-api-'))
  const storage = await openStorage(directory)
  const jobs: AnalysisJob[] = []
  const live = new Set<string>()
  const queue = {
    enqueue: (job: AnalysisJob) => {
      jobs.push(job)
      live.add(job.scanId)
      return Promise.resolve()
    },
    hasLiveJob: (scanId: string) => Promise.resolve(live.has(scanId)),
  }
  const deps: AppDeps = {
    checks: { database: () => database.pool.query('SELECT 1') },
    logger: pino({ level: 'silent' }),
    pool: database.pool,
    queue,
    storage,
    limits: createMemoryLimits(),
    jwtSecret: 'test-only-secret-test-only-secret',
    retentionDays: 30,
    maxActiveScans: 2,
    trustedProxies: 0,
    maxApkBytes: 200_000,
    ...overrides,
  }
  // Limits build up across tests, so each test may swap in fresh ones.
  const api = {
    deps,
    directory,
    storage,
    queue,
    jobs,
    live,
    pool: database.pool,
    app: createApp(deps),
    freshLimits() {
      api.app = createApp({ ...deps, limits: createMemoryLimits() })
    },
    async stop() {
      await database.stop()
      await rm(directory, { recursive: true })
    },
  }
  return api
}
export type TestApi = Awaited<ReturnType<typeof startTestApi>>

let counter = 0
/** Creates an account the way an administrator would, then signs in and replaces the temporary password. */
export async function signUp(api: TestApi, role: UserRole): Promise<Session & { auth: [string, string] }> {
  counter += 1
  const email = `person${counter}@example.test`
  const { temporaryPassword } = await inTransaction(api.pool, (tx) =>
    createUser(tx, NO_REQUEST, null, { email, displayName: 'Person', role }),
  )
  const first = SessionSchema.parse((await login(api, email, temporaryPassword).expect(200)).body)
  const changed = await request(api.app)
    .post('/v1/auth/change-password')
    .set(...bearer(first))
    .send({ currentPassword: temporaryPassword, newPassword: PASSWORD })
    .expect(200)
  const session = SessionSchema.parse(changed.body)
  return { ...session, auth: bearer(session) }
}

export const bearer = (session: { accessToken: string }): [string, string] => [
  'Authorization',
  `Bearer ${session.accessToken}`,
]
export const login = (api: TestApi, email: string, password: string) =>
  request(api.app).post('/v1/auth/login').send({ email, password })
export const refresh = (api: TestApi, refreshToken: string) =>
  request(api.app).post('/v1/auth/refresh').send({ refreshToken })

export const ownerStatement = {
  basis: 'owner',
  statementVersion: AUTHORIZATION_STATEMENT.version,
  dynamicAllowed: false,
  allowedNetworkHosts: [],
}

type Entry = { name: string; data?: string; claimedSize?: number }
/** Builds a ZIP by hand, so tests can include names and sizes that a normal tool refuses to write. */
export function buildZip(entries: Entry[]): Buffer {
  const files: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const { name, data = 'x', claimedSize } of entries) {
    const nameBytes = Buffer.from(name)
    const content = Buffer.from(data)
    const method = claimedSize === undefined ? 0 : 8
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(content.length, 18)
    local.writeUInt32LE(claimedSize ?? content.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(content.length, 20)
    central.writeUInt32LE(claimedSize ?? content.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    files.push(local, nameBytes, content)
    directory.push(central, nameBytes)
    offset += local.length + nameBytes.length + content.length
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, ...directory, end])
}
/** Has the outline of an APK, but no app in it. */
export const minimalApk = (marker = '') =>
  buildZip([{ name: 'AndroidManifest.xml', data: `placeholder ${marker}` }, { name: 'classes.dex' }])

export const upload = (api: TestApi, auth: [string, string], file: Buffer, statement: object = ownerStatement) =>
  request(api.app)
    .post('/v1/apks')
    .set(...auth)
    .field('authorization', JSON.stringify(statement))
    .attach('apk', file, 'my app.apk')
