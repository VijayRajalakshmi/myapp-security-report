import { z } from 'zod'

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const
export const SeveritySchema = z.enum(SEVERITIES)
export type Severity = z.infer<typeof SeveritySchema>

export const CONFIDENCES = ['high', 'medium', 'low'] as const
export const ConfidenceSchema = z.enum(CONFIDENCES)
export type Confidence = z.infer<typeof ConfidenceSchema>

export const FINDING_CATEGORIES = [
  'permissions',
  'exported_component',
  'cleartext_traffic',
  'insecure_configuration',
  'embedded_secret',
  'weak_cryptography',
  'vulnerable_dependency',
  'runtime_behavior',
  'network_behavior',
] as const
export const FindingCategorySchema = z.enum(FINDING_CATEGORIES)
export type FindingCategory = z.infer<typeof FindingCategorySchema>

export const EVIDENCE_KINDS = ['manifest', 'code', 'file', 'dependency', 'logcat', 'network', 'runtime'] as const

export const EvidenceSchema = z.strictObject({
  kind: z.enum(EVIDENCE_KINDS),
  /** Where it was observed, for example a file and line, or a component name. */
  location: z.string().min(1).max(1024),
  excerpt: z.string().max(4096).optional(),
  /** True when a sensitive value in the excerpt was masked. */
  redacted: z.boolean(),
})
export type Evidence = z.infer<typeof EvidenceSchema>

/** A finding is only valid with evidence, remediation and stated limitations. */
export const FindingSchema = z.strictObject({
  category: FindingCategorySchema,
  severity: SeveritySchema,
  confidence: ConfidenceSchema,
  title: z.string().min(1).max(300),
  description: z.string().min(1).max(8192),
  evidence: z.array(EvidenceSchema).min(1).max(100),
  remediation: z.string().min(1).max(8192),
  limitations: z.array(z.string().min(1).max(1024)).min(1).max(20),
  /** The tool and rule that produced it. */
  source: z.strictObject({
    tool: z.string().min(1).max(100),
    version: z.string().min(1).max(100),
    ruleId: z.string().min(1).max(200),
  }),
  cwe: z
    .string()
    .regex(/^CWE-\d+$/)
    .optional(),
})
export type Finding = z.infer<typeof FindingSchema>
