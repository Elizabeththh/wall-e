import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { database, initialize } from '../server/db.js'
import { createApp } from '../server/app.js'

const schema = 'test_' + process.pid
const pool = database(schema)
const query = (sql, values) => pool.query(sql, values).then((r) => r.rows)
const cookies = {}
let server, date
before(async () => {
  await query('CREATE SCHEMA ' + schema)
  await initialize(pool)
  server = createApp(pool).listen(0, '127.0.0.1')
  await once(server, 'listening')
  date = (await query('SELECT (current_date+10)::text AS day'))[0].day
  for (const account of ['student', 'chen', 'zhou', 'new', 'admin'])
    await request(account, '/login', { account, password: 'Wall-e2026' })
})
after(async () => {
  server?.close()
  await query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  await pool.end()
})

async function request(user, path, body, status) {
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie: cookies[user] || '', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.headers.has('set-cookie')) cookies[user] = res.headers.get('set-cookie').split(';')[0]
  const data = await res.json()
  if (status === 'any') return { status: res.status, ...data }
  if (status) assert.equal(res.status, status, JSON.stringify(data))
  else assert.ok(res.ok, JSON.stringify(data))
  return data
}
const book = (user, equipment, start, end, queue = false, status) =>
  request(user, '/bookings', { equipment, date, start, end, purpose: '样品 A', queue }, status)
const cancel = (user, id, status) => request(user, '/bookings/' + id + '/cancel', {}, status)
const state = async (id) => (await query('SELECT status FROM schedule WHERE id=$1', [id]))[0].status

