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
    await denied('DELETE FROM audit_summary')
  } finally {
    await q('ROLLBACK')
    client.release()
  }
})
