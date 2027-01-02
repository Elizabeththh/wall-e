# WALL-E · 高校实验室精密设备预约系统

Vue 3 + Express 5 + PostgreSQL 16。登录后按院系查看仪器与可用台数，支持管理员开户、个人资料、分级资质、预约、候补、取消递补、维护和违规停权。

**当前版本**　[系统架构](docs/database/architecture.svg) · [模块职责](docs/database/modules.svg) · [业务数据流](docs/database/dataflow.svg) · [数据库设计](docs/database/) · [全部关系与约束](docs/database/dictionary.md)

[原报告 PDF](docs/课程设计报告.pdf) 与[原稿](docs/课程设计报告.md)保留阶段性记录，图表和人员信息尚待更新。实际结构请查阅上方当前版本。

界面预览　[登录](docs/figures/login.png) · [仪器排期](docs/figures/schedule.png) · [深色排期](docs/figures/schedule-dark.png) · [快捷预约](docs/figures/booking.png) · [我的预约](docs/figures/bookings.png) · [个人资料](docs/figures/profile.png) · [仪器管理](docs/figures/equipment.png) · [手机排期](docs/figures/mobile.png)

[数据库现场演示](docs/database/demo.md)　数据库启动后可执行 `npm run db:showcase` 在独立模式演示多机候补、取消递补和事务回滚。

## 本地演示

### Windows 独立演示

安装 Node.js 22.12+ 和含 btree_gist、pgcrypto 的完整 PostgreSQL。用普通用户在项目根目录打开 PowerShell。若 PostgreSQL 命令已在 PATH 中，可跳过 PG_BIN 设置。以下路径对应本次验证环境。

```powershell
$env:PG_BIN = 'E:\PostgreSQL\bin'
npm ci
npm run check:win
npm run demo:win
```

打开 http://127.0.0.1:3000 。Ctrl+C 停止网站后，运行 `npm run db:stop:win` 停止项目数据库。再次启动只需设置 PG_BIN 并运行 `npm run demo:win`。演示和检查命令只连接项目独立实例，忽略外部 DATABASE_URL。首次运行在 .local/windows 创建数据库和随机口令，后续保留数据。请勿提交或打包 .local 目录。实例仅监听 127.0.0.1 的 55486 端口，不依赖系统 PostgreSQL 服务。

`check:win` 会初始化演示库、运行接口与数据库测试并核对排期。浏览器回归及性能复测可在该实例启动后另开 PowerShell 运行以下命令。已安装 Google Chrome 时可以设置 BROWSER_CHANNEL，否则按下文安装 Playwright Chromium。

```powershell
$env:DATABASE_URL = "postgresql://walle:$((Get-Content .local/windows/password -Raw).Trim())@127.0.0.1:55486/postgres"
$env:BROWSER_CHANNEL = 'chrome'
npm run test:browser
npm run bench
```

### Linux / macOS

使用 Linux 或 macOS 普通用户，安装 Node.js 20.19+（或 22.12+）、npm 和完整的 PostgreSQL 16 服务端，确保 pg_config 可用，并包含 btree_gist、pgcrypto 扩展。Ubuntu 24.04 可安装 postgresql-16 与 postgresql-contrib。进入仓库根目录后运行

```sh
npm ci
npm run demo
```

打开 http://127.0.0.1:3000 。命令会在 .local 中启动独立 PostgreSQL 实例，仅通过私有目录中的 Unix 套接字连接，然后建表、填充演示数据、构建和启动网站。再次执行会保留数据。Ctrl+C 结束网站，npm run db:stop 停止该实例。项目路径宜简短，避免超过 Unix 套接字路径长度。登录后默认显示明天，可切换今天和后续日期。

所有演示账号的密码均为 `Wall-e2026`。数据与凭证均为虚构，仅用于本机课程演示。

|账号|用途|
|---|---|
|student|化学学院，林知夏，持 L2 操作证|
|chen、zhou|材料科学与工程学院，陈宇、周宁，持 L3 操作证|
|new|物理学院，沈一帆，正在申请 L1 操作证|
|admin|实验中心，许老师，管理仪器、院系授权、用户、预约、资质和违规|

