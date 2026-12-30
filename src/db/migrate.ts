import path from 'node:path'
import { migrate } from 'drizzle-orm/bun-sql/migrator'
import { db } from './index'
import { seedTaxonomy } from './seed'

export async function runMigrations() {
  const migrationsFolder =
    process.env.RECEPTESCH_MIGRATIONS_DIR ||
    path.resolve(import.meta.dirname, '../../drizzle')
  await migrate(db, { migrationsFolder })
}

if (import.meta.main) {
  await runMigrations()
  console.log('Migrations applied successfully.')
  if (process.argv.includes('--seed')) {
    await seedTaxonomy()
    console.log('Taxonomy ensured.')
  }
  process.exit(0)
}
