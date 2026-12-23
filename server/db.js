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

export async function initialize(pool) {
  return transaction(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT to_regclass(current_schema() || '.equipment') AS existing,
              to_regclass(current_schema() || '.equipment_access') AS upgraded,
              to_regclass(current_schema() || '.booking_units') AS multiunit,
              to_regclass(current_schema() || '.allocation_errors') AS checked,
              to_regclass(current_schema() || '.booking_events') AS history,
              to_regclass(current_schema() || '.maintenance_windows') AS operations,
              to_regclass(current_schema() || '.attendance') AS attendance,
              to_regclass(current_schema() || '.audit_log') AS audit,
              to_regclass(current_schema() || '.unit_calendar') AS calendar`,
    )
    if (rows[0].calendar) return false
    const files = []
    if (!rows[0].existing) files.push('schema', 'seed')
    if (!rows[0].upgraded) files.push('inventory', 'schedule')
    if (!rows[0].multiunit) files.push('multiunit')
    if (!rows[0].checked) files.push('integrity')
    if (!rows[0].history) files.push('history')
    if (!rows[0].operations) files.push('operations')
    if (!rows[0].attendance) files.push('attendance')
    if (!rows[0].audit) files.push('audit')
    files.push('calendar')
    for (const file of files) {
      await client.query(await readFile(`sql/${file}.sql`, 'utf8'))
    }
    return true
  })
}
