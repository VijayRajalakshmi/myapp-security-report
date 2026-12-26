/** Shows a QR code that signs a phone in, without typing an address, email or password. */
import { createSocket } from 'node:dgram'
import { inTransaction } from '@apk-analyzer/db'
import { Pool } from 'pg'
import { CONNECT_MINUTES, createConnectCode, findConnectUser } from './auth/connect-codes.ts'
import { drawQr } from './qr.ts'

/** The address other devices use for this computer. Connecting a UDP socket picks the route but sends nothing. */
function localAddress(): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4')
    socket.once('error', reject)
    socket.connect(9, '192.0.2.1', () => {
      const { address } = socket.address()
      socket.close()
      resolve(address)
    })
  })
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Run: npm run env:init')
  process.exit(1)
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
try {
  const address = await localAddress().catch(() => {
    throw new Error('This computer is not connected to a network')
  })
  const server = `http://${address}:${process.env.API_PORT ?? '4000'}`
  await fetch(`${server}/health/live`, { signal: AbortSignal.timeout(5000) }).catch(() => {
    throw new Error(`The server does not answer at ${server}. Start it with API_HOST=0.0.0.0, then try again.`)
  })
  const { email, code } = await inTransaction(pool, async (tx) => {
    const user = await findConnectUser(tx, process.argv[2])
    return { email: user.email, code: await createConnectCode(tx, user.id) }
  })
  console.log(drawQr(`${server}/connect#${code}`))
  console.log(`Scan this with your phone's camera to sign in as ${email}.`)
  console.log(`It works once, for ${CONNECT_MINUTES} minutes. Anyone who scans it gets in, so do not share it.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await pool.end()
}
