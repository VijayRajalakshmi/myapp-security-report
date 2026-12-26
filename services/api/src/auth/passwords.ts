import { argon2, type Argon2Parameters, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const argon2Async = promisify(argon2)

/** OWASP's recommended minimum for Argon2id: 19 MiB, two passes. */
const MEMORY = 19_456
const PASSES = 2
const PARALLELISM = 1
const HASH_BYTES = 32

const derive = (password: string, nonce: Buffer, options: Omit<Argon2Parameters, 'message' | 'nonce'>) =>
  // Normalized so the same password typed on different keyboards gives the same bytes.
  argon2Async('argon2id', { message: password.normalize('NFKC'), nonce, ...options })

const encode = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '')

/** Returns the standard text form, which includes the parameters so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16)
  const hash = await derive(password, nonce, {
    memory: MEMORY,
    passes: PASSES,
    parallelism: PARALLELISM,
    tagLength: HASH_BYTES,
  })
  return `$argon2id$v=19$m=${MEMORY},t=${PASSES},p=${PARALLELISM}$${encode(nonce)}$${encode(hash)}`
}

const FORMAT = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = FORMAT.exec(stored)
  if (!match) throw new Error('Unknown password hash format')
  const expected = Buffer.from(match[5]!, 'base64')
  const actual = await derive(password, Buffer.from(match[4]!, 'base64'), {
    memory: Number(match[1]),
    passes: Number(match[2]),
    parallelism: Number(match[3]),
    tagLength: expected.length,
  })
  return timingSafeEqual(actual, expected)
}

const unusedHash = hashPassword(randomBytes(16).toString('hex'))
/** Does the same work as a real check, so response time does not reveal which emails have accounts. */
export async function verifyNothing(password: string): Promise<false> {
  await verifyPassword(password, await unusedHash)
  return false
}

export const createTemporaryPassword = () => randomBytes(15).toString('base64url')
