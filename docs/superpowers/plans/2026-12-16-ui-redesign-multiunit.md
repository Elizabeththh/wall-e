# WALL-E 视觉重构、多台预约与二级界面升级实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 WALL-E 精密仪器预约系统升级为深海靛蓝 + 暖琥珀黄的克制彩色极简视觉（含彩色登录页与 3D 主面板吉祥物）、支持原子化多台仪器预约，并新增单台仪器分机号排期详情页与重构所有二级列表页。

**Architecture:** 数据库层通过幂等迁移脚本 `sql/multiunit.sql` 引入 `booking_units` 子表与 `bookings.quantity`/`invalid_reason` 字段，以 PostgreSQL 排他约束和存储过程保证多台预约与候补递补的原子性；Express 后端透传 `quantity` 与分机号 `slots`/`units`；Vue 3 前端新增 `DeviceDetail.vue` 独立二级详情页，重构 `Board.vue`、`Records.vue`、`App.vue`、`Login.vue` 与 `src/style.css`。

**Tech Stack:** Vue 3, Vite 7, Vanilla CSS, `@lucide/vue`, Express 5, Zod 4, PostgreSQL (`pg`, `btree_gist`), Node `node:test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-ui-redesign-multiunit-design.md`

## Global Constraints

- 保留现有院系权限、L1–L3 操作证审核、违规停权与 14 天整点（08:00–22:00）预约规则，不引入第三方 UI 组件库或图表库。
- `server/db.js` 的 `initialize(pool)` 必须同时支持全新初始化和旧库无损原地升级；`reserve(...)` 保持默认参数 `qty int DEFAULT 1` 兼容既有 6 参数调用。
- 代码与数据库保留 `invalid` 等内部状态标识，但面向用户的 UI 文案必须自然温和、可引导下一步行动（如 `invalid` 显示为「候补已失效」并附带具体 `invalid_reason`）。
- 视觉风格保持锐利克制，去掉 2px 纯黑边框与大块纯黑填充，统一采用深海靛蓝（`#1e3a5f` / `#2563eb`）+ WALL-E 暖琥珀黄（`#f59e0b` / `#fef3c7`）+ 1px 冷灰线（`#d7e0ea`）；登录页 `walle.webp` 恢复原色。
- 桌面端与手机端（390×844）均无横向溢出（`scrollWidth <= innerWidth`），保持键盘可达性与 `prefers-reduced-motion` 支持。

## Review Focus

- **请求台数超过设备总台数**：用户或恶意请求提交 `quantity > equipment.quantity` 时，后端必须拒绝并返回明确错误（409），不可静默进入永远无法满足的候补（由 Task 1 & Task 2 测试覆盖）。
- **多台候补凑齐前不可提前递补**：2 台候补单在仅释放 1 台时必须保持 `waiting`，直到同时有 2 台全程空闲才原子确认并分配 2 个机号（由 Task 1 & Task 2 测试覆盖）。
- **管理员缩容导致多台候补无法满足**：设备从 3 台缩为 2 台时，要求 3 台的候补单自动转为 `invalid` 并写入友好 `invalid_reason`（由 Task 1 & Task 2 测试覆盖）。
- **取消多台预约必须完整释放所有机号**：取消 2 台已确认预约后，`booking_units` 中对应 2 行全部删除，2 个机号立即重新可约或递补（由 Task 1 & Task 2 测试覆盖）。
- **单台仪器详情页与多台预约端到端交互**：从主面板点击仪器进入详情页、查看分机号时间轴、选 2 台提交预约并在「我的预约」中直观看到时间锚点与机号列表，且移动端无横向溢出（由 Task 5 浏览器测试覆盖）。

---

### Task 1: 数据库多台原子预约迁移与存储过程

**Files:**
- Create: `sql/multiunit.sql`
- Modify: `server/db.js:30-42`
- Test: `tests/inventory.test.js`

