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
