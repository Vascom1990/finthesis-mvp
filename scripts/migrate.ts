// Applies drizzle/*.sql to whatever Postgres DATABASE_URL points at. Neon itself is
// migrated manually today (no deploy-time runner exists yet); this script exists so CI's
// disposable Postgres service container (see .github/workflows/ci.yml's e2e-mock job) can
// be brought to the current schema before the app boots against it.
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set.')
  }

  const pool = new Pool({ connectionString: databaseUrl })
  try {
    const db = drizzle({ client: pool })
    await migrate(db, { migrationsFolder: './drizzle' })
    console.log('Migrations applied.')
  } finally {
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
