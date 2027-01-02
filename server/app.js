import { slotsQuery } from './slots.js'
import express from 'express'
import sharp from 'sharp'
import { z } from 'zod'
import { randomBytes, createHash } from 'node:crypto'
import { transaction } from './db.js'

const id = z.coerce.number().int().positive().max(2147483647)
const level = z.number().int().min(1).max(3)
const field = (max) => z.string().trim().min(1).max(max)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
const device = z.object({
  name: field(60),
  model: field(60),
  room: field(50),
  category: field(30),
  specs: field(500),
  level,
  specialized: z.boolean().optional(),
  quantity: z.number().int().min(1).max(99),
  departments: z
    .array(z.number().int().positive().max(2147483647))
    .refine((ids) => new Set(ids).size === ids.length),
  state: z.enum(['online', 'maintenance', 'offline']),
})
const booking = z.object({
  equipment: id,
  date: z.iso.date(),
  start: z.number().int().min(8).max(21),
  end: z.number().int().min(9).max(22),
  purpose: field(200),
  queue: z.boolean(),
  quantity: z.number().int().min(1).max(99).default(1),
})
const cookie = { httpOnly: true, sameSite: 'strict', secure: process.env.SECURE_COOKIE === '1' }

export function createApp(pool) {
  const app = express()
  const api = express.Router()
  app.use('/api', api)
  api.post('/avatar', express.json({ limit: '192kb' }))
  api.use(express.json({ limit: '16kb' }))
  api.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && !req.is('application/json')) fail(415, '仅接受 JSON')
    const token = req.headers.cookie?.match(/(?:^|; *)walle=([a-f0-9]{64})(?:;|$)/)?.[1]
    if (token) {
      req.digest = hash(token)
      const { rows } = await pool.query(
        `SELECT u.id,account,u.name,admin,u.department_id,d.name AS department,
       certificate_level(u.id,NULL,current_date) AS level,
       (SELECT max(blocked_until) FROM violations v JOIN bookings b ON b.id=v.booking_id
       WHERE b.user_id=u.id AND revoked_at IS NULL AND blocked_until>now()) AS blocked
       FROM sessions s JOIN users u ON u.id=s.user_id JOIN departments d ON d.id=u.department_id WHERE digest=$1 AND expires_at>now()`,
        [req.digest],
      )
      req.user = rows[0]
    }
    next()
  })
  api.post('/login', async (req, res) => {
    const { account, password } = z
      .object({ account: field(32), password: z.string().min(1).max(64) })
      .parse(req.body)
    const { rows } = await pool.query(
      'SELECT id FROM users WHERE account=$1 AND password_hash=crypt($2,password_hash)',
      [account, password],
    )
    if (!rows.length) fail(401, '账号或密码错误')
    const token = randomBytes(32).toString('hex')
    await pool.query('DELETE FROM sessions WHERE expires_at<=now() OR digest=$1', [req.digest])
    await pool.query("INSERT INTO sessions VALUES($1,$2,now()+interval '12 hours')", [
      hash(token),
      rows[0].id,
    ])
    res.cookie('walle', token, { ...cookie, maxAge: 43200000 }).json({ ok: true })
  })
  api.post('/logout', async (req, res) => {
    await pool.query('DELETE FROM sessions WHERE digest=$1', [req.digest])
    res.clearCookie('walle', cookie).json({ ok: true })
  })
  api.get('/board', async (req, res) => {
    const day = z.iso.date().optional().parse(req.query.date)
    const {
      rows: [clock],
    } = await pool.query(
      `SELECT current_date::text today,extract(hour from localtimestamp)::int AS hour,
     coalesce($1::date,current_date+1)::text AS day,
     coalesce($1::date,current_date+1) BETWEEN current_date AND current_date+13 AS valid`,
      [day],
    )
    if (!clock.valid) fail(400, '日期超出可预约范围')
    const user = req.user
    if (!user) return res.json({ ...clock, user: null, equipment: [], slots: [] })
    const {
      rows: [{ day_level, avatar }],
    } = await pool.query(
      `SELECT certificate_level($1,NULL,$2::date) AS day_level,
       (SELECT revision FROM user_avatars WHERE user_id=$1) AS avatar`,
      [user.id, clock.day],
    )
    user.avatar = avatar
    const { rows: equipment } = await pool.query(
      `SELECT e.*,remaining_hours(e.id,$4,$3::date) AS remaining, certificate_level($1,CASE WHEN e.specialized THEN e.id END,$3::date) AS day_level,
      EXISTS(SELECT FROM equipment_favorites f WHERE f.user_id=$1 AND f.equipment_id=e.id) AS favorite,
      CASE WHEN $2 THEN ARRAY(SELECT department_id FROM equipment_access WHERE equipment_id=e.id ORDER BY department_id) END AS departments
      FROM equipment e WHERE $2 OR can_access($1,e.id) ORDER BY e.id`,
      [user.id, user.admin, clock.day, user.department_id],
    )
    const { rows: slots } = await pool.query(slotsQuery, [
      clock.day,
      user.id,
      equipment.map((e) => e.id),
    ])
    const windows = await pool.query(
      `SELECT equipment_id,unit,extract(hour from starts)::int AS start,
        extract(hour from ends)::int AS end,true AS maintenance
       FROM maintenance_windows WHERE starts>=$1::date AND starts<$1::date+1
       AND equipment_id=ANY($2::int[])`,
      [clock.day, equipment.map((e) => e.id)],
    )
    for (const slot of slots) if (!slot.mine) delete slot.booking_id
    slots.push(...windows.rows)
    const { rows: waiting } = await pool.query(
      `SELECT id AS booking_id,equipment_id,extract(hour FROM starts)::int AS start,
        extract(hour FROM ends)::int AS end FROM bookings
        WHERE user_id=$1 AND state='waiting' AND starts>localtimestamp
          AND starts>=$2::date AND starts<$2::date+1 AND equipment_id=ANY($3::int[])`,
      [user.id, clock.day, equipment.map((e) => e.id)],
    )
    const departments = user.admin
      ? (await pool.query('SELECT id,name FROM departments ORDER BY id')).rows
      : undefined
    res.json({ ...clock, user, day_level, equipment, slots, waiting, departments })
  })
  api.use((req, res, next) => {
    if (!req.user) fail(401, '请先登录')
    req.transact = (run) =>
      transaction(pool, async (client) => {
        await client.query("SELECT set_config('walle.actor',$1,true)", [String(req.user.id)])
        return run(client)
      })
    req.write = (sql, args) => req.transact((client) => client.query(sql, args))
    next()
  })
  api.get('/avatar/:revision', async (req, res) => {
    const { rows } = await pool.query(
      'SELECT image FROM user_avatars WHERE user_id=$1 AND revision=$2',
      [req.user.id, z.uuid().parse(req.params.revision)],
    )
    if (!rows.length) fail(404, '头像不存在')
    res.type('image/jpeg').set('X-Content-Type-Options', 'nosniff').send(rows[0].image)
  })
  api.post('/avatar', async (req, res) => {
    const { image } = z.strictObject({ image: z.base64().min(4).nullable() }).parse(req.body)
    if (image === null) {
      await req.write('DELETE FROM user_avatars WHERE user_id=$1', [req.user.id])
      return res.json({ avatar: null })
    }
    const input = Buffer.from(image, 'base64')
    if (!input.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
      fail(400, '请重新选择有效的头像')
    const jpeg = await sharp(input, { limitInputPixels: 512 * 512, failOn: 'warning' })
      .rotate()
      .resize(256, 256)
      .jpeg({ quality: 88 })
      .toBuffer()
      .catch(() => fail(400, '头像无法读取，请重新选择'))
    const { rows } = await req.write(
      `INSERT INTO user_avatars(user_id,image) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET image=EXCLUDED.image,revision=DEFAULT,updated_at=DEFAULT
      RETURNING revision`,
      [req.user.id, jpeg],
    )
    res.json({ avatar: rows[0].revision })
  })
  api.post('/favorites', async (req, res) => {
    const { equipment, favorite } = z
      .strictObject({ equipment: id, favorite: z.boolean() })
      .parse(req.body)
    if (favorite) {
      const result = await req.write(
        `WITH allowed AS (
        SELECT id FROM equipment WHERE id=$2 AND ($3 OR can_access($1,id))
      ), added AS (
        INSERT INTO equipment_favorites(user_id,equipment_id)
        SELECT $1,id FROM allowed ON CONFLICT DO NOTHING
      ) SELECT id FROM allowed`,
        [req.user.id, equipment, req.user.admin],
      )
      if (!result.rowCount) fail(403, '当前账号无权收藏该仪器')
    } else {
      await req.write('DELETE FROM equipment_favorites WHERE user_id=$1 AND equipment_id=$2', [
        req.user.id,
        equipment,
      ])
    }
    res.json({ favorite })
  })
  api.get('/planner', async (req, res) => {
    if (req.user.admin) fail(403, '请使用个人账号查询可约时段')
    const q = z
      .strictObject({
        equipment: id,
        duration: z.coerce.number().int().min(1).max(14),
        quantity: z.coerce.number().int().min(1).max(99),
      })
      .parse(req.query)
    const { rows } = await pool.query(
      'SELECT day::text, start_hour, available, status FROM plan_slots($1,$2,$3,$4) ORDER BY day, start_hour',
      [req.user.id, q.equipment, q.duration, q.quantity],
    )
    if (!rows.length) fail(409, '无法查询，请检查仪器开放状态、权限或台数')
    res.json(rows)
  })
  api.get('/suggestions', async (req, res) => {
    const q = z
      .object({
        equipment: id,
        date: z.iso.date(),
        start: z.coerce.number().int().min(8).max(21),
        duration: z.coerce.number().int().min(1).max(14),
        quantity: z.coerce.number().int().min(1).max(99),
      })
      .parse(req.query)
    res.json(
      (
        await pool.query('SELECT * FROM suggest_slots($1,$2,$3,$4,$5,$6)', [
          req.user.id,
          q.equipment,
          q.date,
          q.start,
          q.duration,
          q.quantity,
        ])
      ).rows,
    )
  })
  api.get('/records', async (req, res) => {
    const uid = req.user.admin ? null : req.user.id
    const { view, before, status, search } = z
      .object({
        view: z.enum(['all', 'applications', 'admin', 'page']).default('all'),
        before: id.optional(),
        status: z
          .enum([
            '',
            'confirmed',
            'waiting',
            'running',
            'open',
            'present',
            'missed',
            'completed',
            'cancelled',
            'expired',
            'invalid',
          ])
          .default(''),
        search: z.string().trim().max(200).default(''),
      })
      .parse(req.query)
    const paged = view === 'admin' || view === 'page'
    if (paged && !req.user.admin) fail(403, '需要管理员权限')
    let applications
    if (!paged) {
      applications = (
        await pool.query(
          `SELECT a.*,e.name AS scope_name,a.valid_until::text AS expiry,u.name,u.account,r.name AS reviewer_name
     FROM applications a LEFT JOIN equipment e ON e.id=a.equipment_id JOIN users u ON u.id=a.user_id LEFT JOIN users r ON r.id=a.reviewer
     WHERE ($1::int IS NULL OR a.user_id=$1) ORDER BY a.id DESC`,
          [uid],
        )
      ).rows
      if (view === 'applications') return res.json({ applications })
    }
    const pageSize = 25
    const { rows: bookings } = await pool.query(
      `SELECT b.id,b.unit,b.units,b.quantity,b.invalid_reason,b.equipment_id,e.name,e.model,e.level,e.room,
     b.starts::date::text AS day,extract(hour from b.starts)::int AS start,extract(hour from b.ends)::int AS end,
     to_jsonb(w) - 'booking_id' AS waitlist,
     a.attendance,a.checked_at,b.purpose,b.status,u.name AS owner,u.account FROM schedule b JOIN users u ON u.id=b.user_id
     LEFT JOIN waitlist_progress w ON w.booking_id=b.id
     LEFT JOIN attendance_records a ON a.booking_id=b.id
     JOIN equipment e ON e.id=b.equipment_id WHERE ($1::int IS NULL OR b.user_id=$1)
       AND ($2::int IS NULL OR b.id < $2)
       AND ($3::text='' OR b.status=$3 OR a.attendance=$3)
       AND ($4::text='' OR strpos(lower(concat_ws(' ',e.name,u.name,u.account,b.starts::date,e.model,e.room,b.id)),lower($4))>0)
     ORDER BY b.id DESC LIMIT $5`,
      [uid, before, status, search, paged ? pageSize + 1 : null],
    )
    const next = paged && bookings.length > pageSize ? bookings[pageSize - 1].id : null
    if (next) bookings.pop()
    if (view === 'page') return res.json({ bookings, next })
    const { rows: violations } = await pool.query(
      `SELECT v.*,e.name AS device,u.name,u.account,r.name AS issuer
     FROM violations v JOIN bookings b ON b.id=v.booking_id JOIN users u ON u.id=b.user_id
     JOIN equipment e ON e.id=b.equipment_id JOIN users r ON r.id=v.issued_by
     WHERE ($1::int IS NULL OR b.user_id=$1) ORDER BY v.id DESC`,
      [uid],
    )
    if (!paged) return res.json({ bookings, applications, violations })
    const {
      rows: [totals],
    } = await pool.query(`SELECT
        count(*) FILTER (WHERE status IN ('confirmed','running'))::int AS upcoming,
        count(*) FILTER (WHERE status='waiting')::int AS waiting,
        count(*) FILTER (WHERE status='completed')::int AS completed
      FROM schedule`)
    res.json({ bookings, next, totals, violations })
  })
  api.get('/bookings/:id/history', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT t.recorded_at,t.baseline,t.previous_state,t.state
       FROM booking_timeline t JOIN bookings b ON b.id=t.booking_id
       WHERE t.booking_id=$1 AND (b.user_id=$2 OR $3) ORDER BY t.id`,
      [id.parse(req.params.id), req.user.id, req.user.admin],
    )
    if (!rows.length) fail(404, '未找到预约')
    res.json(rows)
  })
  api.post('/bookings', async (req, res) => {
    const b = booking.parse(req.body)
    const {
      rows: [created],
    } = await req.write(
      `SELECT id,state,unit,quantity FROM reserve($1,$2,$3::date+make_time($4,0,0),
       $3::date+make_time($5,0,0),$6,$7,$8)`,
      [req.user.id, b.equipment, b.date, b.start, b.end, b.purpose, b.queue, b.quantity],
    )
    const units =
      created.state === 'confirmed'
        ? (
            await pool.query('SELECT unit FROM booking_units WHERE booking_id=$1 ORDER BY unit', [
              created.id,
            ])
          ).rows.map((r) => r.unit)
        : []
    res.status(201).json({ ...created, units })
  })
  api.post('/bookings/:id/check-in', async (req, res) => {
    await req.write('CALL check_in($1,$2)', [req.user.id, id.parse(req.params.id)])
    res.json({ ok: true })
  })
  api.post('/bookings/:id/cancel', async (req, res) => {
    const { expectedState } = z
      .strictObject({ expectedState: z.enum(['waiting', 'confirmed']) })
      .parse(req.body)
    const bid = id.parse(req.params.id)
    const promoted = await req.transact(async (client) => {
      await client.query('CALL cancel_booking($1,$2,$3)', [req.user.id, bid, expectedState])
      if (expectedState === 'waiting') return 0
      const { rows } = await client.query('SELECT promoted FROM current_promotions')
      return rows[0].promoted
    })
    res.json({ ok: true, promoted })
  })
  api.post('/applications', async (req, res) => {
    const a = z.object({ level, proof: field(300), equipment: id.nullish() }).parse(req.body)
    const result = await req.write(
      `INSERT INTO applications(user_id,level,proof,equipment_id)
       SELECT $1,$2,$3,$4::int WHERE $4::int IS NULL OR EXISTS (
         SELECT FROM equipment WHERE id=$4 AND specialized AND can_access($1,id))`,
      [req.user.id, a.level, a.proof, a.equipment],
    )
    if (!result.rowCount) fail(403, '该仪器未开放专项申请')
    res.status(201).json({ ok: true })
  })
  api.use('/admin', (req, res, next) => (req.user.admin ? next() : fail(403, '需要管理员权限')))
  api.get('/admin/audit', async (req, res) => {
    const cursor = z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .optional()
      .parse(req.query.before)
    const { rows } = await pool.query(
      `SELECT a.*,u.account FROM audit_history a LEFT JOIN users u ON u.id=a.actor_id
       WHERE $1::bigint IS NULL OR a.id<$1 ORDER BY a.id DESC LIMIT 50`,
      [cursor],
    )
    res.json(rows)
  })
  api.get('/admin/monthly', async (req, res) => {
    const { rows } =
      await pool.query(`SELECT to_char(m.month,'YYYY-MM') AS period,d.name AS department,
      e.name AS device,m.equipment_id,m.hours,m.bookings,m.percent,m.position,m.refreshed_at,m.through_day::text
      FROM monthly_ranking m JOIN departments d ON d.id=m.department_id JOIN equipment e ON e.id=m.equipment_id
      WHERE m.month>=date_trunc('month',current_date)-interval '11 months'
      ORDER BY m.month DESC,m.department_id,m.position,m.equipment_id`)
    res.json(rows)
  })
  api.post('/admin/monthly/refresh', async (req, res) => {
    await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_usage')
    res.json({ ok: true })
  })
  api.get('/admin/departments', async (req, res) => {
    res.json((await pool.query('SELECT * FROM department_usage ORDER BY hours DESC,id')).rows)
  })
  api.post('/admin/quota', async (req, res) => {
    const q = z
      .object({
        equipment: id,
        department: id,
        date: z.iso.date(),
        hours: z.number().int().min(0).max(1386).nullable(),
      })
      .parse(req.body)
    await req.write('CALL set_quota($1,$2,$3,$4)', [q.equipment, q.department, q.date, q.hours])
    res.json({ ok: true })
  })
  api.get('/admin/operations', async (req, res) => {
    const { rows: daily } = await pool.query(
      `SELECT equipment_id,day::text,booked,capacity,service,
        round(100.0*booked/nullif(capacity,0),1)::float AS rate
       FROM daily_capacity ORDER BY equipment_id,day`,
    )
    const { rows: windows } = await pool.query(
      `SELECT id,equipment_id,unit,starts::date::text AS day,reason,
        extract(hour FROM starts)::int AS start,extract(hour FROM ends)::int AS end,
        starts>localtimestamp AS cancellable
       FROM maintenance_windows WHERE ends>localtimestamp ORDER BY starts,unit`,
    )
    const { rows: quotas } =
      await pool.query(`SELECT q.equipment_id,q.department_id,d.name,q.day::text,q.used,q.hour_limit
      FROM quota_days q JOIN departments d ON d.id=q.department_id
      WHERE q.day BETWEEN current_date AND current_date+13 AND (q.hour_limit IS NOT NULL OR q.used>0)
      ORDER BY q.day,d.name`)
    res.json({ daily, windows, quotas })
  })
  api.post('/admin/windows', async (req, res) => {
    const w = booking
      .pick({ equipment: true, date: true, start: true, end: true })
      .extend({ unit: id, reason: field(200) })
      .parse(req.body)
    if (w.start >= w.end) fail(400, '维护结束时间须晚于开始时间')
    const { rows } = await req.write(
      `INSERT INTO maintenance_windows(equipment_id,unit,starts,ends,reason,created_by)
       VALUES ($1,$2,$3::date+make_time($4,0,0),$3::date+make_time($5,0,0),$6,$7) RETURNING id`,
      [w.equipment, w.unit, w.date, w.start, w.end, w.reason, req.user.id],
    )
    res.status(201).json(rows[0])
  })
  api.post('/admin/windows/:id/cancel', async (req, res) => {
    await req.write('CALL cancel_window($1)', [id.parse(req.params.id)])
    res.json({ ok: true })
  })
  api.get('/admin/users', async (req, res) => {
    const { rows } = await pool.query(`SELECT u.id,u.account,u.name,u.admin,d.name AS department,
      coalesce(max(a.level),0) AS level FROM users u JOIN departments d ON d.id=u.department_id
      LEFT JOIN applications a ON a.user_id=u.id AND a.equipment_id IS NULL AND a.decision='approved' AND a.valid_until>=current_date
      GROUP BY u.id,d.name ORDER BY u.id DESC`)
    res.json(rows)
  })
  api.post('/admin/users', async (req, res) => {
    const a = z
      .object({
        account: z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9_.-]{3,32}$/),
        name: field(40),
        password: z
          .string()
          .min(8)
          .max(64)
          .refine((v) => Buffer.byteLength(v) <= 72 && v.trim().length >= 8),
        department: field(50),
        level: z.number().int().min(0).max(3),
      })
      .strict()
      .parse(req.body)
    const user = await req.transact(async (client) => {
      await client.query('INSERT INTO departments(name) VALUES($1) ON CONFLICT DO NOTHING', [
        a.department,
      ])
      const {
        rows: [user],
      } = await client.query(
        `INSERT INTO users(account,name,password_hash,department_id)
        SELECT $1,$2,crypt($3,gen_salt('bf',10)),id FROM departments WHERE name=$4 RETURNING id`,
        [a.account, a.name, a.password, a.department],
      )
      if (a.level)
        await client.query(
          `INSERT INTO applications(user_id,level,proof,reviewer,reviewed_at,decision,feedback,valid_until)
        VALUES($1,$2,'管理员开户核验',$3,now(),'approved','初始资质',current_date+365)`,
          [user.id, a.level, req.user.id],
        )
      return user
    })
    res.status(201).json(user)
  })
  api.post('/admin/applications/:id', async (req, res) => {
    const a = z
      .object({ decision: z.enum(['approved', 'rejected']), feedback: field(200) })
      .parse(req.body)
    const result = await req.write(
      `UPDATE applications SET reviewer=$1,reviewed_at=now(),decision=$2,feedback=$3,
     valid_until=CASE WHEN $2='approved' THEN current_date+365 END
     WHERE id=$4 AND decision IS NULL AND user_id<>$1`,
      [req.user.id, a.decision, a.feedback, id.parse(req.params.id)],
    )
    if (!result.rowCount) fail(409, '申请不存在、已处理或不能自审')
    res.json({ ok: true })
  })
  api.post(['/admin/equipment', '/admin/equipment/:id'], async (req, res) => {
    const e = device.parse(req.body)
    const args = [
      e.name,
      e.model,
      e.room,
      e.category,
      e.specs,
      e.level,
      e.state,
      e.quantity,
      e.specialized,
    ]
    const result = await req.transact(async (client) => {
      const {
        rows: [saved],
      } = req.params.id
        ? await client.query(
            `UPDATE equipment SET name=$1,model=$2,room=$3,category=$4,specs=$5,
          level=$6,state=$7,quantity=$8,specialized=coalesce($9,specialized) WHERE id=$10 RETURNING id`,
            [...args, id.parse(req.params.id)],
          )
        : await client.query(
            `INSERT INTO equipment(name,model,room,category,specs,level,state,quantity,specialized)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9,false)) RETURNING id`,
            args,
          )
      if (!saved) fail(404, '设备不存在')
      await client.query('DELETE FROM equipment_access WHERE equipment_id=$1', [saved.id])
      await client.query('INSERT INTO equipment_access SELECT $1,unnest($2::int[])', [
        saved.id,
        e.departments,
      ])
      await client.query('CALL promote_waiting($1)', [saved.id])
      return saved
    })
    res.json(result)
  })
  api.post('/admin/violations', async (req, res) => {
    const v = z
      .object({ booking: id, reason: field(200), days: z.number().int().min(0).max(90) })
      .parse(req.body)
    await req.transact(async (client) => {
      const found = await client.query(
        `SELECT u.id FROM schedule b JOIN users u ON u.id=b.user_id
       WHERE b.id=$1 AND b.status IN ('running','completed') FOR UPDATE OF u`,
        [v.booking],
      )
      if (!found.rowCount) fail(409, '只能登记进行中或已完成的预约')
      await client.query(
        `INSERT INTO violations(booking_id,reason,issued_by,blocked_until)
       VALUES($1,$2,$3,now()+make_interval(days=>$4))`,
        [v.booking, v.reason, req.user.id, v.days],
      )
    })
    res.status(201).json({ ok: true })
  })
  api.post('/admin/violations/:id/revoke', async (req, res) => {
    const result = await req.write(
      'UPDATE violations SET revoked_at=now(),revoked_by=$1 WHERE id=$2 AND revoked_at IS NULL',
      [req.user.id, id.parse(req.params.id)],
    )
    if (!result.rowCount) fail(409, '记录已撤销或不存在')
    res.json({ ok: true })
  })
  api.use((req, res) => res.status(404).json({ error: '接口不存在' }))
  api.use((error, req, res, next) => {
    if (
      error instanceof z.ZodError ||
      error.type === 'entity.parse.failed' ||
      error.code?.startsWith('22')
    )
      return res.status(400).json({ error: '请检查输入格式、长度或日期' })
    if (error.status === 413) return res.status(413).json({ error: '输入过长' })
    if (error.status) return res.status(error.status).json({ error: error.message })
    if (error.code === '42501')
      return res.status(403).json({
        error: error.message.includes('院系') ? '当前院系无权预约该设备' : '无权操作此预约',
      })
    if (error.constraint === 'within_quota')
      return res.status(409).json({ error: '当日院系机时额度不足，请调整台数、时长或额度' })
    if (error.code === 'P0001') return res.status(409).json({ error: error.message })
    if (
      error.code === '23P01' &&
      error.constraint === 'no_calendar_overlap' &&
      req.path === '/admin/windows'
    )
      return res.status(409).json({ error: '该机号已有预约或维护计划，请调整维护时间' })
    if (error.code === '23P01')
      return res.status(409).json({ error: '时段冲突，请检查已有预约或候补' })
    if (error.code === '23503') return res.status(400).json({ error: '院系不存在，请刷新后重试' })
    if (error.constraint === 'users_account_key')
      return res.status(409).json({ error: '账号已存在，请更换账号' })
    if (error.code === '23505')
      return res.status(409).json({ error: '已有待审申请或有效记录，请勿重复提交' })
    console.error(error)
    res.status(500).json({ error: '服务暂时不可用' })
  })
  return app
}
