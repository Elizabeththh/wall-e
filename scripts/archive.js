import { database } from '../server/db.js'

const month = process.argv[2]
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('请提供已结束的月份 YYYY-MM')
const pool = database()
try {
  const { rows } = await pool.query('SELECT archive_month($1::date) AS moved', [month + '-01'])
  console.log(`${month} 已归档 ${rows[0].moved} 条审计记录`)
} finally {
  await pool.end()
}
