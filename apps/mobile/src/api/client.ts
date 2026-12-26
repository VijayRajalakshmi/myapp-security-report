import {
  type CreateScan,
  FindingListSchema,
  MetaSchema,
  type ProblemCode,
  ProblemSchema,
  ReportListSchema,
  ScanDetailSchema,
  ScanPageSchema,
  SessionSchema,
  type UploadAuthorization,
  UploadedApkSchema,
  UserSchema,
} from '@apk-analyzer/shared'
import { z } from 'zod'

const TIMEOUT_MS = 10_000
const UPLOAD_TIMEOUT_MS = 10 * 60_000

export type ApiErrorKind =
  | 'network'
  | 'not_implemented'
  | 'signed_out'
  | 'forbidden'
  | 'not_found'
  | 'too_large'
  | 'rate_limited'
  | 'rejected'
  | 'server'
  | 'unexpected_answer'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** Set for `not_implemented`: the project phase that will build it. */
  readonly phase: number | undefined
  readonly code: ProblemCode | undefined
  /** The server's explanation, written for people. */
  readonly detail: string | undefined

  constructor(kind: ApiErrorKind, problem: { phase?: number; code?: ProblemCode; detail?: string } = {}) {
    super(`API error: ${kind}`)
    this.kind = kind
    this.phase = problem.phase
    this.code = problem.code
    this.detail = problem.detail
  }
}

/** The file part of an upload. React Native reads `uri` itself; browsers need a real File. */
export type ApkFile = { uri: string; name: string; size: number; webFile?: File | undefined }

const KIND_BY_STATUS: Record<number, ApiErrorKind> = {
  401: 'signed_out',
  403: 'forbidden',
  404: 'not_found',
  413: 'too_large',
  429: 'rate_limited',
  501: 'not_implemented',
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Turns any answer into validated data or an ApiError. */
function readAnswer<T>(status: number, text: string, schema: z.ZodType<T>): T {
  const body = parseJson(text)
  if (status < 200 || status > 299) {
    const kind = KIND_BY_STATUS[status] ?? (status >= 500 ? 'server' : 'rejected')
    const problem = ProblemSchema.partial().safeParse(body).data
    throw new ApiError(kind, {
      ...(problem?.phase && { phase: problem.phase }),
      ...(problem?.code && { code: problem.code }),
      ...(problem?.detail && { detail: problem.detail }),
    })
  }
  // 204 No Content.
  const result = schema.safeParse(status === 204 ? undefined : body)
  if (!result.success) throw new ApiError('unexpected_answer')
  return result.data
}

/** Supplies the access token. `renew` is called once when the server no longer accepts the current one. */
export type TokenSource = {
  current: () => Promise<string | null>
  renew: (rejected: string) => Promise<string | null>
}
const bearer = (token: string | null): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {})

/** Requests that work without an account, or that manage the session itself. */
export function createPublicApi(baseUrl: string) {
  async function send<T>(path: string, schema: z.ZodType<T>, body?: object, token: string | null = null): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    let status: number
    let text: string
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        signal: controller.signal,
        headers: { ...bearer(token), ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
      })
      status = response.status
      text = await response.text()
    } catch {
      throw new ApiError('network')
    } finally {
      clearTimeout(timer)
    }
    return readAnswer(status, text, schema)
  }

  return {
    baseUrl,
    send,
    meta: () => send('/v1/meta', MetaSchema),
    login: (email: string, password: string) => send('/v1/auth/login', SessionSchema, { email, password }),
    connect: (code: string) => send('/v1/auth/connect', SessionSchema, { code }),
    refresh: (refreshToken: string) => send('/v1/auth/refresh', SessionSchema, { refreshToken }),
    logout: (token: string) => send('/v1/auth/logout', z.undefined(), {}, token),
  }
}
export type PublicApi = ReturnType<typeof createPublicApi>

export function createApi(publicApi: PublicApi, tokens: TokenSource) {
  const { baseUrl } = publicApi

  /** Runs an action, and once more with a renewed token if the first one was not accepted. */
  async function withToken<T>(action: (token: string | null) => Promise<T>): Promise<T> {
    const token = await tokens.current()
    try {
      return await action(token)
    } catch (error) {
      if (!token || !(error instanceof ApiError) || error.kind !== 'signed_out') throw error
      const renewed = await tokens.renew(token)
      if (!renewed) throw error
      return action(renewed)
    }
  }
  const request = <T>(path: string, schema: z.ZodType<T>, body?: object) =>
    withToken((token) => publicApi.send(path, schema, body, token))

  const scanPath = (id: string) => `/v1/scans/${encodeURIComponent(id)}`

  return {
    baseUrl,
    me: () => request('/v1/users/me', UserSchema),
    scans: (cursor?: string) =>
      request(`/v1/scans${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, ScanPageSchema),
    scan: (id: string) => request(scanPath(id), ScanDetailSchema),
    findings: (id: string) => request(`${scanPath(id)}/findings`, FindingListSchema),
    reports: (id: string) => request(`${scanPath(id)}/reports`, ReportListSchema),
    changePassword: (currentPassword: string, newPassword: string) =>
      request('/v1/auth/change-password', SessionSchema, { currentPassword, newPassword }),
    /** Calls `download` with the address and headers for a report file. */
    report: <T>(reportId: string, download: (url: string, headers: Record<string, string>) => Promise<T>) =>
      withToken((token) => download(`${baseUrl}/v1/reports/${encodeURIComponent(reportId)}/file`, bearer(token))),
    createScan: (body: CreateScan) => request('/v1/scans', ScanDetailSchema, body),

    /** Uses XMLHttpRequest because fetch cannot report upload progress. */
    uploadApk: (file: ApkFile, authorization: UploadAuthorization, onProgress: (fraction: number) => void) =>
      withToken((token) => new Promise<z.infer<typeof UploadedApkSchema>>((resolve, reject) => {
        const form = new FormData()
        const type = 'application/vnd.android.package-archive'
        // React Native accepts this object as a file, but the DOM type does not know it.
        form.append('authorization', JSON.stringify(authorization))
        form.append('apk', file.webFile ?? ({ uri: file.uri, name: file.name, type } as unknown as Blob))

        const xhr = new XMLHttpRequest()
        xhr.open('POST', `${baseUrl}/v1/apks`)
        xhr.timeout = UPLOAD_TIMEOUT_MS
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) onProgress(event.loaded / event.total)
        }
        xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new ApiError('network'))
        xhr.onload = () => {
          try {
            resolve(readAnswer(xhr.status, xhr.responseText, UploadedApkSchema))
          } catch (error) {
            reject(error instanceof Error ? error : new ApiError('unexpected_answer'))
          }
        }
        xhr.send(form)
      })),
  }
}
export type Api = ReturnType<typeof createApi>
