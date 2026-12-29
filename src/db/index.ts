import { SQL } from 'bun'
import { drizzle } from 'drizzle-orm/bun-sql'
import * as schema from './schema'

const DEFAULT_DB_URL = 'postgres://receptesch:receptesch@localhost:5432/receptesch'

function createDb() {
  const url = process.env.DATABASE_URL || DEFAULT_DB_URL
  const client = new SQL(url)
  return drizzle({ client, schema })
}

type DbInstance = ReturnType<typeof createDb>

const globalForDb = globalThis as unknown as { __recepteschDb?: DbInstance }

export const db: DbInstance = globalForDb.__recepteschDb ?? createDb()

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__recepteschDb = db
}

export * from './schema'
