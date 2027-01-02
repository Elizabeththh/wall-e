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
const book = (user, equipment, start, end, queue = false, status, quantity) =>
  request(
    user,
    '/bookings',
    { equipment, date, start, end, purpose: '样品 A', queue, ...(quantity ? { quantity } : {}) },
    status,
  )
const cancel = (user, id, status, expectedState = 'confirmed') =>
  request(user, '/bookings/' + id + '/cancel', { expectedState }, status)
const state = async (id) => (await query('SELECT status FROM schedule WHERE id=$1', [id]))[0].status

test('匿名不可查日程，禁止读取个人数据或越权操作', async () => {
  const board = await request(null, '/board')
  assert.equal(board.user, null)
  assert.deepEqual(board.slots, [])
  assert.deepEqual(board.equipment, [])
  const student = await request('student', '/board')
  assert.ok(student.slots.length && student.slots.every((s) => !s.user_id && !s.purpose))
  await request(null, '/records', null, 401)
  await request(null, '/login', { account: 'admin', password: 'bad' }, 401)
  await request('student', '/admin/equipment', {}, 403)
  assert.ok((await request('student', '/records')).bookings.every((b) => b.account === 'student'))
})
test('跨日查询拒绝越权和非法条件，排除本人候补且不泄露他人预约号', async () => {
  const plan = '/planner?equipment=2&duration=2&quantity=1'
  await request(null, plan, null, 401)
  await request('admin', plan, null, 403)
  await request('new', plan.replace('equipment=2', 'equipment=3'), null, 409)
  await request('student', plan.replace('quantity=1', 'quantity=2'), null, 409)
  for (const duration of [0, 15, 1.5])
    await request('student', plan.replace('duration=2', 'duration=' + duration), null, 400)
  await request('student', plan + '&user=3', null, 400)
  const rows = await request('zhou', plan)
  assert.equal(rows.length, 182)
  const board = await request('zhou', '/board')
  const own = board.waiting.find((b) => b.equipment_id === 2 && b.start === 12)
  assert.ok(own.booking_id)
  assert.ok(board.slots.every((s) => s.mine || !s.booking_id))
  const common = rows.find((r) => r.day === board.day && r.start_hour === 12)
  assert.deepEqual(common, { day: board.day, start_hour: 12, available: 0, status: 'mine' })
  assert.deepEqual((await request('student', '/board')).waiting, [])
  const other = (await request('chen', plan)).find(
    (r) => r.day === board.day && r.start_hour === 12,
  )
  assert.equal(other.status, 'insufficient')
  assert.ok(
    (await request('new', plan))
      .filter((s) => s.day === board.day)
      .every((s) => s.status === 'ineligible'),
  )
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
  const board = await request('new', '/board?date=' + date)
  assert.equal(board.user.level, 1)
  assert.equal(board.day_level, 0)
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
      `INSERT INTO maintenance_windows(equipment_id,unit,starts,ends,reason,created_by)
       VALUES (1,1,$1::date+time '10:00',$1::date+time '12:00','检修',5)`,
      [date],
    ),
    { code: '23P01', constraint: 'no_calendar_overlap' },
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
  assert.deepEqual(await cancel('student', a.id), { ok: true, promoted: 2 })
  await cancel('student', a.id, 409)
  assert.deepEqual(await Promise.all([b, c, d].map((x) => state(x.id))), [
    'confirmed',
    'waiting',
    'confirmed',
  ])
  assert.deepEqual(await cancel('admin', b.id), { ok: true, promoted: 1 })
  const path = '/bookings/' + b.id + '/history'
  await request('zhou', path, null, 404)
  const events = await request('chen', path)
  assert.deepEqual(await request('admin', path), events)
  assert.deepEqual(
    events.map((e) => [e.previous_state, e.state, e.baseline]),
    [
      [null, 'waiting', false],
      ['waiting', 'confirmed', false],
      ['confirmed', 'cancelled', false],
    ],
  )
  assert.equal(await state(c.id), 'confirmed')
})
test('部分释放仍有冲突，退出候补后不递补；状态由视图推导', async () => {
  const a = await book('chen', 3, 9, 11)
  const b = await book('student', 3, 11, 13)
  const c = await book('zhou', 3, 10, 12, true)
  assert.deepEqual(await cancel('chen', a.id), { ok: true, promoted: 0 })
  assert.equal(await state(c.id), 'waiting')
  assert.deepEqual(await cancel('zhou', c.id, 200, 'waiting'), { ok: true, promoted: 0 })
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
test('维护触发器保护排期，新增设备可编辑', async () => {
  const e = (await request('admin', '/board')).equipment[0]
  await request('admin', '/admin/equipment/1', { ...e, state: 'maintenance' }, 409)
  await request('admin', '/admin/equipment', { ...e, name: '新仪器' })
  await request('admin', '/admin/equipment/9', { ...e, state: 'offline' })
  await book('chen', 9, 12, 13, false, 409)
})
test('管理员开户并核发初始资质，院系过滤日程、直接预约和候补', async () => {
  const user = {
    account: 'phy001',
    name: '测试用户',
    password: 'Pass-789',
    department: '物理学院',
    level: 3,
  }
  await request('student', '/admin/users', user, 403)
  await request('student', '/admin/users', null, 403)
  await request('admin', '/admin/users', { ...user, admin: true }, 400)
  await request('admin', '/admin/users', user, 201)
  await request('admin', '/admin/users', { ...user, department: '重复开户院系' }, 409)
  assert.equal((await query("SELECT FROM departments WHERE name='重复开户院系'")).length, 0)
  await request(user.account, '/login', { account: user.account, password: user.password })
  const phy = await request(user.account, '/board')
  assert.equal(phy.user.department, '物理学院')
  assert.equal(phy.user.level, 3)
  assert.ok(phy.equipment.some((e) => e.id === 8))
  assert.ok(!phy.equipment.some((e) => e.id === 3) && !phy.slots.some((s) => s.equipment_id === 3))
  await book(user.account, 3, 8, 9, false, 403)
  await book(user.account, 3, 8, 9, true, 403)
  await book(user.account, 8, 8, 9)
  const users = await request('admin', '/admin/users')
  assert.ok(users.some((u) => u.account === user.account) && users.every((u) => !u.password_hash))
  await request(
    'admin',
    '/admin/users',
    { ...user, account: 'test000', level: 0, department: '新院系' },
    201,
  )
  await request('test000', '/login', { account: 'test000', password: user.password })
  const fresh = await request('test000', '/board')
  assert.equal(fresh.user.level, 0)
  assert.deepEqual(fresh.equipment, [])
})
test('多台并发分配、扩容递补、撤权和授权原子生效', async () => {
  const e = (await request('admin', '/board')).equipment.find((e) => e.id === 4)
  const update = (changes) => request('admin', '/admin/equipment/4', { ...e, ...changes })
  await update({ quantity: 2 })
  const results = await Promise.all(
    ['student', 'chen', 'zhou'].map((u) => book(u, 4, 16, 19, true)),
  )
  assert.deepEqual(results.map((r) => r.unit).sort(), [1, 2, null])
  const wait = results.find((b) => b.state === 'waiting')
  await update({ quantity: 3 })
  assert.equal(await state(wait.id), 'confirmed')
  const queued = await book('phy001', 4, 17, 18, true)
  assert.equal(queued.state, 'waiting')
  await request('admin', '/admin/equipment/4', { ...e, departments: [999999] }, 400)
  assert.ok((await request('phy001', '/board')).equipment.some((e) => e.id === 4))
  await update({ departments: [1, 3] })
  assert.equal(await state(queued.id), 'invalid')
  const latest = await request('phy001', '/board')
  assert.ok(
    !latest.equipment.some((e) => e.id === 4) && !latest.slots.some((s) => s.equipment_id === 4),
  )
  await book('phy001', 4, 19, 20, false, 403)
  await update({ departments: [1, 2, 3] })
  await book('phy001', 4, 19, 20)
})
test('候补进度只计更早的重叠申请，退出后更新，保持个人记录隔离', async () => {
  const a = await book('student', 2, 13, 17)
  const b = await book('chen', 2, 13, 15, true)
  const c = await book('zhou', 2, 14, 16, true)
  const d = await book('chen', 2, 16, 17, true)
  const rows = async (who) => (await request(who, '/records')).bookings
  const mine = await rows('zhou')
  assert.ok(!mine.some((r) => r.id === b.id))
  assert.deepEqual(mine.find((r) => r.id === c.id).waitlist, {
    earlier: 1,
    available: 0,
    eligible: true,
    remaining: null,
  })
  const admin = await rows('admin')
  assert.equal(admin.find((r) => r.id === a.id).waitlist, null)
  assert.equal(admin.find((r) => r.id === d.id).waitlist.earlier, 0)
  await cancel('chen', b.id, 200, 'waiting')
  assert.equal((await rows('zhou')).find((r) => r.id === c.id).waitlist.earlier, 0)
  await cancel('student', a.id)
  assert.equal(await state(c.id), 'confirmed')
  assert.equal(await state(d.id), 'confirmed')
})

test('退出候补在递补事务后取得锁，拒绝误取消并保留机号、机时和历史', async () => {
  const a = await book('student', 3, 15, 17)
  const b = await book('chen', 3, 15, 17, true)
  const path = '/bookings/' + b.id
  await request('chen', path + '/cancel', {}, 400)
  await cancel('chen', b.id, 400, 'invalid')
  await cancel('zhou', b.id, 403, 'confirmed')
  const client = await pool.connect()
  let pending
  try {
    await client.query('BEGIN')
    await client.query("CALL cancel_booking(1,$1,'confirmed')", [a.id])
    pending = cancel('chen', b.id, 'any', 'waiting')
    // Wait for the second connection to block on this transaction, not a fixed delay.
    const deadline = Date.now() + 5000
    for (;;) {
      const { rowCount } = await client.query(
        'SELECT FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))',
      )
      if (rowCount) break
      assert.ok(Date.now() < deadline, '退出请求未等待递补事务')
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
  const result = await pending
  assert.equal(result.status, 409)
  assert.match(result.error, /候补已转正/)
  const r = (await request('chen', '/records')).bookings.find((r) => r.id === b.id)
  assert.equal(r.status, 'confirmed')
  assert.equal(r.waitlist, null)
  assert.deepEqual(r.units, [1])
  const history = await request('chen', path + '/history')
  assert.deepEqual(
    history.map((e) => e.state),
    ['waiting', 'confirmed'],
  )
  for (const view of ['accounting_errors', 'allocation_errors', 'calendar_errors'])
    assert.deepEqual(await query('SELECT * FROM ' + view), [])
  await cancel('chen', b.id)
})

test('注销后原会话失效', async () => {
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
  assert.equal(results.find((r) => r.status === 200).promoted, 1)
  assert.deepEqual(await Promise.all([state(a.id), state(b.id), state(c.id)]), [
    'cancelled',
    'confirmed',
    'waiting',
  ])
})

test('API 支持多台原子预约、返回机号数组、候补递补与缩容失效原因', async () => {
  const b1 = await book('student', 4, 10, 12, false, 201, 2)
  assert.equal(b1.state, 'confirmed')
  assert.equal(b1.quantity, 2)
  assert.deepEqual(b1.units, [1, 2])
  const board = await request('student', '/board?date=' + date)
  const mySlots = board.slots.filter((s) => s.equipment_id === 4 && s.start === 10 && s.mine)
  assert.deepEqual(mySlots.map((s) => s.unit).sort(), [1, 2])
  await book('chen', 4, 10, 12, false, 409, 2)
  const w2 = await book('chen', 4, 10, 12, true, 201, 2)
  assert.equal(w2.state, 'waiting')
  assert.equal(w2.quantity, 2)
  assert.deepEqual(w2.units, [])
  await cancel('student', b1.id)
  const chenRecords = (await request('chen', '/records')).bookings
  const promoted = chenRecords.find((r) => r.id === w2.id)
  assert.equal(promoted.status, 'confirmed')
  assert.equal(promoted.quantity, 2)
  assert.equal(promoted.units.length, 2)
  await book('zhou', 4, 12, 13, true, 409, 5)
  // 在新建的 3 台设备上验证缩容触发候补失效并附带友好原因
  await request('admin', '/login', { account: 'admin', password: 'Wall-e2026' })
  const dev4 = (await request('admin', '/board')).equipment.find((e) => e.id === 4)
  const fresh = await request('admin', '/admin/equipment', {
    ...dev4,
    name: '多台测试仪',
    quantity: 3,
    departments: [1, 2, 3],
  })
  await book('student', fresh.id, 13, 14, false, 201, 1)
  const w3 = await book('zhou', fresh.id, 13, 14, true, 201, 3)
  assert.equal(w3.state, 'waiting')
  await request('admin', '/admin/equipment/' + fresh.id, {
    ...dev4,
    name: '多台测试仪',
    quantity: 2,
    departments: [1, 2, 3],
  })
  const zhouRec = (await request('zhou', '/records')).bookings.find((r) => r.id === w3.id)
  assert.equal(zhouRec.status, 'invalid')
  assert.match(zhouRec.invalid_reason, /台数/)
})

test('专项证与通用证分别审核，维护计划按权限展示并统计', async () => {
  const template = (await request('admin', '/board')).equipment[0]
  const { id } = await request('admin', '/admin/equipment', {
    ...template,
    name: '专项电镜',
    level: 1,
    quantity: 1,
    specialized: true,
    departments: [1],
  })
  const apply = { equipment: id, level: 1, proof: '专项培训' }
  await request('chen', '/applications', apply, 403)
  await book('student', id, 9, 11, false, 409)
  await request('student', '/applications', apply, 201)
  await request('student', '/applications', apply, 409)
  const pending = (await request('student', '/records')).applications[0]
  assert.equal(pending.scope_name, '专项电镜')
  await request('admin', '/admin/applications/' + pending.id, {
    decision: 'approved',
    feedback: '已核验',
  })
  const plan = { equipment: id, date, start: 9, end: 11, unit: 1, reason: '光路校准' }
  await request('student', '/admin/windows', plan, 403)
  await request('student', '/admin/operations', null, 403)
  const window = await request('admin', '/admin/windows', plan, 201)
  const board = await request('student', '/board?date=' + date)
  const slot = board.slots.find((s) => s.equipment_id === id)
  assert.ok(slot.maintenance && !slot.reason)
  assert.equal(board.equipment.find((e) => e.id === id).day_level, 1)
  const b = await book('student', id, 9, 11, true)
  assert.equal(b.state, 'waiting')
  await request('admin', '/admin/windows/' + window.id + '/cancel', {})
  assert.equal(await state(b.id), 'confirmed')
  const { daily } = await request('admin', '/admin/operations')
  assert.equal(daily.find((d) => d.equipment_id === id && d.day === date).rate, 14.3)
})

test('签到边界、本人权限、并发防重、院系统计与旧单豁免', async () => {
  const result = await query(`SELECT attendance_status(timestamp '2026-01-01 08:00',NULL,t) AS state
    FROM unnest(ARRAY[timestamp '2026-01-01 07:59:59',timestamp '2026-01-01 08:00',
    timestamp '2026-01-01 08:14:59',timestamp '2026-01-01 08:15']) t`)
  assert.deepEqual(
    result.map((r) => r.state),
    ['upcoming', 'open', 'open', 'missed'],
  )
  await request('student', '/admin/departments', null, 403)
  assert.equal(
    (
      await query(
        "SELECT count(*)::int n FROM attendance a JOIN booking_events e ON e.booking_id=a.booking_id WHERE e.baseline AND e.state='confirmed'",
      )
    )[0].n,
    0,
  )
  const b = await book('student', 2, 19, 20)
  const path = '/bookings/' + b.id + '/check-in'
  await request('chen', path, {}, 403)
  await request('student', path, {}, 409)
  // Advance only the attendance clock in this disposable schema.
  await query(`CREATE OR REPLACE FUNCTION attendance_clock() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$
    SELECT (current_date+10+time '19:05') AT TIME ZONE 'Asia/Shanghai'
  $$`)
  const responses = await Promise.all([
    request('student', path, {}, 'any'),
    request('student', path, {}, 'any'),
  ])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  const row = (await request('student', '/records')).bookings.find((r) => r.id === b.id)
  assert.equal(row.attendance, 'present')
  assert.ok(row.checked_at)
  await assert.rejects(
    query('UPDATE attendance SET checked_at=NULL WHERE booking_id=$1', [b.id]),
    /不可修改/,
  )
  const departments = await request('admin', '/admin/departments')
  assert.ok(departments.some((d) => d.name === '化学学院' && d.hours > 0))
  assert.ok(departments.some((d) => d.hours === 0 && d.attendance_rate === null))
})

test('审计绑定会话与事务，记录管理员取消和自动递补，回滚不留记录', async () => {
  await request('student', '/admin/audit', null, 403)
  const a = await book('student', 3, 20, 21)
  const w = await book('chen', 3, 20, 21, true)
  await cancel('admin', a.id)
  const rows = await request('admin', '/admin/audit')
  const [promote, cancellation] = rows
  assert.equal(promote.transaction_id, cancellation.transaction_id)
  assert.equal(promote.account, 'admin')
  assert.equal(promote.object_id, w.id)
  assert.equal(promote.before_data.state, 'waiting')
  assert.equal(promote.after_data.state, 'confirmed')
  assert.equal(cancellation.object_id, a.id)
  assert.equal(cancellation.after_data.state, 'cancelled')
  assert.ok(!JSON.stringify(rows).match(/password_hash|proof|purpose|digest/))
  const older = await request('admin', '/admin/audit?before=' + cancellation.id)
  assert.equal(older[0].account, 'chen')
  await assert.rejects(query('UPDATE bookings SET quantity=99 WHERE id=$1', [w.id]), {
    code: '23514',
  })
  assert.equal((await request('admin', '/admin/audit'))[0].id, promote.id)
  await query('UPDATE equipment SET specs=specs WHERE id=1')
  assert.equal((await request('admin', '/admin/audit'))[0].actor_id, null)
})

test('管理员按组按日设置院系配额，竞争只扣一次，取消与调额释放候补', async () => {
  const template = (await request('admin', '/board')).equipment[0]
  const { id } = await request('admin', '/admin/equipment', {
    ...template,
    quantity: 2,
    name: '配额实验',
    level: 1,
    departments: [1, 3],
  })
  const q = { equipment: id, department: 3, date, hours: 2 }
  const set = (hours, status = 200) => request('admin', '/admin/quota', { ...q, hours }, status)
  await request('student', '/admin/quota', q, 403)
  await set(2)
  const r = await Promise.all(['chen', 'zhou'].map((u) => book(u, id, 8, 10, false, 'any')))
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409])
  await set(1, 409)
  await cancel('admin', r.find((x) => x.status === 201).id)
  await book('zhou', id, 8, 10, false, 409, 2)
  const other = await book('student', id, 8, 10, false, 201, 2)
  const w = await book('zhou', id, 8, 10, true, 201, 2)
  await cancel('student', other.id)
  assert.equal(await state(w.id), 'waiting')
  const queued = (await request('zhou', '/records')).bookings.find((r) => r.id === w.id)
  assert.equal(queued.waitlist.available, 2)
  assert.equal(queued.waitlist.remaining, 2)
  await set(4)
  assert.equal(await state(w.id), 'confirmed')
  const remaining = async () =>
    (await request('zhou', '/board?date=' + date)).equipment.find((e) => e.id === id).remaining
  assert.equal(await remaining(), 0)
  await cancel('zhou', w.id)
  assert.equal(await remaining(), 4)
  await set(null)
  assert.equal(await remaining(), null)
  assert.deepEqual(await query('SELECT * FROM quota_errors'), [])
})

test('头像按会话隔离，覆盖写入、审计脱敏与删除', async () => {
  const { default: sharp } = await import('sharp')
  const image = (
    await sharp({ create: { width: 256, height: 256, channels: 3, background: '#ffc134' } })
      .jpeg()
      .toBuffer()
  ).toString('base64')
  const read = (account, revision) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/avatar/' + revision, {
      headers: { cookie: cookies[account] || '' },
    })
  await request(null, '/avatar', { image }, 401)
  await request('student', '/avatar', { image, user_id: 2 }, 400)
  await request('student', '/avatar', { image: '/9j/AA==' }, 400)
  await request('student', '/avatar', { image: 'A'.repeat(200000) }, 413)
  const first = await request('student', '/avatar', { image })
  const { avatar } = await request('student', '/avatar', { image })
  assert.notEqual(first.avatar, avatar)
  assert.equal((await read('student', first.avatar)).status, 404)
  assert.equal((await read('admin', avatar)).status, 404)
  const response = await read('student', avatar)
  assert.equal(response.headers.get('content-type'), 'image/jpeg')
  assert.equal((await sharp(await response.arrayBuffer()).metadata()).width, 256)
  assert.equal((await request('student', '/board')).user.avatar, avatar)
  assert.equal(await initialize(pool), false)
  await request('student', '/avatar', { image: null })
  assert.equal((await read('student', avatar)).status, 404)
  const audit = await query(
    "SELECT operation,actor_id,after_data FROM audit_log WHERE entity='user_avatars' ORDER BY id",
  )
  assert.deepEqual(
    audit.map((r) => r.operation),
    ['INSERT', 'UPDATE', 'DELETE'],
  )
  assert.ok(audit.every((r) => r.actor_id === 1))
  assert.deepEqual(Object.keys(audit[0].after_data), ['bytes'])
  await assert.rejects(query("INSERT INTO user_avatars(user_id,image) VALUES(1,'invalid')"), {
    code: '23514',
  })
})

