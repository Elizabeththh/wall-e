import assert from 'node:assert/strict'
import { database, initialize } from '../server/db.js'

const schema = 'showcase_' + process.pid
const pool = database(schema)
const client = await pool.connect()
const query = async (sql, params) => (await client.query(sql, params)).rows
const snapshot = async () =>
  query(`SELECT b.id, b.state, d.department_id, q.used,
    ARRAY(SELECT unit FROM booking_units WHERE booking_id=b.id ORDER BY unit) AS units,
    ARRAY(SELECT state FROM booking_events WHERE booking_id=b.id ORDER BY id) AS history
    FROM bookings b JOIN booking_departments d ON d.booking_id=b.id
    LEFT JOIN quota_days q ON q.department_id=d.department_id AND q.equipment_id=b.equipment_id
      AND q.day=b.starts::date
    WHERE b.equipment_id=4 AND b.starts::date=current_date+10 ORDER BY b.id`)

try {
  await query('CREATE SCHEMA ' + schema)
  try {
    await initialize(pool)
    await query('BEGIN')
    await query('CALL set_quota(4,1,current_date+10,4)')
    const reserve = `SELECT id FROM reserve($1,4,current_date+10+time '09:00',
      current_date+10+time '11:00','现场演示',true,2)`
    const [{ id }] = await query(reserve, [1])
    await query(reserve, [2])
    await query('SET CONSTRAINTS ALL IMMEDIATE')
    await query('SET CONSTRAINTS ALL DEFERRED')
    const before = await snapshot()
    assert.deepEqual(
      before.map((b) => [b.state, b.units, b.used]),
      [
        ['confirmed', [1, 2], 4],
        ['waiting', [], null],
      ],
    )
    console.log('① 三台仪器，两笔双机申请，第二笔整单候补')
    console.table(before)
    await query('SAVEPOINT prior_cancel')
    await query("SELECT set_config('walle.actor','1',true)")
    await query("CALL cancel_booking(1,$1,'confirmed')", [id])
    await query('SET CONSTRAINTS ALL IMMEDIATE')
    const after = await snapshot()
    assert.deepEqual(
      after.map((b) => [b.state, b.units, b.used]),
      [
        ['cancelled', [], 0],
        ['confirmed', [1, 2], 4],
      ],
    )
    assert.deepEqual(after[1].history, ['waiting', 'confirmed'])
    assert.equal((await query('SELECT promoted FROM current_promotions'))[0].promoted, 1)
    console.log('② 取消后整单递补，原院系返还四机时，新院系扣减四机时')
    console.table(after)
    await query('ROLLBACK TO SAVEPOINT prior_cancel')
    assert.deepEqual(await snapshot(), before)
    assert.equal((await query('SELECT promoted FROM current_promotions'))[0].promoted, 0)
    for (const view of [
      'allocation_errors',
      'accounting_errors',
      'history_errors',
      'calendar_errors',
    ])
      assert.equal((await query('SELECT * FROM ' + view)).length, 0, view)
    console.log('③ 回到保存点，分配、状态链、机时恢复，递补回执归零，四项核验无异常')
  } finally {
    await query('ROLLBACK')
    await query('DROP SCHEMA ' + schema + ' CASCADE')
  }
} finally {
  client.release()
  await pool.end()
}
