export const hours = Array.from({ length: 14 }, (_, i) => 8 + i)
export const time = (h) => String(h).padStart(2, '0') + ':00'
export const range = (b) => time(b.start) + ' – ' + time(b.end)
export const states = {
  upcoming: '待签到',
  open: '可签到',
  present: '已签到',
  missed: '超时未签到',
  online: '开放预约',
  maintenance: '维护中',
  offline: '已停用',
  waiting: '候补中',
  confirmed: '已预约',
  cancelled: '已取消',
  running: '使用中',
  completed: '已完成',
  expired: '候补已过期',
  invalid: '候补已失效',
  approved: '已通过',
  rejected: '未通过',
}
export function shift(day, n) {
  const d = new Date(day + 'T00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function weekday(day) {
  return '周' + '日一二三四五六'[new Date(day + 'T00:00Z').getUTCDay()]
}
export function formatUnits(units) {
  if (!units?.length) return ''
  return units.map((u) => u + ' 号机').join('、')
}
export const stamp = (s) =>
  new Date(s).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
export async function api(path, body) {
  const response = await fetch(
    '/api' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {},
  )
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
  return data
}

export function availability(board, device, start, end) {
  if (!board || !device) return { free: 0, freeUnits: [], mine: false, past: false }
  const slots = board.slots.filter(
    (s) => s.equipment_id === device.id && s.start < end && s.end > start,
  )
  const waiting = board.waiting?.find(
    (s) => s.equipment_id === device.id && s.start < end && s.end > start,
  )
  const taken = new Set(slots.map((s) => s.unit))
  const freeUnits = []
  for (let u = 1; u <= device.quantity; u++) {
    if (!taken.has(u)) freeUnits.push(u)
  }
  return {
    free: freeUnits.length,
    freeUnits,
    maintenance: slots.filter((s) => s.maintenance).length,
    mine: Boolean(waiting) || slots.some((s) => s.mine),
    waiting: Boolean(waiting),
    bookingId: waiting?.booking_id ?? slots.find((s) => s.mine)?.booking_id,
    past: board.today === board.day && start <= board.hour,
  }
}

export function bookingIssue(board, device, available, start, end, quantity) {
  if (!device) return '该仪器的访问权限已变更，请重新选择'
  if (device.state !== 'online') return `该仪器目前处于「${states[device.state]}」状态，暂不可预约`
  if (board.user.admin) return '请使用个人账号预约仪器'
  if (board.day < board.today || available.past) return '所选时段已开始，请选择未来的整点时段'
  if (available.waiting) return '你在该时段已有候补，可在「我的预约」查看进度或退出候补'
  if (available.mine) return '你在该时段已有该仪器的预约，请调整起止时间'
  if (board.user.blocked) return '账号当前处于停权期，可在「我的预约」中查看违规说明'
  if (device.day_level < device.level)
    return `请先取得预约当日有效的 L${device.level} 或更高级${device.specialized ? '专项' : ''}操作证`
  if (quantity > device.quantity) return '仪器台数已变更，请重新选择'
  const cost = (end - start) * quantity
  if (available.free >= quantity && device.remaining != null && cost > device.remaining)
    return `本次需要 ${cost} 机时，本院当天仅剩 ${device.remaining} 机时。请减少台数、缩短时间或改约其他日期。`
  return ''
}

export function moveFocus(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!step) return
  event.preventDefault()
  const items = [...event.currentTarget.querySelectorAll('button:enabled')]
  items[items.indexOf(event.target) + step]?.focus()
}
