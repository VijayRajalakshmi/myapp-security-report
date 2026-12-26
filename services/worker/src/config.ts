import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const repoPath = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))

const secretUrl = z.url().refine((value) => !value.includes('CHANGE_ME'), 'still has a CHANGE_ME placeholder')

const ConfigSchema = z.object({
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: secretUrl,
  REDIS_URL: secretUrl,
  STORAGE_DIR: z.string().min(1).default(repoPath('var/storage')),
  ANALYZER_PYTHON: z
    .string()
    .min(1)
    .default(
      repoPath(
        process.platform === 'win32'
          ? 'services/analyzer/.venv/Scripts/python.exe'
          : 'services/analyzer/.venv/bin/python',
      ),
    ),
  ANALYZER_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(7200).default(900),
  // The local runner has no isolation, so it must never handle APKs outside development.
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development')
    .refine((value) => value !== 'production', 'cannot be production until the container runner exists (Phase 4)'),
})
export type Config = z.infer<typeof ConfigSchema>

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env)
  if (!result.success) throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`)
  return result.data
}