test('匿名可查日程，禁止读取个人数据或越权操作', async () => {
  const board = await request(null, '/board')
  assert.equal(board.user, null)
  assert.ok(board.slots.length && board.slots.every((s) => !s.mine && !s.user_id && !s.purpose))
  await request(null, '/records', null, 401)
  await request(null, '/login', { account: 'admin', password: 'bad' }, 401)
  await request('student', '/admin/equipment', {}, 403)
  assert.ok((await request('student', '/records')).bookings.every((b) => b.account === 'student'))
})
test('拒绝非法日期、逆序、过去、等级不足、维护和重复申请', async () => {
  await request(null, '/board?date=2026-02-30', null, 400)
  await request(null, '/board?date=2000-01-01', null, 400)
  await book('student', 2, 10, 10, false, 409)
  await book('student', 2, 7, 9, false, 400)
  await request(
    'student',
    '/bookings',
    { equipment: 2, date: '2000-01-01', start: 10, end: 11, purpose: 'x', queue: false },
    409,
  )
  await book('student', 1, 10, 11, false, 409)
  await book('chen', 5, 10, 11, false, 409)
  await book('new', 4, 10, 11, false, 409)
  await request('new', '/applications', { level: 1, proof: '二次申请' }, 409)
})
test('审核仅一次有效，低等级证书不能预约高级设备，过期拒绝', async () => {
  const review = { decision: 'approved', feedback: '已核实' }
  const path = '/admin/applications/4'
  await request('admin', path, review)
  await request('admin', path, review, 409)
  await book('new', 2, 9, 10, false, 409)
  await book('new', 4, 9, 10)
  await query('UPDATE applications SET valid_until=current_date+1 WHERE id=4')
  await book('new', 4, 11, 12, false, 409)
  await request('new', '/applications', { level: 3, proof: '申请升级' })
  const pending = (await request('new', '/records')).applications[0]
  await request('admin', '/admin/applications/' + pending.id, {
    decision: 'rejected',
    feedback: '缺少培训编号',
  })
})
test('20 个并发请求只有一个占用，边界相接允许，排斥约束可独立防重', async () => {
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => book(i % 2 ? 'chen' : 'zhou', 1, 9, 11, false, 'any')),
  )
  assert.equal(results.filter((r) => r.status === 201).length, 1)
  assert.equal(results.filter((r) => r.status === 409).length, 19)
  await book('chen', 1, 8, 9)
  await book('zhou', 1, 11, 12)
  await assert.rejects(
    query(
      `INSERT INTO bookings(equipment_id,user_id,starts,ends,state,purpose)
    VALUES (1,1,$1::date+time '10:00',$1::date+time '12:00','confirmed','direct')`,
      [date],
    ),
    { code: '23P01' },
  )
})
test('候补按序，多段递补，拒绝越权、重复、二次取消', async () => {
  const a = await book('student', 2, 8, 12)
  await cancel('chen', a.id, 403)
  const b = await book('chen', 2, 8, 10, true)
  await book('chen', 2, 9, 11, true, 409)
  const c = await book('zhou', 2, 8, 11, true)
  const d = await book('zhou', 2, 11, 12, true)
  assert.equal(b.state, 'waiting')
  await cancel('student', a.id)
  await cancel('student', a.id, 409)
  assert.deepEqual(await Promise.all([b, c, d].map((x) => state(x.id))), [
    'confirmed',
    'waiting',
    'confirmed',
  ])
  await cancel('admin', b.id)
  assert.equal(await state(c.id), 'confirmed')
})
test('部分释放仍有冲突，退出候补后不递补；状态由视图推导', async () => {
  const a = await book('chen', 3, 9, 11)
  const b = await book('student', 3, 11, 13)
  const c = await book('zhou', 3, 10, 12, true)
  await cancel('chen', a.id)
  assert.equal(await state(c.id), 'waiting')
  await cancel('zhou', c.id)
  await cancel('student', b.id)
  assert.equal(await state(c.id), 'cancelled')
  assert.equal(await state(1), 'completed')
  await cancel('admin', 1, 409)
})
test('违规停权、递补复核和撤销', async () => {
  const a = await book('student', 6, 10, 12)
  const b = await book('chen', 6, 10, 12, true)
  const c = await book('zhou', 6, 10, 12, true)
  await request('admin', '/admin/violations', { booking: a.id, reason: '未到', days: 7 }, 409)
  await request('admin', '/admin/violations', { booking: 1, reason: '未到', days: 7 })
  await book('chen', 6, 13, 14, false, 409)
  await cancel('student', a.id)
  assert.equal(await state(b.id), 'invalid')
  assert.equal(await state(c.id), 'confirmed')
  await request('admin', '/admin/violations/1/revoke', {})
  await book('chen', 6, 13, 14)
})
test('维护触发器保护排期，新增设备可编辑，退出后会话失效', async () => {
  const e = (await request(null, '/board')).equipment[0]
  await request('admin', '/admin/equipment/1', { ...e, state: 'maintenance' }, 409)
  await request('admin', '/admin/equipment', { ...e, name: '新仪器' })
  await request('admin', '/admin/equipment/9', { ...e, state: 'offline' })
  await book('chen', 9, 12, 13, false, 409)
  const old = cookies.admin
  await request('admin', '/logout', {})
  cookies.admin = old
  await request('admin', '/records', null, 401)
})

test('取消事务整体回滚，并发取消时只有一次递补', async () => {
  const a = await book('student', 7, 20, 22)
  const b = await book('chen', 7, 20, 22, true)
  const c = await book('zhou', 7, 20, 22, true)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('CALL cancel_booking(1,$1)', [a.id])
    assert.equal(
      (await client.query('SELECT state FROM bookings WHERE id=$1', [b.id])).rows[0].state,
      'confirmed',
    )
    assert.equal(await state(b.id), 'waiting')
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
  assert.deepEqual(await Promise.all([state(a.id), state(b.id)]), ['confirmed', 'waiting'])
  const results = await Promise.all([
    cancel('student', a.id, 'any'),
    cancel('student', a.id, 'any'),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  assert.deepEqual(await Promise.all([state(a.id), state(b.id), state(c.id)]), [
    'cancelled',
    'confirmed',
    'waiting',
  ])
})
