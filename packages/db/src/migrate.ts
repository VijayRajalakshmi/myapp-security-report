import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Client } from 'pg'

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
/** Any fixed number works; it stops two runners from migrating at once. */
const LOCK_ID = 727_001

/** Applies pending SQL files in name order, each in its own transaction. Returns the ones applied. */
export async function migrate(client: Client, directory = migrationsDir): Promise<string[]> {
  const files = (await readdir(directory)).filter((name) => /^\d{4}_\w+\.sql$/.test(name)).sort()
  const applied: string[] = []

  await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID])
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`)
    const { rows } = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations',
    )
    const known = new Map(rows.map((row) => [row.name, row.checksum]))

    for (const name of files) {
      // Line endings can differ between Windows and Linux checkouts.
      const sql = (await readFile(`${directory}/${name}`, 'utf8')).replaceAll('\r\n', '\n')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const previous = known.get(name)
      if (previous === checksum) continue
      if (previous) throw new Error(`Migration ${name} was edited after it was applied. Add a new one instead.`)

      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [name, checksum])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
      applied.push(name)
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID])
  }
  return applied
}
