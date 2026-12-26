/** A throwaway PostgreSQL for tests. PGlite is PostgreSQL compiled to WebAssembly, so Docker is not needed. */
import { createServer } from 'node:net'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { Client, Pool } from 'pg'
import { migrate } from '../src/migrate.ts'

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

export async function startTestDatabase({ migrated = true } = {}) {
  const port = await freePort()
  const db = await PGlite.create()
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' })
  await server.start()
  const connection = { host: '127.0.0.1', port, user: 'postgres', database: 'postgres' }
  if (migrated) {
    const client = new Client(connection)
    await client.connect()
    await migrate(client)
    await client.end()
  }
  // PGlite has one session. With one pooled connection, code that needs a second one while holding the first hangs.
  const pool = new Pool({ ...connection, max: 1, connectionTimeoutMillis: 5_000 })
  return {
    pool,
    connection,
    stop: async () => {
      await pool.end()
      await server.stop()
      await db.close()
    },
  }
}
