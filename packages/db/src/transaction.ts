import type { Pool, PoolClient } from 'pg'

/** Anything that can run a query: the pool, or a client inside a transaction. */
export type Db = Pick<PoolClient, 'query'>

export async function inTransaction<T>(pool: Pool, work: (tx: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let broken: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError: Error) => {
      broken = rollbackError
    })
    throw error
  } finally {
    // A connection that could not roll back must not be reused.
    client.release(broken)
  }
}