**Interfaces:**
- Consumes: `sql/schema.sql`, `sql/inventory.sql`, `sql/schedule.sql`
- Produces:
  - Table `booking_units(booking_id int, equipment_id int, unit int, starts timestamp, ends timestamp)` with GiST exclusion `no_unit_overlap`
  - Columns `bookings.quantity int NOT NULL DEFAULT 1`, `bookings.invalid_reason varchar(200)`
  - Function `free_units(eid int, a timestamp, z timestamp, qty int) RETURNS int[]`
  - Function `reserve(uid int, eid int, a timestamp, z timestamp, note text, queue boolean, qty int DEFAULT 1) RETURNS bookings`
  - Procedure `promote_waiting(eid int)` & `cancel_booking(actor int, bid int)`
  - View `schedule` exposing `b.*, status, units int[]`

- [ ] **Step 1: 在 `tests/inventory.test.js` 编写失败的多台预约与迁移测试**

更新既有 2 处底层单机断言（剥离 `unit`/`quantity`/`invalid_reason` 对比历史记录；机号越界校验改测 `booking_units`），并新增测试：
```js
test('多台原子预约、凑齐递补、整单取消与缩容失效原因', async () => {
  // 1. 预约 2 台（设备 4 共 3 台）-> confirmed，booking_units 有 [1, 2]
  // 2. 另一用户再预约 2 台（queue=true）-> 仅剩 1 台，整单 waiting，units=[]
  // 3. 第三用户预约 1 台 -> confirmed，分配 3 号机
  // 4. 取消第三用户（释放 1 台）-> 2 台候补仍为 waiting
  // 5. 取消第一用户（释放 2 台）-> 2 台候补原子确认，获得 2 个机号
  // 6. 请求 quantity=4（超出 3 台）-> 拒绝并报错含「总台数」
  // 7. 候补 3 台后管理员缩容设备至 2 台 -> promote_waiting 将其标为 invalid 且 invalid_reason 含「台数」
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/inventory.test.js`
Expected: FAIL（`booking_units` / 7 参数 `reserve` 尚未定义）

- [ ] **Step 3: 编写 `sql/multiunit.sql` 并接入 `server/db.js`**

在 `sql/multiunit.sql` 中实现：
1. `ALTER TABLE bookings ADD COLUMN quantity int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 99)` 与 `ADD COLUMN invalid_reason varchar(200)`。
2. 创建 `booking_units` 表及 `CONSTRAINT no_unit_overlap EXCLUDE USING gist (equipment_id WITH =, unit WITH =, tsrange(starts, ends, '[)') WITH &&)` 与索引 `(booking_id)`。
3. 将现有 `bookings WHERE state='confirmed'` 回填到 `booking_units`。
4. 删除旧 `bookings` 的 `no_overlap` 约束与 `unit_guard` 触发器；新建 `booking_units` 上的 `guard_unit()` 触发器校验 `NEW.unit <= equipment.quantity`；更新 `guard_quantity()` 校验 `booking_units` 中无未结束排期且 `unit > NEW.quantity`。
5. 实现 `free_units(eid, a, z, qty)`（按机号升序取最多 `qty` 个在 `[a, z)` 无 `booking_units` 冲突的机号）并更新 `free_unit(eid, a, z)` 复用 `free_units(eid, a, z, 1)[1]`。
6. 更新 `reserve(uid, eid, a, z, note, queue, qty int DEFAULT 1)`：校验 `qty BETWEEN 1 AND device.quantity`；调用 `free_units`；凑齐 `qty` 台则插入 `confirmed` 并批量插入 `booking_units`，不足且 `queue=true` 则插入 `waiting`，否则抛错 `'当前时段可用台数不足，可调整台数或加入候补'`。
7. 更新 `promote_waiting(eid)`：先判断不可满足原因并写入 `state='invalid', invalid_reason=...`（`NOT can_access` → `'所在院系暂未开放该仪器'`；`NOT eligible` → `'操作证等级不足、已过期或当前处于停权期'`；`candidate.quantity > device.quantity` → `'设备可用台数已调整，无法满足预约数量'`）；否则凑齐 `candidate.quantity` 台才更新 `confirmed` 并写入 `booking_units`。
8. 更新 `cancel_booking(actor, bid)`：先 `DELETE FROM booking_units WHERE booking_id = bid`，再 `UPDATE bookings SET state='cancelled'`，若原状态为 `confirmed` 则调用 `promote_waiting(device.id)`。
9. 更新 `schedule` 视图输出 `b.id, b.equipment_id, b.user_id, b.starts, b.ends, b.purpose, b.state, b.created_at, status, b.unit, b.quantity, b.invalid_reason, COALESCE(ARRAY(SELECT unit FROM booking_units WHERE booking_id=b.id ORDER BY unit), '{}'::int[]) AS units`。

