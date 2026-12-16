# WALL-E 视觉重构、多台预约与二级界面升级设计

## 1. 背景与意图

当前 WALL-E 精密仪器预约系统在上一轮改版后虽然界面更锐利，但存在四个核心体验问题：
1. **视觉过于生硬**：全站使用 2px 纯黑边框与大面积纯黑填充块，登录页 WALL-E 照片也被强制转为黑白，失去温度与层次。
2. **主面板缺失吉祥物**：主面板原有的 WALL-E 吉祥物被移除，品牌辨识度下降。
3. **不支持多台预约**：多机位仪器（如 3 台紫外可见分光光度计）每次只能预约 1 台，无法满足实验同时使用多台机器的需求。
4. **二级界面信息密度差**：点击仪器只弹出文字预约框，缺少单台仪器的分机号排期视图；「我的预约」「预约管理」「仪器管理」「个人资料」等二级页面把时间、地点、状态、用途平铺在纯文本行里，用户难以一眼抓到关键信息。

## 2. 目标、非目标与反目标

### 目标
- **克制的彩色极简视觉**：保持锐利几何感与清爽留白，将纯黑粗框/黑块替换为「深海靛蓝 + WALL-E 暖琥珀黄 + 1px 细腻冷灰线」体系；恢复登录页 `walle.webp` 原色。
- **恢复并升级吉祥物**：顶部导航恢复 `logo.svg` 小图标；主面板顶部新增清爽极简风格的 3D 立体 WALL-E 实验室吉祥物插画。
- **原子化多台预约**：数据库、后端 API 与前端全面支持一次选择 `1..N` 台预约；满足台数才同时确认，不足则整单候补、凑齐再递补，取消整单释放全部机号。
- **直观的二级界面**：新增独立「单台仪器预约详情」二级页（含分机号 × 14 小时可视化排期矩阵与预约面板）；重构「我的预约 / 预约管理 / 仪器管理 / 用户管理 / 资质审核 / 个人资料」为「顶部概览指标 + 结构化时间锚点卡片/视觉化标签」。

### 非目标
- 不改变现有院系权限、L1–L3 操作证审核、违规停权与 14 天整点（08:00–22:00）预约的核心业务规则。
- 不引入第三方 UI 组件库或重量级图表库，继续保持轻量纯 CSS + Vue 3 + Lucide 图标架构。
- 不支持单笔多台预约的「部分确认 + 部分候补」拆分或按机号单独取消。

### 反目标（必须避免）
- 避免臃肿花哨的装饰、渐变堆砌、多余图标或营销感卡片（拒绝“杂乱臃肿的中国 App 风格”）。
- 避免破坏已有数据库的平滑升级路径与现有测试兼容性。

## 3. 约束条件

- **技术栈**：Vue 3 + Vite + 原生 CSS（`src/style.css`）、Express 5 + Zod + PostgreSQL（`server/app.js`、`sql/*.sql`）。
- **数据库兼容**：`server/db.js` 的 `initialize(pool)` 必须支持全新初始化与旧库无损原地升级；`reserve(...)` 保持默认参数 `qty int DEFAULT 1` 以向后兼容既有 6 参数调用。
- **响应式与可访问性**：桌面端、平板端与手机端均需良好排布；保持键盘导航、语义标签与高对比度可读性。

## 4. 关键方案对比与决策

### 4.1 多台预约语义
- **考虑的方案**：
  - **方案 A（已选定）**：整单原子处理——预约 `qty` 台时必须有 `qty` 台在完整时段内同时空闲才确认，否则整单候补；候补递补时同样凑齐 `qty` 台才转确认；取消整单释放所有已分配机号。
  - **方案 B（未采用）**：自动拆分——先确认可用台数，剩余台数拆为独立候补单。
- **选择理由**：实验需要多台机器时通常要求同时到位，原子语义逻辑清晰、记录不碎片化，且与现有 `no_self_overlap` 规则天然一致。

### 4.2 视觉配色与吉祥物
- **考虑的方案**：
  - **方案 1（已选定）**：深海靛蓝（主色/选中态）+ WALL-E 暖琥珀黄（我的预约/品牌点缀）+ 1px 细腻冷灰边框 + 柔和浅灰蓝已满块；登录页 `walle.webp` 原色；主面板放 3D 立体 WALL-E 吉祥物，顶部恢复 `logo.svg`。
  - **方案 2（未采用）**：鼠尾草青绿 + 暖炭灰。
  - **方案 3（未采用）**：纯中性石墨灰 + 克莱因蓝。
- **选择理由**：深海靛蓝与原色 `walle.webp` 的暖琥珀金形成克制高级的冷暖呼应，既有精密实验室的专业冷静，又保留 WALL-E 的辨识度。

### 4.3 单台仪器详情承载方式
- **考虑的方案**：
  - **方案 1（已选定）**：独立二级详情页（带返回主面板面包屑），展示仪器档案卡、分机号 × 14 小时可视化排期矩阵与下方/侧边预约表单；同时保留主面板点时间格弹出快捷预约框（含台数选择）的快路径。
  - **方案 2（未采用）**：右侧滑出大抽屉。
