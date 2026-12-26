import { randomUUID } from 'node:crypto'
import type { AnalyzerRequest } from '@apk-analyzer/shared'
import { expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { createLocalRunner } from '../src/runner.ts'

const request: AnalyzerRequest = {
  contractVersion: 1,
  scanId: randomUUID(),
  stage: 'static',
  sha256: 'a'.repeat(64),
  apkPath: 'unused',
}
const runScript = (script: string, timeoutMs = 20_000) =>
  createLocalRunner({ command: process.execPath, args: ['-e', script], timeoutMs })(request)

it('kills an analyzer that takes too long', async () => {
  await expect(runScript('setInterval(() => {}, 1000)', 500)).rejects.toThrow('timed out')
})

it('rejects output that breaks the contract', async () => {
  await expect(runScript('console.log(JSON.stringify({ findings: [] }))')).rejects.toThrow('invalid result')
})

it('does not pass service credentials to the analyzer', async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://secret')
  try {
    await expect(runScript('process.exit(process.env.DATABASE_URL ? 7 : 8)')).rejects.toThrow('code 8')
  } finally {
    vi.unstubAllEnvs()
  }
})

it('refuses to start in production without isolation', () => {
  const env = { REDIS_URL: 'redis://localhost', DATABASE_URL: 'postgres://localhost/db', NODE_ENV: 'production' }
  expect(() => loadConfig(env)).toThrow('NODE_ENV')
})