### 开户、授权与预约

1. 以 admin 登录，在「用户管理 → 注册账号」输入姓名、账号、初始密码，选择已有院系或新建院系。可选无资质或 L1 至 L3，已核验的操作证自开户起有效 365 天。新建的是普通账号。
2. 在「仪器管理 → 编辑与授权」勾选开放院系、设置台数并提交。未勾选任何院系时仅管理员可见。新院系默认没有权限。收回授权后，相关候补失效，已确认的预约保留，可在个人记录中查看或取消。已打开的浏览器可通过刷新立即更新目录，预约写入时始终复查权限。
3. 用 student 和 new 分别登录，验证化学学院能看到高效液相色谱仪，物理学院不能。点击右上角姓名进入个人资料，查看院系、有效资质和审核历史。演示院系与配额仅用于测试，实际配置以院系清单为准。
4. 多台示例为紫外可见分光光度计。每格一小时，浅绿色表示有空闲机号，灰色短线表示已满，扳手表示维护。桌面端连续空闲时段连成一条，悬停或用键盘选中可查看开始时间。点击时段后，预约表单显示整个区间可用的台数。点击黄色对号可定位到自己的预约记录。键盘用 Tab 进入仪器行，左右键选时段，Enter 打开表单，Esc 关闭。选择起止时间后，系统按申请台数分配全程空闲的机号。数量不足时可整单候补，凑齐后一次转正。每组可设 1–99 台，共用地点、维护状态和权限。缩减台数时不可移除仍有排期的机号。扩容会尝试递补。

### 主题与个人设置

琥珀黄标识当前导航、所选日期、本人预约和主要操作。浅绿表示空闲，灰色短线表示占用，扳手表示维护。

- 点击右上角姓名，再点击「个人资料」标题旁带相机图标的头像。[选择图片并预览](docs/figures/avatar.png)后点击「保存头像」。支持 5 MB 以内的 JPG、PNG 和 WebP，居中裁成正方形。更换时重复上述步骤，移除后恢复姓名首字。
- 点击仪器旁的星标收藏，再用「常用」筛选。收藏跟随账号，可与关键词、类别和资质条件组合。院系授权撤销后仪器会隐藏，重新授权后收藏可见。
- 已有环境先执行 `npm ci` 安装包含 sharp 的依赖，再运行 `npm run demo` 自动升级。数据库备份包含头像和收藏。头像仅本人可读，操作审计记录字节数，不存图片副本。

### 深色模式

首次使用时主题跟随系统。点击登录页「登录帮助」左侧或工作台头像左侧的月亮按钮切换到深色，点击太阳切回浅色。手动选择保存在当前浏览器的本地存储中，同一浏览器上的不同账号共用该设置。

### 排期和筛选

- 排期顶部每次展示七天。点击日期切换日程，用右侧箭头切换前后七天，点击「今天」回到当天。键盘用户可用 Tab 聚焦当前日期，再用左右方向键选择，按 Enter 确认。
- 「我的预约」中，日期旁的 14 格时间条从左向右对应 08:00 至 22:00，每格代表一小时。填色区域标示该笔预约的时间范围，实际状态见记录旁的标签。

- 在个人设备上勾选「记住账号」，下次登录会自动填入账号。应用不会把密码写入本地存储。取消勾选再登录即可清除已记住的账号。
- 用仪器名、型号、房间或类别缩小范围，选择「符合资质」只查看所选日期满足证书要求的仪器。点击仪器名进入详情，返回时保留筛选和滚动位置。管理员点击时段可直接查看各机号排期。
- 选择新的开始时间会保留已选时长，超过闭馆时间时结束时间调整为 22:00。可在详情中查找同一天的其他空档。正式预约按台数乘以时长计算机时，提交结果以数据库事务为准。
- 管理员可在「资质审核」按审核结果、培训凭证查找申请，在「仪器管理」组合院系、开放状态和关键词筛选仪器。

