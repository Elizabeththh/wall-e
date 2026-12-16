import { database, initialize } from '../server/db.js'
const pool = database()
try {
  console.log((await initialize(pool)) ? '已初始化或升级数据库' : '已初始化，保留原有数据')
} finally {
  await pool.end()
}
