import { database } from '../server/db.js'
const pool = database()
const client = await pool.connect()
try {
  await client.query(`BEGIN;
  CREATE TEMP TABLE bench (LIKE bookings) ON COMMIT DROP;
  INSERT INTO bench(id,equipment_id,user_id,starts,ends,purpose,state,created_at)
   SELECT i,i%100+1,i%2000+1,t,t+interval '1 hour','性能测试','confirmed',now()
   FROM (SELECT i,timestamp '2023-01-01 08:00'+(i/100)*interval '1 day' AS t
         FROM generate_series(0,99999) i) s;
  ANALYZE bench;`)
  const sql = `SELECT * FROM bench WHERE state='confirmed'
   AND starts>=date '2024-01-01' AND starts<date '2024-01-02' ORDER BY starts`
  console.log((await client.query('SHOW server_version')).rows[0].server_version)
  console.log('100000 rows, 11 runs after warmup', sql)
  for (const indexed of [false, true]) {
    if (indexed)
      await client.query(
        "CREATE INDEX equipment_day_test ON bench(starts,equipment_id) WHERE state='confirmed'",
      )
    await client.query(sql)
    const times = []
    let plan
    for (let i = 0; i < 11; i++) {
      const result = await client.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + sql)
      const stats = result.rows[0]['QUERY PLAN'][0]
      plan = stats.Plan
      times.push(stats['Execution Time'])
    }
    console.log(
      JSON.stringify({
        scan: [plan['Node Type'], ...(plan.Plans || []).map((p) => p['Node Type'])],
        index: plan['Index Name'],
        rows: plan['Actual Rows'],
        localHits: plan['Local Hit Blocks'],
        localReads: plan['Local Read Blocks'],
        timesMs: times,
        medianMs: [...times].sort((a, b) => a - b)[5],
      }),
    )
  }
} finally {
  await client.query('ROLLBACK')
  client.release()
  await pool.end()
}
