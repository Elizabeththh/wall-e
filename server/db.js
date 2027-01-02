import { resolve } from 'node:path'
import pg from 'pg'
import { readFile } from 'node:fs/promises'

export function database(schema = 'public') {
  const config = process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : { host: resolve('.local'), port: 55432, user: 'walle', database: 'postgres' }
  return new pg.Pool({
    ...config,
    options: `-c timezone=Asia/Shanghai -c search_path=${schema},public`,
  })
}

export async function transaction(pool, run) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await run(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

const migrations = [
  ['equipment', 'schema', 'seed'],
  ['equipment_access', 'inventory', 'schedule'],
  ['booking_units', 'multiunit'],
  ['allocation_errors', 'integrity'],
  ['booking_events', 'history'],
  ['maintenance_windows', 'operations'],
  ['attendance', 'attendance'],
  ['audit_log', 'audit'],
  ['unit_calendar', 'calendar'],
  ['quota_days', 'quota'],
  ['department_readers', 'access'],
  ['unit_gaps', 'suggestions'],
  ['monthly_usage', 'monthly'],
  ['audit_archive', 'archive'],
  ['accounting_errors', 'accounting'],
  ['user_avatars', 'avatars'],
  ['equipment_favorites', 'favorites'],
  ['waitlist_progress', 'waitlist'],
  ['current_promotions', 'planner'],
  ['history_errors', 'event-integrity'],
]

export async function initialize(pool) {
  return transaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT relname FROM pg_class WHERE relnamespace=current_schema()::regnamespace',
    )
    const existing = new Set(rows.map((r) => r.relname))
    const files = migrations.flatMap(([marker, ...sql]) => (existing.has(marker) ? [] : sql))
    for (const file of files) {
      await client.query(await readFile(`sql/${file}.sql`, 'utf8'))
    }
    return files.length > 0
  })
}
