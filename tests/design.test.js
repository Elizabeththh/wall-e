import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, initialize, transaction } from '../server/db.js'

async function fixture(t) {
  const schema = 'design_' + process.pid
  const pool = database(schema)
  await pool.query('CREATE SCHEMA ' + schema)
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    await pool.end()
  })
  await initialize(pool)
  return pool
}

test('真实只读角色执行无 WHERE 查询，院系行隔离且审计仅能读摘要', async (t) => {
  const pool = await fixture(t)
  if (
    !(
      await pool.query(
        'SELECT rolsuper OR rolcreaterole AS ok FROM pg_roles WHERE rolname=current_user',
      )
    ).rows[0].ok
  ) {
    return t.skip('本库无建角色权限')
  }
  const client = await pool.connect()
  const reader = 'reader_' + process.pid
  const auditor = 'reviewer_' + process.pid
  const q = (sql) => client.query(sql)
  async function denied(sql) {
    await q('SAVEPOINT forbidden')
    await assert.rejects(q(sql), { code: '42501' })
    await q('ROLLBACK TO forbidden')
  }
  try {
    await q('BEGIN')
    for (const role of [reader, auditor]) {
      await q('CREATE ROLE ' + role + ' NOLOGIN')
      await q('GRANT ' + role + ' TO CURRENT_USER')
    }
    await q('CALL set_quota(4,1,current_date+10,5)')
    await q('CALL set_quota(4,3,current_date+10,7)')
    await q(`CALL grant_report('${reader}',1)`)
    await q(`CALL grant_report('${auditor}',NULL)`)
    await q('SET LOCAL ROLE ' + reader)
    assert.deepEqual((await q('SELECT DISTINCT department_id FROM quota_days')).rows, [
      { department_id: 1 },
    ])
    await denied('SELECT * FROM users')
    await denied('SELECT * FROM audit_summary')
    await denied('UPDATE quota_days SET used=0')
    await q('RESET ROLE')
    await q('DELETE FROM department_readers')
    await q('SET LOCAL ROLE ' + reader)
    assert.equal((await q('SELECT * FROM quota_days')).rowCount, 0)
    await q('RESET ROLE')
    await q('SET LOCAL ROLE ' + auditor)
    const events = await q('SELECT * FROM audit_summary')
    assert.equal(events.rowCount, 2)
    assert.ok(!('after_data' in events.rows[0]))
    await denied('SELECT * FROM audit_log')
    await denied('SELECT * FROM quota_days')
    await denied('DELETE FROM audit_log')
    await denied('SELECT * FROM audit_archive')
    assert.equal(
      (await q("SELECT has_table_privilege('audit_summary','DELETE') AS allowed")).rows[0].allowed,
      false,
    )
    await assert.rejects(q('DELETE FROM audit_summary'), { code: '55000' })
  } finally {
    await q('ROLLBACK')
    client.release()
  }
})

test('多重范围求整段空档，拒绝拼机，排除本人重叠与额度不足', async (t) => {
  const pool = await fixture(t)
  const suggest = async (uid = 1) =>
    (await pool.query('SELECT * FROM suggest_slots($1,4,current_date+12,9,2,2)', [uid])).rows
  await pool.query(`INSERT INTO maintenance_windows(equipment_id,unit,starts,ends,reason,created_by)
    SELECT 4,u,current_date+12+make_time(h,0,0),current_date+12+make_time(h+1,0,0),'维护',5
    FROM (VALUES(1,8),(2,9)) s(u,h)`)
  const first = await suggest()
  assert.deepEqual(
    first.map((r) => r.start_hour),
    [10, 11, 12],
  )
  assert.deepEqual(first[0].units, [1, 2])
  await pool.query(
    "SELECT id FROM reserve(1,4,current_date+12+time '10:00',current_date+12+time '11:00','实验',false)",
  )
  assert.equal((await suggest())[0].start_hour, 11)
  await pool.query('CALL set_quota(4,1,current_date+12,4)')
  assert.deepEqual(await suggest(), [])
  assert.deepEqual(await suggest(4), [])
  assert.equal((await suggest(2))[0].start_hour, 10)
})

