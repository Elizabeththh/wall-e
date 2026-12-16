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
      (await q('SELECT * FROM bookings ORDER BY id')).map(
        ({ unit, quantity, invalid_reason, ...row }) => row,
      ),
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
    await assert.rejects(q('UPDATE booking_units SET unit=3 WHERE booking_id=$1', [gap.id]), /机号/)
    await assert.rejects(
      q("SELECT reserve(4,3,current_date+1+time '10:00',current_date+1+time '12:00','x',true)"),
      { code: '42501' },
    )
  } finally {
    await q('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    await pool.end()
  }
})

test('多台原子预约、凑齐递补、整单取消与缩容失效原因', async () => {
  const schema = 'multiunit_' + process.pid
  const pool = database(schema)
  const q = async (sql, args) => (await pool.query(sql, args)).rows
  const bookQty = async (uid, a, b, qty, queue = true) =>
    (
      await q(
        `select id,unit,quantity,state from reserve($1,4,current_date+11+make_time($2,0,0),current_date+11+make_time($3,0,0),'多台实验',$4,$5)`,
        [uid, a, b, queue, qty],
      )
    )[0]
  try {
    await q('CREATE SCHEMA ' + schema)
    await initialize(pool)
    // 设备 4 默认 3 台；预约 2 台 -> confirmed，分配 1, 2 号机
    const b1 = await bookQty(1, 9, 11, 2, false)
    assert.equal(b1.state, 'confirmed')
    assert.equal(b1.quantity, 2)
    assert.deepEqual(
      (await q('SELECT units FROM schedule WHERE id=$1', [b1.id]))[0].units,
      [1, 2],
    )
    // 仅剩 1 台时再约 2 台：不候补拒绝，候补则整单 waiting
    await assert.rejects(bookQty(2, 9, 11, 2, false), /可用台数不足/)
    const w2 = await bookQty(2, 9, 11, 2, true)
    assert.equal(w2.state, 'waiting')
    assert.equal(w2.unit, null)
    assert.deepEqual((await q('SELECT units FROM schedule WHERE id=$1', [w2.id]))[0].units, [])
    // 第三人约 1 台 -> 分配 3 号机
    const b3 = await bookQty(3, 9, 11, 1, false)
    assert.equal(b3.state, 'confirmed')
    assert.equal(b3.unit, 3)
    // 取消第三人释放 1 台 -> 2 台候补仍为 waiting（不足 2 台不可提前递补）
    await q('CALL cancel_booking(3,$1)', [b3.id])
    assert.equal((await q('SELECT status FROM schedule WHERE id=$1', [w2.id]))[0].status, 'waiting')
    // 取消第一人释放 2 台 -> 2 台候补原子确认并获得 2 个机号
    await q('CALL cancel_booking(1,$1)', [b1.id])
    const promoted = (await q('SELECT status,quantity,units FROM schedule WHERE id=$1', [w2.id]))[0]
    assert.equal(promoted.status, 'confirmed')
    assert.equal(promoted.quantity, 2)
    assert.equal(promoted.units.length, 2)
    assert.equal((await q('SELECT count(*)::int n FROM booking_units WHERE booking_id=$1', [b1.id]))[0].n, 0)
    // 超过设备总台数拒绝
    await assert.rejects(bookQty(1, 13, 14, 4, true), /总台数/)
    // 候补 3 台后管理员缩容至 2 台 -> promote_waiting 将其标为 invalid 并记录友好原因
    await bookQty(1, 14, 15, 1, false)
    const w3 = await bookQty(2, 14, 15, 3, true)
    assert.equal(w3.state, 'waiting')
    await q('UPDATE equipment SET quantity=2 WHERE id=4')
    await q('CALL promote_waiting(4)')
    const inv = (
      await q('SELECT status,invalid_reason FROM schedule WHERE id=$1', [w3.id])
    )[0]
    assert.equal(inv.status, 'invalid')
    assert.match(inv.invalid_reason, /台数/)
  } finally {
    await q('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
    await pool.end()
  }
})
