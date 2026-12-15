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
const field = (name) => page.getByLabel(name).first()
const wait = (text) =>
  page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor()
const submit = async (name = '确认提交') => {
  await click(name)
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('main[aria-busy="false"]').waitFor()
  await page.waitForLoadState('networkidle')
}
const login = async (account) => {
  await click('登录')
  await field('账号').fill(account)
  await field('密码').fill('Wall-e2026')
  await page.locator('dialog .primary').click()
  await button('退出登录').waitFor()
}
async function shoot(name) {
  await page.waitForLoadState('networkidle')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.toast').waitFor({ state: 'hidden' })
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
  await wait('设备信息')
  await shoot('schedule')
  await click('高效液相色谱仪 08:00')
  await click('登录后预约')
  await field('密码').fill('Wall-e2026')
  await page.locator('dialog .primary').click()
  await field('实验用途').fill('水样有机物检测')
  await shoot('booking')
  await submit('确认预约')
  await click('高效液相色谱仪 09:00')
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
  await click('取消预约')
  await submit()
  await wait('已取消')
  await click('资质中心')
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
  await field('筛选状态').selectOption('completed')
  await click('登记违规')
  await field('违规原因').fill('未按要求清洁设备')
  await submit()
  await click('违规记录')
  await click('撤销违规')
  await submit()
  await wait('已撤销')
  await click('设备管理')
  await click('新增设备')
  for (const [key, value] of Object.entries({
    设备名称: '测试仪器',
    型号: 'T01',
    房间: 'C101',
    类别: '测试',
    技术参数: '测试参数',
  }))
    await field(key).fill(value)
  await submit()
  await field('搜索记录').fill('T01')
  await click('编辑设备')
  await field('设备状态').selectOption('maintenance')
  await submit()
  await wait('维护中')
  await click('退出登录')
  await button('登录').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await shoot('mobile')
  await login('student')
  await page.locator('.gridrow').nth(3).locator('.slot').first().click()
  await field('实验用途').fill('光谱对照实验')
  await submit('加入候补')
  await click('我的预约')
  await wait('候补中')
  await click('退出候补')
  await submit()
  assert.equal(await page.locator('article .waiting').count(), 0)
  assert.deepEqual(errors, [])
  console.log('桌面与手机预约、取消、资质、违规、设备、候补流程通过')
} finally {
  await browser.close()
  server?.close()
  await pool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE')
  await pool.end()
}