管理员的「预约管理」按编号倒序显示，每次加载 25 条。切换状态、搜索仪器、姓名、账号、日期或编号时，在全部预约中查询。顶部统计始终覆盖全部预约。查看新记录请点刷新，加载更多从上次的最小编号继续。

### 取消、审核与违规走查

1. 新库中以 student 登录，打开「我的预约」，取消明天 12–15 点的激光共聚焦显微镜预约。在独立浏览器中登录 zhou，刷新记录，可见明天 12–14 点候补已转正。
2. 也可以在未来空位用 student 预约单台的 L1 或 L2 仪器，再用 chen 点击已占用色块、填写用途并加入候补。两端刷新后检查递补结果。同一人对同设备不能重复排队。
3. 以 new 尝试预约，查看资质提示。管理员在「资质审核」核验培训编号并通过申请。new 刷新后能预约 L1 设备。
4. 管理员在「预约管理」筛选已完成记录，登记违规并设置停权天数。相应账号不能新增预约。在「违规记录」撤销后重试。管理员在「仪器管理」可新增或维护设备。

整点预约，开放时间为北京时间 08–22 点，含今天共 14 天。只可在开始前取消。同一范围内高级操作证覆盖低级。每个设备独立排期，维护或提高门槛前先处理未结束的有效排期。停权不自动取消既有正式预约。示例排期相对首次建库日期生成，数天后可自行新增。

### 候补进度与取消保护

在「我的预约」或「预约管理」展开[预约历程](docs/figures/waitlist.png)，查看申请、转正、取消及升级快照。候补卡显示全程空闲机号数量和更早提交且时段重叠的候补数。相邻时段互不影响，前方笔数不代表固定名次。限额不足时展示整单所需机时与申请院系余额。只有本人和管理员能查看该单的详细记录。

演示并发时，先用 zhou 打开明天显微镜候补的「退出候补」弹窗，暂不提交。另一个浏览器用 student 取消对应正式预约。回到原弹窗确认退出，系统会提示候补已转正并保留机位。确认放弃机位需重新点击「取消预约」。

升级时先备份并运行 `npm run db:init`，同步更新前后端，刷新旧页面。取消接口 `POST /api/bookings/:id/cancel` 要求 JSON 字段 `expectedState`，退出候补传 `"waiting"`，取消正式预约传 `"confirmed"`。缺失或非法值返回 400，状态变更返回 409。应用调用 [三参数存储过程](sql/waitlist.sql)，原有两参数 SQL 调用仍可用。测试见 [API 并发用例](tests/api.test.js) 和 [Windows 实测记录](docs/evidence/windows.txt)。

### 分机维护、机时统计与专项证

1. 用 admin 进入「仪器管理」，展开紫外可见分光光度计的[机时统计与维护计划](docs/figures/capacity.png)。选明天的空闲机号安排一小时校准，检查开放机时从 42 降到 41。已预约的机号不能安排重叠维护。开始前撤销维护，系统会立即检查候补。
2. 日统计以仪器组和日期为维度，覆盖含今天的 14 天。今天只统计下一个整点起的可预约时段。开放机时扣除维护，预约率按正式占用机时除以开放机时计算，无开放机时显示「—」。这是预约负载，未采集实际开机时长。
3. 新增一组开放给化学学院的 L1 仪器，证书类型选「本组仪器专项操作证」。student 的通用 L2 不能用于这组仪器。学生进入「个人资料 → 申请操作证」，在适用范围中选择该仪器，填写凭证。管理员审核通过后即可预约。同一范围只能有一份待审申请。现有设备默认通用证，有未结束的预约或有效候补时不能切换范围。

### 签到与院系看板

- 升级后直接确认或候补转正的预约，从开始整点起 15 分钟内由本人在「我的预约」签到。例如 09:00 可签，09:15 已超时。到点可点刷新。已确认的存量预约和预置排期免签。
- 管理员在「预约管理」筛选「超时未签到」，核实后按需登记违规。线上签到无法证明本人实际到场，漏签不会自动停权或释放机号。
- 展开[院系预约与签到及操作审计](docs/figures/activity.png)。近 30 个自然日按用户当前院系统计已开始正式预约的完整计划机时。已签到单数除以已签到和漏签单数之和得到签到率。没有可统计样本时显示「—」。
- 审计展示最近 50 条关键操作。相同事务编号可串联一次取消和后续递补。应用用事务局部变量标注发起人，直接 SQL 默认无账号。日志仅供业务追溯，数据库所有者仍可改写。接口 `GET /api/admin/audit?before=事件编号` 可向前翻页。