- **选择理由**：14 列小时排期矩阵需要充足横向宽度，独立二级页布局更舒展、移动端适配更自然。

## 5. 详细设计

### 5.1 视觉系统（`src/style.css`）
- **核心色板**：
  - 背景：`--bg: #ffffff`，柔和表面 `--surface: #f7f9fc`，弱强调底 `--surface-muted: #eef2f7`。
  - 文字：主文字 `--ink: #111827`，次文字 `--ink-muted: #526075`，弱提示 `--ink-subtle: #7b8798`。
  - 边框：1px 细腻冷灰线 `--rule: 1px solid #d7e0ea`，强调线 `--rule-strong: 1px solid #b8c6d8`。
  - 主色（深海靛蓝）：`--brand: #1e3a5f`（主按钮/关键深色底），`--brand-accent: #2563eb`（选中态/焦点/高亮），`--brand-soft: #eff6ff`（浅蓝底）。
  - WALL-E 暖琥珀黄：`--amber: #f59e0b`，`--amber-soft: #fef3c7`，`--amber-ink: #92400e`（用于「我的预约」色块、院系徽章点缀、候补状态）。
  - 语义色（克制的浅底深字徽章）：
    - 成功/开放/已通过：浅翠绿底 `#ecfdf5` + 深绿字 `#065f46` + 边框 `#a7f3d0`
    - 占用/已满时段：浅灰蓝底 `#e8eef6` + 灰蓝图标 `#526075`（彻底替代纯黑实心块）
    - 警示/驳回/停用/违规：浅砖红底 `#fef2f2` + 深红字 `#991b1b` + 边框 `#fecaca`
- **几何与克制**：保留锐利直角（或极微 2px 圆角，由实现者统一保持锐利感），无厚重阴影，无冗余装饰。
- **登录页**：移除 `.login img` 的 `filter: grayscale(1) contrast(1.15)`，原色展示 `walle.webp`，配细腻边框与平衡留白。
- **主面板吉祥物**：使用 `image-generator` 生成一张干净浅白/浅灰背景、风格清爽克制的 3D 立体 WALL-E 实验室吉祥物图片保存至 `public/walle-3d.png`，放在主面板顶部标题区（与标题和院系标签自然并列，桌面端适度展示、移动端紧凑缩放，不喧宾夺主）。同时从 git 历史恢复 `public/logo.svg` 到顶部导航 `.brand`。

### 5.2 数据库与后端（多台原子预约）
- **新增迁移脚本 `sql/multiunit.sql`**（在 `server/db.js` 的 `initialize(pool)` 中通过检测 `to_regclass(current_schema() || '.booking_units')` 幂等执行）：
  1. `bookings` 新增列 `quantity int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 99)`。
  2. 新建表 `booking_units(booking_id int REFERENCES bookings ON DELETE CASCADE, equipment_id int REFERENCES equipment, unit int CHECK (unit BETWEEN 1 AND 99), starts timestamp, ends timestamp, PRIMARY KEY (booking_id, unit))`，并添加防冲突排他约束 `EXCLUDE USING gist (equipment_id WITH =, unit WITH =, tsrange(starts, ends, '[)') WITH &&)`。
  3. 迁移现有 `state='confirmed'` 的历史 `bookings` 记录插入到 `booking_units`（确保旧数据零丢失）。
  4. 移除 `bookings` 上原有的单机 `no_overlap` 约束（由 `booking_units` 的排他约束承接），保留 `no_self_overlap`（同一用户同仪器同时间段不可重叠下单）。
  5. 更新 `guard_unit()`、`guard_quantity()` 触发器基于 `booking_units` 校验机号不超设备台数、缩容时待移除机号无未结束的已确认排期。
  6. 新增函数 `free_units(eid int, a timestamp, z timestamp, qty int) RETURNS int[]`：从 `1..equipment.quantity` 中按机号升序选取最多 `qty` 个在 `[a, z)` 内无 `booking_units` 冲突的机号。
  7. 更新 `reserve(uid, eid, a, z, note, queue, qty int DEFAULT 1)`：
     - 校验 `qty BETWEEN 1 AND device.quantity`，超限抛错 `'预约台数不能超过设备总台数'`。
     - 调用 `free_units(eid, a, z, qty)`；若返回数量等于 `qty`，插入 `bookings(state='confirmed', quantity=qty, unit=assigned[1])` 并批量插入 `booking_units`；否则若 `queue=true`，插入 `bookings(state='waiting', quantity=qty, unit=NULL)`；否则抛错 `'可用台数不足，可调整台数或加入候补'`。
  8. 更新 `promote_waiting(eid)`：按 FIFO 检查每条候补记录，若院系权限/资质不足或 `candidate.quantity > device.quantity`（例如管理员缩容设备台数后已无法满足该候补台数），在数据库中将其状态记为 `state = 'invalid'`，并记录简明的人性化原因（`invalid_reason`，如「设备可用台数已调整，无法满足预约数量」「所在院系暂未开放该仪器」「操作证等级不足或已过期」）；否则仅当 `free_units(eid, starts, ends, quantity)` 数量等于 `quantity` 时才将其更新为 `confirmed` 并写入全部 `booking_units`。
  9. 更新 `cancel_booking(actor, bid)`：取消时 `DELETE FROM booking_units WHERE booking_id = bid`，再调用 `promote_waiting(device.id)`。
  10. 更新 `schedule` 视图：补充 `b.quantity` 及 `units`（从 `booking_units` 聚合的有序 `int[]`）。
