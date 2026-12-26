import { Client } from 'pg'
import { migrate } from './migrate.ts'

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  console.error('DATABASE_URL is not set. Run: npm run env:init')
  process.exit(1)
}

const client = new Client({ connectionString })
await client.connect()
try {
  const applied = await migrate(client)
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.')
} finally {
  await client.end()
}