### 14 天空档图与递补回执

1. 使用 student 登录，点开「紫外可见分光光度计」，选择 2 台、连续两小时，再点「查看 14 天空档」。[桌面示例](docs/figures/planner.png)中的每一格对应一个开始时间，数字是能连续使用到结束的机号数。候选时段可能互相重叠，不能把各格相加当成可预约总量。
2. 可直接点击数字，或选「最早」和下一个能在相同时刻开始的日期。键盘用 Tab 进入空档图，方向键跳至同列或同行的可用时间，Enter 填入。[手机端](docs/figures/planner-mobile.png)按前后七天切换。系统保留台数、时长和用途，重读所选日期的空位。被抢占后仍需本人确认是否候补。
3. 在仪器预约首页，时钟表示本人正在候补，点击可定位到记录。学生取消正式预约后可见本次实际转正的候补笔数。用 student 取消明天 12–15 点的显微镜预约，新库会提示 1 笔候补转正。其他申请人的信息不会出现在回执中。

**答辩可复现实验**　管理员给一组有三台仪器的设备安排 1 号机 09–10 点、2 号机 10–11 点维护，选择无其他占用的未来日期。学生查询两台连续两小时，09 点会显示「—」，只有 3 号机能全程使用。再选另一天设置院系配额 3 机时，双机两小时会显示「额」。[数据库测试](tests/design.test.js)独立重算 1,470 个区间，并在两万条历史审计上检查递补回执的查询计划。

既有环境先备份并执行 `npm run db:init`。新增 [planner.sql](sql/planner.sql)，接口示例为 `GET /api/planner?equipment=4&duration=2&quantity=2`。使用登录会话的用户和北京时间，返回含今天的 14 天，按日期、开始时间排序。仅个人账号可使用，设备未开放、无院系权限或超过组内总量时统一拒绝。取消接口增加 `promoted` 数量，只有成功提交后才返回。验证记录见 [planner.txt](docs/evidence/planner.txt)。

### 配额、推荐与月报

1. 管理员进入「仪器管理 → 机时统计与维护计划 → 设置机时配额」。选择仪器组、院系和日期。默认不限，0 表示该院系当天不能新增正式占用。上限不能低于已用量。取消上限请勾选「取消上限」。
2. 预约两台两小时需要四机时。只有正式预约扣减，候补转正前会复查。设备可用而额度不足时拒绝新增正式预约。已有候补暂时保留，取消正式预约或提高上限会重新检查队列。旧库按升级时的用户院系回填，之后按申请时归属扣还。
3. 学生点击仪器名称，选择时长和台数，点击「查找同日其他空档」。系统按距离所选开始时间从近到远推荐至多三个同日时段。点击推荐可填入起止时间，最终提交仍会重新检查。
4. 在「预约管理 → 院系机时月报」查看最近十二个月的仪器排名。月报用申请院系和截至上次刷新前一天的正式预约，点击「刷新月报」并发全量重算。近三十天签到面板使用当前院系和已开始预约，两者统计口径不同。

## 自有 PostgreSQL 或 Windows

先建空数据库。连接角色需要建表、建模式和安装上述扩展的权限，扩展也可由管理员预装到 public。设置环境变量 DATABASE_URL 后直接执行下列命令，跳过本地实例启动脚本。PowerShell 用 `$env:DATABASE_URL="postgresql://..."` 设置连接。

```sh
export DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/walle'
npm ci
npm run db:init
npm run build
npm start
```

空库可使用下面的命令一次性建库，所有脚本在同一事务内执行。

