import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const notPlaceholder = (value: string) => !value.includes('CHANGE_ME')
const PLACEHOLDER = 'still has a CHANGE_ME placeholder'
const secretUrl = z.url().refine(notPlaceholder, PLACEHOLDER)

const ConfigSchema = z.object({
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: secretUrl,
  REDIS_URL: secretUrl,
  JWT_SECRET: z.string().min(32).refine(notPlaceholder, PLACEHOLDER),
  STORAGE_DIR: z
    .string()
    .min(1)
    .default(fileURLToPath(new URL('../../../var/storage', import.meta.url))),
  APK_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  MAX_ACTIVE_SCANS_PER_USER: z.coerce.number().int().min(1).max(100).default(3),
  TRUSTED_PROXIES: z.coerce.number().int().min(0).max(10).default(0),
})
export type Config = z.infer<typeof ConfigSchema>

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env)
  // Names and reasons only: values may be secrets.
  if (!result.success) throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`)
  return result.data
}