在 `server/db.js` 的 `initialize(pool)` 中检测 `to_regclass(current_schema() || '.booking_units') AS multiunit`，按需顺序执行 `schema`、`seed`、`inventory`、`schedule`、`multiunit`。

- [ ] **Step 4: 运行测试验证通过**

Run: `node --test tests/inventory.test.js`
Expected: PASS（全部用例通过）

- [ ] **Step 5: 提交**

```bash
git add sql/multiunit.sql server/db.js tests/inventory.test.js
git commit -m "feat(db): 支持多台原子预约、分机号子表与候补失效原因"
```

---

### Task 2: 后端多台预约接口与分机号排期数据

**Files:**
- Modify: `server/app.js:26-34,106-152`
- Test: `tests/api.test.js`

**Interfaces:**
- Consumes: Task 1 的 `booking_units`、`schedule` 视图、`reserve(..., qty)`
- Produces:
  - `GET /api/board` → `slots: Array<{ equipment_id, unit, start, end, mine, booking_id }>`
  - `GET /api/records` → `bookings: Array<{ id, unit, units, quantity, invalid_reason, equipment_id, name, model, level, room, day, start, end, purpose, status, owner, account }>`
  - `POST /api/bookings` body `{ equipment, date, start, end, purpose, queue, quantity? }` → `201 { id, state, unit, quantity, units }`

- [ ] **Step 1: 在 `tests/api.test.js` 适配 1 处直接 SQL 排斥断言并新增多台 API 测试**

将 `tests/api.test.js:100-107` 改为验证 `booking_units` 的 `23P01` 排斥约束；新增 `test('API 支持多台原子预约、返回机号数组、候补递补与缩容失效原因')`，覆盖：
- `POST /bookings` 传 `quantity: 2` 返回 `201` 且 `units.length === 2`、`quantity === 2`。
- `GET /board` 返回 `slots` 中包含对应 2 个 `unit` 且 `mine === true`。
- 剩余 1 台时传 `quantity: 2, queue: false` 返回 `409`；`queue: true` 返回 `201` 且 `state === 'waiting'`、`units` 为 `[]`。
- 取消 2 台确认单后，2 台候补自动转 `confirmed` 且 `GET /records` 返回 `units.length === 2`。
- 传 `quantity: 5`（超过设备台数）返回 `409`。
- 管理员缩容设备后，`GET /records` 中原超台数候补的 `status === 'invalid'` 且 `invalid_reason` 非空。

- [ ] **Step 2: 运行 API 测试确认新用例失败**

Run: `node --test tests/api.test.js`
Expected: FAIL

- [ ] **Step 3: 更新 `server/app.js`**

- `booking` Zod schema 增加 `quantity: z.number().int().min(1).max(99).default(1)`。
- `GET /api/board` 的 `slots` 查询改从 `booking_units u JOIN bookings b ON b.id=u.booking_id WHERE b.state='confirmed' AND u.starts>=$1::date AND u.starts<$1::date+1 AND u.equipment_id=ANY($3::int[])` 返回 `u.equipment_id, u.unit, extract(hour from u.starts)::int AS start, extract(hour from u.ends)::int AS end, b.user_id=$2 AS mine, b.id AS booking_id`。
- `GET /api/records` 的 `bookings` 查询增加 `b.quantity, b.units, b.invalid_reason, e.model, e.level`。
- `POST /api/bookings` 调用 `reserve($1,$2,...,$7,$8)` 传入 `b.quantity`，并联合返回 `{ id, state, unit, quantity, units }`。

