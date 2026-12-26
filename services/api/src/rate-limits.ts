import { type RateLimiterAbstract, RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible'
import type { Redis } from 'ioredis'
import { HttpProblem } from './http/problem.ts'

const LIMITS = {
  /** Every request, per client address. */
  address: { points: 600, duration: 60 },
  /** Signed-in requests, per user. */
  user: { points: 240, duration: 60 },
  /** Wrong passwords for one account from one address. */
  loginAccount: { points: 5, duration: 15 * 60 },
  /** Wrong passwords for one account from anywhere, against attacks from many addresses. */
  loginAccountGlobal: { points: 50, duration: 60 * 60 },
  /** All sign-in attempts from one address. */
  loginAddress: { points: 30, duration: 15 * 60 },
  upload: { points: 20, duration: 60 * 60 },
} as const
export type LimitName = keyof typeof LIMITS

export type RateLimits = Record<LimitName, RateLimiterAbstract>

function build(create: (name: LimitName) => RateLimiterAbstract): RateLimits {
  return Object.fromEntries((Object.keys(LIMITS) as LimitName[]).map((name) => [name, create(name)])) as RateLimits
}

export const createRedisLimits = (redis: Redis) =>
  build((name) => new RateLimiterRedis({ storeClient: redis, keyPrefix: `limit:${name}`, ...LIMITS[name] }))

/** For tests. Counts are per process, so this is not suitable for production. */
export const createMemoryLimits = () => build((name) => new RateLimiterMemory({ keyPrefix: name, ...LIMITS[name] }))

const tooMany = (result: RateLimiterRes) =>
  new HttpProblem('too_many_requests', undefined, {
    headers: { 'Retry-After': String(Math.max(1, Math.ceil(result.msBeforeNext / 1000))) },
  })

/** Uses one attempt. If Redis is down this throws, and the request is refused rather than left unlimited. */
export async function consume(limiter: RateLimiterAbstract, key: string): Promise<void> {
  try {
    await limiter.consume(key)
  } catch (error) {
    if (error instanceof RateLimiterRes) throw tooMany(error)
    throw new HttpProblem('unavailable')
  }
}
