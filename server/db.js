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
      "SELECT to_regclass(current_schema() || '.equipment') AS existing, to_regclass(current_schema() || '.equipment_access') AS upgraded",
    )
    if (rows[0].upgraded) return false
    const files = rows[0].existing ? [] : ['schema', 'seed']
    for (const file of [...files, 'inventory', 'schedule']) {
      await client.query(await readFile(`sql/${file}.sql`, 'utf8'))
    }
    return true
  })
}
