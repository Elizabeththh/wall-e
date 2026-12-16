import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { database, initialize } from '../server/db.js'

test('旧库升级保留历史，按机号分配，跨段不可拼机，取消可递补', async () => {
  const schema = 'inventory_' + process.pid
  const pool = database(schema)
  const q = async (sql, args) => (await pool.query(sql, args)).rows
  const book = async (uid, a, b) =>
    (
      await q(
        `select id,unit,state from reserve($1,4,current_date+9+make_time($2,0,0),current_date+9+make_time($3,0,0),'样品',true)`,
        [uid, a, b],
      )
    )[0]
  try {
    await q('CREATE SCHEMA ' + schema)
    for (const file of ['schema', 'seed']) await q(await readFile('sql/' + file + '.sql', 'utf8'))
    const before = await q('SELECT * FROM bookings ORDER BY id')
    assert.equal(await initialize(pool), true)
    assert.equal(await initialize(pool), false)
    assert.deepEqual(
      (await q('SELECT * FROM bookings ORDER BY id')).map(({ unit, ...row }) => row),
      before,
    )
    await q('UPDATE equipment SET quantity=2 WHERE id=4')
    const first = await book(1, 8, 9)
    const temp = await book(1, 9, 11)
    const second = await book(2, 9, 11)
    await q('CALL cancel_booking(1,$1)', [temp.id])
    assert.equal(first.unit, 1)
    assert.equal(second.unit, 2)
    await assert.rejects(q('UPDATE equipment SET quantity=1 WHERE id=4'), /机号/)
    const gap = await book(3, 8, 11)
    assert.equal(gap.state, 'waiting')
    assert.equal(gap.unit, null)
    await q('CALL cancel_booking(1,$1)', [first.id])
    assert.deepEqual(await q('SELECT unit,state FROM bookings WHERE id=$1', [gap.id]), [
      { unit: 1, state: 'confirmed' },
    ])
    await assert.rejects(q('UPDATE bookings SET unit=3 WHERE id=$1', [gap.id]), /机号/)
    await assert.rejects(
      q("SELECT reserve(4,3,current_date+1+time '10:00',current_date+1+time '12:00','x',true)"),
      { code: '42501' },
    )
  } finally {
    await q('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    await pool.end()
  }
})
