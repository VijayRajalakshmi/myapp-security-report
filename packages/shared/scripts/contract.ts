import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { AnalyzerRequestSchema, AnalyzerResultSchema, CONTRACT_VERSION } from '../src/index.ts'

export const contractPath = fileURLToPath(new URL('../schema/analyzer-contract.json', import.meta.url))

/** JSON Schema copy of the worker/analyzer contract, checked by the Python tests. */
export function renderContract(): string {
  const contract = {
    contractVersion: CONTRACT_VERSION,
    request: z.toJSONSchema(AnalyzerRequestSchema),
    result: z.toJSONSchema(AnalyzerResultSchema),
  }
  return `${JSON.stringify(contract, null, 2)}\n`
}
