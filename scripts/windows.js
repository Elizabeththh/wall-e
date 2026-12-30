// Run a private loopback-only demo cluster, independently of the Windows service.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

const action = process.argv[2]
if (process.platform !== 'win32' || !['demo', 'stop', 'check'].includes(action))
  throw new Error('请在 Windows 中使用 npm run demo:win、check:win 或 db:stop:win')

const bin = process.env.PG_BIN || ''
const pgCtl = join(bin, 'pg_ctl.exe')
const dir = '.local/windows'
const data = dir + '/data'
const passfile = dir + '/password'
const ctl = (...args) => execFileSync(pgCtl, ['-D', data, ...args], { stdio: 'inherit' })
const status = () => {
  const result = spawnSync(pgCtl, ['-D', data, 'status'], { stdio: 'ignore' })
  if (result.error) throw new Error('请将 PostgreSQL 的 bin 目录加入 PATH 或设置 PG_BIN')
  if (result.status === 0) return true
  if (result.status === 3) return false
  throw new Error('无法确认演示库状态，请检查 PostgreSQL 版本和数据目录权限')
}

if (action === 'stop') {
  if (existsSync(data + '/PG_VERSION') && status()) ctl('-m', 'fast', '-w', 'stop')
} else {
  mkdirSync(dir, { recursive: true })
  if (!existsSync(data + '/PG_VERSION')) {
    if (!existsSync(passfile))
      writeFileSync(passfile, randomBytes(24).toString('hex') + '\n', { flag: 'wx' })
    execFileSync(
      join(bin, 'initdb.exe'),
      [
        '-D',
        data,
        '-U',
        'walle',
        '--encoding=UTF8',
        '--locale=C',
        '--auth=scram-sha-256',
        '--pwfile=' + passfile,
      ],
      { stdio: 'inherit' },
    )
  }
  const password = readFileSync(passfile, 'utf8').trim()
  if (!/^[a-f0-9]{48}$/.test(password)) throw new Error('本地演示库口令文件格式错误')
  if (!status()) ctl('-l', dir + '/postgres.log', '-o', '-h 127.0.0.1 -p 55486', '-w', 'start')
  process.env.DATABASE_URL = 'postgresql://walle:' + password + '@127.0.0.1:55486/postgres'
  process.env.HOST = '127.0.0.1'
  await import('./init.js')
  if (action === 'check') {
    execFileSync(process.execPath, ['--test', 'tests/*.test.js'], { stdio: 'inherit' })
    await import('./verify-calendar.js')
  } else {
    const { build } = await import('vite')
    await build()
    await import('../server/index.js')
  }
}
