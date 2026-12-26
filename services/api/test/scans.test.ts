import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { type AddressInfo, connect } from 'node:net'
import { join } from 'node:path'
import { type ScanDetail, ScanDetailSchema, type ScanPage, UploadedApkSchema } from '@apk-analyzer/shared'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { expireApks, repairScans, runMaintenance } from '../src/maintenance.ts'
import { inspectApk } from '../src/storage/inspect.ts'
import { buildZip, minimalApk, ownerStatement, signUp, startTestApi, type TestApi, upload } from './helpers.ts'

let api: TestApi
beforeAll(async () => {
  api = await startTestApi()
}, 60_000)
afterAll(() => api.stop())
beforeEach(() => {
  api.freshLimits()
  api.jobs.length = 0
})

type Auth = [string, string]
const get = (auth: Auth, path: string) =>
  request(api.app)
    .get(path)
    .set(...auth)
const createScan = (auth: Auth, body: object) =>
  request(api.app)
    .post('/v1/scans')
    .set(...auth)
    .send(body)
const storedFiles = async () => (await readdir(api.directory)).filter((name) => name !== 'incoming')
const incomingFiles = () => readdir(api.storage.incoming)

async function uploadAndScan(auth: Auth, file = minimalApk(randomUUID())) {
  const apk = UploadedApkSchema.parse((await upload(api, auth, file).expect(201)).body)
  const response = await createScan(auth, { apkId: apk.id, authorizationId: apk.authorizationId, dynamic: false })
  return { apk, scan: ScanDetailSchema.parse(response.body) }
}
/** Ends scans so that they do not count against the limit. */
const finishAll = () =>
  api.pool.query(
    `UPDATE scans SET status = 'failed', failure_reason = 'test', finished_at = now() WHERE finished_at IS NULL`,
  )

