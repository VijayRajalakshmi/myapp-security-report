import { z } from 'zod'
import { EvidenceSchema, FindingSchema, SeveritySchema } from './finding.ts'
import { Sha256Schema } from './job.ts'
import { AuthorizationBasisSchema, ScanStageSchema, ScanStatusSchema, StageStatusSchema } from './scan.ts'

/**
 * HTTP messages about APKs, scans, findings and reports. Accounts are in auth.ts.
 */

const Timestamp = z.iso.datetime()

export const MAX_APK_BYTES = 200 * 1024 * 1024
/** Stored with each authorization, so it is always known which wording the user agreed to. */
export const AUTHORIZATION_STATEMENT = {
  version: '2026-12',
  text: 'I own this app or have written permission to test it, and I accept responsibility for that statement.',
} as const

/** A plain host name. Addresses, ports, wildcards and paths are not accepted. */
export const NetworkHostSchema = z
  .string()
  .max(253)
  .regex(/^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/)

/** Sent as the `authorization` field before the `apk` file in POST /v1/apks. */
export const UploadAuthorizationSchema = z
  .strictObject({
    basis: AuthorizationBasisSchema,
    reference: z.string().trim().min(1).max(500).optional(),
    statementVersion: z.literal(AUTHORIZATION_STATEMENT.version),
    dynamicAllowed: z.boolean(),
    allowedNetworkHosts: z.array(NetworkHostSchema).max(50),
  })
  .refine((value) => value.basis === 'owner' || value.reference !== undefined, {
    path: ['reference'],
    message: 'A reference is required for written authorization',
  })
export type UploadAuthorization = z.infer<typeof UploadAuthorizationSchema>

/** Answer to POST /v1/apks. */
export const UploadedApkSchema = z.object({
  id: z.uuid(),
  authorizationId: z.uuid(),
  filename: z.string(),
  sizeBytes: z.number().int().positive(),
  sha256: Sha256Schema,
})
export type UploadedApk = z.infer<typeof UploadedApkSchema>

/** Body of POST /v1/scans. */
export const CreateScanSchema = z.strictObject({
  apkId: z.uuid(),
  authorizationId: z.uuid(),
  dynamic: z.boolean(),
})
export type CreateScan = z.infer<typeof CreateScanSchema>

export const SeverityCountsSchema = z.record(SeveritySchema, z.number().int().nonnegative())
export type SeverityCounts = z.infer<typeof SeverityCountsSchema>

export const ScanSummarySchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  packageName: z.string().nullable(),
  versionName: z.string().nullable(),
  status: ScanStatusSchema,
  createdAt: Timestamp,
  finishedAt: Timestamp.nullable(),
  /** Null until an analysis stage has succeeded, so "no results" is never shown as "no findings". */
  severityCounts: SeverityCountsSchema.nullable(),
})
export type ScanSummary = z.infer<typeof ScanSummarySchema>

export const ScanStageStateSchema = z.object({
  stage: ScanStageSchema,
  status: StageStatusSchema,
  reason: z.string().nullable(),
  limitations: z.array(z.string()),
  startedAt: Timestamp.nullable(),
  finishedAt: Timestamp.nullable(),
})
export type ScanStageState = z.infer<typeof ScanStageStateSchema>

export const ScanDetailSchema = ScanSummarySchema.extend({
  sha256: Sha256Schema,
  sizeBytes: z.number().int().positive(),
  authorizationBasis: AuthorizationBasisSchema,
  failureReason: z.string().nullable(),
  stages: z.array(ScanStageStateSchema),
})
export type ScanDetail = z.infer<typeof ScanDetailSchema>

export const ScanPageSchema = z.object({ items: z.array(ScanSummarySchema), nextCursor: z.string().nullable() })
export type ScanPage = z.infer<typeof ScanPageSchema>

export const StoredFindingSchema = z.object({
  ...FindingSchema.shape,
  id: z.uuid(),
  stage: z.enum(['static', 'dynamic']),
  evidence: z.array(EvidenceSchema),
})
export type StoredFinding = z.infer<typeof StoredFindingSchema>
export const FindingListSchema = z.object({ items: z.array(StoredFindingSchema) })

/** Errors use the RFC 9457 "problem details" format, with a `code` that programs can rely on. */
export const PROBLEM_CODES = [
  'invalid_request',
  'invalid_credentials',
  'signed_out',
  'password_change_required',
  'forbidden',
  'not_found',
  'conflict',
  'file_too_large',
  'invalid_apk',
  'authorization_not_valid',
  'too_many_requests',
  'too_many_scans',
  'not_implemented',
  'unavailable',
  'internal',
] as const
export const ProblemSchema = z.object({
  title: z.string(),
  status: z.number().int(),
  code: z.enum(PROBLEM_CODES),
  detail: z.string().optional(),
  phase: z.number().optional(),
  requestId: z.string().optional(),
})
export type Problem = z.infer<typeof ProblemSchema>
export type ProblemCode = Problem['code']

export const REPORT_FORMATS = ['pdf', 'json'] as const
export const ReportSchema = z.object({
  id: z.uuid(),
  format: z.enum(REPORT_FORMATS),
  sizeBytes: z.number().int().positive(),
  sha256: Sha256Schema,
  createdAt: Timestamp,
})
export type Report = z.infer<typeof ReportSchema>
export const ReportListSchema = z.object({ items: z.array(ReportSchema) })
