// Applies drizzle/*.sql to whatever Postgres DATABASE_URL points at. Neon itself is
// migrated manually today (no deploy-time runner exists yet); this script exists so CI's
// disposable Postgres service container (see .github/workflows/ci.yml's e2e-mock job) can
// be brought to the current schema before the app boots against it.
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'

// Unlike `npm run dev`/`start` (Nitro auto-loads .env + .env.local for those, in that
// order), this is a standalone script — load both explicitly. loadEnvFile never
// overwrites an already-set var, so loading .env.local first makes its real values win
// over .env's placeholders, matching Nitro's precedence. Missing files are fine — CI
// writes its own .env.local before this runs (see .github/workflows/ci.yml).
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file)
  } catch {
    // File not present — move on.
  }
}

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