describe('upload', () => {
  it('stores the exact file under a generated name, with its hash', async () => {
    const { auth } = await signUp(api, 'analyst')
    const file = minimalApk('exact')
    const body: unknown = (await upload(api, auth, file).expect(201)).body
    const sha256 = createHash('sha256').update(file).digest('hex')
    expect(body).toMatchObject({ sha256, sizeBytes: file.length, filename: 'my app.apk' })
    const { rows } = await api.pool.query<{ storage_key: string }>('SELECT storage_key FROM apks WHERE sha256 = $1', [
      sha256,
    ])
    expect(await readFile(join(api.directory, rows[0]!.storage_key))).toEqual(file)
    expect(await incomingFiles()).toEqual([])
  })

  it('keeps one copy of the same file but records each authorization', async () => {
    const { auth } = await signUp(api, 'analyst')
    const file = minimalApk('twice')
    const first = UploadedApkSchema.parse((await upload(api, auth, file).expect(201)).body)
    const count = (await storedFiles()).length
    const second = UploadedApkSchema.parse((await upload(api, auth, file).expect(201)).body)
    expect(second.id).toBe(first.id)
    expect(second.authorizationId).not.toBe(first.authorizationId)
    expect(await storedFiles()).toHaveLength(count)
  })

  it('is refused to viewers', async () => {
    const { auth } = await signUp(api, 'viewer')
    await upload(api, auth, minimalApk()).expect(403)
  })

  it.each([
    ['not a ZIP', Buffer.from('MZ this is a Windows program')],
    ['empty', Buffer.alloc(0)],
    ['a ZIP without a manifest', buildZip([{ name: 'readme.txt' }])],
    ['two manifests', buildZip([{ name: 'AndroidManifest.xml' }, { name: 'AndroidManifest.xml' }])],
    ['a path that leaves the folder', buildZip([{ name: 'AndroidManifest.xml' }, { name: '../../evil' }])],
    ['an absolute path', buildZip([{ name: 'AndroidManifest.xml' }, { name: '/etc/passwd' }])],
    ['a ZIP bomb', buildZip([{ name: 'AndroidManifest.xml' }, { name: 'bomb', claimedSize: 3_000_000_000 }])],
    ['data before the ZIP', Buffer.concat([Buffer.from('dex\n035'), minimalApk()])],
    ['cut off', minimalApk().subarray(0, 60)],
  ])('rejects a file that is %s, and keeps nothing', async (_name, file) => {
    const { auth } = await signUp(api, 'analyst')
    const before = await storedFiles()
    const response = await upload(api, auth, file).expect(422)
    expect(response.body).toMatchObject({ code: 'invalid_apk' })
    expect(await storedFiles()).toEqual(before)
    expect(await incomingFiles()).toEqual([])
  })

  it('rejects a file over the limit, also when the size is not announced', async () => {
    const { auth } = await signUp(api, 'analyst')
    const big = buildZip([{ name: 'AndroidManifest.xml', data: 'x'.repeat(210_000) }])
    const response = await upload(api, auth, big).expect(413)
    expect(response.body).toMatchObject({ code: 'file_too_large' })

    const server = api.app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const form = new FormData()
    form.append('apk', new Blob([new Uint8Array(big)]), 'a.apk')
    const encoded = new Response(form)
    const streamed = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/apks`, {
      method: 'POST',
      headers: { [auth[0]]: auth[1], 'Content-Type': encoded.headers.get('content-type')! },
      body: encoded.body,
      duplex: 'half',
    })
    expect(streamed.status).toBe(413)
    server.close()
    expect(await incomingFiles()).toEqual([])
  })

  it('keeps nothing when the client disconnects halfway', async () => {
    const { auth } = await signUp(api, 'analyst')
    const server = api.app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const client = connect((server.address() as AddressInfo).port, '127.0.0.1')
    client.write(
      `POST /v1/apks HTTP/1.1\r\nHost: x\r\n${auth.join(': ')}\r\nContent-Length: 100000\r\n` +
        'Content-Type: multipart/form-data; boundary=b\r\n\r\n' +
        '--b\r\nContent-Disposition: form-data; name="apk"; filename="a.apk"\r\n\r\npartial',
    )
    await expect.poll(incomingFiles).toHaveLength(1)
    client.destroy()
    await expect.poll(incomingFiles).toHaveLength(0)
    server.close()
  })

  it.each([
    ['no reference', { ...ownerStatement, basis: 'written_authorization' }],
    ['an old statement', { ...ownerStatement, statementVersion: '1999' }],
    ['an internal address', { ...ownerStatement, allowedNetworkHosts: ['169.254.169.254'] }],
  ])('rejects an authorization with %s', async (_name, statement) => {
    const { auth } = await signUp(api, 'analyst')
    await upload(api, auth, minimalApk(), statement).expect(400)
    expect(await incomingFiles()).toEqual([])
  })

  it('needs both the file and the authorization', async () => {
    const { auth } = await signUp(api, 'analyst')
    const post = () =>
      request(api.app)
        .post('/v1/apks')
        .set(...auth)
    await post().attach('apk', minimalApk(), 'a.apk').expect(400)
    await post().field('authorization', JSON.stringify(ownerStatement)).expect(400)
    await post().send({}).expect(400)
  })

  it('limits the number of entries', async () => {
    const path = join(api.storage.incoming, 'entries')
    const file = buildZip([{ name: 'AndroidManifest.xml' }, { name: 'a' }, { name: 'b' }])
    await writeFile(path, file)
    const limits = { entries: 2, totalBytes: 1e9, ratio: 100, ratioAppliesAbove: 1e9 }
    await expect(inspectApk(path, file.length, limits)).rejects.toThrow('too many files')
    await api.storage.clearAbandoned(-1)
  })
})

describe('starting a scan', () => {
  it('saves it as queued and sends one job without private data', async () => {
    const { auth } = await signUp(api, 'analyst')
    const { apk, scan } = await uploadAndScan(auth)
    expect(scan).toMatchObject({ status: 'queued', severityCounts: null, sha256: apk.sha256 })
    expect(scan.stages.find(({ stage }) => stage === 'dynamic')).toMatchObject({ status: 'skipped' })
    expect(api.jobs).toEqual([
      {
        contractVersion: 1,
        stage: 'static',
        scanId: scan.id,
        sha256: apk.sha256,
        storageKey: expect.any(String) as string,
      },
    ])
  })

  it('needs an authorization that belongs to this APK and this user', async () => {
    const owner = await signUp(api, 'analyst')
    const other = await signUp(api, 'admin')
    const first = UploadedApkSchema.parse((await upload(api, owner.auth, minimalApk('one'))).body)
    const second = UploadedApkSchema.parse((await upload(api, owner.auth, minimalApk('two'))).body)
    const mixed = { apkId: first.id, authorizationId: second.authorizationId, dynamic: false }
    await createScan(owner.auth, mixed).expect(404)
    const valid = { apkId: first.id, authorizationId: first.authorizationId, dynamic: false }
    await createScan(other.auth, valid).expect(404)
    expect((await createScan(owner.auth, { ...valid, dynamic: true }).expect(403)).body).toMatchObject({
      code: 'authorization_not_valid',
    })
    await api.pool.query('UPDATE apk_authorizations SET revoked_at = now() WHERE id = $1', [first.authorizationId])
    await createScan(owner.auth, valid).expect(403)
    expect(api.jobs).toEqual([])
  })

  it('limits how many run at once, also for simultaneous requests', async () => {
    const { auth } = await signUp(api, 'analyst')
    const apk = UploadedApkSchema.parse((await upload(api, auth, minimalApk('many'))).body)
    const body = { apkId: apk.id, authorizationId: apk.authorizationId, dynamic: false }
    const responses = await Promise.all([1, 2, 3, 4].map(() => createScan(auth, body)))
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 201, 429, 429])
    await finishAll()
  })
})

describe('reading scans', () => {
  it('hides other people’s scans from analysts, but not from admins and viewers', async () => {
    const owner = await signUp(api, 'analyst')
    const { scan } = await uploadAndScan(owner.auth)
    const stranger = await signUp(api, 'analyst')
    for (const path of ['', '/findings', '/reports']) {
      await get(stranger.auth, `/v1/scans/${scan.id}${path}`).expect(404)
    }
    expect((await get(stranger.auth, '/v1/scans').expect(200)).body).toEqual({ items: [], nextCursor: null })
    for (const role of ['admin', 'viewer'] as const) {
      const { auth } = await signUp(api, role)
      await get(auth, `/v1/scans/${scan.id}`).expect(200)
    }
  })

  it('refuses to list findings when no analysis finished', async () => {
    const { auth } = await signUp(api, 'analyst')
    const { scan } = await uploadAndScan(auth)
    await get(auth, `/v1/scans/${scan.id}/findings`).expect(409)
  })

  it('returns findings and counts once an analysis succeeded', async () => {
    const { auth } = await signUp(api, 'analyst')
    const { scan } = await uploadAndScan(auth)
    await api.pool.query(`UPDATE scan_stages SET status = 'succeeded' WHERE scan_id = $1 AND stage = 'static'`, [scan.id])
    await api.pool.query(
      `INSERT INTO findings (scan_id, stage, category, severity, confidence, title, description, evidence,
         remediation, limitations, source_tool, source_version, source_rule)
       VALUES ($1, 'static', 'permissions', 'high', 'low', 'T', 'D',
         '[{"kind":"manifest","location":"x","redacted":false}]', 'R', '{L}', 'test', '1', 'r')`,
      [scan.id],
    )
    const detail = (await get(auth, `/v1/scans/${scan.id}`)).body as ScanDetail
    expect(detail.severityCounts).toEqual({ critical: 0, high: 1, medium: 0, low: 0, info: 0 })
    const body: unknown = (await get(auth, `/v1/scans/${scan.id}/findings`).expect(200)).body
    expect(body).toMatchObject({ items: [{ title: 'T', source: { tool: 'test', ruleId: 'r' } }] })
  })

  it('pages through the list without gaps or repeats, even with equal times', async () => {
    const { auth, user } = await signUp(api, 'analyst')
    await uploadAndScan(auth)
    await api.pool.query(
      `INSERT INTO scans (apk_id, authorization_id, requested_by, created_at)
       SELECT apk_id, authorization_id, requested_by, created_at FROM scans, generate_series(1, 44)
       WHERE requested_by = $1`,
      [user.id],
    )
    const seen: string[] = []
    let cursor: string | null = ''
    while (cursor !== null) {
      const page: ScanPage = (await get(auth, `/v1/scans${cursor && `?cursor=${cursor}`}`).expect(200)).body as ScanPage
      seen.push(...page.items.map(({ id }) => id))
      cursor = page.nextCursor
    }
    expect(seen).toHaveLength(45)
    expect(new Set(seen).size).toBe(45)
    await finishAll()
  })

  it.each(['nonsense', '1 OR 1=1', '%00'])('answers 404 to the ID %j', async (id) => {
    const { auth } = await signUp(api, 'admin')
    await get(auth, `/v1/scans/${encodeURIComponent(id)}`).expect(404)
  })
})

describe('maintenance', () => {
  const status = async (id: string) =>
    (await api.pool.query<{ status: string }>('SELECT status FROM scans WHERE id = $1', [id])).rows[0]!.status

  it('deletes expired files unless a scan needs them, and accepts the file again later', async () => {
    const { auth } = await signUp(api, 'analyst')
    const file = minimalApk('expires')
    const { apk, scan } = await uploadAndScan(auth, file)
    const before = (await storedFiles()).length
    await api.pool.query(`UPDATE apks SET expires_at = now() - interval '1 day' WHERE id = $1`, [apk.id])
    expect(await expireApks(api)).toBe(0)
    await finishAll()
    expect(await expireApks(api)).toBe(1)
    expect(await storedFiles()).toHaveLength(before - 1)
    const again = { apkId: apk.id, authorizationId: apk.authorizationId, dynamic: false }
    await createScan(auth, again).expect(404)
    await get(auth, `/v1/scans/${scan.id}`).expect(200)
    await upload(api, auth, file).expect(201)
    expect(await storedFiles()).toHaveLength(before)
    await createScan(auth, again).expect(201)
    await finishAll()
  })

  it('queues a lost job again and fails an interrupted scan', async () => {
    const { auth } = await signUp(api, 'analyst')
    const lost = (await uploadAndScan(auth)).scan
    const interrupted = (await uploadAndScan(auth)).scan
    await api.pool.query(`UPDATE scans SET status = 'running', started_at = now() WHERE id = $1`, [interrupted.id])
    api.jobs.length = 0
    expect(await repairScans(api, 0)).toBe(0)
    api.live.clear()
    expect(await repairScans(api, 0)).toBe(2)
    expect(api.jobs.map(({ scanId }) => scanId)).toEqual([lost.id])
    expect(await status(lost.id)).toBe('queued')
    expect(await status(interrupted.id)).toBe('failed')
    await finishAll()
  })

  it('removes uploads abandoned by a crash, but not recent ones', async () => {
    const old = join(api.storage.incoming, 'old')
    const recent = join(api.storage.incoming, 'recent')
    await writeFile(old, 'x')
    await writeFile(recent, 'x')
    await utimes(old, new Date(0), new Date(0))
    await runMaintenance({ ...api.deps })
    expect(await incomingFiles()).toEqual(['recent'])
  })
})