```sh
psql "$DATABASE_URL" -1 -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/seed.sql \
  -f sql/inventory.sql -f sql/schedule.sql -f sql/multiunit.sql \
  -f sql/integrity.sql -f sql/history.sql -f sql/operations.sql \
  -f sql/attendance.sql -f sql/audit.sql -f sql/calendar.sql \
  -f sql/quota.sql -f sql/access.sql -f sql/suggestions.sql \
  -f sql/monthly.sql -f sql/archive.sql -f sql/accounting.sql \
  -f sql/avatars.sql -f sql/favorites.sql -f sql/waitlist.sql -f sql/planner.sql
```

旧库请先备份，停掉原网站后运行 `npm run db:init`。程序按已有对象跳过已完成的升级。单机旧库的正式预约按 1 号机迁移。升级前后均保留已有排期。若发现分配不符，升级将回滚，请查询旧版 allocation_errors。若回填日历报 23P01，请核对同组同机号的预约和维护重叠，处理冲突后再升级。已有预约只记录升级时的状态快照。演示账号与设备编号的默认映射见 sql/inventory.sql，自定义旧库请先核对映射，未知账号默认归入待分配院系。

开发时用 npm run dev 代替构建和启动。默认 HOST=127.0.0.1、PORT=3000，使用 HTTPS 时设置 SECURE_COOKIE=1。演示账号使用公开样例口令，切勿直接部署到公网。

## 数据库设计走查

### 答辩演示顺序

1. **展示无损分解**。预约号决定设备组和时间。旧版每分配一台便重复写入三列。新版 booking_units 只保存联合主码 (booking_id, unit)，用 `bookings.id = booking_units.booking_id` 连接还原明细。早期 SQL 文件用于旧库迁移和对照实验，分配逻辑见 [calendar.sql](sql/calendar.sql)，递补的最终定义见 [quota.sql](sql/quota.sql)。
2. **演示并发反例**。运行 `node --test tests/calendar.test.js`。两个独立连接先后写入一号机维护和三台整单预约。保留可重复读旧快照的连接在旧版能重复占机，新版由同一条 [GiST 排斥约束](docs/figures/calendar.svg) 拦截。测试在独立模式内交换提交顺序，并验证问题数据会使升级整体回滚。网站默认使用读已提交。
3. **证明结果正确**。运行 `npm run db:verify`。只读脚本对每个设备组枚举 14 天 × 每天 105 个整点区间，用原始业务表和不等式独立计算机号，校验日历返回的有序机号数组。输出中 intervals 是样本数，另外五项均应为 0。只比较物理空位，院系、设备状态、资格和时间窗口另由预约入口核验。
4. **解释物理设计的代价**。unit_calendar 仅保存设备组、机号、占用范围，预约与维护共享它。写入或释放一台设备要额外维护一行和 GiST 索引。对照 `npm run bench` 的两组计划，可看到首页按日期查询在主单部分索引启用前后的差异。该实验未测日历的写入成本。

5. **演示超额竞争**。运行 `node --test tests/isolation.test.js`，观察两个连接同时看到两机时余额后，三种隔离级别下的提交结果。对照组只使用测试模式中的独立表。
6. **验证角色和分区**。运行 `node --test tests/design.test.js`。测试建临时报表角色后回滚，当前连接没有建角色权限时该项跳过。还会检查多重范围推荐、月报刷新、跨院系返还和分区裁剪。

### 独立数据库报表角色

网站仍由应用会话鉴权，数据库对象所有者可访问全部业务数据。以下是数据库直连报表的可选部署步骤。由管理员在项目库创建两个全新的独立 NOLOGIN 角色，角色名在 PostgreSQL 集群中唯一。示例按默认 schema public 执行。授权过程由对象所有者调用。只将角色授予可信的专用报表账号，使用 SET ROLE 切换角色。

```sql
CREATE ROLE walle_chem_reader NOLOGIN;
CREATE ROLE walle_audit_reader NOLOGIN;
CALL grant_report('walle_chem_reader', 1);
CALL grant_report('walle_audit_reader', NULL);
SET ROLE walle_chem_reader;
SELECT * FROM quota_days;
RESET ROLE;
SET ROLE walle_audit_reader;
SELECT * FROM audit_summary ORDER BY id DESC LIMIT 10;
RESET ROLE;
```

