import { readFile, writeFile } from 'node:fs/promises'
import { instance } from '@viz-js/viz'
import { database, initialize } from '../server/db.js'

const labels = {
  departments: '院系',
  users: '用户',
  sessions: '会话',
  user_avatars: '头像',
  equipment: '仪器组',
  equipment_access: '院系准入',
  equipment_favorites: '收藏',
  applications: '资质申请',
  bookings: '预约主单',
  booking_units: '机号分配',
  booking_events: '状态事件',
  maintenance_windows: '分机维护',
  unit_calendar: '占用日历',
  attendance: '签到登记',
  violations: '违规记录',
  booking_departments: '申请院系快照',
  quota_days: '每日配额',
  department_readers: '报表授权',
  audit_log: '近期审计',
  audit_archive: '分区归档',
}
const groups = {
  access: [
    '身份与准入',
    'departments users sessions user_avatars equipment equipment_access equipment_favorites applications',
  ],
  schedule: [
    '预约与占用',
    'users equipment bookings booking_units maintenance_windows unit_calendar',
  ],
  history: ['履约与追溯', 'users bookings booking_events attendance violations'],
  quota: [
    '配额与授权',
    'departments users bookings equipment booking_departments quota_days department_readers',
  ],
  audit: ['操作审计', 'users audit_log audit_archive'],
}
const schema = 'catalog_' + process.pid
const pool = database(schema)
const query = async (sql) => (await pool.query(sql)).rows
const check = process.argv.includes('--check')
async function save(file, content) {
  const path = 'docs/database/' + file
  if (!check) return writeFile(path, content)
  if ((await readFile(path, 'utf8')).replaceAll('\r\n', '\n') !== content)
    throw Error(path + ' 与数据库不一致，请运行 npm run db:docs')
}

