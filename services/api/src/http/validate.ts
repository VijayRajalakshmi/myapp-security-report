import { z } from 'zod'
import { HttpProblem } from './problem.ts'

/** Validates input, or answers 400 naming the fields. Values are left out because they may be passwords. */
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  const fields = result.error.issues.map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  throw new HttpProblem('invalid_request', fields.join('; '))
}

/** An ID from the address. Anything that is not an ID cannot exist. */
export function parseId(input: unknown): string {
  const result = z.uuid().safeParse(input)
  if (!result.success) throw new HttpProblem('not_found')
  return result.data.toLowerCase()
}
