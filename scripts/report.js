import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { marked } from 'marked'

const source = await readFile('docs/课程设计报告.md', 'utf8')
const pages = source.split(/\n---\r?\n/).map((s, i) => {
  const body = marked
    .parse(s)
    .replace(
      /<p><img src="([^"]+)" alt="([^"]+)"><\/p>/g,
      (_, src, alt) =>
        `<figure><img src="${src}">${i ? '<figcaption>' + alt + '</figcaption>' : ''}</figure>`,
    )
  return `<section><header>WALL-E　 /　数据库系统实验课程设计<span>${String(i + 1).padStart(2, '0')}</span></header><main>${body}</main></section>`
})
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
try {
  const p = await browser.newPage()
  await p.goto(pathToFileURL('docs/课程设计报告.md').href)
  await p.setContent(
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><base href="${pathToFileURL('docs/').href}">
 <title>WALL-E 高校实验室精密设备预约系统</title><style>
 @page{size:A4;margin:0}
 *{box-sizing:border-box}body{margin:0;font:15px/1.8 "Noto Sans CJK SC","Microsoft YaHei",sans-serif;color:#000000}
 section{width:210mm;height:296.8mm;padding:14mm 19mm 16mm;break-after:page}
 section:last-child{break-after:auto}
 header{font:600 12px "Noto Sans CJK SC",sans-serif;color:#000000;border-bottom:1px solid #000000;padding-bottom:10px;letter-spacing:1px;margin-bottom:22px}
 header span{float:right}h1{font-size:34px;margin:90px 0 0}h2{font-size:23px;line-height:1.45;margin:0 0 16px;color:#000000}h3{font-size:17px;color:#000000;margin:18px 0 8px}
 p{margin:9px 0;text-align:justify}figure{margin:14px 0;text-align:center}img{width:100%;display:block}
 img[src$="er.svg"]{width:73%;margin:auto}section:nth-child(13) img{width:90%;margin:auto}
 figcaption{font-size:13px;color:#000000;margin:5px 0 12px}
 table{width:100%;border-collapse:collapse;font-size:13px;line-height:1.65;margin:14px 0}
 th,td{padding:7px 9px;text-align:left;border-bottom:1px solid #000000}
 th{background:#ffffff;color:#000000}tr:nth-child(even){background:#ffffff}
 pre{background:#ffffff;border-left:3px solid #000000;padding:12px 15px;line-height:1.5;font-size:13px}
 code{font-family:"DejaVu Sans Mono",monospace;white-space:pre-wrap}
 a{color:#000000;text-decoration:none}
 section:first-child main,section:first-child p{text-align:center;font-size:19px;color:#000000}
 section:first-child figure{margin:45px 0 32px}
 section:first-child img{height:290px;object-fit:cover;object-position:50% 32%;filter:grayscale(1) contrast(1.15)}
 section:first-child table{margin-top:42px;font-size:15px}
 section:first-child td{padding:12px}
 section:last-child h2:last-of-type{margin-top:36px}
 section:nth-child(5) td,section:nth-child(12) td{padding:4px 8px}section:last-child h2:last-of-type~p{font-size:13px;text-align:left}
 </style></head><body>${pages.join('')}</body></html>`,
    { waitUntil: 'load' },
  )
  const sizes = await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((i) => i.decode()))
    return [...document.querySelectorAll('section')].map((s) => {
      const main = s.querySelector('main')
      return Math.floor(s.getBoundingClientRect().bottom - main.getBoundingClientRect().bottom)
    })
  })
  console.log('各页底部余量 px', sizes)
  if (sizes.some((n) => n < 30)) throw new Error('页面内容超出可打印范围')
  await p.pdf({
    path: 'docs/课程设计报告.pdf',
    preferCSSPageSize: true,
    printBackground: true,
    outline: true,
  })
} finally {
  await browser.close()
}
