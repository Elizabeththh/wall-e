import { readFile } from 'node:fs/promises'
import { database, transaction } from '../server/db.js'

const pool = database()
try {
  const sql = await readFile('sql/verify-calendar.sql', 'utf8')
  const result = await transaction(pool, async (client) => {
    await client.query('SET TRANSACTION READ ONLY')
    return (await client.query(sql)).rows[0]
  })
  const { intervals, ...errors } = result
  console.log(JSON.stringify(result))
  if (!intervals || Object.values(errors).some(Boolean)) process.exitCode = 1
} finally {
  await pool.end()
}