- [ ] **Step 4: 运行全部后端测试验证通过**

Run: `npm test`
Expected: PASS（`tests/inventory.test.js` 与 `tests/api.test.js` 全部通过）

- [ ] **Step 5: 提交**

```bash
git add server/app.js tests/api.test.js
git commit -m "feat(api): 支持多台预约参数、机号数组与分机号排期接口"
```

---

### Task 3: 吉祥物资产与深海靛蓝 + 暖琥珀黄视觉系统

**Files:**
- Create: `public/logo.svg`（从 git 历史 `05cb43d~1` 恢复）
- Create: `public/walle-3d.png`（由 `image-generator` 生成）
- Modify: `src/style.css`
- Modify: `src/Login.vue`
- Modify: `src/common.js`

**Interfaces:**
- Consumes: Task 2 的 `slots`（含 `unit`）
- Produces:
  - `src/common.js`: `states`（人性化中文标签，其中 `invalid: '候补已失效'`）、`availability(board, device, start, end)` 返回 `{ free, freeUnits, mine, past }`
  - `src/style.css`: 完整深海靛蓝 + 暖琥珀黄设计令牌与主面板、详情页、三段式二级卡片样式

- [ ] **Step 1: 恢复 `public/logo.svg` 并生成 3D 立体 WALL-E 实验室吉祥物 `public/walle-3d.png`**

1. 运行 `git show 05cb43d~1:public/logo.svg > public/logo.svg`。
2. 调用 `image-generator` 生成一张清爽极简、纯白/极浅灰白背景（与页面 `#ffffff`/`#f7f9fc` 无缝融为一体）、3D 立体可爱精密实验室风格 WALL-E 机器人（暖琥珀黄机身 + 深海蓝细节 + 小烧杯或放大镜元素，无文字无杂乱背景）的图像并保存到 `public/walle-3d.png`。

- [ ] **Step 2: 更新 `src/common.js`**

- 将 `states.invalid` 改为 `'候补已失效'`，保持其他状态清晰自然。
- 扩展 `availability(board, device, start, end)` 计算占用机号集合 `taken`，返回 `freeUnits`（`1..device.quantity` 中未在 `taken` 里的有序数组）、`free: freeUnits.length`、`mine`、`past`。

- [ ] **Step 3: 全面重构 `src/style.css` 与恢复 `src/Login.vue` 原色图像**

- 在 `src/style.css` 中：
  - 将纯黑粗框（`2px solid #000`）与纯黑填充替换为设计文档 5.1 节的深海靛蓝（`--brand: #1e3a5f`、`--brand-accent: #2563eb`、`--brand-soft: #eff6ff`）、暖琥珀黄（`--amber: #f59e0b`、`--amber-soft: #fef3c7`、`--amber-ink: #92400e`）与 1px 冷灰线（`--rule: 1px solid #d7e0ea`）。
  - 移除 `.login img` 的 `filter: grayscale(1) contrast(1.15)`，原色展示 `walle.webp`，配细腻边框。
  - 去掉已满时段格的纯黑底，改为柔和浅灰蓝底（`#e8eef6`）+ 灰蓝图标（`#526075`）；「我的预约」采用暖琥珀浅底（`#fef3c7`）+ 琥珀边框（`#f59e0b`）+ 深琥珀图标（`#92400e`）；空闲格为干净白底 + 冷灰线，hover 时轻亮浅蓝底与靛蓝边框。
  - 新增样式：导航 `.brand img`、主面板 3D 吉祥物展示区 `.hero-banner`、单台仪器详情页 `.detail-head`/`.machine-grid`/`.booking-panel`、二级页顶部概览条 `.kpi-strip`、三段式时间锚点卡片 `.record-card`、个人资料 `L1–L3` 资质阶梯 `.level-track`、失效原因提示条 `.reason-note`。
  - 确保 990px / 800px / 540px 响应式下无任何横向溢出。

