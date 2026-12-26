import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as shared from '@apk-analyzer/shared'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrate } from '../src/migrate.ts'
import { startTestDatabase } from './database.ts'

let database: Awaited<ReturnType<typeof startTestDatabase>>
let client: Client

beforeAll(async () => {
  database = await startTestDatabase({ migrated: false })
  client = new Client(database.connection)
  await client.connect()
  expect(await migrate(client)).toEqual(['0001_initial.sql', '0002_accounts.sql', '0003_connect_codes.sql'])
}, 60_000)

afterAll(async () => {
  await client.end()
  await database.stop()
})

async function insertId(sql: string, values: unknown[]): Promise<string> {
  const { rows } = await client.query<{ id: string }>(`${sql} RETURNING id`, values)
  return rows[0]!.id
}

let counter = 0
async function createApk() {
  counter += 1
  const user = await insertId(`INSERT INTO users (email, display_name, password_hash, role) VALUES ($1, $2, $3, 'analyst')`, [
    `user${counter}@example.test`,
    'Test user',
    'not-a-real-hash',
  ])
  const apk = await insertId(
    `INSERT INTO apks (owner_id, storage_key, original_filename, size_bytes, sha256, expires_at)
     VALUES ($1, gen_random_uuid(), 'test.apk', 1, $2, now())`,
    [user, 'a'.repeat(64)],
  )
  const authorization = await insertId(
    `INSERT INTO apk_authorizations (apk_id, declared_by, basis, statement_version) VALUES ($1, $2, 'owner', '1')`,
    [apk, user],
  )
  return { user, apk, authorization }
}

const insertScan = (apk: string, authorization: string, user: string) =>
  insertId('INSERT INTO scans (apk_id, authorization_id, requested_by) VALUES ($1, $2, $3)', [
    apk,
    authorization,
    user,
  ])

describe('runner', () => {
  it('does nothing the second time', async () => {
    expect(await migrate(client)).toEqual([])
  })

  it('rolls back a broken migration and refuses an edited one', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'migrations-'))
    try {
      const file = join(directory, '9999_example.sql')
      await writeFile(file, 'CREATE TABLE example (id int); SELECT broken;')
      await expect(migrate(client, directory)).rejects.toThrow()
      await writeFile(file, 'CREATE TABLE example (id int);')
      expect(await migrate(client, directory)).toEqual(['9999_example.sql'])
      await writeFile(file, 'CREATE TABLE example (id bigint);')
      await expect(migrate(client, directory)).rejects.toThrow('was edited')
    } finally {
      await rm(directory, { recursive: true })
    }
  })
})

describe('rules held by the database', () => {
  it('accepts a scan only with an authorization for the same APK', async () => {
    const first = await createApk()
    const second = await createApk()
    await expect(insertScan(first.apk, first.authorization, first.user)).resolves.toBeTruthy()
    await expect(insertScan(first.apk, second.authorization, first.user)).rejects.toThrow('foreign key')
  })

  it.each([null, ''])('requires a reference for written authorization (%j)', async (reference) => {
    const { apk, user } = await createApk()
    await expect(
      client.query(
        `INSERT INTO apk_authorizations (apk_id, declared_by, basis, reference, statement_version)
         VALUES ($1, $2, 'written_authorization', $3, '1')`,
        [apk, user, reference],
      ),
    ).rejects.toThrow('check constraint')
  })

  it('requires a reason when a stage did not run', async () => {
    const { apk, authorization, user } = await createApk()
    const scan = await insertScan(apk, authorization, user)
    await expect(
      client.query(`INSERT INTO scan_stages (scan_id, stage, status) VALUES ($1, 'static', 'not_implemented')`, [
        scan,
      ]),
    ).rejects.toThrow('check constraint')
  })

  it.each(['UPDATE audit_logs SET action = $$x$$', 'DELETE FROM audit_logs', 'TRUNCATE audit_logs'])(
    'keeps the audit log append-only: %s',
    async (sql) => {
      await client.query(`INSERT INTO audit_logs (action) VALUES ('test')`)
      await expect(client.query(sql)).rejects.toThrow('append-only')
    },
  )
})

it.each([
  ['users', 'role', shared.USER_ROLES],
  ['apk_authorizations', 'basis', shared.AUTHORIZATION_BASES],
  ['scans', 'status', shared.SCAN_STATUSES],
  ['scan_stages', 'stage', shared.SCAN_STAGES],
  ['scan_stages', 'status', shared.STAGE_STATUSES],
  ['findings', 'stage', shared.ANALYSIS_STAGES],
  ['findings', 'category', shared.FINDING_CATEGORIES],
  ['findings', 'severity', shared.SEVERITIES],
  ['findings', 'confidence', shared.CONFIDENCES],
])('%s.%s allows the same values as the shared types', async (table, column, expected) => {
  const { rows } = await client.query<{ definition: string }>(
    'SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = $1',
    [`${table}_${column}_check`],
  )
  const values = [...rows[0]!.definition.matchAll(/'([^']+)'::text/g)].map((match) => match[1])
  expect(values.sort()).toEqual([...expected].sort())
})
