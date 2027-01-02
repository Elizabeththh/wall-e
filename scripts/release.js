import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const run = (file, args) => execFileSync(file, args, { encoding: 'utf8' }).trim()
const git = (...args) => run('git', args)
const title = '高校实验室精密设备预约系统'
const [mode, members, ...extra] = process.argv.slice(2)
const final = mode === 'final'
if (!['preview', 'final'].includes(mode) || extra.length || (!final && members))
  throw Error('请使用 npm run package:preview 或 npm run package:final -- 学号姓名[+学号姓名]')
if (git('status', '--porcelain')) throw Error('请先核对并提交工作区中的改动，以免提交包遗漏文件')
const commit = git('rev-parse', 'HEAD')
if (final) {
  const names = members?.split('+') ?? []
  if (
    !names.length ||
    names.length > 2 ||
    new Set(names).size !== names.length ||
    names.some((s) => !/^\d+[\p{L}·]+$/u.test(s))
  )
    throw Error('请提供一至两组真实的学号姓名，双人用 + 连接')
  const cover = run('pdftotext', [
    '-f',
    '1',
    '-l',
    '1',
    '-layout',
    'docs/课程设计报告.pdf',
    '-',
  ]).replace(/[ \t]/g, '')
  if (
    names.some((name) => !cover.includes(name)) ||
    !/实际分工[^_\s]+/.test(cover) ||
    cover.includes('____')
  )
    throw Error('请核对 PDF 封面的成员、学号与实际分工，单人合作栏可填“无”')
}
const prefix = final ? members : '预览勿提交-' + commit.slice(0, 8)
const name = prefix + '_' + title + '.zip'
mkdirSync('release', { recursive: true })
const temp = mkdtempSync('release/.build-')
try {
  const archive = join(temp, name)
  git(
    'archive',
    '--format=zip',
    '--output=' + archive,
    commit,
    '--',
    '.',
    ':(exclude)docs/superpowers/**',
  )
  run('unzip', ['-tqq', archive])
  const entries = run('unzip', ['-Z1', archive])
    .split('\n')
    .filter((s) => !s.endsWith('/'))
  const expected = git('ls-tree', '-r', '--name-only', '-z', commit)
    .split('\0')
    .filter((s) => s && !s.startsWith('docs/superpowers/'))
  const files = new Set(entries)
  if (entries.length !== expected.length || expected.some((s) => !files.has(s)))
    throw Error('压缩包文件清单与提交不一致')
  for (const required of [
    'package-lock.json',
    'server/db.js',
    'src/App.vue',
    'sql/schema.sql',
    'sql/seed.sql',
    'docs/课程设计报告.pdf',
    'docs/database/dictionary.md',
  ])
    if (!files.has(required)) throw Error('缺少 ' + required)
  if (
    entries.some((s) =>
      /(^|\/)(\.env[^/]*|\.local|node_modules|dist|release|test-results)(\/|$)|\.(dump|log|pem)$/i.test(
        s,
      ),
    )
  )
    throw Error('包含本机配置、备份或构建产物')
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex')
  const output = resolve('release', name)
  renameSync(archive, output)
  writeFileSync(output + '.sha256', digest + '  ' + name + '\n')
  console.log(output)
  console.log(
    commit,
    entries.length + ' 个文件',
    entries.filter((s) => s.endsWith('.sql')).length + ' 份 SQL',
  )
  if (!final) console.log('预览包保留已有报告，仅用于解压复测。')
} finally {
  rmSync(temp, { recursive: true })
}
