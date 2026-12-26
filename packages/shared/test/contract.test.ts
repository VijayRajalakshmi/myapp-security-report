import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contractPath, renderContract } from '../scripts/contract.ts'
import { AnalysisJobSchema, AnalyzerResultSchema, canTransition, FindingSchema, isTerminal } from '../src/index.ts'

const finding = {
  category: 'cleartext_traffic',
  severity: 'medium',
  confidence: 'high',
  title: 'Cleartext traffic is allowed',
  description: 'The manifest sets usesCleartextTraffic to true.',
  evidence: [{ kind: 'manifest', location: 'AndroidManifest.xml', redacted: false }],
  remediation: 'Disable cleartext traffic in the network security configuration.',
  limitations: ['Does not show that the app sends data over HTTP.'],
  source: { tool: 'test', version: '1', ruleId: 'cleartext' },
}
const base = { contractVersion: 1, scanId: '3f0f6c1e-6a53-4c0e-9a55-0a4e3f1a7f10', stage: 'static' }

describe('findings', () => {
  it('accepts a complete finding', () => {
    expect(FindingSchema.safeParse(finding).success).toBe(true)
  })

  it.each(['evidence', 'limitations'])('rejects a finding with empty %s', (field) => {
    expect(FindingSchema.safeParse({ ...finding, [field]: [] }).success).toBe(false)
  })
})

describe('analyzer results', () => {
  it.each([
    { ...base, outcome: 'not_implemented', message: 'Not built' },
    { ...base, outcome: 'failed', errorCode: 'tool_error', message: 'Crashed' },
  ])('does not let a $outcome result carry findings', (result) => {
    expect(AnalyzerResultSchema.safeParse(result).success).toBe(true)
    expect(AnalyzerResultSchema.safeParse({ ...result, findings: [] }).success).toBe(false)
  })

  it('requires a completed result to state its limitations', () => {
    const result = { ...base, outcome: 'completed', findings: [], limitations: [] }
    expect(AnalyzerResultSchema.safeParse(result).success).toBe(false)
  })
})

describe('jobs', () => {
  it('rejects a storage key that could escape the storage directory', () => {
    const job = { ...base, sha256: 'a'.repeat(64), storageKey: '../../etc/passwd' }
    expect(AnalysisJobSchema.safeParse(job).success).toBe(false)
  })
})

describe('scan lifecycle', () => {
  it('allows only forward moves', () => {
    expect(canTransition('queued', 'running')).toBe(true)
    expect(canTransition('running', 'partial')).toBe(true)
    expect(canTransition('queued', 'completed')).toBe(false)
    expect(canTransition('failed', 'running')).toBe(false)
  })

  it('knows which states are final', () => {
    expect(isTerminal('running')).toBe(false)
    expect(isTerminal('partial')).toBe(true)
  })
})

it('keeps the committed JSON Schema up to date', () => {
  expect(readFileSync(contractPath, 'utf8')).toBe(renderContract())
})