async function catalog() {
  const tables = await query(`SELECT relname AS name FROM pg_class
    WHERE relnamespace=current_schema()::regnamespace AND relkind IN ('r','p') AND NOT relispartition`)
  if (tables.length !== Object.keys(labels).length || tables.some((t) => !labels[t.name]))
    throw Error('请同步表名及中文释义 ' + tables.map((t) => t.name))
  const columns =
    await query(`SELECT relname AS parent, attname AS name, format_type(atttypid,atttypmod) AS type,
    attnotnull AS required, CASE WHEN attidentity<>'' THEN 'IDENTITY' ELSE pg_get_expr(adbin,adrelid) END AS value
    FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE relnamespace=current_schema()::regnamespace AND attnum>0 AND NOT attisdropped
    ORDER BY attnum`)
  const rules = await query(`SELECT conrelid::regclass::text AS parent, contype AS kind,
    pg_get_constraintdef(oid) AS def, confrelid::regclass::text AS target,
    ARRAY(SELECT attname::text FROM pg_attribute WHERE attrelid=conrelid AND attnum=ANY(conkey) ORDER BY attnum) AS keys
    FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND contype IN ('p','u','x','f','c')
    ORDER BY conname COLLATE "C"`)
  const indexes =
    await query(`SELECT tablename AS parent, replace(indexdef, ' ON '||schemaname||'.',' ON ') AS def
    FROM pg_indexes WHERE schemaname=current_schema() ORDER BY indexname COLLATE "C"`)
  const triggers =
    await query(`SELECT tgrelid::regclass::text AS parent, pg_get_triggerdef(t.oid) AS def
    FROM pg_trigger t JOIN pg_class c ON c.oid=tgrelid
    WHERE relnamespace=current_schema()::regnamespace AND NOT tgisinternal ORDER BY tgname COLLATE "C"`)
  const views = await query(`SELECT relname AS name, relkind FROM pg_class
    WHERE relnamespace=current_schema()::regnamespace AND relkind IN ('v','m') ORDER BY relname COLLATE "C"`)
  const procedures =
    await query(`SELECT proname||'('||pg_get_function_identity_arguments(oid)||')' AS signature
    FROM pg_proc WHERE pronamespace=current_schema()::regnamespace AND prokind='p' ORDER BY 1`)
  const pick = (list, table) => list.filter((r) => r.parent === table)
  const fields = (table) => pick(columns, table)
  const key = (table) => pick(rules, table).find((r) => r.kind === 'p')?.keys
  const lines = [
    '# WALL-E 数据字典',
    '',
    '由空模式执行全部迁移后生成。查询关系顺序与列顺序按模型和实际 DDL 展示。分区仅列父表，索引包含约束自动建立的索引。',
    '',
    '[设计说明](README.md) · [全局实体联系图](er.svg)',
    '',
  ]
  for (const [name, label] of Object.entries(labels)) {
    const attrs = fields(name)
    lines.push(
      '## ' + label + ' · ' + name,
      '',
      '`' + name + '(' + attrs.map((c) => c.name).join(', ') + ')`',
      '',
      '| 字段 | 类型 | 允许 NULL | 默认值 |',
      '|---|---|---|---|',
    )
    for (const c of attrs)
      lines.push(
        '| ' + [c.name, c.type, c.required ? '否' : '是', c.value ?? '—'].join(' | ') + ' |',
      )
    lines.push('', '**完整性约束、索引与触发器**', '')
    for (const item of [rules, indexes, triggers].flatMap((list) => pick(list, name)))
      lines.push('- `' + item.def.replaceAll(schema + '.', '') + '`')
    lines.push('')
  }
  lines.push('## 视图与存储过程', '')
  for (const view of views)
    lines.push(
      '### ' + (view.relkind === 'm' ? '物化视图 ' : '视图 ') + view.name,
      '',
      '`' +
        fields(view.name)
          .map((c) => c.name + ' ' + c.type)
          .join(', ') +
        '`',
      '',
    )
  lines.push('### 存储过程', '', ...procedures.map((p) => '- `' + p.signature + '`'), '')
  await save('dictionary.md', lines.join('\n'))
  const viz = await instance()
  const links = rules.filter((r) => r.kind === 'f')
  for (const [id, [title, names]] of Object.entries({
    er: ['全局关系', Object.keys(labels).join(' ')],
    ...groups,
  })) {
    const tables = names.split(' ')
    const graph = []
    for (const name of tables) {
      if (!key(name) && name !== 'unit_calendar') throw Error('未声明主键 ' + name)
      const pk = key(name)?.join(' · ') ?? 'EXCLUDE · equipment_id · unit · span'
      const color = ['users', 'bookings', 'equipment', 'departments'].includes(name)
        ? '#ffe6a1'
        : '#e6f3ef'
      graph.push(
        `${name} [fillcolor="${color}" label="${labels[name]}\\n${name}\\n${key(name) ? 'PK · ' : ''}${pk}"]`,
      )
    }
    for (const { parent, target, keys } of links) {
      if (!tables.includes(parent) || !tables.includes(target)) continue
      if (keys.length !== 1) throw Error('请为复合外键标注基数')
      const field = fields(parent).find((c) => c.name === keys[0])
      const one = field.required ? '1' : '0..1'
      const requiredChildren = { booking_departments: '1', booking_events: '1..N' }
      const unique = key(parent)?.length === 1 && key(parent)[0] === field.name
      const many = (target === 'bookings' && requiredChildren[parent]) || (unique ? '0..1' : '0..N')
      graph.push(`${target} -> ${parent} [label="${one}  ·  ${field.name}  ·  ${many}"]`)
    }
    if (id === 'schedule')
      for (const source of ['booking_units', 'maintenance_windows'])
        graph.push(`${source} -> unit_calendar [style=dashed label="触发器同步  1 → 1"]`)
    if (id === 'audit') graph.push('audit_log -> audit_archive [style=dashed label="按月移入"]')
    await save(
      id + '.svg',
      viz.renderString(
        `digraph {
      graph [rankdir=LR bgcolor="#fbfcfc" pad=.6 nodesep=.36 ranksep=.65 fontname="sans-serif" label="WALL-E    /    ${title}     ·     父端基数  /  外键字段  /  子端基数" labelloc=t labeljust=l fontsize=17 fontcolor="#20303b"]
      node [shape=box width=1.7 fontsize=12 style="rounded,filled" fontname="sans-serif" color="#b6c9c5" fontcolor="#172b36" margin=".37,.16"]
      edge [arrowsize=.65 color="#668483" fontname="sans-serif" fontcolor="#335855" fontsize=11]
      ${graph.join(';\n')}
    }`,
        { format: 'svg' },
      ),
    )
  }
  console.log(
    check ? '模型一致' : '已生成',
    tables.length,
    '张表',
    links.length,
    '条外键',
    views.length,
    '个视图（含物化视图）',
  )
}

await pool.query('CREATE SCHEMA ' + schema)
try {
  await initialize(pool)
  await catalog()
} finally {
  await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
  await pool.end()
}