test('仪器收藏幂等、按账号隔离，不能越过院系准入', async () => {
  const payload = { equipment: 3, favorite: true }
  await request(null, '/favorites', payload, 401)
  await request('new', '/favorites', payload, 403)
  await request('student', '/favorites', { ...payload, user_id: 2 }, 400)
  await Promise.all([
    request('student', '/favorites', payload),
    request('student', '/favorites', payload),
  ])
  const favorites = async (user) =>
    (await request(user, '/board')).equipment.filter((e) => e.favorite).map((e) => e.id)
  assert.deepEqual(await favorites('student'), [3])
  assert.deepEqual(await favorites('admin'), [])
  await request('student', '/favorites', { ...payload, favorite: false })
  assert.deepEqual(await favorites('student'), [])
})

test('管理预约游标逐页无重漏，跨页筛选保留全局统计并隔离非管理员', async () => {
  const first = await request('admin', '/records?view=admin')
  const all = (await request('admin', '/records')).bookings
  assert.equal(first.bookings.length, 25)
  assert.equal(first.totals.completed, all.filter((b) => b.status === 'completed').length)
  const rows = [...first.bookings]
  let cursor = first.next
  while (cursor) {
    const page = await request('admin', '/records?view=page&before=' + cursor)
    assert.ok(page.bookings.every((b) => b.id < cursor))
    rows.push(...page.bookings)
    cursor = page.next
  }
  assert.deepEqual(
    rows.map((b) => b.id),
    all.map((b) => b.id),
  )
  const last = all.at(-1)
  const filtered = await request(
    'admin',
    '/records?view=page&status=' + last.status + '&search=' + encodeURIComponent(last.account),
  )
  assert.deepEqual(
    filtered.bookings.map((b) => b.id),
    all
      .filter((b) => b.status === last.status && b.account === last.account)
      .slice(0, 25)
      .map((b) => b.id),
  )
  assert.equal((await request('admin', '/records?view=page&search=%25')).bookings.length, 0)
  await request('new', '/records?view=page', null, 403)
  await request('admin', '/records?view=page&before=-1', null, 400)
  assert.deepEqual(Object.keys(await request('admin', '/records?view=applications')), [
    'applications',
  ])
})
