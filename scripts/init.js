import { database, initialize } from '../server/db.js'
const pool = database()
try {
  console.log((await initialize(pool)) ? '已创建表与演示数据' : '已初始化，保留原有数据')
} finally {
  await pool.end()
}