- [ ] **Step 4: 验证构建通过**

Run: `npm run build`
Expected: `vite build` 成功，无 CSS/模板错误。

- [ ] **Step 5: 提交**

```bash
git add public/logo.svg public/walle-3d.png src/style.css src/Login.vue src/common.js
git commit -m "style: 重构深海靛蓝与暖琥珀黄视觉系统并恢复彩色与 3D 吉祥物资产"
```

---

### Task 4: 单台仪器预约详情页与多台预约交互

**Files:**
- Create: `src/DeviceDetail.vue`
- Modify: `src/Board.vue`
- Modify: `src/App.vue`

**Interfaces:**
- Consumes: Task 2 的 `/api/board` 与 `/api/bookings`（含 `quantity`），Task 3 的 `availability()` 与 CSS 类
- Produces:
  - `DeviceDetail.vue` props `{ board, device }`, emits `['back', 'date', 'book', 'records']`
  - `Board.vue` emits `['date', 'select', 'detail', 'records']`

- [ ] **Step 1: 创建 `src/DeviceDetail.vue`**

实现独立二级详情页：
- 顶部面包屑按钮「返回仪器预约」（触发 `back`）。
- 仪器档案卡：仪器名称、状态徽章、等级徽章（`L1`/`L2`/`L3`）、型号、房间、总台数、技术参数、当日空闲率可视化进度条（根据 `device.quantity * 14` 与占用小时数计算）。
- 周日期切换条（与主面板一致，触发 `date`）。
- **分机号 × 14 小时可视化排期矩阵**：对 `u = 1..device.quantity` 逐行展示每台机器的 `08:00..21:00` 格子，直接基于 `board.slots` 判断该机号该小时是否「已过时 / 我的预约 / 已被占用 / 空闲」；点击空闲格自动选中开始时间并高亮拟预约区间；点击「我的预约」跳转 `records`。
- **内嵌预约面板**：开始时间、结束时间、**需要台数**（`device.quantity > 1` 时显示 `1..device.quantity` 选择器，单台时显示 `1 台`）、实时提示「全程可用 X / Y 台（拟分配 #a, #b）」或温和的候补说明、实验用途、提交按钮（或不足资质时「前往个人资料申请操作证」引导按钮）。

- [ ] **Step 2: 改造 `src/Board.vue`**

- 主面板顶部展示 3D 立体 WALL-E 吉祥物（`<img src="/walle-3d.png" alt="WALL-E 实验室助手" />`）与标题、院系标签、筛选条和谐排布。
- 点击仪器名称按钮改为 `emit('detail', e)` 进入单台仪器详情页（附清晰视觉提示「查看排期详情」）；点击维护/停用按钮也进入详情页查看信息；点击具体小时格子保持原快路径（`mine` 跳 `records`，其余 `emit('select', e, c.h)` 弹出快捷预约框）。

- [ ] **Step 3: 改造 `src/App.vue`**

- 顶部导航 `.brand` 恢复 `<img src="/logo.svg" alt="" />` 并支持点击回到仪器预约主面板。
- 新增 `activeDeviceId` 状态与 `page === 'device'` 分支渲染 `DeviceDetail.vue`（切日期刷新后自动保持在当前仪器详情页）。
- 快捷预约弹窗与 `DeviceDetail` 共用预约提交逻辑：
  - `form` 增加 `quantity: 1`。
  - 弹窗内当 `selected.quantity > 1` 时展示「需要台数」选择器（`1..selected.quantity`）。
  - 可用性判断改为 `available.free >= form.quantity`，实时提示「全程可用 X / Y 台」；当 `available.free < form.quantity` 时，温和提示「当前时段仅有 X 台全程空闲，提交后将为您整单加入候补，凑齐 N 台空位后自动确认」且按钮变为「加入候补」。
  - 预约成功 Toast 展示清晰机号（如 `预约成功，已分配 1、2 号机` 或 `已加入候补（2 台），空位凑齐后将自动为您确认`）。
  - 润色 `reason` 拦截提示文案（温和自然、指引明确）。