院系映射按当前角色名称匹配，撤销院系范围可删除对应的 department_readers 行。删除或重命名角色前先移除映射，避免同名复用。审计角色只读摘要，撤销用 `REVOKE SELECT ON audit_summary FROM walle_audit_reader`。不要使用对象所有者、超级用户或可绕过 RLS 的角色测试行隔离。

### 一致性检查与历史记录

- 在演示库执行下面的查询。前三条正常均应返回零行。第四条可在取消前后分别执行，观察原单取消和候补转正。baseline 为真表示升级时的快照，recorded_at 是写入时间。事件不记录操作者。本人或管理员可通过 `GET /api/bookings/:id/history` 查询单笔历史。
- 在 `tests/integrity.test.js` 中查看故意破坏分配的事务。事务内可从视图查到错配，提交时约束触发器返回 23514 并回滚。日历拒绝直接写入，分配表和维护表也禁止 TRUNCATE。改期请先取消原单再重新预约。

```sql
SELECT * FROM allocation_errors;
SELECT * FROM calendar_errors;
SELECT * FROM accounting_errors;
SELECT booking_id, recorded_at, baseline, previous_state, state
FROM booking_timeline ORDER BY id DESC LIMIT 12;
```

### 审计历史按月归档

先备份，再运行 `npm run db:archive -- 2026-11`，月份按北京时间填写，仅接受已结束的自然月。命令将该月记录从 audit_log 搬到 audit_archive 的月分区，空月或重复执行返回 0。原始编号保留，audit_history 合并新旧记录，管理端查询仍可见。月分区仅在有数据时创建。归档手动执行，同库分区不能替代异地备份。

## 备份与隔离恢复演练

在安装 PostgreSQL 16 服务端和扩展的 Linux 或 macOS 普通账号下执行。源库选择与本地演示一致，设置 DATABASE_URL 时使用指定数据库。项目应独占 public 模式。

```sh
archive=$(npm run --silent db:backup)
npm run db:restore-test -- "$archive"
```

备份保存在 .local/backups 下，使用 pg_dump 自定义归档，只导出 public，排除 sessions 和 department_readers 数据。归档仍含账号口令散列和业务资料，请限制访问并另行保管，不要随源码提交。只对本项目生成的可信归档运行演练。脚本在临时目录建立独立实例，预装扩展，跳过创建已有 public 模式，以单事务恢复并检查会话、机号、状态历史和维护冲突。退出时清理临时实例，源库不变。演练不还原角色、原始权限或服务器配置，恢复到新环境后应重新核对并授权。

## 验证与报告

先确保目标数据库已启动、初始化完毕。测试使用独立 schema，性能实验用回滚的临时表。

```sh
npm test
npm run bench
npx playwright install chromium
npm run test:browser
```

浏览器测试生成 test-results/ 下的桌面与移动截图。报告使用 docs/figures 下已归档的截图和图表，性能原始数据见 docs/evidence。需要更新 PDF 时另行执行 `npm run report`，需要中文字体（如 Noto Sans CJK SC）。请核对报告中的真实成员信息、分工、实验结果与课程诚信要求。打包时使用「学号姓名+学号姓名_高校实验室精密设备预约系统.zip」，单人保留一组身份信息。

## 打包与解压复测

在已提交的干净 Git 仓库中使用 Node.js、Git 和 Info-ZIP 的 unzip。预览包只用于核验源码，原有报告原样保留，脚本不会自动编写或重新生成报告。

```sh
npm run package:preview
npm run package:verify
```

复测使用 Linux、PostgreSQL 16 开发环境与已安装的 Playwright Chromium。脚本逐字节对比当前提交的 Git 归档，拒绝执行过期或被替换的文件。随后在临时目录解压、重新安装依赖，独立初始化两次，检查结构、演示、数据、接口、执行计划、备份恢复和浏览器流程。结束时关闭临时实例，已有演示库不受影响。

