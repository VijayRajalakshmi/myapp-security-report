import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import busboy from 'busboy'
import type { Request } from 'express'
import { HttpProblem } from '../http/problem.ts'

const MAX_FIELD_BYTES = 32 * 1024
/** Room for the form around the file. */
const FORM_OVERHEAD = 64 * 1024

export type ReceivedUpload = {
  path: string
  filename: string
  sizeBytes: number
  sha256: string
  authorization: string | undefined
}

/**
 * Like pipeline(), but leaves the request open when the form fails, because destroying it would also cut off the
 * answer. The rest of the request is read and dropped, for at most the server's request timeout.
 */
async function readForm(req: Request, form: busboy.Busboy): Promise<void> {
  const onClose = () => {
    if (!req.complete) form.destroy(new Error('The client disconnected'))
  }
  try {
    await new Promise<void>((resolve, reject) => {
      form.once('close', resolve)
      form.once('error', reject)
      req.once('close', onClose)
      req.pipe(form)
    })
  } finally {
    req.off('close', onClose)
    req.unpipe(form)
    req.resume()
  }
}

/** Streams the form to disk, measuring and hashing on the way, so a large file never sits in memory. */
export async function receiveUpload(req: Request, folder: string, maxBytes: number): Promise<ReceivedUpload> {
  if (Number(req.get('content-length') ?? 0) > maxBytes + FORM_OVERHEAD) {
    throw new HttpProblem('file_too_large', undefined, { headers: { Connection: 'close' } })
  }

  let form: busboy.Busboy
  try {
    form = busboy({
      headers: req.headers,
      defParamCharset: 'utf8',
      limits: { files: 1, fields: 1, parts: 2, fileSize: maxBytes, fieldSize: MAX_FIELD_BYTES },
    })
  } catch {
    throw new HttpProblem('invalid_request', 'Send the file as multipart/form-data')
  }

  const path = join(folder, randomUUID())
  const hash = createHash('sha256')
  let sizeBytes = 0
  let filename: string | undefined
  let authorization: string | undefined
  let saving: Promise<void> | undefined

  form.on('field', (name, value, { valueTruncated }) => {
    if (name === 'authorization' && !valueTruncated) authorization = value
  })
  form.on('file', (name, file: Readable & { truncated?: boolean }, info) => {
    if (name !== 'apk') return void file.resume()
    // Kept for display only. Control characters could disturb logs and screens.
    // eslint-disable-next-line no-control-regex
    filename = (info.filename ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(-255) || 'app.apk'
    saving = pipeline(
      file,
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          sizeBytes += chunk.length
          hash.update(chunk)
          yield chunk
        }
      },
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    ).then(() => {
      if (file.truncated) throw new HttpProblem('file_too_large')
    })
    // If the disk fails, stop reading the form. An oversized file is already being dropped by busboy.
    saving.catch((error: Error) => {
      if (!(error instanceof HttpProblem)) form.destroy(error)
    })
  })

  try {
    await readForm(req, form)
    await saving
    if (filename === undefined) throw new HttpProblem('invalid_request', 'The form has no "apk" file')
    if (sizeBytes === 0) throw new HttpProblem('invalid_apk', 'The file is empty')
    return { path, filename, sizeBytes, sha256: hash.digest('hex'), authorization }
  } catch (error) {
    // Wait for the writer to let go of the file before deleting it.
    await saving?.catch(() => {})
    await rm(path, { force: true })
    if (error instanceof HttpProblem) throw error
    const code = (error as NodeJS.ErrnoException).code
    // Disk problems have a code such as ENOSPC. Anything else is a broken form or a lost connection.
    if (code?.startsWith('E') && !code.startsWith('ERR_') && code !== 'ECONNRESET') throw error
    throw new HttpProblem('invalid_request', 'The upload was incomplete or damaged')
  }
}
