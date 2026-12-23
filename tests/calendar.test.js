import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { database, initialize, transaction } from '../server/db.js'

const period = "current_date+9+time '09:00',current_date+9+time '11:00'"
const maintain = `INSERT INTO maintenance_windows(equipment_id,unit,starts,ends,reason,created_by)
  VALUES(4,1,${period},'校准',5) RETURNING id`
const book = `SELECT id FROM reserve(1,4,${period},'三机实验',false,3)`
const free = `SELECT free_units(4,${period},3) AS units`
const overlap = `SELECT count(*)::int AS n FROM booking_units u
  JOIN bookings b ON b.id=u.booking_id JOIN maintenance_windows w
  ON b.equipment_id=w.equipment_id AND u.unit=w.unit
    AND tsrange(b.starts,b.ends) && tsrange(w.starts,w.ends)`

async function previousVersion(t) {
  const schema = 'calendar_' + process.pid
  const pool = database(schema)
  await pool.query('CREATE SCHEMA ' + schema)
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    await pool.end()
  })
  await transaction(pool, async (client) => {
    for (const file of [
      'schema',
      'seed',
      'inventory',
      'schedule',
      'multiunit',
      'integrity',
      'history',
      'operations',
      'attendance',
      'audit',
    ]) {
      await client.query(await readFile('sql/' + file + '.sql', 'utf8'))
    }
  })
  return pool
}

for (const first of ['维护', '预约']) {
  test(`可重复读对照实验 · ${first}先提交，另一事务保留空位快照`, async (t) => {
    const pool = await previousVersion(t)
    const [winner, loser] = first === '维护' ? [maintain, book] : [book, maintain]
    const staleWrite = () =>
      transaction(pool, async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        assert.deepEqual((await client.query(free)).rows[0].units, [1, 2, 3])
        await pool.query(winner)
        assert.deepEqual((await client.query(free)).rows[0].units, [1, 2, 3])
        await client.query(loser)
      })
    await staleWrite()
    assert.equal((await pool.query(overlap)).rows[0].n, 1)
    t.diagnostic('旧版两个事务均提交，交叠 1 台。')
    await assert.rejects(initialize(pool), { code: '23P01', constraint: 'no_calendar_overlap' })
    assert.equal((await pool.query(overlap)).rows[0].n, 1)
    assert.equal(
      (await pool.query("SELECT to_regclass(current_schema()||'.unit_calendar') AS calendar"))
        .rows[0].calendar,
      null,
    )
    await pool.query('CALL cancel_window(1)')
    const snapshot = 'SELECT * FROM schedule ORDER BY id'
    const before = (await pool.query(snapshot)).rows
    assert.ok(await initialize(pool))
    assert.deepEqual((await pool.query(snapshot)).rows, before)
    assert.equal(await initialize(pool), false)
    await pool.query('CALL cancel_booking(1,$1)', [before.at(-1).id])
    await assert.rejects(staleWrite(), { code: '23P01', constraint: 'no_calendar_overlap' })
    assert.equal((await pool.query(overlap)).rows[0].n, 0)
    assert.equal((await pool.query('SELECT * FROM calendar_errors')).rowCount, 0)
    t.diagnostic('新版第二笔写入返回 23P01，交叠 0 台，日历差异 0 行。')
  })
}