正式打包还需要 pdftotext。先核对报告、图表、实验环境、引用标注和个人贡献，再将 PDF 与对应源码一同提交到本地 Git。打包参数使用真实学号姓名，双人用加号相连。程序按本项目封面格式核验成员和分工栏，只检查格式与占位符，内容仍需本人核实。

```sh
npm run package:final -- '23001001张三+23001002李四'
npm run package:verify -- 'release/23001001张三+23001002李四_高校实验室精密设备预约系统.zip'
```

输出在 release 下，附 SHA-256 校验文件。归档包含已提交源码、SQL、测试、依赖锁文件、项目说明和报告，排除开发过程计划。核实身份、真实分工和选题登记后只提交相应正式包，演示视频或链接如有另附。

## 代码索引

- sql/ 存放关系模式、约束、视图、排期函数、过程及样例数据。
- server/ 存放 HTTP 入口、接口、数据库连接和事务封装。
- src/ 与 public/ 存放 Vue 组件、页面样式、图标和静态插图。
- tests/ 存放接口与浏览器回归，scripts/ 存放初始化、性能实验与报告生成工具。

## 图标、字体与吉祥物

导航和操作图标使用 @lucide/vue，本地打包所用的矢量图标与 Inter 可变字体。中文优先使用系统字体，Linux 演示环境建议安装 Noto Sans CJK SC。下拉框保留原生选择和键盘操作，支持自定义选择器的浏览器会显示统一样式的选项菜单。

登录页使用 [Pixar《WALL-E》角色页](https://www.pixar.com/wall-e) 的[静态图](https://images.squarespace-cdn.com/content/v1/60241cb68df65b530cd84d95/8bc31c28-cb4d-49ef-840a-89fee5a22235/Walle7.jpg)，按屏幕宽度调整显示范围。角色与图片归 Disney/Pixar 所有。本项目未取得公开再分发授权，公开发布前请确认授权或换用自有素材。

## Docker 部署

本地在仓库根目录运行 `docker compose up -d --build --wait`。Compose 自动合并 `docker-compose.override.yml`，从源码构建应用。默认使用 3000 端口。

中心部署主机的 `/srv/apps/wall-e/` 只需放置 `docker-compose.yml` 和服务器自己的 `.env`，请勿复制本地构建覆盖文件。中心脚本从 `deploy-app` 事件获取完整的 GHCR 镜像名并导出 `IMAGE_TAG`。应用与数据库使用同一个 Compose 默认网络，健康检查访问 `GET /api/board`。部署前请配置数据库口令，并在开放公网前更换演示账号口令。

部署主机上的 Compose 文件独立于仓库。更新时先用 `diff -u /srv/apps/wall-e/docker-compose.yml docker-compose.yml` 核对本机差异，在服务器的 `db` 服务保留 `pull_policy: missing`。这样日常发布会复用已有的 PostgreSQL 镜像，首次部署缺少镜像时仍会拉取。数据库补丁更新需另行安排。用部署账号进入该目录，设置目标 `IMAGE_TAG` 后执行 `docker compose --dry-run pull`，确认已有的数据库镜像显示 Skipped。

若拉取报 `unexpected media type text/html`，先用 `docker image inspect postgres:16-alpine --format '{{json .Descriptor}}'` 核对镜像类型。已有健康数据库时，可在部署目录按运行中的镜像摘要恢复本地标签。以下命令适用于数据库由 Docker Hub 官方 PostgreSQL 镜像启动、且可直连官方仓库的环境。恢复期间不需要停止数据库或删除数据卷。

```sh
set -e
digest=$(docker inspect --format '{{.Image}}' "$(docker compose ps -q db)")
source_image="registry-1.docker.io/library/postgres@$digest"
docker pull "$source_image"
docker run --rm --network none --pull never "$source_image" postgres --version
docker image tag "$source_image" postgres:16-alpine
```

若日志出现 `app Skipped No image to be pulled`，检查服务器配置中 `app.image` 是否使用了 `IMAGE_TAG`。若应用启动时报 `EAI_AGAIN db`，用 `docker network inspect wall-e_default` 检查应用和数据库是否都接入该网络。修正配置后从中心仓库重新部署，保留 `pgdata` 数据卷。