test('物化月报按申请院系汇总，刷新前读旧值、刷新后并列排名且不重复', async (t) => {
  const pool = await fixture(t)
  const read = async () =>
    (
      await pool.query(`SELECT position::int,hours::int,percent::int FROM monthly_ranking
    WHERE month=date_trunc('month',current_date-interval '2 months') AND department_id=1`)
    ).rows
  await transaction(pool, async (c) => {
    await c.query(`WITH b AS (
      INSERT INTO bookings(equipment_id,user_id,starts,ends,purpose,state,unit)
      SELECT eid,1,day+time '08:00',day+time '10:00','月报测试','confirmed',1
      FROM (VALUES(2),(4)) e(eid) CROSS JOIN (SELECT (current_date-interval '2 months')::date AS day) d
      RETURNING id)
      INSERT INTO booking_units SELECT id,1 FROM b`)
    await c.query('UPDATE users SET department_id=3 WHERE id=1')
  })
  assert.deepEqual(await read(), [])
  for (let i = 0; i < 2; i++) {
    await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_usage')
    assert.deepEqual(await read(), Array(2).fill({ position: 1, hours: 2, percent: 50 }))
  }
})

test('审计按北京时间月界归档，原子回滚、幂等、全历史可查且单月裁剪', async (t) => {
  const pool = await fixture(t)
  const q = async (sql) => (await pool.query(sql)).rows
  await q(`INSERT INTO audit_log(happened_at,entity,object_id,operation)
    SELECT t,'equipment',4,'UPDATE' FROM unnest(ARRAY[
      timestamptz '2020-01-31 15:59:59Z',timestamptz '2020-01-31 16:00Z',
      timestamptz '2020-02-29 15:59:59Z',timestamptz '2020-02-29 16:00Z']) t`)
  const before = await q('SELECT * FROM audit_summary ORDER BY id')
  await assert.rejects(q("SELECT archive_month(date_trunc('month',current_date)::date)"), /已结束/)
  const move = "SELECT archive_month('2020-02-01')::int AS n"
  await assert.rejects(
    transaction(pool, async (client) => {
      await client.query(move)
      throw new Error('回滚演练')
    }),
    /回滚演练/,
  )
  assert.equal((await q('SELECT * FROM audit_log')).length, 4)
  assert.deepEqual(await q(move), [{ n: 2 }])
  assert.deepEqual(await q(move), [{ n: 0 }])
  await q("SELECT archive_month('2020-01-01')")
  await q("SELECT archive_month('2020-03-01')")
  assert.deepEqual(await q('SELECT * FROM audit_summary ORDER BY id'), before)
  assert.equal((await q('SELECT * FROM audit_log')).length, 0)
  const plan = await q(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT * FROM audit_archive
    WHERE happened_at>='2020-02-01 00:00+08' AND happened_at<'2020-03-01 00:00+08'`)
  const names = [
    ...new Set(
      [...JSON.stringify(plan).matchAll(/"Relation Name":"(audit_archive_\d+)"/g)].map((m) => m[1]),
    ),
  ]
  assert.deepEqual(names, ['audit_archive_202002'])
  t.diagnostic('3 个月分区，仅扫描 ' + names.join(','))
})

test('机时账目防止直接篡改，调院后取消仍退回原院系', async (t) => {
  const pool = await fixture(t)
  const q = async (sql) => (await pool.query(sql)).rows
  await q('CALL set_quota(4,1,current_date+9,4)')
  const [{ id }] = await q(
    "SELECT id FROM reserve(1,4,current_date+9+time '09:00',current_date+9+time '11:00','实验',false,2)",
  )
  for (const sql of [
    'DELETE FROM booking_departments',
    'UPDATE quota_days SET used=0',
    'TRUNCATE quota_days',
  ]) {
    await assert.rejects(q(sql), { code: '23514' })
  }
  await q('UPDATE users SET department_id=3 WHERE id=1')
  await q('CALL cancel_booking(1,' + id + ')')
  assert.deepEqual(await q('SELECT remaining_hours(4,1,current_date+9) AS n'), [{ n: 4 }])
  assert.deepEqual(await q('SELECT * FROM accounting_errors'), [])
})