- [ ] **Step 4: 验证构建通过**

Run: `npm run build`
Expected: `vite build` 成功。

- [ ] **Step 5: 提交**

```bash
git add src/DeviceDetail.vue src/Board.vue src/App.vue
git commit -m "feat(ui): 新增单台仪器分机号排期详情页并支持多台预约"
```

---

### Task 5: 二级列表页直观重构与全流程浏览器验证

**Files:**
- Modify: `src/Records.vue`
- Modify: `src/ActionFields.vue`
- Modify: `tests/browser.js`

**Interfaces:**
- Consumes: Task 2 的 `/api/records`（含 `quantity`, `units`, `invalid_reason`, `model`, `level`），Task 4 的 `detail` 跳转
- Produces: 重构后的全部二级列表/资料页与端到端 Playwright 验证

- [ ] **Step 1: 重构 `src/Records.vue` 与润色 `src/ActionFields.vue`**

在 `src/Records.vue` 中：
- 新增 `detail` emit（用于「候补已失效」卡片提供「重新预约」快捷跳到对应仪器详情页）。
- 为 `bookings`、`equipment`、`users`、`applications` 增加顶部克制的 3–4 项数字概览条（`.kpi-strip`）。
- 重构 `bookings` 每条记录为三段式卡片：
  - 左列（时间锚点）：醒目月/日 + 星期 + 起止时段（`12:00 – 15:00`）+ 时长胶囊（`3 小时`）。
  - 中列（核心对象）：仪器名称 + 台数/机号胶囊（确认单如 `2 台 · 1、2 号机`，候补单如 `候补 2 台`）+ 房间号 + 柔和灰字用途（管理员显示预约人与账号）；若 `status === 'invalid'` 且有 `invalid_reason`，显示温和的说明条并附「重新预约」按钮。
  - 右列：清透语义状态标签 + 明确操作按钮。
- 重构 `profile` 顶部卡片：去掉纯黑块，改为深海蓝浅底卡片 + `L1 / L2 / L3` 资质等级阶梯可视化条。
- 重构 `equipment` / `users` / `applications` / `violations` 为结构化三段式行，院系与等级以紧凑标签呈现。
- 在 `src/ActionFields.vue` 中：取消预约/退出候补确认框清晰列出预约台数与已分配机号，提示文案自然温和。

- [ ] **Step 2: 扩展 `tests/browser.js` 并运行全量测试与浏览器端到端验证**

在 `tests/browser.js` 中保留全部既有流程，并新增验证：
1. 点击主面板「紫外可见分光光度计」进入单台仪器详情页，验证出现「1 号机」「2 号机」「3 号机」分机号排期与当日空闲率。
2. 在详情页选择「需要台数 = 2」并提交预约，验证 Toast 与「我的预约」中展示 `2 台` 及分配机号，且可整单取消。
3. 截取新的 `login`、`schedule`、`device-detail`、`booking`、`bookings`、`profile`、`mobile`、`profile-mobile` 截图，确保全部页面无 console/pageerror 且桌面端与手机端 `scrollWidth <= innerWidth`。

Run: `npm test && npm run test:browser`
Expected: 全部单元测试、API 测试与 Playwright 桌面+移动端浏览器测试通过。

- [ ] **Step 3: 目视检查生成的关键页面截图**

用 `read_file` 检查 `test-results/login.png`、`test-results/schedule.png`、`test-results/device-detail.png`、`test-results/bookings.png`、`test-results/profile.png`、`test-results/mobile.png`，确认视觉锐利克制、无大黑框、3D WALL-E 与彩色登录图美观自然、二级页面一目了然。

- [ ] **Step 4: 提交**

```bash
git add src/Records.vue src/ActionFields.vue tests/browser.js
git commit -m "feat(ui): 重构二级列表页信息结构并补充多台预约端到端测试"
```
