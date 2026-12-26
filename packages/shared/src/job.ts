import { z } from 'zod'
import { FindingSchema } from './finding.ts'

/** Increase when the worker/analyzer messages change incompatibly. */
export const CONTRACT_VERSION = 1

export const ANALYSIS_QUEUES = { static: 'analysis-static', dynamic: 'analysis-dynamic' } as const

/** One job per scan and stage, so adding it twice has no effect. */
export const jobIdFor = (scanId: string, stage: AnalysisStage) => `${scanId}-${stage}`

export const ANALYSIS_STAGES = ['static', 'dynamic'] as const
export const AnalysisStageSchema = z.enum(ANALYSIS_STAGES)
export type AnalysisStage = z.infer<typeof AnalysisStageSchema>

export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/)

/** What travels through Redis: references only, never file content or secrets. */
export const AnalysisJobSchema = z.strictObject({
  contractVersion: z.literal(CONTRACT_VERSION),
  scanId: z.uuid(),
  stage: AnalysisStageSchema,
  storageKey: z.uuid(),
  sha256: Sha256Schema,
})
export type AnalysisJob = z.infer<typeof AnalysisJobSchema>

/** What the analyzer receives on stdin. */
export const AnalyzerRequestSchema = AnalysisJobSchema.omit({ storageKey: true }).extend({
  apkPath: z.string().min(1).max(4096),
})
export type AnalyzerRequest = z.infer<typeof AnalyzerRequestSchema>

const resultBase = {
  contractVersion: z.literal(CONTRACT_VERSION),
  scanId: z.uuid(),
  stage: AnalysisStageSchema,
}

/**
 * What the analyzer writes to stdout. Only `completed` may carry findings, so a failed or unbuilt
 * analysis can never be mistaken for a clean one.
 */
export const AnalyzerResultSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    ...resultBase,
    outcome: z.literal('completed'),
    findings: z.array(FindingSchema).max(10_000),
    limitations: z.array(z.string().min(1).max(1024)).min(1),
  }),
  z.strictObject({
    ...resultBase,
    outcome: z.literal('not_implemented'),
    message: z.string().min(1).max(2048),
  }),
  z.strictObject({
    ...resultBase,
    outcome: z.literal('failed'),
    errorCode: z.enum(['hash_mismatch', 'file_unreadable', 'tool_error']),
    message: z.string().min(1).max(2048),
  }),
])
export type AnalyzerResult = z.infer<typeof AnalyzerResultSchema>
