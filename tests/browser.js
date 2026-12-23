import assert from 'node:assert/strict'
import express from 'express'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { database, initialize } from '../server/db.js'
import { createApp } from '../server/app.js'
import { mkdir } from 'node:fs/promises'

const schema = 'browser_' + process.pid
const pool = database(schema)
const app = createApp(pool)
app.use(express.static('dist'))
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 940 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(8000)
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true }).first()
const wait = (text) =>
  page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor()
const submit = async (name = '确认提交') => {
  await click(name)
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('main[aria-busy="false"]').waitFor()
}
const login = async (account) => {
  await field('账号').fill(account)
  await field('密码').fill('Wall-e2026')
  await click('登录')
  await button('退出登录').waitFor()
}
async function shoot(name) {
  await page.waitForLoadState('networkidle')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.mouse.move(0, 0)
  await page.waitForTimeout(200)
  await page.screenshot({ path: 'test-results/' + name + '.png' })
}
let server
try {
  await pool.query('CREATE SCHEMA ' + schema)
  await initialize(pool)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  await mkdir('test-results', { recursive: true })
  await page.goto('http://127.0.0.1:' + server.address().port)
  await button('登录').waitFor()
  await shoot('login')
  await login('student')
  await wait('化学学院')
  await shoot('schedule')
  await click('后七天')
  await page.locator('main[aria-busy="false"]').waitFor()
  await click('前七天')
  await page.locator('main[aria-busy="false"]').waitFor()
  await field('搜索仪器').fill('不存在的仪器')
  await click('清除筛选')
  // 进入单台仪器预约详情页，验证分机号排期与多台预约
  await page.locator('.device').filter({ hasText: '紫外可见分光光度计' }).click()
  await wait('1 号机')
  await wait('2 号机')
  await wait('3 号机')
  await click('查找同日其他空档')
  await page.getByRole('button', { name: /09:00 – 10:00 · 2 号机/ }).waitFor()
  await shoot('device-detail')
  await page.getByRole('combobox', { name: '需要台数' }).selectOption('2')
  await field('实验用途').fill('双光路对照测试')
  await click('确认预约（2 台）')
  await page.locator('main[aria-busy="false"]').waitFor()
  await click('返回仪器预约')
  await wait('仪器预约')
  await click('紫外可见分光光度计 09:00 剩余 2 台')
  await wait('全程可用 2 / 3 台')
  await page.keyboard.press('Escape')
  assert.ok(
    await button('紫外可见分光光度计 09:00 剩余 2 台').evaluate(
      (el) => el === document.activeElement,
    ),
  )
  const first = button('高效液相色谱仪 08:00 剩余 1 台')
  await first.focus()
  await page.keyboard.press('ArrowRight')
  assert.ok(
    await button('高效液相色谱仪 09:00 剩余 1 台').evaluate((el) => el === document.activeElement),
  )
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await field('实验用途').fill('水样有机物检测')
  await shoot('booking')
  await submit('确认预约')
  await click('高效液相色谱仪 09:00 剩余 1 台')
  await field('实验用途').fill('并发冲突测试')
  await pool.query(
    `SELECT id FROM reserve(2,3,current_date+1+time '09:00',current_date+1+time '10:00','并发占用',false)`,
  )
  await click('确认预约')
  await button('加入候补').waitFor()
  assert.equal(await field('实验用途').inputValue(), '并发冲突测试')
  await click('关闭')
  await click('我的预约')
  await wait('预约记录')
  await page.locator('article').filter({ hasText: '2 台' }).first().waitFor()
  await shoot('bookings')
  await click('取消预约')
  await submit()
  await wait('已取消')
  await click('个人资料')
  await wait('L2 操作证')
  await shoot('profile')
  await click('申请操作证')
  await field('培训凭证').fill('高级操作培训 A001')
  await submit()
  await wait('待审核')
  await click('退出登录')
  await login('admin')
  await click('资质审核')
  await button('审核申请').waitFor()
  await shoot('review')
  await click('审核申请')
  await field('审核意见').fill('已确认培训记录')
  await submit()
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM applications WHERE user_id=1 AND decision='approved'",
      )
    ).rows[0].n,
    2,
  )
  await click('预约管理')
  await page.getByText('院系预约与签到 · 近 30 天').click()
  await wait('签到率')
  await page.getByText('操作审计 · 最近 50 条').click()
  await page.locator('.activity details details').first().waitFor()
  await shoot('activity')
  await page.getByText('院系机时月报 · 近 12 个月').click()
  await click('刷新月报')
  await submit()
  await page.getByText(/统计至 .*刷新于/).waitFor()
  await field('筛选状态').selectOption('completed')
  await click('登记违规')
  await field('违规原因').fill('未按要求清洁设备')
  await submit()
  await click('违规记录')
  await click('撤销违规')
  await submit()
  await wait('已撤销')
  await click('用户管理')
  await click('注册账号')
  await field('账号').fill('physics-001')
  await field('姓名').fill('王同学')
  await field('初始密码').fill('Wall-e2026')
  await page.getByRole('combobox', { name: '所在院系' }).selectOption({ label: '物理学院' })
  await page.getByRole('combobox', { name: '初始资质' }).selectOption('2')
  await shoot('register')
  await submit()
  await wait('physics-001')
  await click('仪器管理')
  await field('按院系筛选').selectOption({ label: '物理学院' })
  assert.equal(await page.locator('article').filter({ hasText: '高效液相色谱仪' }).count(), 0)
  await field('按院系筛选').selectOption('')
  await shoot('equipment')
  await click('新增仪器')
  for (const [key, value] of Object.entries({
    仪器名称: '测试仪器',
    型号: 'T01',
    房间: 'C101',
    类别: '测试',
    技术参数: '测试参数',
  }))
    await field(key).fill(value)
  await field('台数').fill('2')
  await page
    .getByRole('combobox', { name: '证书类型' })
    .selectOption({ label: '本组仪器专项操作证' })
  await field('物理学院').check()
  await submit()
  await field('搜索记录').fill('T01')
  await page.locator('article summary').click()
  await click('设置机时配额')
  await field('机时上限').fill('8')
  await submit()
  await page.getByText('已用 0 / 8 机时', { exact: false }).waitFor()
  await click('安排维护')
  await field('维护原因').fill('年度校准')
  await submit()
  await wait('0 / 27')
  await shoot('capacity')
  await click('撤销维护')
  await submit()
  assert.equal(await button('撤销维护').count(), 0)
  await click('编辑与授权')
  await page.getByRole('combobox', { name: '仪器状态' }).selectOption('maintenance')
  await submit()
  await wait('维护中')
  await click('退出登录')
  await button('登录').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await login('physics-001')
  await wait('物理学院')
  await wait('测试仪器')
  assert.equal(await page.locator('.device').filter({ hasText: '高效液相色谱仪' }).count(), 0)
  await click('个人资料')
  await wait('physics-001')
  await wait('L2 操作证')
  await shoot('profile-mobile')
  await click('申请操作证')
  await page.getByRole('combobox', { name: '适用范围' }).selectOption({ index: 1 })
  await field('培训凭证').fill('光路专项 A002')
  await submit()
  await wait('待审核')
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM applications WHERE proof='光路专项 A002' AND equipment_id IS NOT NULL",
      )
    ).rows[0].n,
    1,
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await button('退出登录').evaluate((el) => getComputedStyle(el).transitionDuration),
    '0s',
  )
  await click('退出登录')
  await login('student')
  await shoot('mobile')
  await click('高效液相色谱仪 10:00 已满，可候补')
  await field('实验用途').fill('光谱对照实验')
  await submit('加入候补')
  await click('我的预约')
  await wait('候补中')
  await click('退出候补')
  await submit()
  assert.equal(await page.locator('article .waiting').count(), 0)
  await pool.query(
    "SELECT id FROM reserve(1,2,current_date+1+time '10:00',current_date+1+time '11:00','签到验证',false)",
  )
  await pool.query(`CREATE OR REPLACE FUNCTION attendance_clock() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$
    SELECT (current_date+1+time '10:05') AT TIME ZONE 'Asia/Shanghai'
  $$`)
  await click('刷新')
  await click('签到')
  await submit()
  await wait('已签到')
  assert.deepEqual(errors, [])
  console.log('桌面与手机预约、取消、资质、违规、设备、候补流程通过')
} catch (error) {
  await page.screenshot({ path: 'test-results/failure.png' })
  console.error(errors)
  throw error
} finally {
  await browser.close()
  server?.close()
  await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  await pool.end()
}
