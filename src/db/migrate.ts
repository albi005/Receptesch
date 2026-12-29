import { migrate } from 'drizzle-orm/bun-sql/migrator'
import { db } from './index'

export async function runMigrations() {
  await migrate(db, { migrationsFolder: './drizzle' })
}

if (import.meta.main) {
  await runMigrations()
  console.log('Migrations applied successfully.')
  process.exit(0)
}