- **后端接口（`server/app.js`）**：
  - `GET /api/board`：`slots` 改从 `booking_units` 联合 `bookings` 查询，返回 `{ equipment_id, unit, start, end, mine, booking_id }`，既支撑主面板汇总余量，也支撑单台仪器分机号矩阵。
  - `GET /api/records`：`bookings` 查询增加 `b.quantity, b.units, e.model, e.level`。
  - `POST /api/bookings`：Zod 校验新增 `quantity: z.number().int().min(1).max(99).default(1)`，透传给 `reserve(..., b.quantity)`，返回 `{ id, state, unit, quantity, units }`。

### 5.3 前端页面与交互
- **主面板（`Board.vue`）**：
  - 顶部区域整合标题、院系标签、3D WALL-E 吉祥物与筛选控件。
  - 点击**仪器名称** → 进入独立二级页 `DeviceDetail.vue`（单台仪器预约详情）。
  - 点击**具体时间格** → 若是自己已约时段跳转「我的预约」；否则仍弹出快捷预约弹窗（新增「需要台数」步进器/下拉框，1..设备总台数，实时显示「全程可用 X / 总 Y 台」，当所选台数 > X 时自动提示将整单加入候补）。
- **新增「单台仪器预约详情」页（`DeviceDetail.vue`）**：
  - 面包屑「← 返回仪器预约」+ 顶部仪器档案卡（名称、开放状态徽章、等级徽章、房间、型号、总台数、技术参数、当日整体空闲率进度条）。
  - 日期切换条（复用周日期切换，切日期实时刷新该日排期）。
  - **分机号排期矩阵**：行 = `1 号机 .. N 号机`，列 = `08:00 .. 21:00`；色块直观区分「空闲」「已被占用」「我的预约」「已过时」；鼠标悬停显示时段与状态，点击任意空闲格自动选中该开始时间并高亮拟预约区间。
  - **预约面板**：选择开始时间、结束时间、需要台数（`1..quantity`）、实验用途；实时展示「全程可用 X / Y 台，拟分配机号提示或候补提示」并一键提交。
- **二级列表页重构（`Records.vue`）**：
  - **顶部概览指标条**：
    - 「我的预约 / 预约管理」：待使用、候补中、进行中/已完成、有效违规数（有停权时高亮提示）。
    - 「仪器管理」：总仪器种数、总机台数、开放中 / 维护停用数。
    - 「用户管理」：总用户数、已持证人数、管理员数。
    - 「资质审核」：待审核数、已通过数、已驳回数。
  - **「我的预约 / 预约管理」卡片行**：三段式视觉布局——
    - 左列（时间锚点块）：醒目日期（如 `12/17`）+ 起止时段（`12:00–15:00`）+ 时长胶囊（`3h`）。
    - 中列（核心对象）：仪器名称 + 醒目台数/机号胶囊（如 `2 台 · #1, #2` 或 `候补 2 台`）+ 房间号 + 低对比灰字用途（管理员视图显示预约人与账号）。
    - 右列（状态与操作）：清透语义状态标签 + 单一操作按钮。
  - **「个人资料」**：顶部信息卡去掉纯黑块，改为深海蓝浅底高亮卡 + `L1 / L2 / L3` 资质阶梯可视化进度条与有效期展示。
  - **「仪器管理 / 用户管理 / 资质审核」**：统一为结构化三段式行，开放院系与资质等级使用紧凑标签展示，扫视即可获取关键信息。
- **人性化交互与文案优化**：
  - 数据库和代码内部保留 `invalid` 等清晰枚举标识，但**所有面向用户的 UI 状态、提示与报错文案均改为自然、温和、可引导下一步行动的表达**：例如将生硬的「资格失效」改为「候补已失效」，并在卡片上直接显示具体原因（`invalid_reason`）与「重新预约」等快捷引导；同步润色预约拦截提示、空状态提示与操作反馈，避免生硬的系统术语。

## 6. 留给实现者决定的细节

- 具体的间距像素微调、响应式断点下的换行与横向滚动细节。
- `public/walle-3d.png` 的具体生成提示词与裁切尺寸（需保证浅色干净背景、与深海蓝/琥珀黄配色和谐）。
- 测试用例组织方式：保留并适配现有测试套件（其中 `tests/inventory.test.js` 和 `tests/api.test.js` 里 3 处直接断言旧单机 `bookings` 表结构的底层 SQL 断言同步更新为面向 `bookings.quantity` / `booking_units`，保留原测试意图，实现者决策），并补充多台原子预约、候补凑齐递补、缩容候补失效、整单取消释放及二级页渲染的自动化测试。
