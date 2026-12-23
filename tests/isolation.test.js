import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, initialize, transaction } from '../server/db.js'

test('双连接争最后两机时，比较先读后写与受约束的原子扣减', async (t) => {
  const schema = 'isolation_' + process.pid
  const pool = database(schema)
  await pool.query('CREATE SCHEMA ' + schema)
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    await pool.end()
  })
  await initialize(pool)
  await pool.query('CREATE TABLE naive (hours int NOT NULL)')
  const levels = ['READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE']
  for (const [i, level] of levels.entries()) {
    const day = 'current_date+' + (9 + i)
    const begin = 'SET TRANSACTION ISOLATION LEVEL ' + level
    await pool.query('TRUNCATE naive')
    await pool.query(`CALL set_quota(4,3,${day},2)`)
    for (const guarded of [false, true]) {
      const available = guarded
        ? `SELECT remaining_hours(4,3,${day}) AS left`
        : 'SELECT 2-coalesce(sum(hours),0)::int AS left FROM naive'
      const write = (uid, h) =>
        guarded
          ? `SELECT id FROM reserve(${uid},4,${day}+make_time(${h},0,0),${day}+make_time(${h + 2},0,0),'并发',false)`
          : 'INSERT INTO naive VALUES (2)'
      const balance = async (client) => (await client.query(available)).rows[0].left
      let code = 'COMMIT'
      let observed
      try {
        await transaction(pool, async (a) => {
          await a.query(begin)
          assert.equal(await balance(a), 2)
          await transaction(pool, async (b) => {
            await b.query(begin)
            assert.equal(await balance(b), 2)
            await b.query(write(2, 8))
          })
          // Repeat the read for observation only. Both decisions used the first read.
          observed = await balance(a)
          await a.query(write(3, 10))
        })
      } catch (e) {
        if (!['23514', '40001'].includes(e.code)) throw e
        if (e.code === '23514') assert.equal(e.constraint, 'within_quota')
        code = e.code
      }
      const expected = guarded ? (i === 0 ? '23514' : '40001') : i === 2 ? '40001' : 'COMMIT'
      assert.equal(code, expected)
      assert.equal(observed, i === 0 ? 0 : 2)
      const used = 2 - (await balance(pool))
      assert.equal(used, guarded || i === 2 ? 2 : 4)
      assert.equal((await pool.query('SELECT * FROM quota_errors')).rowCount, 0)
      t.diagnostic(
        `${level} | ${guarded ? '原子扣减' : '先读后写'} | 甲复读剩余 ${observed} | 甲 ${code} | 实用 ${used}/2`,
      )
    }
  }
})
