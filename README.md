# WALL-E · 高校实验室精密设备预约系统

Vue 3 + Express 5 + PostgreSQL 16。按设备查看时间轴，支持分级资质、预约、候补、取消递补、维护和违规停权。详见[课程报告](docs/课程设计报告.pdf)、[可编辑正文](docs/课程设计报告.md)与[图表](docs/figures)。

## 本地演示

使用 Linux 或 macOS 普通用户，安装 Node.js 20.19+（或 22.12+）、npm 和完整的 PostgreSQL 16 服务端，确保 pg_config 可用，并包含 btree_gist、pgcrypto 扩展。Ubuntu 24.04 可安装 postgresql-16 与 postgresql-contrib。进入仓库根目录后运行

```sh
npm ci
npm run demo
```

打开 http://127.0.0.1:3000 。命令会在 .local 中启动独立 PostgreSQL 实例，仅通过私有目录中的 Unix 套接字连接，然后建表、填充演示数据、构建和启动网站。再次执行会保留数据。Ctrl+C 结束网站，npm run db:stop 停止该实例。项目路径宜简短，避免超过 Unix 套接字路径长度。默认首页显示明天，可切换今天和后续日期。

所有演示账号的密码均为 `Wall-e2026`。数据与凭证均为虚构，仅用于本机课程演示。

|账号|用途|
|---|---|
|student|林知夏，持 L2 操作证|
|chen、zhou|陈宇、周宁，持 L3 操作证|
|new|沈一帆，正在申请 L1 操作证|
|admin|许老师，管理设备、预约、资质和违规|

### 三分钟走查

1. 新库中以 student 登录，打开「我的预约」，取消明天 12–15 点的激光共聚焦显微镜预约。在独立浏览器中登录 zhou，刷新记录，可见明天 12–14 点候补已转正。
2. 也可以在任意未来空位用 student 预约 L1 或 L2 设备，再用 chen 点击已占用色块、填写用途并加入候补。两端刷新后检查递补结果。同一人对同设备不能重复排队。
3. 以 new 尝试预约，查看资质提示。管理员在「资质审核」核验培训编号并通过申请。new 刷新后能预约 L1 设备。
4. 管理员在「预约管理」筛选已完成记录，登记违规并设置停权天数。相应账号不能新增预约。在「违规记录」撤销后重试。管理员在「设备管理」可新增或维护设备。

整点预约，开放时间为北京时间 08–22 点，含今天共 14 天。只可在开始前取消。高级操作证覆盖低级。每个设备独立排期，维护或提高门槛前先处理未结束的有效排期。停权不自动取消既有正式预约。示例排期相对首次建库日期生成，数天后可自行新增。

## 自有 PostgreSQL 或 Windows

先建空数据库。连接角色需要建表、建模式和安装上述扩展的权限，扩展也可由管理员预装到 public。设置环境变量 DATABASE_URL 后直接执行下列命令，跳过本地实例启动脚本。PowerShell 用 `$env:DATABASE_URL="postgresql://..."` 设置连接。

```sh
export DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/walle'
npm ci
npm run db:init
npm run build
npm start
```

初始化按顺序在同一事务中执行 sql/schema.sql、sql/schedule.sql、sql/seed.sql。也可对空库用 psql -1 -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/schedule.sql -f sql/seed.sql 执行。已有 equipment 表时 db:init 跳过初始化，不自动迁移旧库。开发时用 npm run dev 代替构建和启动。默认 HOST=127.0.0.1、PORT=3000，使用 HTTPS 时设置 SECURE_COOKIE=1。演示页面公开样例口令，切勿直接部署到公网。

## 验证与报告

先确保目标数据库已启动、初始化完毕。测试使用独立 schema，性能实验用回滚的临时表。

```sh
npm test
npm run bench
npx playwright install chromium
npm run test:browser
npm run report
```

浏览器测试生成 test-results/ 下的桌面与移动截图。报告使用 docs/figures 下已归档的截图和图表，性能原始数据见 docs/evidence。生成 PDF 需要中文字体（如 Noto Sans CJK SC）。请核对报告中的真实成员信息、分工、实验结果与课程诚信要求。打包时使用「学号姓名+学号姓名_高校实验室精密设备预约系统.zip」，单人保留一组身份信息。

## 代码索引

- sql/ 存放关系模式、约束、视图、排期函数、过程及样例数据。
- server/ 存放 HTTP 入口、接口、数据库连接和事务封装。
- src/ 与 public/ 存放 Vue 组件、页面样式、图标和静态插图。
- tests/ 存放接口与浏览器回归，scripts/ 存放初始化、性能实验与报告生成工具。

## 吉祥物素材

登录页使用 [Pixar《WALL-E》角色页](https://www.pixar.com/wall-e) 的[静态图](https://images.squarespace-cdn.com/content/v1/60241cb68df65b530cd84d95/8bc31c28-cb4d-49ef-840a-89fee5a22235/Walle7.jpg)，由 CSS 以高对比黑白显示。角色与图片归 Disney/Pixar 所有。本项目未取得公开再分发授权，公开发布前请确认授权或换用自有素材。
