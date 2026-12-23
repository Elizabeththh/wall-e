import { slotsQuery as sql } from '../server/slots.js'
import { database } from '../server/db.js'
const pool = database()
const client = await pool.connect()
try {
  await client.query(`BEGIN;
  CREATE TEMP TABLE bookings (LIKE public.bookings INCLUDING DEFAULTS, PRIMARY KEY(id)) ON COMMIT DROP;
  CREATE TEMP TABLE booking_units (LIKE public.booking_units, PRIMARY KEY(booking_id,unit),
    EXCLUDE USING gist (equipment_id WITH =, unit WITH =, tsrange(starts,ends,'[)') WITH &&)
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.bookings(id,equipment_id,user_id,starts,ends,purpose,state,created_at,unit,quantity)
   SELECT i+1,i%50+1,i%2000+1,t,t+interval '1 hour','性能测试','confirmed',now(),1,2
   FROM (SELECT i,timestamp '2023-01-01 08:00'+(i/50)*interval '1 day' AS t
         FROM generate_series(0,49999) i) s;
  INSERT INTO pg_temp.booking_units
    SELECT id,equipment_id,n,starts,ends FROM pg_temp.bookings CROSS JOIN generate_series(1,2) n;
  ANALYZE pg_temp.bookings;
  ANALYZE pg_temp.booking_units;`)
  const args = ['2024-01-01', 1, Array.from({ length: 50 }, (_, i) => i + 1)]
  const nodes = (plan) => [plan, ...(plan.Plans || []).flatMap(nodes)]
  console.log((await client.query('SHOW server_version')).rows[0].server_version)
  console.log('100000 rows, 11 runs after warmup', sql)
  for (const indexed of [false, true]) {
    if (indexed)
      await client.query(
        'CREATE INDEX booking_units_equipment_day ON pg_temp.booking_units(starts,equipment_id)',
      )
    await client.query(sql, args)
    const times = []
    let plan
    for (let i = 0; i < 11; i++) {
      const result = await client.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + sql, args)
      const stats = result.rows[0]['QUERY PLAN'][0]
      plan = stats.Plan
      times.push(stats['Execution Time'])
    }
    console.log(
      JSON.stringify({
        scan: nodes(plan).map((n) => n['Node Type']),
        indexes: nodes(plan).map((n) => n['Index Name']).filter(Boolean),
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
