import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, initialize, transaction } from '../server/db.js'

async function fixture(t) {
  const schema = 'integrity_' + process.pid
  const pool = database(schema)
  await pool.query('CREATE SCHEMA ' + schema)
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    await pool.end()
  })
  await initialize(pool)
  return pool
}

const reserve = `SELECT id FROM reserve($1,4,current_date+10+time '09:00',
  current_date+10+time '11:00','多机实验',true,2)`

test('约束延迟到提交，拒绝缺机、错配、候补占机和首机号错误', async (t) => {
  const pool = await fixture(t)
  const { id } = (await pool.query(reserve, [1])).rows[0]
  const waiting = (await pool.query(reserve, [2])).rows[0].id
  for (const sql of [
    `DELETE FROM booking_units WHERE booking_id=${id} AND unit=2`,
    `UPDATE booking_units SET equipment_id=2 WHERE booking_id=${id} AND unit=1`,
    `UPDATE booking_units SET starts=starts+interval '1 hour' WHERE booking_id=${id}`,
    `UPDATE bookings SET unit=2 WHERE id=${id}`,
    `UPDATE bookings SET quantity=1 WHERE id=${id}`,
    `INSERT INTO booking_units SELECT id,equipment_id,3,starts,ends FROM bookings WHERE id=${waiting}`,
  ]) {
    await assert.rejects(
      transaction(pool, async (client) => {
        await client.query(sql)
        assert.equal((await client.query('SELECT * FROM allocation_errors')).rowCount, 1)
      }),
      { code: '23514' },
    )
    assert.equal((await pool.query('SELECT * FROM allocation_errors')).rowCount, 0)
  }
})

test('存量只记快照，取消与递补事件一起回滚，终态不能重开', async (t) => {
  const pool = await fixture(t)
  const events = async () => (await pool.query('SELECT * FROM booking_timeline ORDER BY id')).rows
  const initial = await events()
  assert.ok(initial.length && initial.every((e) => e.baseline && !e.previous_state))
  assert.equal(await initialize(pool), false)
  assert.deepEqual(await events(), initial)
  const { id } = (await pool.query(reserve, [1])).rows[0]
  await pool.query(reserve, [2])
  const before = await events()
  const cancel = 'CALL cancel_booking(1,$1)'
  await assert.rejects(
    transaction(pool, async (client) => {
      await client.query(cancel, [id])
      assert.equal((await client.query('SELECT * FROM booking_events')).rowCount, before.length + 2)
      throw new Error('模拟回滚')
    }),
    /模拟回滚/,
  )
  assert.deepEqual(await events(), before)
  await pool.query(cancel, [id])
  await assert.rejects(pool.query("UPDATE bookings SET state='waiting' WHERE id=$1", [id]), {
    code: '23514',
  })
  assert.equal((await events()).length, before.length + 2)
})

test('维护与抢约互斥，撤销维护按整单递补，日统计扣减维护机时', async (t) => {
  const pool = await fixture(t)
  const window = `INSERT INTO maintenance_windows(equipment_id,unit,starts,ends,reason,created_by)
    VALUES(4,3,current_date+10+time '09:00',current_date+10+time '11:00','校准',5) RETURNING id`
  const daily = async () =>
    (
      await pool.query(
        'SELECT booked,service,capacity FROM daily_capacity WHERE equipment_id=4 AND day=current_date+10',
      )
    ).rows[0]
  const { id } = (await pool.query(window)).rows[0]
  await assert.rejects(pool.query(window), { code: '23P01' })
  await assert.rejects(pool.query('UPDATE equipment SET quantity=2 WHERE id=4'), /维护/)
  await pool.query(reserve, [1])
  const single = reserve.replace('true,2', 'true,1')
  const queued = (await pool.query(single, [2])).rows[0]
  assert.deepEqual(await daily(), { booked: 4, service: 2, capacity: 40 })
  await pool.query('CALL cancel_window($1)', [id])
  assert.deepEqual(
    (await pool.query('SELECT units FROM schedule WHERE id=$1', [queued.id])).rows[0].units,
    [3],
  )
  assert.deepEqual(await daily(), { booked: 6, service: 0, capacity: 42 })
  await assert.rejects(pool.query(window), /已有预约/)
  const adjacent = window
    .replace('09:00', '11:00')
    .replace("10+time '11:00','校准'", "10+time '12:00','校准'")
  await pool.query(adjacent)
  const results = await Promise.allSettled([
    pool.query(window.replace('4,3', '4,1').replace('09:00', '14:00').replace('11:00', '16:00')),
    pool.query(
      reserve.replace('09:00', '14:00').replace('11:00', '16:00').replace('true,2', 'false,3'),
      [1],
    ),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.match(results.find((r) => r.status === 'rejected').reason.message, /已有预约|可用台数不足/)
})

test('院系按单统计签到、按台累计机时，旧单与取消不进入签到率', async (t) => {
  const pool = await fixture(t)
  const totals = async () => (await pool.query('SELECT * FROM department_usage WHERE id=1')).rows[0]
  const before = await totals()
  assert.equal(before.attendance_rate, null)
  await pool.query(`CREATE OR REPLACE FUNCTION attendance_clock() RETURNS timestamptz
    LANGUAGE sql VOLATILE AS $$ SELECT (current_date-2+time '08:07') AT TIME ZONE 'Asia/Shanghai' $$`)
  await transaction(pool, async (client) => {
    const { rows } =
      await client.query(`INSERT INTO bookings(equipment_id,user_id,starts,ends,purpose,state,quantity,unit)
      SELECT 4,1,current_date-2+h*interval '1 hour',current_date-2+(h+2)*interval '1 hour',
        '签到统计','confirmed',2,1 FROM generate_series(8,12,2) h RETURNING id,starts`)
    await client.query(
      `INSERT INTO booking_units
      SELECT id,equipment_id,n,starts,ends FROM bookings CROSS JOIN generate_series(1,2) n
      WHERE id=ANY($1::int[])`,
      [rows.map((r) => r.id)],
    )
    rows.sort((a, b) => a.starts - b.starts)
    await client.query('CALL check_in(1,$1)', [rows[0].id])
    await client.query('DELETE FROM booking_units WHERE booking_id=$1', [rows[2].id])
    await client.query("UPDATE bookings SET state='cancelled' WHERE id=$1", [rows[2].id])
  })
  await pool.query(`CREATE OR REPLACE FUNCTION attendance_clock() RETURNS timestamptz
    LANGUAGE sql VOLATILE AS $$ SELECT clock_timestamp() $$`)
  assert.deepEqual(await totals(), {
    ...before,
    bookings: before.bookings + 2,
    hours: before.hours + 8,
    present: 1,
    missed: 1,
    attendance_rate: '50.0',
  })
})
