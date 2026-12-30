import { SQL } from 'bun'
import { drizzle } from 'drizzle-orm/bun-sql'
import * as schema from './schema'

const DEFAULT_DB_URL = 'postgres://receptesch:receptesch@localhost:5432/receptesch'

function createDb() {
  if (process.env.DATABASE_URL) {
    return drizzle({ client: new SQL(process.env.DATABASE_URL), schema })
  }
  if (process.env.PGHOST) {
    return drizzle({
      client: new SQL({
        adapter: 'postgres',
        hostname: process.env.PGHOST,
        database: process.env.PGDATABASE || 'receptesch',
        username: process.env.PGUSER || 'receptesch',
        ...(process.env.PGPASSWORD ? { password: process.env.PGPASSWORD } : {}),
        ...(process.env.PGPORT ? { port: Number(process.env.PGPORT) } : {}),
      }),
      schema,
    })
  }
  return drizzle({ client: new SQL(DEFAULT_DB_URL), schema })
}

type DbInstance = ReturnType<typeof createDb>

const globalForDb = globalThis as unknown as { __recepteschDb?: DbInstance }

export const db: DbInstance = globalForDb.__recepteschDb ?? createDb()

if (process.env.NODE_ENV !== 'production') {
  globalForDb.__recepteschDb = db
}

export * from './schema'
